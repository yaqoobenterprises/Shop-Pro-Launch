import { useEffect, useRef, useState } from "react";
import { contentOf } from "../../data/book-store";
import type { EditBase } from "../../data/types";
import { CircleCheck, Clock, Printer, Pencil, Trash2, Undo2 } from "lucide-react";
import { useBook, useNotSavedYet, useRuntime, useWorkspace } from "../../data/hooks";
import type { Entry } from "../../engine/types";
import { object } from "../../engine/validation";
import { formatMoney } from "../../lib/money";
import { formatQty } from "../../lib/qty";
import { valueAt } from "../../engine/math";
import { Drawer } from "../../ui/Drawer";
import { Dialog } from "../../ui/Dialog";
import { Button } from "../../ui/Button";
import { toast } from "../../ui/Toast";
import { describeEntry, kindLabels, personLabels } from "../describe";
import { leftToReturn, personKinds } from "./draft";
import { escapeHtml, openPrint } from "./print";
import { EntryNumber, dateLabel, entryTime, money } from "./shared";
import { useRouter } from "../navigation";
import type { Book } from "../../engine/book";

type Snapshot = {
  amount?: number | string;
  date?: string;
  memo?: string;
  input?: unknown;
  deleted_at?: string | null;
} | null;
type HistoryRow = {
  id: number;
  action: "create" | "edit" | "delete" | "restore";
  actor: string | null;
  at: string;
  before: Snapshot;
  after: Snapshot;
  who?: string;
};
const historyTime = new Intl.DateTimeFormat("en-PK", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Karachi",
});
/** What an edit changed, in the owner's words: "Amount Rs 500 → Rs 600". */
export function historyChanges(before: Snapshot, after: Snapshot): string[] {
  if (!before || !after) return [];
  const out: string[] = [];
  if (Number(before.amount) !== Number(after.amount))
    out.push(`Amount Rs ${formatMoney(Number(before.amount))} → Rs ${formatMoney(Number(after.amount))}`);
  if (before.date !== after.date)
    out.push(`Date ${dateLabel(before.date ?? "")} → ${dateLabel(after.date ?? "")}`);
  if ((before.memo ?? "") !== (after.memo ?? ""))
    out.push(`Note “${before.memo || "none"}” → “${after.memo || "none"}”`);
  if (!out.length && JSON.stringify(before.input) !== JSON.stringify(after.input))
    out.push("Account or details changed");
  return out;
}
const actionLabel = { create: "Created", edit: "Edited", delete: "Deleted", restore: "Restored" } as const;
/** The entry's change history from the server (audit F-003). Null while loading; empty when offline or older than the record. */
function useEntryHistory(org: string, entry: string) {
  const { auth } = useRuntime(),
    [rows, setRows] = useState<HistoryRow[] | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const r = await auth.client
          .from("entry_history")
          .select("id,action,actor,at,before,after")
          .eq("org_id", org)
          .eq("entry_id", entry)
          .order("id");
        if (r.error) throw r.error;
        const data = (r.data ?? []) as HistoryRow[],
          ids = [...new Set(data.map(x => x.actor).filter((x): x is string => !!x))];
        const names = ids.length
          ? (((await auth.client.from("profiles").select("user_id,name").in("user_id", ids)).data ?? []) as {
              user_id: string;
              name: string;
            }[])
          : [];
        if (live)
          setRows(data.map(x => ({ ...x, who: names.find(n => n.user_id === x.actor)?.name || "Someone" })));
      } catch {
        if (live) setRows([]);
      }
    })();
    return () => {
      live = false;
    };
  }, [auth, org, entry]);
  return rows;
}

type ReceiptLine = { label: string; detail?: string; amount: number };
/** What a receipt shows: the business, what was sold or paid, how, and the total. */
export function receiptOf(book: Book, entry: Entry) {
  const d = describeEntry(book, entry),
    i = object(entry.input);
  const items = Array.isArray(i.items) ? i.items.map(object) : [];
  const lines: ReceiptLine[] = items.length
    ? items.map(row => {
        const item = book.items.get(String(row.item_id)),
          qtyMilli = Number(row.qtyMilli),
          price = Number(row.unit_price ?? row.unit_cost ?? 0);
        const known = Number.isSafeInteger(qtyMilli) && Number.isSafeInteger(price);
        // Bought for one price: the cost of one is rounded, so the receipt shows only the quantity and the amount.
        if (!("unit_price" in row) && Number.isSafeInteger(row.amount))
          return {
            label: item?.name ?? "Item",
            detail: `${formatQty(qtyMilli)} ${item?.unit ?? ""}`.trim(),
            amount: Number(row.amount),
          };
        return {
          label: item?.name ?? "Item",
          detail: known
            ? `${formatQty(qtyMilli)} ${item?.unit ?? ""} × ${formatMoney(price)}`.replace(/\s+×/, " ×")
            : undefined,
          amount: known ? valueAt(qtyMilli, price) : 0,
        };
      })
    : [{ label: d.title, amount: entry.amount }];
  const moneyAccount = book.accounts.get(String(i.money_account_id ?? i.from_account_id ?? ""));
  const via =
    entry.kind === "transfer"
      ? `${moneyAccount?.name ?? ""} → ${book.accounts.get(String(i.to_account_id ?? ""))?.name ?? ""}`
      : (moneyAccount?.name ?? (d.who ? "On account" : ""));
  const who = book.people.get(entry.person_ids[0] ?? "")?.kind ?? personKinds[entry.kind];
  return {
    business: book.organization.name,
    phone: book.organization.phone ?? "",
    address: book.organization.address ?? "",
    kind: kindLabels[entry.kind],
    no: entry.no,
    date: dateLabel(entry.date),
    time: entryTime(entry),
    person: d.who,
    personLabel: who ? personLabels[who] : "",
    via,
    memo: entry.memo && entry.memo !== d.title && entry.memo !== kindLabels[entry.kind] ? entry.memo : "",
    lines,
    total: entry.amount,
    pending: !!entry.pending,
  };
}
/** The receipt as its own page. While the entry, or a change to it, is only on this device, the paper says so. */
export function receiptHtml(r: ReturnType<typeof receiptOf>) {
  const row = (l: ReceiptLine) =>
    `<tr><td>${escapeHtml(l.label)}${l.detail ? `<small>${escapeHtml(l.detail)}</small>` : ""}</td><td class="n">${escapeHtml(formatMoney(l.amount))}</td></tr>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${escapeHtml(`${r.kind} ${r.no ? `#${r.no}` : ""}`)}</title>
<style>body{font:14px/20px system-ui,sans-serif;color:black;max-width:360px;margin:24px auto;padding:0 16px}h1{font-size:20px;line-height:28px;margin:0}p{margin:0}.m{color:dimgray;font-size:12px;line-height:16px}
hr{border:0;border-top:1px dashed darkgray;margin:12px 0}table{width:100%;border-collapse:collapse}td{padding:4px 0;vertical-align:top}td small{display:block;color:dimgray;font-size:12px}.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.t td{font-weight:600;font-size:15px;border-top:1px solid black;padding-top:8px}dl{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;margin:0}dt{color:dimgray}dd{margin:0;text-align:right}</style>
<body><h1>${escapeHtml(r.business)}</h1>${r.address ? `<p class="m">${escapeHtml(r.address)}</p>` : ""}${r.phone ? `<p class="m">${escapeHtml(r.phone)}</p>` : ""}<hr>
<dl><dt>${escapeHtml(r.kind)}</dt><dd>${r.no ? `#${r.no}` : "Waiting to sync"}</dd><dt>Date</dt><dd>${escapeHtml(r.date)}${r.time ? `, ${escapeHtml(r.time)}` : ""}</dd>${r.person ? `<dt>${escapeHtml(r.personLabel)}</dt><dd>${escapeHtml(r.person)}</dd>` : ""}${r.via ? `<dt>Paid by</dt><dd>${escapeHtml(r.via)}</dd>` : ""}</dl><hr>
<table>${r.lines.map(row).join("")}<tr class="t"><td>Total</td><td class="n">Rs ${escapeHtml(formatMoney(r.total))}</td></tr></table>${r.memo ? `<hr><p class="m">${escapeHtml(r.memo)}</p>` : ""}<hr><p class="m">${r.pending ? "Waiting to sync. Not confirmed yet." : "Thank you"}</p></body></html>`;
}
/** Prints the receipt; the browser's print dialog can also save it as a PDF. */
const printReceipt = (r: ReturnType<typeof receiptOf>) => openPrint(receiptHtml(r));

/** Opens from any entry row: the entry as a receipt, with Print, Edit and Delete. */
export function EntryReceipt({
  entry,
  onEdit,
  onClose,
}: {
  entry: Entry;
  onEdit: () => void;
  onClose: () => void;
}) {
  const book = useBook(b => b)!,
    { book: writes } = useWorkspace();
  const [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    router = useRouter();
  const asked = useRef<EditBase | undefined>(undefined); // The entry as it was when Delete was pressed.
  const returnable = entry.kind === "sale" && !entry.deleted_at && leftToReturn(book, entry).some(q => q > 0);
  const notSaved = useNotSavedYet().has(entry.id);
  const r = receiptOf(book, entry),
    lines = book.lines.get(entry.id) ?? [],
    changes = useEntryHistory(book.organization.id, entry.id);
  const gone = entry.person_ids.map(id => book.people.get(id)).find(p => p?.archived_at);
  async function remove() {
    if (!writes || busy) return;
    setBusy(true);
    try {
      await writes.remove(entry.id, asked.current);
      toast("Entry deleted", {
        label: "Undo",
        onClick: () => {
          void writes
            .restore(entry.id)
            .then(() => toast("Undone"))
            .catch(e => toast(e.message));
        },
      });
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not delete. Try again.");
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }
  return (
    <Drawer
      title={`${r.kind}${entry.no ? ` #${entry.no}` : ""}`}
      open
      onOpenChange={open => {
        if (!open && !busy) onClose();
      }}
      footer={
        <>
          <Button
            variant="danger"
            disabled={busy || !!entry.deleted_at}
            onClick={() => {
              asked.current = contentOf(entry);
              setConfirm(true);
            }}
          >
            <Trash2 />
            Delete
          </Button>
          {returnable && (
            <Button
              onClick={() => {
                onClose();
                router.navigate(`/entry?kind=sale_return&sale=${entry.id}`);
              }}
            >
              <Undo2 />
              Return items
            </Button>
          )}
          <Button
            onClick={() => {
              if (!printReceipt(r)) toast("Allow pop-ups to print");
            }}
          >
            <Printer />
            Print or PDF
          </Button>
          <Button variant="primary" disabled={!!entry.deleted_at} onClick={onEdit}>
            <Pencil />
            Edit
          </Button>
        </>
      }
    >
      <div className="receipt-stage">
        <article className="receipt" aria-label="Receipt">
          <div className="r-top">
            <div>
              <div className="r-shop">{r.business}</div>
              {(r.address || r.phone) && (
                <div className="r-biz">{[r.address, r.phone].filter(Boolean).join(" · ")}</div>
              )}
            </div>
            <div className="r-no">
              <strong className="number">
                <EntryNumber entry={entry} />
              </strong>
              {r.date}
              {r.time && <> · {r.time}</>}
            </div>
          </div>
          <p className="r-amt number">
            <span className="cur">Rs</span>
            {formatMoney(r.total)}
          </p>
          <p className="r-kind">{r.kind}</p>
          <hr className="r-rule" />
          {(r.lines.length > 1 || r.lines.some(l => l.detail)) && (
            <table className="receipt-lines" aria-label="Lines">
              <tbody>
                {r.lines.map((l, n) => (
                  <tr key={n}>
                    <td>
                      {l.label}
                      {l.detail && <small className="meta">{l.detail}</small>}
                    </td>
                    <td className="numeric">{formatMoney(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td className="numeric">{money(r.total)}</td>
                </tr>
              </tfoot>
            </table>
          )}
          <dl className="kv">
            {r.lines.length === 1 && !r.lines[0]!.detail && (
              <div>
                <dt>For</dt>
                <dd>{r.lines[0]!.label}</dd>
              </div>
            )}
            {r.via && (
              <div>
                <dt>{entry.kind === "transfer" ? "Moved" : "Paid by"}</dt>
                <dd>{r.via}</dd>
              </div>
            )}
            {r.personLabel && (
              <div>
                <dt>{r.personLabel}</dt>
                <dd>{r.person || "—"}</dd>
              </div>
            )}
            <div>
              <dt>Note</dt>
              <dd>{r.memo || "—"}</dd>
            </div>
          </dl>
          <p className={`r-foot${r.pending ? " pending" : ""}`}>
            {r.pending ? (
              <>
                <Clock aria-hidden="true" />
                {notSaved
                  ? "Not saved yet. It counts here and the app keeps trying. Other devices cannot see it."
                  : "Waiting to sync. It gets its number when it reaches the server."}
              </>
            ) : (
              <>
                <CircleCheck aria-hidden="true" />
                Posted and synced
              </>
            )}
          </p>
        </article>
      </div>
      <details className="receipt-journal">
        <summary>Journal</summary>
        <table aria-label="Journal lines">
          <thead>
            <tr>
              <th>Account</th>
              <th className="numeric">Debit (Rs)</th>
              <th className="numeric">Credit (Rs)</th>
            </tr>
          </thead>
          <tbody>
            {lines.map(l => (
              <tr key={l.id}>
                <td>
                  {book.accounts.get(l.account_id)?.name}
                  {l.person_id && <small className="meta">{book.people.get(l.person_id)?.name}</small>}
                </td>
                <td className="numeric">{l.debit ? formatMoney(l.debit) : ""}</td>
                <td className="numeric">{l.credit ? formatMoney(l.credit) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details className="receipt-journal receipt-history">
        <summary>History</summary>
        {changes === null ? (
          <p className="meta">Loading…</p>
        ) : changes.length ? (
          <ol className="history-list">
            {changes.map(h => (
              <li key={h.id}>
                <span>
                  <strong>{actionLabel[h.action]}</strong> by {h.who}{" "}
                  <span className="meta">· {historyTime.format(Date.parse(h.at))}</span>
                </span>
                {historyChanges(h.before, h.after).map(c => (
                  <span key={c} className="meta">
                    {c}
                  </span>
                ))}
              </li>
            ))}
          </ol>
        ) : (
          <p className="meta">
            No changes recorded. Changes are kept from 22 Dec 2026, and show when you are online.
          </p>
        )}
      </details>
      {confirm && (
        <Dialog
          open
          title={`Delete entry ${entry.no ? `#${entry.no}` : "waiting to sync"}?`}
          onOpenChange={v => {
            if (!v) setConfirm(false);
          }}
          footer={
            <>
              <Button onClick={() => setConfirm(false)}>Cancel</Button>
              <Button variant="danger" loading={busy} onClick={() => void remove()}>
                Delete
              </Button>
            </>
          }
        >
          {gone && <p>{gone.name} is archived. If this leaves a balance, they show in People again.</p>}
        </Dialog>
      )}
    </Drawer>
  );
}
