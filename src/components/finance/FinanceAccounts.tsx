import { useRef, useState } from 'react';
import { Button } from '../ui/button';
import { financeService } from '../../services/financeService';
import type { FinanceAccount } from '../../types/finance';
import { SelectField, TextField } from './FinanceFields';

export function FinanceAccounts({ org, accounts, onChanged }: { org: string; accounts: FinanceAccount[]; onChanged: () => void }) {
  const [editing, setEditing] = useState<FinanceAccount | null>(null), [name, setName] = useState(''), [kind, setKind] = useState('BANK');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(''), inFlight = useRef(false);
  function reset() { setEditing(null); setName(''); setNotice(''); }
  async function save(account?: FinanceAccount, active?: boolean) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setNotice('');
    const target = account || editing;
    try {
      await financeService.saveRecord(org, 'ACCOUNT', { name: account?.name || name, kind: account?.paymentKind || kind, active: active ?? true }, target?.id, target?.version);
      reset(); setNotice('Payment account saved. Its posted history and balance are preserved.'); onChanged();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save account.'); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <section className="space-y-5"><h2 className="text-xl font-semibold">Cash, bank & wallets</h2><p className="text-sm text-muted-foreground">Add the accounts your business uses. Record opening balances during setup; use transfers or explained entries after activation. Owner MFA is required. Only accounts with a zero balance can be archived.</p>
    <form onSubmit={e => { e.preventDefault(); void save(); }}><fieldset disabled={busy} className="grid gap-4 rounded-xl border border-input p-4 sm:grid-cols-2"><TextField label="Account name" value={name} onChange={setName} required />{editing ? <p className="self-center text-sm">Type: {editing.paymentKind}</p> : <SelectField label="Account type" value={kind} onChange={setKind}><option value="CASH">Cash drawer</option><option value="BANK">Bank account</option><option value="WALLET">Digital wallet</option></SelectField>}<div className="flex gap-3"><Button type="submit">{editing ? 'Save account name' : 'Add payment account'}</Button>{editing && <Button type="button" variant="outline" onClick={reset}>Cancel edit</Button>}</div></fieldset></form>
    {error && <p role="alert" className="text-destructive">{error}</p>}{notice && <p role="status">{notice}</p>}
    <ul className="divide-y divide-border">{accounts.filter(a => a.payment).map(account => <li key={account.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span><strong>{account.name}</strong><span className="block text-sm text-muted-foreground">{account.paymentKind} · {account.active ? 'Active' : 'Archived'}</span></span><div className="flex gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={() => { setEditing(account); setName(account.name); setKind(account.paymentKind || 'BANK'); setError(''); }}>Rename</Button><Button variant="ghost" size="sm" disabled={busy} onClick={() => void save(account, !account.active)}>{account.active ? 'Archive' : 'Restore'}</Button></div></li>)}</ul>
  </section>;
}
