import { useRef, useState } from 'react';
import { Button } from '../ui/button';
import { financeService } from '../../services/financeService';
import { formatPKR, formatQuantity, minorFromRupees, rupeesFromMinor } from '../../lib/financeMoney';
import { PartyField, SelectField, TextField } from './FinanceFields';
import type { FinanceItem, FinanceJob, FinanceParty } from '../../types/finance';

export function FinanceCatalog({ org, items, onChanged }: { org: string; items: FinanceItem[]; onChanged: () => void }) {
  const [editing, setEditing] = useState<FinanceItem | null>(null), [name, setName] = useState(''), [kind, setKind] = useState('SERVICE');
  const [unit, setUnit] = useState('piece'), [pack, setPack] = useState('1'), [price, setPrice] = useState('0'), [low, setLow] = useState('0');
  const [level, setLevel] = useState('OK'), [replaced, setReplaced] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function save() {
    setError(''); setBusy(true);
    try { await financeService.saveRecord(org, 'ITEM', { name, kind, unit, packQuantity: pack, priceMinor: minorFromRupees(price), lowStock: low, tonerLevel: kind === 'TONER' ? level : null, lastReplaced: replaced || null, active: editing?.active ?? true }, editing?.id, editing?.version); setEditing(null); setName(''); onChanged(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save item.'); } finally { setBusy(false); }
  }
  async function archive(item: FinanceItem) {
    if (busy) return;
    setBusy(true); setError('');
    try { await financeService.saveRecord(org, 'ITEM', { name: item.name, priceMinor: item.priceMinor, lowStock: item.lowStock, tonerLevel: item.tonerLevel || null, lastReplaced: item.lastReplaced || null, active: !item.active }, item.id, item.version); onChanged(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not update item.'); } finally { setBusy(false); }
  }
  return <section className="space-y-5"><h2 className="text-xl font-semibold">Inventory & services</h2><p className="text-sm text-muted-foreground">Services use a suggested rate. Paper and goods carry stock. Toner uses a simple manual level.</p>
    <form onSubmit={e => { e.preventDefault(); void save(); }} className="rounded-xl border border-input p-4"><fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <TextField label="Item / service name" value={name} onChange={setName} required />{editing ? <p className="self-center text-sm">Kind: {editing.kind} · {editing.active ? 'Active' : 'Archived'}</p> : <SelectField label="Kind" value={kind} onChange={setKind}><option value="SERVICE">Service</option><option value="GOODS">Stationery / stamp paper / goods</option><option value="PAPER">Printing paper</option><option value="TONER">Toner supply</option></SelectField>}<TextField label="Suggested rate (PKR)" value={price} onChange={setPrice} />
      {!editing && <><TextField label="Base unit" value={unit} onChange={setUnit} required /><TextField label="Base units per pack" value={pack} onChange={setPack} hint="Example: one A4 ream = 500 sheets." /></>}
      {['GOODS', 'PAPER'].includes(kind) && <TextField label="Low-stock quantity" value={low} onChange={setLow} />}{kind === 'TONER' && <><SelectField label="Approximate toner level" value={level} onChange={setLevel}><option value="OK">Enough</option><option value="LOW">Low</option><option value="REPLACE">Replace soon</option></SelectField><TextField label="Last replaced" type="date" value={replaced} onChange={setReplaced} /></>}
      <div className="flex items-end gap-2"><Button type="submit">{editing ? 'Save changes' : 'Add to catalog'}</Button>{editing && <Button type="button" variant="outline" onClick={() => { setEditing(null); setName(''); }}>Cancel edit</Button>}</div>
    </fieldset></form>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2">{items.map(item => <article key={item.id} className="rounded-xl border border-input p-4"><div className="flex justify-between gap-2"><h3 className="font-semibold">{item.name}</h3><Button variant="ghost" size="sm" onClick={() => { setEditing(item); setName(item.name); setKind(item.kind); setUnit(item.unit); setPack(item.packQuantity); setPrice(rupeesFromMinor(item.priceMinor)); setLow(item.lowStock); setLevel(item.tonerLevel || 'OK'); setReplaced(item.lastReplaced || ''); }}>Edit</Button><Button variant="ghost" size="sm" disabled={busy} onClick={() => void archive(item)}>{item.active ? 'Archive' : 'Restore'}</Button></div><p className="text-sm text-muted-foreground">{item.kind} · {formatPKR(item.priceMinor)}</p>{['GOODS', 'PAPER'].includes(item.kind) && <p className="mt-2 text-sm">{formatQuantity(item.quantity)} {item.unit} · {item.valueMinor ? formatPKR(item.valueMinor) : 'Cost restricted'} carrying value</p>}{item.kind === 'TONER' && <p className="mt-2 text-sm">Level: {item.tonerLevel || 'Not checked'} · Last replaced: {item.lastReplaced || 'Not recorded'}</p>}</article>)}</div>
  </section>;
}

export function FinanceParties({ org, parties, suppliers, manager, onChanged }: { org: string; parties: FinanceParty[]; suppliers: boolean; manager: boolean; onChanged: () => void }) {
  const [name, setName] = useState(''), [phone, setPhone] = useState(''), [terms, setTerms] = useState('');
  const [editing, setEditing] = useState<FinanceParty | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), inFlight = useRef(false);
  function reset() { setEditing(null); setName(''); setPhone(''); setTerms(''); }
  async function save(party?: FinanceParty) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError('');
    const target = party || editing;
    try {
      const termValue = party ? party.termsDays : terms === '' ? null : Number(terms);
      if (termValue !== null && (!Number.isInteger(termValue) || termValue < 0 || termValue > 365)) throw new Error('Credit days must be a whole number from 0 to 365.');
      await financeService.saveRecord(org, 'PARTY', { name: party?.name || name, phone: party?.phone ?? phone, customer: !suppliers, supplier: suppliers, termsDays: termValue, active: party ? !party.active : editing?.active ?? true }, target?.id, target?.version);
      reset(); onChanged();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save party.'); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <section className="space-y-5"><h2 className="text-xl font-semibold">{suppliers ? 'Suppliers & ticket providers' : 'Customers'}</h2><form onSubmit={e => { e.preventDefault(); void save(); }}><fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2"><TextField label="Name" value={name} onChange={setName} required /><TextField label="Phone (optional)" value={phone} onChange={setPhone} /><TextField label="Agreed credit days (optional)" value={terms} onChange={setTerms} hint="Leave blank when no due date is agreed. Changes apply to future bills; posted due dates remain in history." /><div className="flex items-end gap-3"><Button type="submit">{editing ? 'Save changes' : `Add ${suppliers ? 'supplier' : 'customer'}`}</Button>{editing && <Button type="button" variant="outline" onClick={reset}>Cancel edit</Button>}</div></fieldset></form>{error && <p role="alert" className="text-destructive">{error}</p>}<ul className="divide-y divide-border">{parties.filter(p => suppliers ? p.supplier : p.customer).map(p => <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span><strong>{p.name}</strong><span className="block text-sm text-muted-foreground">{p.phone} · {p.termsDays === null ? 'No agreed credit period' : `${p.termsDays} credit days`}{!p.active && ' · Archived'}</span></span>{manager && <div className="flex gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => { setEditing(p); setName(p.name); setPhone(p.phone); setTerms(p.termsDays?.toString() || ''); setError(''); }}>Edit</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(p)}>{p.active ? 'Archive' : 'Restore'}</Button></div>}</li>)}</ul><p className="text-sm text-muted-foreground">Resolve outstanding balances and open jobs before archiving a party. Financial history is always preserved.</p></section>;
}

export function FinanceJobs({ org, parties, jobs, onChanged }: { org: string; parties: FinanceParty[]; jobs: FinanceJob[]; onChanged: () => void }) {
  const [title, setTitle] = useState(''), [party, setParty] = useState(''), [due, setDue] = useState(''), [notes, setNotes] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function save(job?: FinanceJob, status?: string) {
    setBusy(true); setError('');
    try { await financeService.saveRecord(org, 'JOB', job ? { title: job.title, partyId: job.partyId, dueDate: job.dueDate, notes: job.notes, status } : { title, partyId: party || null, dueDate: due || null, notes }, job?.id, job?.version); if (!job) { setTitle(''); setNotes(''); } onChanged(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save job.'); } finally { setBusy(false); }
  }
  return <section className="space-y-5"><h2 className="text-xl font-semibold">Work to complete</h2><p className="text-sm text-muted-foreground">Collect job deposits in Payments. Deliver a job by selecting it on a sale.</p><form onSubmit={e => { e.preventDefault(); void save(); }}><fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2"><TextField label="Job / document work" value={title} onChange={setTitle} required /><PartyField parties={parties} value={party} onChange={setParty} optional /><TextField label="Due date (optional)" type="date" value={due} onChange={setDue} /><TextField label="Notes" value={notes} onChange={setNotes} /><Button type="submit">Create job</Button></fieldset></form>{error && <p role="alert" className="text-destructive">{error}</p>}<div className="grid gap-3 sm:grid-cols-2">{jobs.map(job => <article key={job.id} className="space-y-2 rounded-xl border border-input p-4"><h3 className="font-semibold">{job.title}</h3><p className="text-sm">{job.status} · {job.dueDate || 'No due date'}</p><p className="text-sm text-muted-foreground">{job.notes}</p>{['OPEN', 'READY'].includes(job.status) && <div className="flex gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => void save(job, job.status === 'OPEN' ? 'READY' : 'OPEN')}>{job.status === 'OPEN' ? 'Mark ready' : 'Reopen'}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(job, 'CANCELLED')}>Cancel job</Button></div>}</article>)}</div></section>;
}
