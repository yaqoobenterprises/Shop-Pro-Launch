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
import { useAdvanceCheck } from "./AdvanceCheck";
import { followToday, freshDraft, moreKinds, primaryKinds, quickKinds, toDraft, type FormDraft } from "./draft";
import { money, useFollowToday } from "./shared";
import { closeNewEntry, useNewEntryOpen, type NewEntryRequest } from "./new-entry";

/** Rendered once by the shell. The drawer holds the full Quick entry form, so nothing is lost by not opening the page. */
/** Loaded only when the drawer first opens, so the form is not in the first download. */
export default function NewEntryHost() {
  const request = useNewEntryOpen(), book = useBook(b => b);
  if (!request || !book) return null;
  return <NewEntryDrawer key={request.key} request={request} onClose={closeNewEntry} />;
}

function NewEntryDrawer({ request, onClose }: { request: NewEntryRequest; onClose: () => void }) {
  const book = useBook(b => b)!, { book: writes } = useWorkspace();
  const [q, setQ] = useState<FormDraft>(() => {
    const kind = request.kind && quickKinds.includes(request.kind) ? request.kind : "sale", fresh = freshDraft(book, kind);
    return { ...fresh, ...(request.from ? { account: request.from } : {}), ...(request.to ? { to: request.to } : {}), ...(request.person ? { person: request.person } : {}), ...(request.amount ? { amount: request.amount } : {}) };
  });
  const [busy, setBusy] = useState(false), [errors, setErrors] = useState<Record<string, string>>({}), guard = useRef(false), advance = useAdvanceCheck();
  useFollowToday(book.today, q.date, date => setQ(old => ({ ...old, date })));
  const setKind = (kind: EntryKind) => { setQ(old => ({ ...freshDraft(book, kind, old.date), amount: old.amount, memo: old.memo })); setErrors({}); };
  async function post() {
    if (guard.current || !writes) return;
    guard.current = true; setErrors({});
    try {
      const draft = toDraft(followToday(q, book.today, writes.today()));
      if (!await advance.check(writes.getSnapshot()!, draft)) return;
      setBusy(true);
      await writes.post(draft);
      const entry = writes.getSnapshot()!.entries.get(draft.id)!;
      toast(`${kindLabels[q.kind]} · ${money(entry.amount)}`, { label: "Undo", onClick: () => { void writes.remove(draft.id).then(() => toast("Undone")).catch(e => toast(e.message)); } });
      onClose();
    } catch (e) { setErrors(entryError(e, q.kind)); }
    finally { guard.current = false; setBusy(false); }
  }
  const shown = [...primaryKinds, ...(moreKinds.includes(q.kind as typeof moreKinds[number]) ? [q.kind] : [])];
  return <Drawer title="New entry" size="lg" open onOpenChange={open => { if (!open && !busy) onClose(); }} footer={<>
    <span className="meta drawer-hint">Enter to post</span>
    <Button onClick={onClose} disabled={busy}>Cancel</Button>
    <Button variant="primary" loading={busy} onClick={() => void post()}>Post entry</Button>
  </>}>
    <div className="entry-top in-drawer"><Segmented label="Entry kind" value={q.kind} disabled={busy} onValueChange={setKind} options={shown.map(value => ({ value, label: kindLabels[value] }))} />
      <Menu trigger={<button type="button" className="more-btn" disabled={busy}>More types<ChevronDown aria-hidden="true" /></button>} items={moreKinds.map(k => ({ label: kindLabels[k], onSelect: () => setKind(k) }))} /></div>
    <EntryForm value={q} onChange={setQ} onSubmit={() => void post()} busy={busy} errors={errors} onErrors={setErrors} id="new-entry-form" />
    {advance.dialog}
  </Drawer>;
}
