import { useRef, useState, type ReactNode } from 'react';
import { Button } from '../ui/button';
import { minorFromRupees, rupeesFromMinor } from '../../lib/financeMoney';
import { financeDraftService, type FinanceDraft } from '../../services/financeDraftService';
import type { FinanceAccount, FinanceItem, FinanceJob, FinanceParty, FinancePayload } from '../../types/finance';
import { SelectField, TextField } from './FinanceFields';
import { FINANCE_DRAFT_LABELS } from './FinanceDraftSummary';

type Value = string | number | boolean | null | Value[] | { [key: string]: Value };
type Path = (string | number)[];
function amounts(value: unknown, editing: boolean, key = ''): Value {
  if (Array.isArray(value)) return value.map(child => amounts(child, editing));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([field, child]) => [field, amounts(child, editing, field)]));
  if (key.endsWith('Minor') && typeof value === 'string') {
    if (editing) return rupeesFromMinor(value);
    const negative = value.trim().startsWith('-');
    const minor = minorFromRupees(negative ? value.trim().slice(1) : value);
    return negative && minor !== '0' ? `-${minor}` : minor;
  }
  return value as Value;
}
function put(value: Value, path: Path, next: Value): Value {
  if (!path.length) return next;
  const [key, ...rest] = path;
  if (Array.isArray(value)) return value.map((child, index) => index === key ? put(child, rest, next) : child);
  const object = value as Record<string, Value>;
  return { ...object, [key]: put(object[key], rest, next) };
}
interface Props { org: string; draft: FinanceDraft; accounts: FinanceAccount[]; items: FinanceItem[]; parties: FinanceParty[]; jobs: FinanceJob[]; onSaved: () => void; onClose: () => void }
export function FinanceDraftEditor({ org, draft, accounts, items, parties, jobs, onSaved, onClose }: Props) {
  const [value, setValue] = useState(() => amounts({ ...draft.payload,
    ...(draft.kind.startsWith('STOCK') && Array.isArray(draft.payload.lines) ? { lines: draft.payload.lines.map(line => ({ valueMinor: '0', ...line })) } : {}),
    ...(['SALE', 'PURCHASE', 'AGENCY'].includes(draft.kind) && !draft.payload.dueDate ? { dueDate: '' } : {}) }, true));
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), saving = useRef(false);
  const change = (path: Path, next: Value) => setValue(current => put(current, path, next));
  function newRow(key: string): Value | null {
    if (key === 'payments') return { accountId: accounts.find(a => a.payment && a.active)?.id || '', amountMinor: '0.00' };
    if (key === 'counts') return { accountId: accounts.find(a => a.payment && a.active)?.id || '', countedMinor: '0.00' };
    if (key === 'lines' && draft.command === 'trade') return { itemId: items.find(i => i.active)?.id || '', quantity: '1', rateMinor: '0.00', discountMinor: '0.00', pack: false };
    if (key === 'lines' && draft.kind.startsWith('STOCK')) return { itemId: items.find(i => i.kind === 'PAPER')?.id || '', quantity: '1', direction: 'OUT', ...(draft.kind === 'STOCK_ADJUST' ? { valueMinor: '0.00' } : {}) };
    return null;
  }
  function fields(entry: Value, path: Path = []): ReactNode {
    const key = String(path.at(-1) || ''), label = FINANCE_DRAFT_LABELS[key] || key;
    if (key === 'jobVersion') return null;
    if (Array.isArray(entry)) return <section key={key} className="space-y-3"><h3 className="font-semibold">{label}</h3>{entry.map((row, index) => <fieldset key={index} className="space-y-3 rounded-lg border border-input p-3"><legend className="px-1 text-sm">{label} {index + 1}</legend>{fields(row, [...path, index])}<Button type="button" size="sm" variant="ghost" onClick={() => change(path, entry.filter((_, i) => i !== index))}>Remove {label.toLowerCase()} {index + 1}</Button></fieldset>)}{newRow(key) && <Button type="button" variant="outline" size="sm" onClick={() => change(path, [...entry, newRow(key)!])}>Add another {key === 'lines' ? 'line' : key === 'payments' ? 'payment' : 'count'}</Button>}</section>;
    if (entry && typeof entry === 'object') return <div className="grid gap-4 sm:grid-cols-2">{Object.entries(entry).map(([field, child]) => <div key={field} className={Array.isArray(child) ? 'sm:col-span-2' : ''}>{fields(child, [...path, field])}</div>)}</div>;
    if (typeof entry === 'boolean') return <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={entry} onChange={e => change(path, e.target.checked)} />{key === 'pack' ? 'Quantity and rate are per pack' : label}</label>;
    if (key === 'jobId') {
      const job = jobs.find(j => j.id === entry);
      return <div className="space-y-2"><SelectField label="Job" value={String(entry || '')} onChange={id => {
        const selected = jobs.find(j => j.id === id);
        setValue(current => ({ ...current as Record<string, Value>, jobId: id || null, jobVersion: selected?.version || null,
          ...(selected?.partyId ? { partyId: selected.partyId } : {}) }));
      }}><option value="">Immediate sale / general advance</option>{jobs.filter(j => ['OPEN', 'READY'].includes(j.status) || j.id === entry).map(j => <option key={j.id} value={j.id}>{j.title} · {j.status}</option>)}</SelectField>{job && <Button type="button" variant="outline" size="sm" onClick={() => change(['jobVersion'], job.version)}>Use current job version after review</Button>}</div>;
    }
    let options: { id: string; name: string }[] | null = null;
    if (['accountId', 'fromAccountId', 'toAccountId'].includes(key)) options = accounts.filter(a => path[0] === 'journal' || a.payment);
    if (['partyId', 'providerId'].includes(key)) options = parties;
    if (key === 'itemId') options = items;
    if (options) return <SelectField label={label} value={String(entry || '')} onChange={id => change(path, id || null)}><option value="">Choose / leave unspecified</option>{entry && !options.some(o => o.id === entry) && <option value={String(entry)}>Saved selection (load more records to change)</option>}{options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}</SelectField>;
    if (key.endsWith('Id')) return <p className="text-sm text-muted-foreground">{label}: original reference retained</p>;
    if (key === 'direction') return <SelectField label={label} value={String(entry)} onChange={direction => change(path, direction)}><option value="IN">Increase</option><option value="OUT">Decrease</option></SelectField>;
    if (typeof entry === 'number') return <p className="text-sm">{label}: {entry}</p>;
    return <TextField label={`${label}${key.endsWith('Minor') ? ' (PKR)' : ''}`} type={/Date$/.test(key) ? 'date' : 'text'} value={String(entry ?? '')} onChange={text => change(path, text)} />;
  }
  async function save() {
    if (saving.current || draft.state !== 'DRAFT') return;
    saving.current = true; setBusy(true); setError('');
    try {
      const payload = amounts(value, false) as FinancePayload;
      if (payload.dueDate === '') delete payload.dueDate;
      await financeDraftService.save(org, draft.command, draft.kind, payload, draft.id, draft.revision);
      onSaved();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save changes.'); }
    finally { saving.current = false; setBusy(false); }
  }
  return <form className="space-y-4 rounded-xl border border-input p-4" onSubmit={e => { e.preventDefault(); void save(); }}><h2 className="text-lg font-semibold">Edit saved {draft.kind.toLowerCase().replaceAll('_', ' ')}</h2><p className="text-sm text-muted-foreground">Saving changes keeps this entry on your device. Review it again before posting. Match payments and bill allocations to the revised amounts.</p><fieldset disabled={busy || draft.state !== 'DRAFT'} className="space-y-4">{fields(value)}<div className="flex gap-3"><Button type="submit">Save changes to draft</Button><Button type="button" variant="outline" onClick={onClose}>Close editor</Button></div></fieldset>{error && <p role="alert" className="text-destructive">{error}</p>}</form>;
}
