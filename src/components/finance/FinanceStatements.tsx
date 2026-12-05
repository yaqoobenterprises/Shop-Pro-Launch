import { useRef, useState } from 'react';
import { Button } from '../ui/button';
import { financeService } from '../../services/financeService';
import { formatPKR, shopToday } from '../../lib/financeMoney';
import { downloadFinanceCsv } from '../../lib/financeExport';
import { SelectField, TextField } from './FinanceFields';
import { FinanceReconcile } from './FinanceReconcile';
import { FinanceStatementPrint } from './FinancePrint';
import type { FinanceAccount, FinanceParty, FinanceStatement } from '../../types/finance';

export function FinanceStatements({ org, accounts, parties, manager, onPosted }: { org: string; accounts: FinanceAccount[]; parties: FinanceParty[]; manager: boolean; onPosted: () => void }) {
  const today = shopToday(), [mode, setMode] = useState('CUSTOMER'), [target, setTarget] = useState('');
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`), [to, setTo] = useState(today), [statement, setStatement] = useState<FinanceStatement | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [visible, setVisible] = useState(100), inFlight = useRef(false);
  const options = mode === 'ACCOUNT' ? accounts.filter(a => a.payment) : parties.filter(p => mode === 'SUPPLIER' ? p.supplier : p.customer);
  async function load() {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setStatement(null); setError('');
    try { setStatement(await financeService.statement(org, mode, target, from, to)); setVisible(100); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Statement could not be verified.'); }
    finally { inFlight.current = false; setBusy(false); }
  }
  function exportCsv() {
    if (!statement?.complete || statement.source !== 'CLOUD') return;
    downloadFinanceCsv(`Yaqoob-statement-${statement.mode.toLowerCase()}-${statement.to}.csv`, [
      ['Yaqoob Enterprises', statement.mode, statement.name, statement.from, statement.to, `Verified ${statement.asOf}`],
      ['Opening balance in paisa', statement.openingMinor], ['Date', 'Document', 'Kind', 'Document total in paisa', 'Signed movement in paisa', 'Running balance in paisa', 'Reversed'],
      ...statement.rows.map(row => [row.businessDate, row.number, row.kind, row.totalMinor, row.movementMinor, row.balanceMinor, row.reversed ? 'Yes' : 'No']), ['Closing balance in paisa', statement.closingMinor],
    ]);
  }
  return <section className="space-y-5"><h2 className="text-xl font-semibold">Statements</h2><form onSubmit={e => { e.preventDefault(); void load(); }}><fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2"><SelectField label="Statement type" value={mode} onChange={value => { setMode(value); setTarget(''); setStatement(null); }}><option value="CUSTOMER">Customer</option>{manager && <><option value="SUPPLIER">Supplier / ticket provider</option><option value="ACCOUNT">Cash / bank / wallet account</option></>}</SelectField><SelectField label="Statement for" value={target} onChange={value => { setTarget(value); setStatement(null); }} required><option value="">Choose a name / account</option>{options.map(option => <option key={option.id} value={option.id}>{option.name}{!option.active && ' · Archived'}</option>)}</SelectField><TextField label="From" type="date" value={from} onChange={setFrom} required /><TextField label="Through" type="date" value={to} onChange={setTo} required /><Button type="submit">{busy ? 'Verifying…' : 'Load statement'}</Button></fieldset></form>{error && <p role="alert" className="text-destructive">{error}</p>}
    {statement && <><div className="rounded-xl border border-input p-4"><h3 className="font-semibold">{statement.name}</h3><p className="text-sm text-muted-foreground">{statement.from} to {statement.to} · Cloud snapshot {new Date(statement.asOf).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}</p><p className="mt-3">Opening: <strong>{formatPKR(statement.openingMinor)}</strong> · Closing: <strong>{formatPKR(statement.closingMinor)}</strong></p></div><p className="text-sm text-muted-foreground">{statement.mode === 'ACCOUNT' ? 'Positive movements increase this account; negative movements decrease it.' : statement.mode === 'CUSTOMER' ? 'Positive balances are due from the customer. Negative balances are customer advances / credit. Fully paid bills appear with no balance movement.' : 'Positive balances are owed to the supplier. Negative balances are supplier advances / credit.'}</p>
    {!statement.complete && <p role="alert">This range contains more than 5,000 entries. Choose a shorter range for a complete printable or exportable statement. Closing balance includes all entries.</p>}<div className="flex gap-3"><Button variant="outline" disabled={!statement.complete} onClick={() => window.print()}>Print / save PDF</Button><Button variant="outline" disabled={!statement.complete} onClick={exportCsv}>Export complete statement</Button></div>
    <div className="overflow-x-auto rounded-xl border border-input"><table className="w-full min-w-[560px] text-sm"><caption className="sr-only">{statement.name} statement</caption><thead><tr className="border-b border-input"><th className="p-3 text-left">Date / document</th><th className="p-3 text-right">Movement</th><th className="p-3 text-right">Balance</th></tr></thead><tbody>{statement.rows.slice(0, visible).map(row => <tr key={row.id} className="border-b border-input"><td className="p-3">{row.businessDate} · {row.number}<span className="block text-muted-foreground">{row.kind.replaceAll('_', ' ')}{row.reversed && ' · Reversed'}</span></td><td className="p-3 text-right tabular-nums">{formatPKR(row.movementMinor)}</td><td className="p-3 text-right tabular-nums">{formatPKR(row.balanceMinor)}</td></tr>)}</tbody></table></div>{visible < statement.rows.length && <Button variant="outline" onClick={() => setVisible(current => current + 100)}>Show 100 more entries</Button>}{manager && statement.complete && statement.mode === 'ACCOUNT' && accounts.find(a => a.id === statement.targetId)?.paymentKind !== 'CASH' && <FinanceReconcile key={statement.asOf} org={org} statement={statement} onPosted={onPosted} />}{statement.complete && <FinanceStatementPrint statement={statement} />}</>}
  </section>;
}
