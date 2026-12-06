import { useState } from 'react';
import { FinanceQuickParty } from './FinanceQuickParty';
import { Button } from '../ui/button';
import { useFinanceCommand } from '../../hooks/useFinanceCommand';
import { formatPKR, lineTotalMinor, minorFromRupees, packToBase, ratePerBaseMinor, rupeesFromMinor, shopToday } from '../../lib/financeMoney';
import { AccountField, CommandFeedback, PartyField, SelectField, TextField } from './FinanceFields';
import type { FinanceAccount, FinanceItem, FinanceJob, FinanceParty } from '../../types/finance';

interface Line { id: string; item: FinanceItem; itemId: string; quantity: string; rate: string; discount: string; pack: boolean }
export function FinanceTradeForm({ org, kind, items, parties, accounts, jobs, onPosted, onPartyCreated }: { org: string; kind: 'SALE' | 'PURCHASE' | 'AGENCY'; items: FinanceItem[]; parties: FinanceParty[]; accounts: FinanceAccount[]; jobs: FinanceJob[]; onPosted: () => void; onPartyCreated?: () => void }) {
  const state = useFinanceCommand(org, onPosted), purchase = kind === 'PURCHASE';
  const [lines, setLines] = useState<Line[]>([]), [search, setSearch] = useState(''), [party, setParty] = useState('');
  const [date, setDate] = useState(shopToday()), [due, setDue] = useState(''), [jobId, setJobId] = useState('');
  const [payments, setPayments] = useState([{ id: crypto.randomUUID(), accountId: accounts.find(a => a.payment)?.id || '', amount: '0' }]);
  const [paymentMode, setPaymentMode] = useState('FULL'), [advance, setAdvance] = useState('0');
  const [provider, setProvider] = useState(''), [providerAmount, setProviderAmount] = useState('0'), [fee, setFee] = useState('0'), [description, setDescription] = useState('');
  const [extraParties, setExtraParties] = useState<FinanceParty[]>([]);
  const availableParties = [...new Map([...parties, ...extraParties].map(p => [p.id, p])).values()];
  const job = jobs.find(j => j.id === jobId);
  function preparedLines() { return lines.map(line => { if (line.pack) packToBase(line.quantity, (items.find(i => i.id === line.itemId) || line.item).packQuantity); return { itemId: line.itemId, quantity: line.quantity, pack: line.pack, rateMinor: minorFromRupees(line.rate), discountMinor: minorFromRupees(line.discount) }; }); }
  let total = '0', balance = '0', calculationError = '';
  try {
    total = kind === 'AGENCY' ? (BigInt(minorFromRupees(providerAmount)) + BigInt(minorFromRupees(fee))).toString()
      : preparedLines().reduce((sum, line) => sum + BigInt(lineTotalMinor(line.quantity, line.rateMinor, line.discountMinor)), 0n).toString();
    const paid = paymentMode === 'FULL' ? BigInt(total) - BigInt(minorFromRupees(advance)) : paymentMode === 'CREDIT' ? 0n : payments.reduce((sum, p) => sum + BigInt(minorFromRupees(p.amount)), 0n);
    balance = (BigInt(total) - paid - BigInt(minorFromRupees(advance))).toString();
  } catch (error) { calculationError = error instanceof Error ? error.message : 'Check amounts.'; }
  function updateLine(id: string, patch: Partial<Line>) { setLines(current => current.map(line => line.id === id ? { ...line, ...patch } : line)); }
  async function save(saveOnly: boolean) {
    try {
      if (calculationError) throw new Error(calculationError);
      if (BigInt(balance) < 0n) throw new Error('Payments and advance exceed the bill.');
      if (BigInt(balance) > 0n && !party) throw new Error('Choose a customer or supplier for unpaid amounts.');
      if (kind !== 'AGENCY' && !lines.length) throw new Error('Add an item or service.');
      const paid = paymentMode === 'CREDIT' ? [] : paymentMode === 'FULL'
        ? BigInt(total) > BigInt(minorFromRupees(advance)) ? [{ accountId: payments[0].accountId, amountMinor: (BigInt(total) - BigInt(minorFromRupees(advance))).toString() }] : []
        : payments.filter(p => BigInt(minorFromRupees(p.amount)) > 0n).map(p => ({ accountId: p.accountId, amountMinor: minorFromRupees(p.amount) }));
      await state.run('trade', kind, { businessDate: date, ...(due ? { dueDate: due } : {}), partyId: party || null,
        ...(job ? { jobId: job.id, jobVersion: job.version } : {}), payments: paid, applyAdvanceMinor: minorFromRupees(advance),
        ...(kind === 'AGENCY' ? { providerId: provider, providerMinor: minorFromRupees(providerAmount), feeMinor: minorFromRupees(fee), description }
          : { lines: preparedLines() }) }, saveOnly);
    } catch (error) { state.setError(error instanceof Error ? error.message : 'Review the bill.'); }
  }
  if (state.receipt) return <section className="space-y-4"><h2 className="text-xl font-semibold">{state.receipt.number} posted</h2><p>{formatPKR(state.receipt.totalMinor)} · {state.receipt.businessDate}</p><p>Your receipt is confirmed. This entry is included in the books.</p><Button onClick={() => { setLines([]); setParty(''); setJobId(''); setAdvance('0'); setPaymentMode('FULL'); setProviderAmount('0'); setFee('0'); setDescription(''); state.reset(); }}>Start a new entry</Button></section>;
  return <form className="space-y-5" onSubmit={event => { event.preventDefault(); void save(false); }}>
    <h2 className="text-xl font-semibold">{purchase ? 'Purchase details' : kind === 'AGENCY' ? 'Booking details' : 'Sale details'}</h2>
    <fieldset disabled={state.locked} className="space-y-5">
      <div className="finance-trade-layout"><div className="finance-trade-detail">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><TextField label="Business date" type="date" value={date} onChange={setDate} required /><PartyField parties={availableParties} value={party} onChange={setParty} supplier={purchase} optional={!purchase} /><TextField label="Agreed due date (optional)" type="date" value={due} onChange={setDue} hint="Blank uses the party's saved terms, if any." /></div>
      <FinanceQuickParty org={org} supplier={purchase} disabled={state.locked} onCreated={created => { setExtraParties(current => [...current, created]); setParty(created.id); onPartyCreated?.(); }} />
      {kind === 'SALE' && <SelectField label="Complete a job (optional)" value={jobId} onChange={value => { setJobId(value); const selected = jobs.find(j => j.id === value); if (selected?.partyId) setParty(selected.partyId); }}><option value="">Immediate sale</option>{jobs.filter(j => ['OPEN', 'READY'].includes(j.status)).map(j => <option key={j.id} value={j.id}>{j.title}</option>)}</SelectField>}
      {kind === 'AGENCY' ? <div className="grid gap-4 sm:grid-cols-2"><PartyField parties={availableParties} value={provider} onChange={setProvider} supplier /><TextField label="Booking reference / description" value={description} onChange={setDescription} required /><TextField label="Provider share (PKR)" value={providerAmount} onChange={setProviderAmount} /><TextField label="Your fee / commission (PKR)" value={fee} onChange={setFee} /></div> : <>
        <TextField label="Find an item or service" value={search} onChange={setSearch} />
        <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto" aria-label="Catalog suggestions">{items.filter(i => i.active && (purchase || i.kind !== 'TONER') && i.name.toLowerCase().includes(search.toLowerCase())).map(item => <Button key={item.id} type="button" variant="outline" size="sm" onClick={() => setLines(current => [...current, { id: crypto.randomUUID(), item, itemId: item.id, quantity: '1', rate: purchase ? '0' : rupeesFromMinor(item.priceMinor), discount: '0', pack: false }])}>{item.name}</Button>)}</div>
        {!items.length && <p className="text-sm text-muted-foreground">Add your services and stock items in Catalog first.</p>}
        <div className="space-y-3">{lines.map((line, index) => { const item = items.find(i => i.id === line.itemId) || line.item; return <section key={line.id} className="rounded-xl border border-input p-4" aria-label={`Bill line ${index + 1}`}><div className="mb-3 flex items-center justify-between gap-3"><strong>{item.name}</strong><Button type="button" variant="ghost" size="sm" aria-label={`Remove line ${index + 1}`} onClick={() => setLines(current => current.filter(l => l.id !== line.id))}>Remove</Button></div><div className="grid gap-3 sm:grid-cols-4"><TextField label={`Quantity (${line.pack ? 'packs' : item.unit})`} value={line.quantity} onChange={quantity => updateLine(line.id, { quantity })} /><TextField label={`Rate per ${line.pack ? 'pack' : item.unit} (PKR)`} value={line.rate} onChange={rate => updateLine(line.id, { rate })} /><TextField label="Line discount (PKR)" value={line.discount} onChange={discount => updateLine(line.id, { discount })} /><SelectField label="Quantity unit" value={line.pack ? 'PACK' : 'BASE'} onChange={unit => { const pack = unit === 'PACK'; let rate = line.rate; try { const factor = item.packQuantity; rate = rupeesFromMinor(pack ? lineTotalMinor(factor, minorFromRupees(line.rate)) : ratePerBaseMinor(minorFromRupees(line.rate), factor)); } catch { /* Keep incomplete input for review. */ } updateLine(line.id, { pack, rate }); }}><option value="BASE">{item.unit}</option><option value="PACK">Pack ({item.packQuantity} {item.unit})</option></SelectField></div></section>; })}</div>
      </>}
      </div><aside className="finance-trade-summary" aria-label="Bill summary"><div className="rounded-xl border border-input bg-muted/30 p-4"><p className="text-2xl font-semibold num">{formatPKR(total)}</p><p className="text-sm text-muted-foreground">{kind === 'AGENCY' ? 'Provider share is a payable; only your fee is income.' : 'Bill total'}</p></div>
      <div className="finance-payment-grid grid gap-4 sm:grid-cols-2"><SelectField label={purchase ? 'Payment to supplier' : 'Customer payment'} value={paymentMode} onChange={setPaymentMode}><option value="FULL">Pay in full</option><option value="PARTIAL">Partial / split payment</option><option value="CREDIT">Pay later</option></SelectField><TextField label="Apply existing advance (PKR)" value={advance} onChange={setAdvance} /></div>
      {paymentMode !== 'CREDIT' && payments.slice(0, paymentMode === 'FULL' ? 1 : payments.length).map((p, index) => <div className="grid gap-3 sm:grid-cols-2" key={p.id}><AccountField accounts={accounts} value={p.accountId} onChange={accountId => setPayments(current => current.map(row => row.id === p.id ? { ...row, accountId } : row))} />{paymentMode === 'PARTIAL' && <TextField label={`Payment ${index + 1} (PKR)`} value={p.amount} onChange={amount => setPayments(current => current.map(row => row.id === p.id ? { ...row, amount } : row))} />}</div>)}
      {paymentMode === 'PARTIAL' && <Button variant="outline" type="button" onClick={() => setPayments(current => [...current, { id: crypto.randomUUID(), accountId: accounts.find(a => a.payment)?.id || '', amount: '0' }])}>Add split payment</Button>}
      <p className="text-sm">Remaining on credit: <strong>{formatPKR(balance)}</strong></p>{calculationError && <p role="alert" className="text-destructive">{calculationError}</p>}
      <div className="finance-post-actions flex flex-wrap gap-3"><Button type="submit">{state.busy ? 'Saving…' : purchase ? 'Post purchase' : 'Post sale'}</Button><Button type="button" variant="outline" onClick={() => void save(true)}>Save draft on this device</Button></div></aside></div>
    </fieldset><CommandFeedback state={state} />
  </form>;
}
