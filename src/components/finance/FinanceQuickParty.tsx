import { useRef, useState } from 'react';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../ui/dialog';
import { TextField } from './FinanceFields';
import { financeService } from '../../services/financeService';
import type { FinanceParty } from '../../types/finance';

export function FinanceQuickParty({ org, supplier, disabled, onCreated }: { org: string; supplier: boolean; disabled: boolean; onCreated: (party: FinanceParty) => void }) {
  const [open, setOpen] = useState(false), [name, setName] = useState(''), [phone, setPhone] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), saving = useRef(false);
  async function save() {
    if (saving.current) return;
    saving.current = true; setBusy(true); setError('');
    try {
      const row = await financeService.saveRecord<{ id: string; name: string; phone: string; customer: boolean; supplier: boolean; active: boolean; version: number; terms_days: number | null }>(org, 'PARTY', { name, phone, customer: !supplier, supplier, termsDays: null });
      onCreated({ ...row, termsDays: row.terms_days }); setOpen(false); setName(''); setPhone('');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save this party.'); }
    finally { saving.current = false; setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={next => { if (!busy) setOpen(next); }}><DialogTrigger asChild><Button type="button" variant="outline" size="sm" disabled={disabled}>Add {supplier ? 'supplier' : 'customer'} without leaving this bill</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Add {supplier ? 'supplier' : 'customer'}</DialogTitle><DialogDescription>Your current bill stays open. Credit terms can be set later in the party profile.</DialogDescription></DialogHeader><form onSubmit={e => { e.preventDefault(); e.stopPropagation(); void save(); }}><fieldset disabled={busy} className="space-y-4"><TextField label={supplier ? 'New supplier name' : 'New customer name'} value={name} onChange={setName} required /><TextField label="Phone (optional)" value={phone} onChange={setPhone} /><Button type="submit">{busy ? 'Saving…' : 'Save and select'}</Button></fieldset>{error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}</form></DialogContent></Dialog>;
}
