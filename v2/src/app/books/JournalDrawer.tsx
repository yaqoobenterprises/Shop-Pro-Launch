import { useEffect, useMemo, useRef, useState } from "react";
import { useBook, useWorkspace } from "../../data/hooks";
import { aside } from "../../data/outbox";
import type { Draft, Entry } from "../../engine/types";
import { journalTotals } from "../../engine/books-reports";
import { object, inputFromSql } from "../../engine/validation";
import type { OutboxItem } from "../../data/types";
import { formatMoney } from "../../lib/money";
import { Drawer } from "../../ui/Drawer";
import { Dialog } from "../../ui/Dialog";
import { Picker } from "../../ui/Picker";
import { DateInput } from "../../ui/DateInput";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { Button } from "../../ui/Button";
import { toast } from "../../ui/Toast";
import { pricePaisa } from "../daily/draft";
import { money, useFollowToday } from "./common";
import { KeptDraft } from "../daily/KeptDraft";
import { contentOf } from "../../data/book-store";
type Row = { id: string; account: string; person: string; debit: string; credit: string };
const blank = (): Row => ({ id: crypto.randomUUID(), account: "", person: "", debit: "", credit: "" });
const rowsFrom = (input: unknown): Row[] =>
  Array.isArray(object(input).lines)
    ? (object(input).lines as unknown[]).map(raw => {
        const r = object(raw);
        return {
          id: crypto.randomUUID(),
          account: String(r.account_id ?? ""),
          person: String(r.person_id ?? ""),
          debit: r.debit ? formatMoney(Number(r.debit)) : "",
          credit: r.credit ? formatMoney(Number(r.credit)) : "",
        };
      })
    : [blank(), blank()];
export function JournalDrawer({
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
  const request = object(rejected?.args.p),
    conflict = rejected?.error?.code === "conflict";
  const source =
    rejected && !conflict
      ? {
          input: inputFromSql(request.input),
          date: String(request.date ?? book.today),
          memo: String(request.memo ?? ""),
        }
      : entry;
  const [rows, setRows] = useState<Row[]>(() => rowsFrom(source?.input));
  const [date, setDate] = useState(source?.date ?? book.today),
    [memo, setMemo] = useState(source?.memo ?? ""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [deleting, setDeleting] = useState(false);
  useFollowToday(book.today, date, setDate, !entry && !rejected);
  const [opened] = useState(() => entry && contentOf(entry));
  const id = useRef(entry?.id ?? crypto.randomUUID()),
    created = useRef(new Date().toISOString()),
    guard = useRef(false);
  const serverVersion = useRef(entry?.version);
  useEffect(() => {
    if (conflict && entry && serverVersion.current !== entry.version) {
      setRows(rowsFrom(entry.input));
      setDate(entry.date);
      setMemo(entry.memo);
      serverVersion.current = entry.version;
    }
  }, [entry, conflict]);
  const lines = () =>
    rows.map(r => ({
      account_id: r.account,
      person_id: book.accounts.get(r.account)?.control ? r.person || null : null,
      debit: pricePaisa(r.debit || "0"),
      credit: pricePaisa(r.credit || "0"),
    }));
  const untouched = useRef<ReturnType<typeof lines> | null>(null);
  if (!untouched.current) {
    try {
      untouched.current = lines();
    } catch {
      untouched.current = [];
    }
  }
  const totals = useMemo(() => {
    try {
      return journalTotals(lines());
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the totals read only the amounts, and those are in rows
  }, [rows]);
  const setRow = (id: string, patch: Partial<Row>) =>
    setRows(rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  async function save(remove = false) {
    if (!writes || guard.current) return;
    guard.current = true;
    setBusy(true);
    setError("");
    try {
      if (remove && rejected) {
        await writes.discardRejected(rejected.op_id);
        toast("Discarded");
      } else if (remove && entry) {
        await writes.remove(entry.id, opened);
        toast("Entry deleted", {
          label: "Undo",
          onClick: () => {
            void writes
              .restore(entry.id)
              .then(() => toast("Undone"))
              .catch(e => toast(e.message));
          },
        });
      } else {
        const d: Draft = { id: id.current, kind: "journal", date, memo, input: { lines: lines() } };
        if (rejected) {
          await writes.retryRejected(rejected.op_id, d);
          toast(aside(rejected) ? "Sent again" : "Posted again");
        } else if (entry) {
          const outcome = await writes.saveEdit(d.id, d, opened!, {
            ...opened!,
            input: { lines: untouched.current },
          });
          if (outcome === "conflict") return; // Its review opens by itself, with both versions.
          toast(outcome === "merged" ? "Saved. Newer changes from another device were kept" : "Saved");
        } else {
          await writes.post({ ...d, created_at: created.current });
          toast(`Journal entry · ${money(totals?.debit ?? 0)}`, {
            label: "Undo",
            onClick: () => {
              void writes
                .remove(d.id)
                .then(() => toast("Undone"))
                .catch(e => toast(e.message));
            },
          });
        }
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Try again.");
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  return (
    <Drawer
      title={rejected ? "Review journal entry" : entry ? "Edit journal entry" : "New journal entry"}
      size="lg"
      open
      onOpenChange={v => {
        if (!v && !busy) onClose();
      }}
      footer={
        <>
          {(entry || rejected) && (
            <Button variant="danger" disabled={busy} onClick={() => setDeleting(true)}>
              {rejected ? "Discard" : "Delete"}
            </Button>
          )}
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!totals?.balanced} onClick={() => void save()}>
            {rejected ? (aside(rejected) ? "Try again" : "Post again") : entry ? "Save" : "Post"}
          </Button>
        </>
      }
    >
      {rejected && (
        <p className="review-message" role="alert">
          {conflict && rejected.fn === "update_entry"
            ? "Someone else changed this entry. Your changes are kept below"
            : rejected.error?.message}
        </p>
      )}
      {conflict && rejected.fn === "update_entry" && (
        <KeptDraft
          book={book}
          rejected={rejected}
          busy={busy}
          onUse={() => {
            setRows(rowsFrom(inputFromSql(request.input)));
            setDate(String(request.date ?? date));
            setMemo(String(request.memo ?? ""));
            toast("Your changes are in the form");
          }}
        />
      )}
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          if (totals?.balanced) void save();
        }}
      >
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <Field label="Date">
          <DateInput value={date} onValueChange={setDate} />
        </Field>
        <Field label="Note">
          <Input value={memo} maxLength={200} onChange={e => setMemo(e.target.value)} />
        </Field>
        {rows.map((r, n) => (
          <div className="journal-input-row" key={r.id}>
            <Field label={`Account ${n + 1}`}>
              <Picker
                label={`Choose account ${n + 1}`}
                value={r.account}
                onValueChange={account => setRow(r.id, { account, person: "" })}
                options={[...book.accounts.values()]
                  .filter(a => a.role !== "inventory" && (!a.archived_at || a.id === r.account))
                  .map(a => ({
                    value: a.id,
                    label: a.name,
                    meta: a.code ? String(a.code) : "Waiting to sync",
                  }))}
              />
            </Field>
            {book.accounts.get(r.account)?.control && (
              <Field label={`Person ${n + 1}`}>
                <Picker
                  label={`Choose person ${n + 1}`}
                  value={r.person}
                  onValueChange={person => setRow(r.id, { person })}
                  options={[...book.people.values()]
                    .filter(p => p.kind === book.accounts.get(r.account)?.control && !p.archived_at)
                    .map(p => ({ value: p.id, label: p.name }))}
                />
              </Field>
            )}
            <Field label={`Debit ${n + 1}`}>
              <Input
                inputMode="decimal"
                value={r.debit}
                onChange={e => setRow(r.id, { debit: e.target.value })}
              />
            </Field>
            <Field label={`Credit ${n + 1}`}>
              <Input
                inputMode="decimal"
                value={r.credit}
                onChange={e => setRow(r.id, { credit: e.target.value })}
              />
            </Field>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove line ${n + 1}`}
              onClick={() => setRows(rows.filter(x => x.id !== r.id))}
            >
              Remove
            </Button>
          </div>
        ))}
        <Button variant="ghost" disabled={rows.length >= 60} onClick={() => setRows([...rows, blank()])}>
          Add line
        </Button>
        <dl className="journal-totals">
          <div>
            <dt>Debit</dt>
            <dd>{totals ? money(totals.debit) : "—"}</dd>
          </div>
          <div>
            <dt>Credit</dt>
            <dd>{totals ? money(totals.credit) : "—"}</dd>
          </div>
          <div>
            <dt>Difference</dt>
            <dd className={totals?.difference ? "tone-neg" : ""}>
              {totals ? money(totals.difference) : "—"}
            </dd>
          </div>
        </dl>
        <button type="submit" hidden />
      </form>
      {deleting && (
        <Dialog
          title={
            rejected
              ? "Discard this rejected entry?"
              : `Delete entry ${entry?.no ? `#${entry.no}` : "waiting to sync"}?`
          }
          open
          onOpenChange={setDeleting}
          footer={
            <>
              <Button onClick={() => setDeleting(false)}>Cancel</Button>
              <Button variant="danger" loading={busy} onClick={() => void save(true)}>
                Delete
              </Button>
            </>
          }
        >
          {null}
        </Dialog>
      )}
    </Drawer>
  );
}
