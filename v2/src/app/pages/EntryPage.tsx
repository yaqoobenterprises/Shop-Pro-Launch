import { useEffect, useMemo, useRef, useState } from "react";
import { useBook, useWorkspace } from "../../data/hooks";
import type { EntryKind } from "../../engine/types";
import { pendingCount, profitSummary, itemDefaultCost } from "../../engine/daily-reports";
import { formatMoney } from "../../lib/money";
import { compare } from "../../engine/indexes";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { Empty } from "../../ui/Empty";
import { Segmented } from "../../ui/Segmented";
import { Menu } from "../../ui/Menu";
import { toast } from "../../ui/Toast";
import { Link } from "../navigation";
import { kindLabels } from "../describe";
import { EntryForm } from "../daily/EntryForm";
import { entryError } from "../daily/EntryDrawer";
import { freshDraft, moreKinds, primaryKinds, quickKinds, returnOf, toDraft } from "../daily/draft";
import { EntryList, HeaderActions, PendingNote, money, useQuery } from "../daily/shared";
/** Today shows the latest few; the rest are one click away on Transactions. */
const TODAY_ROWS = 6;
export default function EntryPage() {
  const book = useBook(b => b)!, { book: writes } = useWorkspace(), { params, set } = useQuery();
  const selected = params.get("kind") as EntryKind, kind = quickKinds.includes(selected) ? selected : "sale";
  const person = params.get("person") ?? "", method = params.get("method"), itemId = params.get("item"), mode = params.get("mode"), amount = params.get("amount");
  const returnSale = params.get("sale") ? book.entries.get(params.get("sale")!) : undefined;
  const prefill = (date = book.today) => {
    if (kind === "sale_return" && returnSale?.kind === "sale" && !returnSale.deleted_at) return returnOf(book, returnSale);
    const fresh = { ...freshDraft(book, kind, date), person, ...(method === "credit" ? { method: "credit" as const, account: "" } : {}) }, item = itemId ? book.items.get(itemId) : null;
    if (["sale", "purchase", "sale_return", "purchase_return"].includes(kind) && (mode === "items" || item)) fresh.mode = "items";
    if (item) fresh.rows = [{ key: crypto.randomUUID(), item: item.id, qty: "1", price: formatMoney(kind === "purchase" || kind === "purchase_return" ? itemDefaultCost(book, item.id, date) : item.sale_price) }];
    if (amount) fresh.amount = amount;
    return fresh;
  };
  const [q, setQ] = useState(() => prefill());
  const [busy, setBusy] = useState(false), [errors, setErrors] = useState<Record<string, string>>({}), guard = useRef(false);
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setQ(old => ({ ...prefill(old.date), amount: amount ?? old.amount, memo: old.memo })); setErrors({});
  }, [kind, person, method, itemId, mode, amount, returnSale?.id]);
  const today = useMemo(() => [...book.entries.values()].filter(e => !e.deleted_at && e.date === book.today && e.kind !== "close").sort(compare).reverse(), [book]);
  const totals = profitSummary(book, { from: book.today, to: book.today });
  async function post() {
    if (guard.current || !writes) return;
    guard.current = true; setBusy(true); setErrors({});
    try {
      const draft = toDraft(q);
      await writes.post(draft);
      const entry = writes.getSnapshot()!.entries.get(draft.id)!;
      toast(`${kindLabels[q.kind]} · ${money(entry.amount)}`, { label: "Undo", onClick: () => { void writes.remove(draft.id).then(() => toast("Undone")).catch(e => toast(e.message)); } });
      setQ(freshDraft(writes.getSnapshot()!, q.kind, q.date));
      requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('input[inputmode="decimal"]')?.focus());
    } catch (e) { setErrors(entryError(e, q.kind)); }
    finally { guard.current = false; setBusy(false); }
  }
  return <>
    <HeaderActions><Link className="button secondary md" href="/journal?new=1">Journal entry</Link></HeaderActions>
    <div className="quick-entry-grid"><Card><div className="entry-kind-row"><Segmented label="Entry kind" value={kind} disabled={busy} onValueChange={kind => set({ kind })} options={[...primaryKinds, ...(moreKinds.includes(kind as typeof moreKinds[number]) ? [kind] : [])].map(value => ({ value, label: kindLabels[value] }))} /><Menu trigger={<Button variant="ghost" disabled={busy}>More</Button>} items={moreKinds.map(k => ({ label: kindLabels[k], onSelect: () => set({ kind: k }) }))} /></div>
      <div ref={form}><EntryForm value={q} onChange={setQ} onSubmit={() => void post()} busy={busy} errors={errors} /></div>
      <div className="postbar"><Button variant="primary" loading={busy} onClick={() => void post()}>Post entry</Button><kbd>Enter</kbd></div>
    </Card><Card title="Today" className="today-card" action={<span className="meta">{today.length} {today.length === 1 ? "entry" : "entries"}</span>}>
      <div className="today-totals">{[["Income", totals.income], ["Expenses", totals.expenses], ["Net", totals.net]].map(([label, value]) => <div key={label}><span className="meta">{label}</span><strong className={`number ${label === "Net" && Number(value) < 0 ? "tone-neg" : ""}`}>{money(Number(value))}</strong></div>)}</div>
      <PendingNote count={pendingCount(book, { from: book.today, to: book.today })} />
      {today.length ? <EntryList book={book} entries={today.slice(0, TODAY_ROWS)} compact onEdit={view => set({ view })} /> : <Empty title="No entries today" />}
      {today.length > TODAY_ROWS && <Link className="today-more" href={`/transactions?from=${book.today}&to=${book.today}`}>All {today.length} entries today</Link>}
    </Card></div>
  </>;
}
