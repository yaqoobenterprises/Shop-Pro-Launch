import { useId, type ReactNode } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import type { useFinanceCommand } from '../../hooks/useFinanceCommand';
import type { FinanceAccount, FinanceParty } from '../../types/finance';

export function Field({ label, children, hint, controlId }: { label: string; children: ReactNode; hint?: string; controlId: string }) {
  return <div className="grid min-w-0 gap-1.5 text-sm font-medium"><label htmlFor={controlId}>{label}</label>{children}{hint && <span id={`${controlId}-hint`} className="text-xs font-normal text-muted-foreground">{hint}</span>}</div>;
}
export function TextField({ label, value, onChange, type = 'text', required = false, hint }: { label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean; hint?: string }) {
  const id = useId();
  return <Field label={label} hint={hint} controlId={id}><Input id={id} aria-describedby={hint ? `${id}-hint` : undefined} type={type} value={value} onChange={event => onChange(event.target.value)} required={required} inputMode={type === 'text' && /PKR|quantity|sheets|cost|rate|amount|discount|balance|count/i.test(label) ? 'decimal' : undefined} /></Field>;
}
export function SelectField({ label, value, onChange, children, required = false }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode; required?: boolean }) {
  const id = useId();
  return <Field label={label} controlId={id}><select id={id} className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm" value={value} onChange={event => onChange(event.target.value)} required={required}>{children}</select></Field>;
}
export function PartyField({ parties, value, onChange, supplier = false, optional = false }: { parties: FinanceParty[]; value: string; onChange: (value: string) => void; supplier?: boolean; optional?: boolean }) {
  return <SelectField label={supplier ? 'Supplier / provider' : 'Customer'} value={value} onChange={onChange} required={!optional}><option value="">{optional ? 'Walk-in / anonymous' : 'Choose a party'}</option>{parties.filter(p => p.active && (supplier ? p.supplier : p.customer)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField>;
}
export function AccountField({ accounts, value, onChange, label = 'Payment account' }: { accounts: FinanceAccount[]; value: string; onChange: (value: string) => void; label?: string }) {
  return <SelectField label={label} value={value} onChange={onChange} required><option value="">Choose an account</option>{accounts.filter(a => a.payment && a.active).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectField>;
}
export function CommandFeedback({ state }: { state: ReturnType<typeof useFinanceCommand> }) {
  return <div aria-live="polite" className="space-y-2 text-sm">
    {state.error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-destructive">{state.error}</p>}
    {state.receipt && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 p-3">Posted {state.receipt.number}. Receipt confirmed.</p>}
    {state.draft && <div className="rounded-lg border border-input p-3"><p>{state.draft.state === 'DRAFT' ? 'Saved on this device. Review and post when ready.' : 'This submission needs confirmation. Its original amounts and operation are preserved.'}</p><Button type="button" variant="outline" className="mt-2" disabled={state.busy} onClick={() => void state.retry()}>Retry saved operation</Button></div>}
  </div>;
}
