import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Download } from 'lucide-react';
import { formatDisplayDate, getKarachiBusinessDate } from '../../lib/dates';
import { minorUnitsToDecimal } from '../../lib/decimalMoney';
import { exportToCSV } from '../../lib/utils';
import { formatMoney } from '../../regional/format';
import { Button } from '../common/Button';
import { loadJournal, loadTrialBalance, readFullJournal, type AccountingAccount, type JournalRow, type LedgerPeriod } from './accountingRead';
import './generalLedger.css';

const decimal = (value: string) => minorUnitsToDecimal(BigInt(value));
const money = (value: string) => formatMoney(BigInt(value));
const cell = (value: string) => value === '0' ? '—' : money(value);

type LedgerIdentity = Pick<AccountingAccount, 'code' | 'name'>;

export function GeneralLedger({ shop, initialAccount, onBack }: { shop: string; initialAccount?: LedgerIdentity; onBack: () => void }) {
  const today = getKarachiBusinessDate();
  const [period, setPeriod] = useState<LedgerPeriod>({ from: today.slice(0, 8) + '01', to: today });
  const [draft, setDraft] = useState(period);
  const [tab, setTab] = useState<'accounts' | 'journal'>(initialAccount ? 'journal' : 'accounts');
  const [account, setAccount] = useState<LedgerIdentity | undefined>(initialAccount);
  const [accounts, setAccounts] = useState<AccountingAccount[]>();
  const [journal, setJournal] = useState<Awaited<ReturnType<typeof loadJournal>>>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [paging, setPaging] = useState(false);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    let current = true;
    setError('');
    setActionError('');
    setAccounts(undefined);
    setJournal(undefined);
    const request = tab === 'accounts'
      ? loadTrialBalance(shop, period).then(result => { if (current) setAccounts(result); })
      : loadJournal(shop, period, account?.code).then(result => { if (current) setJournal(result); });
    void request.catch(failure => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [shop, period, tab, account?.code, attempt]);

  async function loadMore() {
    const last = journal?.rows.at(-1);
    if (!last || paging) return;
    setPaging(true); setActionError('');
    try {
      const result = await loadJournal(shop, period, account?.code, { id: last.id, date: last.date });
      setJournal(current => current === journal ? { ...result, rows: [...journal.rows, ...result.rows] } : current);
    } catch {
      setActionError('More entries could not load. Try again.');
    } finally { setPaging(false); }
  }

  async function saveCSV() {
    setExporting(true); setActionError('');
    try {
      if (tab === 'accounts' && accounts) {
        const balanceSide = (amount: string, sign: bigint) => {
          const value = BigInt(amount) * sign;
          return minorUnitsToDecimal(value > 0n ? value : 0n);
        };
        exportToCSV('shop_pro_trial_balance',
          ['From', 'To', 'Account', 'Class', 'Opening debit', 'Opening credit', 'Period debits', 'Period credits', 'Closing debit', 'Closing credit'],
          accounts.map(item => [period.from, period.to, item.name, item.kind, balanceSide(item.openingMinor, 1n), balanceSide(item.openingMinor, -1n),
            decimal(item.debitMinor), decimal(item.creditMinor), balanceSide(item.closingMinor, 1n), balanceSide(item.closingMinor, -1n)]), period.to);
      } else {
        const rows = await readFullJournal(shop, period, account?.code);
        exportToCSV('shop_pro_journal', ['Date', 'Description', 'Party', 'Debit account', 'Credit account', 'Amount', 'Source', 'Reference'],
          rows.map(row => [row.date, row.description, row.party || '', row.debit, row.credit, decimal(row.amountMinor), row.source, row.sourceId]), period.to);
      }
    } catch {
      setActionError('The CSV could not be prepared. Try again.');
    } finally { setExporting(false); }
  }

  const busy = !error && (tab === 'accounts' ? !accounts : !journal);
  const totals = accounts?.reduce((value, item) => ({
    debits: value.debits + BigInt(item.debitMinor), credits: value.credits + BigInt(item.creditMinor),
  }), { debits: 0n, credits: 0n });
  return <div className="sp-workspace-page general-ledger">
    <header className="sp-page-header">
      <div className="sp-page-heading">
        <button className="party-back accounting-back" type="button" onClick={onBack}><ArrowLeft size={15} />Accounts</button>
        <h1>{account?.name || 'General ledger'}</h1>
      </div>
      <Button variant="secondary" onClick={() => void saveCSV()} disabled={busy || exporting || Boolean(error)}>
        <Download size={16} aria-hidden="true" />{exporting ? 'Preparing CSV…' : 'Export CSV'}
      </Button>
    </header>
    <div className="accounting-toolbar">
      <div className="clarity-segment" role="group" aria-label="Ledger view">
        <button type="button" aria-pressed={tab === 'accounts'} onClick={() => { setTab('accounts'); setAccount(undefined); }}>Trial balance</button>
        <button type="button" aria-pressed={tab === 'journal'} onClick={() => { setTab('journal'); setAccount(undefined); }}>Journal</button>
      </div>
      <form className="accounting-period" onSubmit={event => { event.preventDefault(); setPeriod(draft); }}>
        <label className="settings-field">From<input type="date" required value={draft.from} max={draft.to} onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
        <label className="settings-field">To<input type="date" required value={draft.to} min={draft.from} max={today} onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
        <Button type="submit" variant="secondary">Apply</Button>
      </form>
    </div>
    {error && <div className="panel" role="alert">{error} <Button variant="ghost" onClick={() => setAttempt(value => value + 1)}>Retry</Button></div>}
    {actionError && <p role="alert">{actionError}</p>}
    {busy && <p className="panel" role="status">Loading ledger…</p>}
    {tab === 'accounts' && accounts && <section className="panel accounting-register" aria-label="Trial balance">
      {accounts.length ? <table><thead><tr><th>Account</th><th>Opening</th><th>Debits</th><th>Credits</th><th>Closing</th></tr></thead>
        <tbody>{accounts.map(item => <tr key={item.code}>
          <th scope="row"><button type="button" onClick={() => { setAccount(item); setTab('journal'); }}>
            {item.name}<ChevronRight size={14} aria-hidden="true" /></button><small>{item.kind}</small></th>
          <td aria-label="Opening">{cell(item.openingMinor)}</td><td aria-label="Debits">{cell(item.debitMinor)}</td>
          <td aria-label="Credits">{cell(item.creditMinor)}</td><td aria-label="Closing">{cell(item.closingMinor)}</td>
        </tr>)}</tbody>
        {totals && <tfoot><tr><th scope="row" colSpan={2}>Period totals</th><td aria-label="Debits">{formatMoney(totals.debits)}</td>
          <td aria-label="Credits">{formatMoney(totals.credits)}</td><td aria-label="Difference">{formatMoney(totals.debits - totals.credits)}</td></tr></tfoot>}
      </table> : <p>No balances for this period.</p>}
    </section>}
    {tab === 'journal' && journal && <section className="panel accounting-register" aria-label={account ? 'Account entries' : 'Journal entries'}>
      {journal.rows.length ? <table><thead><tr><th>Entry</th><th>Debit</th><th>Credit</th><th>Amount</th></tr></thead>
        <tbody>{journal.rows.map(row => <JournalEntry key={row.id} row={row} />)}</tbody>
      </table> : <p>No entries for this period.</p>}
      {journal.hasMore && <Button variant="ghost" onClick={() => void loadMore()} disabled={paging}>{paging ? 'Loading…' : 'Load older entries'}</Button>}
    </section>}
  </div>;
}

function JournalEntry({ row }: { row: JournalRow }) {
  return <tr>
    <th scope="row"><span dir="auto">{row.description}</span><small>{[formatDisplayDate(row.date), row.party, row.source].filter(Boolean).join(' · ')}</small></th>
    <td aria-label="Debit">{row.debit}</td><td aria-label="Credit">{row.credit}</td><td aria-label="Amount">{money(row.amountMinor)}</td>
  </tr>;
}

