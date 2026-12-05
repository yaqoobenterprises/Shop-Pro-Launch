import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { financeService } from '../../services/financeService';
import { useFinanceCommand } from '../../hooks/useFinanceCommand';
import { formatPKR, minorFromRupees, shopToday } from '../../lib/financeMoney';
import { AccountField, CommandFeedback, PartyField, SelectField, TextField } from './FinanceFields';
import type { FinanceAccount, FinanceDocument, FinanceJob, FinanceParty } from '../../types/finance';

export function FinancePaymentForm({ org, parties, accounts, jobs, manager, onPosted }: { org: string; parties: FinanceParty[]; accounts: FinanceAccount[]; jobs: FinanceJob[]; manager: boolean; onPosted: () => void }) {
  const state = useFinanceCommand(org, onPosted);
  const [kind, setKind] = useState('RECEIPT'), [party, setParty] = useState(''), [date, setDate] = useState(shopToday());
  const [amount, setAmount] = useState(''), [account, setAccount] = useState(accounts.find(a => a.payment)?.id || ''), [job, setJob] = useState(''), [reason, setReason] = useState('');
  const [invoices, setInvoices] = useState<FinanceDocument[]>([]), [allocations, setAllocations] = useState<Record<string, string>>({}), [more, setMore] = useState(false), [loadError, setLoadError] = useState('');
  const supplier = ['PAYMENT', 'SUPPLIER_REFUND'].includes(kind), refund = kind.includes('REFUND');
  useEffect(() => {
    let active = true; setInvoices([]); setAllocations({}); setLoadError(''); setMore(false);
    if (party && !refund) void financeService.page<FinanceDocument>(org, 'OPEN_INVOICES', { partyId: party, supplier, limit: 100 }).then(page => { if (active) { setInvoices(page.rows); setMore(page.hasMore); } }).catch(error => { if (active) setLoadError(error.message); });
    return () => { active = false; };
  }, [org, party, supplier, refund]);
  async function loadMore() { try { const page = await financeService.page<FinanceDocument>(org, 'OPEN_INVOICES', { partyId: party, supplier, limit: 100, afterId: invoices.at(-1)?.id }); setInvoices(current => [...current, ...page.rows]); setMore(page.hasMore); } catch (error) { setLoadError(error instanceof Error ? error.message : 'Could not load invoices.'); } }
  let allocated = '0'; try { allocated = Object.values(allocations).reduce((sum, value) => sum + BigInt(minorFromRupees(value || '0')), 0n).toString(); } catch { /* Submission displays the exact validation error. */ }
  async function save(saveOnly: boolean) {
    try {
      await state.run('payment', kind, { businessDate: date, partyId: party, amountMinor: minorFromRupees(amount), reason,
        ...(job ? { jobId: job } : {}), payments: [{ accountId: account, amountMinor: minorFromRupees(amount) }],
        allocations: refund ? [] : invoices.filter(i => allocations[i.id] && minorFromRupees(allocations[i.id]) !== '0').map(i => ({ invoiceId: i.id, amountMinor: minorFromRupees(allocations[i.id]) })) }, saveOnly);
    } catch (error) { state.setError(error instanceof Error ? error.message : 'Check the payment.'); }
  }
  return <form className="space-y-5" onSubmit={e => { e.preventDefault(); void save(false); }}><h2 className="text-xl font-semibold">Payments & collections</h2><fieldset disabled={state.locked} className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><SelectField label="What happened?" value={kind} onChange={value => { setKind(value); setParty(''); setJob(''); }}><option value="RECEIPT">Receive from customer</option>{manager && <><option value="PAYMENT">Pay supplier / ticket provider</option><option value="CUSTOMER_REFUND">Refund customer advance</option><option value="SUPPLIER_REFUND">Receive supplier refund / advance</option></>}</SelectField><TextField label="Business date" type="date" value={date} onChange={setDate} required /><PartyField parties={parties} value={party} onChange={setParty} supplier={supplier} /><AccountField accounts={accounts} value={account} onChange={setAccount} /><TextField label="Amount (PKR)" value={amount} onChange={setAmount} required /><TextField label={refund ? 'Refund reason' : 'Note / payment reference'} value={reason} onChange={setReason} required={refund} /></div>
      {['RECEIPT', 'CUSTOMER_REFUND'].includes(kind) && <SelectField label="Job deposit / refund (optional)" value={job} onChange={setJob}><option value="">General collection / advance</option>{jobs.filter(j => j.partyId === party && ['OPEN', 'READY'].includes(j.status)).map(j => <option key={j.id} value={j.id}>{j.title}</option>)}</SelectField>}
      {!refund && !job && <section className="space-y-3"><h3 className="font-medium">Apply to unpaid bills</h3>{loadError && <p role="alert" className="text-destructive">{loadError}</p>}{invoices.map(invoice => <div key={invoice.id} className="grid items-center gap-3 rounded-lg border border-input p-3 sm:grid-cols-2"><p className="text-sm"><strong>{invoice.number}</strong><br />{invoice.businessDate} · Unpaid {formatPKR(invoice.outstandingMinor)}</p><TextField label={`Allocate to ${invoice.number} (PKR)`} value={allocations[invoice.id] || ''} onChange={value => setAllocations(current => ({ ...current, [invoice.id]: value }))} /></div>)}{more && <Button type="button" variant="outline" onClick={() => void loadMore()}>Load more unpaid bills</Button>}<p className="text-sm text-muted-foreground">Allocated: {formatPKR(allocated)}. The unused amount becomes an advance.</p></section>}
      <div className="flex flex-wrap gap-3"><Button type="submit">Post payment</Button><Button type="button" variant="outline" onClick={() => void save(true)}>Save draft</Button></div></fieldset><CommandFeedback state={state} /></form>;
}
