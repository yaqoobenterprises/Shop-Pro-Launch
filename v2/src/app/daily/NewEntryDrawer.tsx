import { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useBook, useWorkspace } from "../../data/hooks";
import type { EntryKind } from "../../engine/types";
import { Drawer } from "../../ui/Drawer";
import { Button } from "../../ui/Button";
import { Menu } from "../../ui/Menu";
import { Segmented } from "../../ui/Segmented";
import { toast } from "../../ui/Toast";
import { kindLabels } from "../describe";
import { EntryForm } from "./EntryForm";
import { entryError } from "./EntryDrawer";
import { useSaveChecks } from "./SaveChecks";
import { UnfinishedNote } from "./UnfinishedNote";
import { draftsOf, useSavedDraft } from "./saved-draft";
import {
  followToday,
  freshDraft,
  moreKinds,
  primaryKinds,
  quickKinds,
  toDraft,
  type FormDraft,
} from "./draft";
import { money, useFollowToday } from "./shared";
import { closeNewEntry, useNewEntryOpen, type NewEntryRequest } from "./new-entry";

/** Rendered once by the shell. The drawer holds the full Quick entry form, so nothing is lost by not opening the page. */
/** Loaded only when the drawer first opens, so the form is not in the first download. */
export default function NewEntryHost() {
  const request = useNewEntryOpen(),
    book = useBook(b => b);
  if (!request || !book) return null;
  return <NewEntryDrawer key={request.key} request={request} onClose={closeNewEntry} />;
}

function NewEntryDrawer({ request, onClose }: { request: NewEntryRequest; onClose: () => void }) {
  const book = useBook(b => b)!,
    { book: writes, store } = useWorkspace(),
    linked = !!(request.from || request.to || request.person || request.amount);
  const [first] = useState(() => {
    const drafts = draftsOf(store),
      kind =
        request.kind && quickKinds.includes(request.kind)
          ? request.kind
          : ((linked ? null : drafts.latest()) ?? "sale"),
      fresh = freshDraft(book, kind);
    const before = linked ? null : drafts.restore(book, kind);
    return {
      back: !!before,
      q: before ?? {
        ...fresh,
        ...(request.from ? { account: request.from } : {}),
        ...(request.to ? { to: request.to } : {}),
        ...(request.person ? { person: request.person } : {}),
        ...(request.amount ? { amount: request.amount } : {}),
      },
    };
  });
  const [q, setQ] = useState<FormDraft>(first.q),
    [back, setBack] = useState(first.back),
    saved = useSavedDraft(q, linked);
  const [busy, setBusy] = useState(false),
    [errors, setErrors] = useState<Record<string, string>>({}),
    guard = useRef(false),
    checks = useSaveChecks();
  useFollowToday(book.today, q.date, date => setQ(old => ({ ...old, date })));
  const setKind = (kind: EntryKind) => {
    if (kind === q.kind) return;
    const before = linked ? null : saved.restore(book, kind);
    setErrors({});
    setBack(!!before);
    if (!before) saved.move(q);
    setQ(before ?? { ...freshDraft(book, kind, q.date), amount: q.amount, memo: q.memo });
  };
  async function post() {
    if (guard.current || !writes) return;
    guard.current = true;
    setErrors({});
    try {
      const draft = toDraft(followToday(q, book.today, writes.today()));
      if (!(await checks.check(writes.getSnapshot()!, draft))) return;
      setBusy(true);
      await writes.post(draft);
      saved.posted(q.kind);
      const entry = writes.getSnapshot()!.entries.get(draft.id)!;
      toast(`${kindLabels[q.kind]} · ${money(entry.amount)}`, {
        label: "Undo",
        onClick: () => {
          void writes
            .remove(draft.id)
            .then(() => toast("Undone"))
            .catch(e => toast(e.message));
        },
      });
      onClose();
    } catch (e) {
      setErrors(entryError(e, q.kind));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  const shown = [
    ...primaryKinds,
    ...(moreKinds.includes(q.kind as (typeof moreKinds)[number]) ? [q.kind] : []),
  ];
  return (
    <Drawer
      title="New entry"
      size="lg"
      open
      onOpenChange={open => {
        if (!open && !busy) onClose();
      }}
      footer={
        <>
          <span className="meta drawer-hint">Enter to post</span>
          {/* Closing by accident keeps the form for next time. Cancel means it is not needed. */}
          <Button
            onClick={() => {
              if (!linked) saved.clear(q.kind);
              onClose();
            }}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void post()}>
            Post entry
          </Button>
        </>
      }
    >
      <div className="entry-top in-drawer">
        <Segmented
          label="Entry kind"
          value={q.kind}
          disabled={busy}
          onValueChange={setKind}
          options={shown.map(value => ({ value, label: kindLabels[value] }))}
        />
        <Menu
          trigger={
            <button type="button" className="more-btn" disabled={busy}>
              More types
              <ChevronDown aria-hidden="true" />
            </button>
          }
          items={moreKinds.map(k => ({ label: kindLabels[k], onSelect: () => setKind(k) }))}
        />
      </div>
      {back && (
        <UnfinishedNote
          onClear={() => {
            setBack(false);
            setErrors({});
            setQ(freshDraft(book, q.kind));
          }}
        />
      )}
      <EntryForm
        value={q}
        onChange={setQ}
        onSubmit={() => void post()}
        busy={busy}
        errors={errors}
        onErrors={setErrors}
        id="new-entry-form"
      />
      {checks.dialog}
    </Drawer>
  );
}
