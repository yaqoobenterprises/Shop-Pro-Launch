import { lazy, Suspense, useMemo, useState } from "react";
import { X } from "lucide-react";
import { useBook, useWorkspace } from "../../data/hooks";
import { itemDefaultCost, itemRowTotals, peopleSummary, popularAccounts, previewDraft } from "../../engine/daily-reports";
import { stockOnHand } from "../../engine/reports";
import { parseQty } from "../../lib/qty";
import { formatMoney } from "../../lib/money";
import { AmountInput } from "../../ui/AmountInput";
import { Button } from "../../ui/Button";
import { DateInput } from "../../ui/DateInput";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { Picker } from "../../ui/Picker";
import { Segmented } from "../../ui/Segmented";
import { PersonDrawer, personLabels } from "./PersonDrawer";
const ItemDrawer = lazy(() => import("../books/ItemDrawer").then(m => ({ default: m.ItemDrawer })));
import { buying, canCredit, itemsMode, needsPerson, newRow, personKinds, pricePaisa, quickKinds, toDraft, type FormDraft } from "./draft";
import { money } from "./shared";
export function EntryForm({ value: q, onChange, onSubmit, errors = {}, busy = false, editing = false, id = "entry-form" }: {
  value: FormDraft; onChange: (q: FormDraft) => void; onSubmit: () => void; errors?: Record<string, string>; busy?: boolean; editing?: boolean; id?: string;
}) {
  const book = useBook(b => b)!, { book: writes } = useWorkspace();
  const [newPerson, setNewPerson] = useState(false), [newItem, setNewItem] = useState<string | null>(null);
  const patch = (values: Partial<FormDraft>) => onChange({ ...q, ...values });
  const preview = useMemo(() => { try { return previewDraft(book, toDraft(q), editing); } catch { return null; } }, [book, q, editing]);
  const stock = useMemo(() => stockOnHand(book, q.date), [book, q.date]);
  const people = useMemo(() => peopleSummary(book, q.date), [book, q.date]);
  const person = people.rows.find(p => p.person.id === q.person), kind = personKinds[q.kind];
  const ordinary = quickKinds.includes(q.kind), itemMode = itemsMode(q);
  const selling = q.kind === "sale" || q.kind === "sale_return", returning = q.kind === "sale_return" || q.kind === "purchase_return";
  const category = selling && !itemMode || q.kind === "expense";
  const accounts = popularAccounts(book, q.kind === "expense" ? "expense" : "income");
  const banks = [...book.accounts.values()].filter(a => a.role === "bank" && (!a.archived_at || a.id === q.account));
  const cashBank = [...book.accounts.values()].filter(a => (a.role === "cash" || a.role === "bank") && !a.archived_at);
  const due = q.kind === "receive" ? person?.receivable : q.kind === "pay" ? person?.payable : q.kind === "loan_out" ? person?.loan : 0;
  const advance = q.kind === "sale" ? person?.customerAdvance : q.kind === "purchase" || q.kind === "expense" ? person?.supplierAdvance : 0;
  let totals: ReturnType<typeof itemRowTotals> | null = null;
  try { totals = itemRowTotals(q.rows.map(r => ({ qtyMilli: parseQty(r.qty), price: pricePaisa(r.price) }))); } catch { /* Incomplete rows have no financial total. */ }
  function selectItem(key: string, item: string) {
    const current = writes?.getSnapshot() ?? book, it = current.items.get(item);
    const price = it ? buying(q.kind) ? itemDefaultCost(current, item, q.date) : it.sale_price : 0;
    patch({ rows: q.rows.map(r => r.key === key ? { ...r, item, qty: r.qty || "1", price: formatMoney(price) } : r) });
  }
  const personPicker = needsPerson(q) && kind ? <div className="field">
    <Field label={personLabels[kind]} error={errors.person}><Picker label={`Choose ${kind}`} value={q.person} onValueChange={person => patch({ person })} options={people.rows.filter(r => r.person.kind === kind && (!r.person.archived_at || r.person.id === q.person)).map(r => ({ value: r.person.id, label: r.person.name, meta: r.balance ? `${money(Math.abs(r.balance))} ${r.balance > 0 ? "due" : "owed"}` : r.person.phone ?? "" }))} addLabel="New person" onAdd={() => setNewPerson(true)} /></Field>
    {!!due && <Button size="sm" variant="ghost" className="due-link" onClick={() => patch({ amount: formatMoney(due) })}>Due {money(due)}</Button>}
    {q.method === "credit" && !!advance && <span className="meta">Advance {money(advance)} applied first</span>}
    {["receive", "pay"].includes(q.kind) && !due && person && <span className="meta">No dues · saved as advance</span>}
    {returning && q.method === "credit" && person && <span className="meta">{q.kind === "sale_return" ? `Reduces what ${person.person.name} owes. Any extra is kept as their advance.` : `Reduces what you owe ${person.person.name}. Any extra is owed back to you.`}</span>}
  </div> : null;
  return <>
    <form id={id} className="daily-form" aria-label="Entry details" onSubmit={e => { e.preventDefault(); if (!busy) onSubmit(); }} onKeyDown={e => {
      if (e.key === "Enter" && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement && !e.target.closest('[cmdk-root]') && !document.querySelector('[cmdk-list]')) { e.preventDefault(); if (!busy) onSubmit(); }
    }}>
      {errors.form && <p className="error full" role="alert">{errors.form}</p>}
      {!ordinary && <p className="meta full">Change the date or note here. <a href={`/journal?entry=${q.id}`}>Open journal</a> for the full entry.</p>}
      {ordinary && (itemMode ? <div className="field full">
        <div className="spread"><span className="field-label">Items</span>{selling && <Button size="sm" variant="ghost" onClick={() => patch({ mode: "amount" })}>Amount only</Button>}</div>
        <div className="item-head"><span>Item</span><span>Qty</span><span>{buying(q.kind) ? "Cost per unit" : "Price"}</span><span>Total (Rs)</span><span /></div>
        {q.rows.map((r, index) => <div className="item-row" key={r.key}>
          <Picker label={`Item ${index + 1}`} value={r.item} onValueChange={v => selectItem(r.key, v)} options={[...book.items.values()].filter(i => !i.archived_at || i.id === r.item).map(i => ({ value: i.id, label: i.name, meta: `${stock.find(s => s.item_id === i.id)?.qty ?? "0"} ${i.unit} on hand` }))} addLabel="New item" onAdd={() => setNewItem(r.key)} />
          <Input aria-label={`Quantity ${index + 1}`} inputMode="decimal" value={r.qty} onChange={e => patch({ rows: q.rows.map(row => row.key === r.key ? { ...row, qty: e.target.value } : row) })} />
          <Input aria-label={`${buying(q.kind) ? "Cost" : "Price"} ${index + 1}`} inputMode="decimal" value={r.price} onChange={e => patch({ rows: q.rows.map(row => row.key === r.key ? { ...row, price: e.target.value } : row) })} />
          <strong className="number">{totals?.amounts[index] === undefined ? "—" : formatMoney(totals.amounts[index]!)}</strong>
          <Button iconOnly variant="ghost" aria-label={`Remove item ${index + 1}`} onClick={() => patch({ rows: q.rows.filter(row => row.key !== r.key) })}><X /></Button>
        </div>)}
        {errors.items && <span className="error" role="alert">{errors.items}</span>}
        <div className="spread"><Button variant="ghost" size="sm" onClick={() => patch({ rows: [...q.rows, newRow()] })}>Add item</Button><span>Total <strong className="number">{totals ? money(totals.total) : "—"}</strong></span></div>
      </div> : <div className="field amount-big">
        {selling && <Button className="mode-toggle" size="sm" variant="ghost" onClick={() => patch({ mode: "items", rows: q.rows.length ? q.rows : [newRow()] })}>{q.kind === "sale" ? "Sell items" : "Return items"}</Button>}
        <Field label="Amount" error={errors.amount}><AmountInput autoFocus textValue={q.amount} onTextChange={amount => patch({ amount })} onValueChange={() => {}} /></Field>
      </div>)}
      {ordinary && category && <div className="field"><Field label={selling ? "Income account" : "Expense account"} error={errors.category}><Picker label={selling ? "Choose income account" : "Choose expense account"} value={q.category} onValueChange={category => patch({ category })} options={accounts.map(a => ({ value: a.id, label: a.name, meta: String(a.code) }))} /></Field><div className="account-chips">{accounts.slice(0, 4).map(a => <button type="button" className="filter-chip" key={a.id} aria-pressed={q.category === a.id} onClick={() => patch({ category: a.id })}>{a.name}</button>)}</div></div>}
      {ordinary && q.kind === "transfer" ? <>
        <Field label="From" error={errors.account ?? errors.category}><Picker label="Choose from account" value={q.account} onValueChange={account => patch({ account })} options={cashBank.map(a => ({ value: a.id, label: a.name }))} /></Field>
        <Field label="To" error={errors.to}><Picker label="Choose to account" value={q.to} onValueChange={to => patch({ to })} options={cashBank.map(a => ({ value: a.id, label: a.name }))} /></Field>
      </> : ordinary ? <>
        <div className="field"><span className="field-label">{returning ? q.kind === "sale_return" ? "Refund from" : "Refund into" : ["expense", "purchase", "pay", "owner_out", "loan_out"].includes(q.kind) ? "Paid from" : "Received in"}</span><Segmented label="Payment method" value={q.method} onValueChange={method => patch({ method, account: method === "cash" ? book.roleAccount("cash").id : method === "bank" ? banks[0]?.id ?? "" : "" })} options={[{ value: "cash", label: "Cash" }, { value: "bank", label: "Bank" }, ...(canCredit(q.kind) ? [{ value: "credit" as const, label: returning ? "Their account" : "Credit" }] : [])]} /></div>
        {q.method === "bank" && <Field label="Bank account" error={errors.account}><Picker label="Choose bank account" value={q.account} onValueChange={account => patch({ account })} options={banks.map(a => ({ value: a.id, label: a.name }))} /></Field>}
        {personPicker}
      </> : null}
      <Field label="Date" error={errors.date}><DateInput value={q.date} label="Date" onValueChange={date => patch({ date })} /></Field>
      <Field label="Note" error={errors.memo}><Input maxLength={200} placeholder="Optional, like a bill number" value={q.memo} onChange={e => patch({ memo: e.target.value })} /></Field>
      <details className="journal-preview full"><summary><span>Journal</span><span className="meta number">{preview ? `Dr ${money(preview.debit)} = Cr ${money(preview.credit)}` : "Enter an amount to see the debit and credit"}</span></summary>
        {preview ? <table aria-label="Journal preview"><thead><tr><th>Account</th><th className="numeric">Debit (Rs)</th><th className="numeric">Credit (Rs)</th></tr></thead><tbody>{preview.lines.map((l, index) => <tr key={index}><td>{book.accounts.get(l.account_id)?.name}{l.person_id && <span className="meta"> · {book.people.get(l.person_id)?.name}</span>}</td><td className="numeric">{l.debit ? formatMoney(l.debit) : ""}</td><td className="numeric">{l.credit ? formatMoney(l.credit) : ""}</td></tr>)}</tbody></table> : <p className="meta">Complete the entry to see its journal.</p>}
      </details>
    </form>
    {newPerson && <PersonDrawer kind={kind} onClose={() => setNewPerson(false)} onSaved={person => patch({ person })} />}
    {newItem && <Suspense fallback={null}><ItemDrawer onClose={() => setNewItem(null)} onSaved={id => selectItem(newItem, id)} /></Suspense>}
  </>;
}
