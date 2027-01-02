import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useBook, useRejected, useWorkspace } from "../../data/hooks";
import { EngineError, type Entry } from "../../engine/types";
import type { OutboxItem } from "../../data/types";
import { inputFromSql, object } from "../../engine/validation";
import { Drawer } from "../../ui/Drawer";
import { Dialog } from "../../ui/Dialog";
import { Button } from "../../ui/Button";
import { toast } from "../../ui/Toast";
import { EntryForm } from "./EntryForm";
import { formFromEntry, toDraft } from "./draft";
import { kindLabels } from "../describe";
import { useQuery } from "./shared";
import { EntryReceipt } from "./EntryReceipt";
import { KeptDraft } from "./KeptDraft";
import { ReviewChange } from "./ReviewChange";
import { aside, refused, target } from "../../data/outbox";
import { isEntryDraft } from "./change";
import { useSaveChecks } from "./SaveChecks";
import { contentOf } from "../../data/book-store";
import type { EditBase } from "../../data/types";
const BookEntryEditor = lazy(() => import("../books/BookEntryEditor"));
export function entryError(error: unknown, kind?: string): Record<string, string> {
  if (error instanceof EngineError)
    return {
      [error.field === "category" && kind === "transfer" ? "to" : (error.field ?? "form")]: error.message,
    };
  return { form: error instanceof Error ? error.message : "Could not save. Try again." };
}
/** What this form would save if nothing were touched. */
function untouched(q: ReturnType<typeof formFromEntry>): EditBase | null {
  try {
    return contentOf(toDraft(q) as EditBase);
  } catch {
    return null;
  }
}
export function EntryDrawer({
  entry,
  rejected,
  onClose,
}: {
  entry?: Entry;
  rejected?: OutboxItem;
  onClose: () => void;
}) {
  const book = useBook(b => b)!,
    { book: writes } = useWorkspace();
  const p = object(rejected?.args.p),
    conflict = rejected?.error?.code === "conflict";
  const source =
    conflict && entry
      ? entry
      : rejected
        ? {
            id: String(p.id),
            kind: (p.kind as Entry["kind"]) ?? entry?.kind ?? "sale",
            date: String(p.date ?? entry?.date ?? book.today),
            memo: String(p.memo ?? ""),
            input: inputFromSql(p.input ?? entry?.input),
          }
        : entry!;
  const [q, setQ] = useState(() => formFromEntry(book, source));
  const checks = useSaveChecks();
  // The entry and the untouched form as they were when this opened, so saving never undoes another device's change.
  const [opened] = useState(() =>
    entry && !rejected ? { entry: contentOf(entry), form: untouched(q) ?? contentOf(entry) } : null,
  );
  const [errors, setErrors] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "discard" | null>(null),
    guard = useRef(false),
    serverVersion = useRef(entry?.version);
  useEffect(() => {
    if (conflict && entry && serverVersion.current !== entry.version) {
      setQ(formFromEntry(book, entry));
      serverVersion.current = entry.version;
    }
  }, [entry, conflict, book]);
  async function save() {
    if (guard.current || !writes) return;
    guard.current = true;
    setErrors({});
    try {
      const { created_at: _createdAt, ...draft } = toDraft(q),
        now = writes.getSnapshot()!;
      if (!(await checks.check(now, draft, now.entries.has(draft.id)))) return;
      setBusy(true);
      if (rejected) await writes.retryRejected(rejected.op_id, draft);
      else {
        const outcome = await writes.saveEdit(q.id, draft, opened!.entry, opened!.form);
        if (outcome === "conflict") return; // Its review opens by itself, with both versions.
        if (outcome === "merged") {
          toast("Saved. Newer changes from another device were kept");
          onClose();
          return;
        }
      }
      toast(!rejected ? "Saved" : aside(rejected) ? "Sent again" : "Posted again");
      onClose();
    } catch (e) {
      setErrors(entryError(e, q.kind));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  async function confirmed() {
    if (guard.current || !writes) return;
    guard.current = true;
    setBusy(true);
    try {
      if (confirm === "discard" && rejected) {
        await writes.discardRejected(rejected.op_id);
        toast("Discarded");
      } else if (entry) {
        await writes.remove(entry.id, opened?.entry);
        toast("Entry deleted", {
          label: "Undo",
          onClick: () => {
            void writes
              .restore(entry.id)
              .then(() => toast("Undone"))
              .catch(e => toast(e.message));
          },
        });
      }
      onClose();
    } catch (e) {
      setErrors(entryError(e));
    } finally {
      guard.current = false;
      setBusy(false);
      setConfirm(null);
    }
  }
  return (
    <Drawer
      title={rejected ? "Review entry" : `${kindLabels[q.kind]}${entry?.no ? ` #${entry.no}` : ""}`}
      size="lg"
      open
      onOpenChange={open => {
        if (!open && !busy) onClose();
      }}
      footer={
        <>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => setConfirm(rejected ? "discard" : "delete")}
          >
            {rejected ? "Discard" : "Delete"}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            {!rejected ? "Save" : aside(rejected) ? "Try again" : "Post again"}
          </Button>
        </>
      }
    >
      {rejected && (
        <p role="alert" className="review-message">
          {conflict && rejected.fn === "update_entry"
            ? "Someone else changed this entry. Your changes are kept below"
            : rejected.error?.message}
        </p>
      )}
      <EntryForm
        value={q}
        onChange={setQ}
        onSubmit={() => void save()}
        errors={errors}
        onErrors={setErrors}
        busy={busy}
        editing={!!entry}
        id="edit-entry-form"
      />
      {conflict && rejected.fn === "update_entry" && (
        <KeptDraft
          book={book}
          rejected={rejected}
          busy={busy}
          onUse={() => {
            setErrors({});
            setQ(
              formFromEntry(book, {
                id: q.id,
                kind: q.kind,
                date: String(p.date ?? q.date),
                memo: String(p.memo ?? ""),
                input: inputFromSql(p.input),
              }),
            );
            toast("Your changes are in the form");
          }}
        />
      )}
      {confirm && (
        <Dialog
          open
          title={
            confirm === "discard"
              ? "Discard this rejected entry?"
              : `Delete entry ${entry?.no ? `#${entry.no}` : "waiting to sync"}?`
          }
          description={confirm === "discard" ? "Only this rejected request will be removed." : undefined}
          onOpenChange={v => {
            if (!v) setConfirm(null);
          }}
          footer={
            <>
              <Button onClick={() => setConfirm(null)}>Cancel</Button>
              <Button variant="danger" loading={busy} onClick={() => void confirmed()}>
                {confirm === "discard" ? "Discard" : "Delete"}
              </Button>
            </>
          }
        >
          {null}
        </Dialog>
      )}
      {checks.dialog}
    </Drawer>
  );
}
export function DailyOverlays() {
  const { params, set } = useQuery(),
    rejected = useRejected(),
    book = useBook(b => b),
    { store, sync } = useWorkspace();
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!store) {
      seen.current = null;
      return;
    }
    // A refusal opens by itself. What was only set aside is tried again without the person, so it does not interrupt.
    const stopped = rejected.filter(refused);
    if (!seen.current) {
      seen.current = new Set(stopped.map(i => i.op_id));
      return;
    }
    const incoming = stopped.find(i => !seen.current!.has(i.op_id));
    seen.current = new Set(stopped.map(i => i.op_id));
    if (incoming) set({ review: incoming.op_id, edit: null });
  }, [rejected, store, set]);
  const editId = params.get("edit"),
    // An entry that is not saved yet is changed in its review: the change belongs to the same request.
    review =
      rejected.find(i => i.op_id === params.get("review")) ??
      (editId ? rejected.find(i => aside(i) && target(i) === editId) : undefined),
    id = review ? String(object(review.args.p).id ?? review.args.p_id ?? "") : editId;
  const reviewing = review?.op_id;
  useEffect(() => (reviewing ? sync?.keepStill(reviewing) : undefined), [reviewing, sync]);
  const entry = id ? book?.entries.get(id) : undefined;
  const viewed = !id && params.get("view") ? book?.entries.get(params.get("view")!) : undefined;
  if (book && review && !isEntryDraft(review))
    return <ReviewChange key={review.op_id} rejected={review} onClose={() => set({ review: null }, true)} />;
  if (book && viewed)
    return (
      <EntryReceipt
        key={viewed.id}
        entry={viewed}
        onEdit={() => set({ edit: viewed.id, view: null }, true)}
        onClose={() => set({ view: null }, true)}
      />
    );
  if (!book || (!entry && !review)) return null;
  if (
    (entry && (entry.kind === "journal" || (!review && entry.kind === "stock_adjust"))) ||
    object(review?.args.p).kind === "journal"
  )
    return (
      <Suspense fallback={null}>
        <BookEntryEditor
          key={review?.op_id ?? entry!.id}
          entry={entry}
          rejected={review}
          onClose={() => set({ edit: null, review: null }, true)}
        />
      </Suspense>
    );
  return (
    <EntryDrawer
      key={review?.op_id ?? entry!.id}
      entry={entry}
      rejected={review}
      onClose={() => set({ edit: null, review: null }, true)}
    />
  );
}
