import { useRef, useState } from 'react';
import { Button } from '../ui/button';
import { bankMinor, mapBankRows, parseBankCsv, uniqueBankMatches, type BankMapping, type BankRow } from '../../lib/bankCsv';
import { formatPKR } from '../../lib/financeMoney';
import { useFinanceCommand } from '../../hooks/useFinanceCommand';
import { CommandFeedback, SelectField, TextField } from './FinanceFields';
import type { FinanceStatement } from '../../types/finance';

export function FinanceReconcile({ org, statement, onPosted }: { org: string; statement: FinanceStatement; onPosted: () => void }) {
  const state = useFinanceCommand(org, onPosted), [csv, setCsv] = useState<string[][]>([]), [hash, setHash] = useState(''), [error, setError] = useState('');
  const [mapping, setMapping] = useState<BankMapping>({ date: 0, description: -1, amount: 1, credit: 1, debit: 2, split: false, dateFormat: 'ISO' });
  const [rows, setRows] = useState<BankRow[]>([]), [matches, setMatches] = useState<Record<string, string>>({}), [visible, setVisible] = useState(100);
  const [opening, setOpening] = useState(''), [closing, setClosing] = useState(''), [note, setNote] = useState(''), [reviewed, setReviewed] = useState(false), fileRequest = useRef(0);
  const used = new Set(Object.values(matches)), unmatchedBooks = statement.rows.filter(row => !used.has(row.id)), unmatchedBank = rows.filter(row => !matches[row.id]);
  const csvMovement = rows.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n);
  let balancesValid = false;
  try { balancesValid = BigInt(bankMinor(opening)) + csvMovement === BigInt(bankMinor(closing)); } catch { /* Incomplete input stays editable. */ }
  async function read(file?: File) {
    const request = ++fileRequest.current; setRows([]); setCsv([]); setMatches({}); setReviewed(false); setError('');
    if (!file) return;
    try {
      if (file.size > 2097152) throw new Error('Choose a CSV smaller than 2 MB.');
      const bytes = await file.arrayBuffer(), parsed = parseBankCsv(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map(byte => byte.toString(16).padStart(2, '0')).join('');
      if (request === fileRequest.current) { setCsv(parsed); setHash(digest); }
    } catch (failure) { if (request === fileRequest.current) setError(failure instanceof Error ? failure.message : 'Could not read this CSV.'); }
  }
  function compare() {
    setError(''); setReviewed(false);
    try { const bank = mapBankRows(csv, mapping, statement.from, statement.to); setRows(bank); setMatches(uniqueBankMatches(bank, statement.rows)); setVisible(100); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Check the column mapping.'); }
  }
  async function save() {
    if (!rows.length || !reviewed || !balancesValid || note.trim().length < 3) return;
    try { await state.run('control', 'CASH_COUNT', { businessDate: statement.to, reason: note, counts: [{ accountId: statement.targetId, countedMinor: bankMinor(closing), expectedMinor: statement.closingMinor, ...(statement.lastSequence ? { expectedSequence: statement.lastSequence } : {}) }],
      reconciliation: { from: statement.from, to: statement.to, fileHash: hash, bankOpeningMinor: bankMinor(opening), bankMovementMinor: csvMovement.toString(), matchedCount: used.size, unmatchedBankCount: unmatchedBank.length, unmatchedBookCount: unmatchedBooks.length, reviewed: true } }); }
    catch (failure) { state.setError(failure instanceof Error ? failure.message : 'Could not record this review.'); }
  }
  const column = (label: string, key: 'date' | 'description' | 'amount' | 'credit' | 'debit') => <SelectField label={label} value={String(mapping[key])} onChange={value => { setMapping(current => ({ ...current, [key]: Number(value) })); setRows([]); setReviewed(false); }}>{key === 'description' && <option value="-1">No description</option>}{csv[0]?.map((name, index) => <option key={index} value={index}>{index + 1}: {name}</option>)}</SelectField>;
  return <details className="space-y-4 rounded-xl border border-input p-4"><summary className="cursor-pointer font-semibold">Compare a bank / wallet CSV</summary><p className="my-3 text-sm text-muted-foreground">The source CSV and row matching stay on this device. Exact date/amount pairs match automatically only when unique on both sides. Review repeated amounts manually. This records a statement count and review note; it does not change book balances.</p><fieldset disabled={state.locked} className="space-y-4"><label className="grid gap-2 text-sm">Statement CSV (UTF-8)<input type="file" accept=".csv,text/csv" onChange={e => void read(e.target.files?.[0])} /></label>{!!csv.length && <><div className="grid gap-3 sm:grid-cols-2">{column('Date column', 'date')}{column('Description column', 'description')}<SelectField label="Date format" value={mapping.dateFormat} onChange={dateFormat => { setMapping(current => ({ ...current, dateFormat: dateFormat as BankMapping['dateFormat'] })); setRows([]); }}><option value="ISO">YYYY-MM-DD</option><option value="DMY">DD/MM/YYYY or DD-MM-YYYY</option><option value="MDY">MM/DD/YYYY or MM-DD-YYYY</option></SelectField><SelectField label="Amount layout" value={mapping.split ? 'SPLIT' : 'SIGNED'} onChange={layout => { setMapping(current => ({ ...current, split: layout === 'SPLIT' })); setRows([]); }}><option value="SIGNED">One signed amount: deposits positive</option><option value="SPLIT">Separate credit and debit columns</option></SelectField>{mapping.split ? <>{column('Credit / money in column', 'credit')}{column('Debit / money out column', 'debit')}</> : column('Signed amount column', 'amount')}</div><Button type="button" variant="outline" onClick={compare}>Compare with this book statement</Button></>}
    {!!rows.length && <><p className="text-sm">Matched: {used.size} · Bank rows needing review: {unmatchedBank.length} · Book entries not matched: {unmatchedBooks.length}</p><div className="max-h-96 space-y-3 overflow-y-auto">{rows.slice(0, visible).map(row => <div key={row.id} className="grid gap-2 rounded-lg border border-input p-3 sm:grid-cols-2"><p className="text-sm">Row {row.id} · {row.date} · {formatPKR(row.amountMinor)}<span className="block break-words text-muted-foreground">{row.description}</span></p><SelectField label={`Match CSV row ${row.id}`} value={matches[row.id] || ''} onChange={id => { setMatches(current => { const next = { ...current }; if (id) next[row.id] = id; else delete next[row.id]; return next; }); setReviewed(false); }}><option value="">Unmatched / timing difference</option>{statement.rows.filter(book => book.movementMinor === row.amountMinor && (!used.has(book.id) || matches[row.id] === book.id)).slice(0, 100).map(book => <option key={book.id} value={book.id}>{book.businessDate} · {book.number}</option>)}</SelectField></div>)}</div>{visible < rows.length && <Button type="button" variant="outline" onClick={() => setVisible(count => count + 100)}>Show 100 more CSV rows</Button>}
    {!!unmatchedBooks.length && <details><summary className="cursor-pointer text-sm">Book entries needing review</summary><ul className="max-h-52 space-y-2 overflow-auto p-3 text-sm">{unmatchedBooks.map(book => <li key={book.id}>{book.businessDate} · {book.number} · {formatPKR(book.movementMinor)}</li>)}</ul></details>}
    <div className="grid gap-3 sm:grid-cols-2"><TextField label="Bank statement opening balance (PKR)" value={opening} onChange={value => { setOpening(value); setReviewed(false); }} /><TextField label="Bank statement closing balance (PKR)" value={closing} onChange={value => { setClosing(value); setReviewed(false); }} /></div><p className="text-sm">CSV net movement: {formatPKR(csvMovement.toString())}. Book closing balance: {formatPKR(statement.closingMinor)}.</p>{!balancesValid && <p role="status" className="text-sm">The bank opening balance plus all CSV movements must equal its closing balance before saving.</p>}<TextField label="Review note / explanation for unmatched entries" value={note} onChange={setNote} /><label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} />I checked the complete source statement, opening/closing balances and all unmatched entries. Differences remain visible in the books.</label><Button type="button" disabled={!balancesValid || !reviewed || note.trim().length < 3} onClick={() => void save()}>Record statement balance & review</Button></>}
    </fieldset>{error && <p role="alert" className="text-destructive">{error}</p>}<CommandFeedback state={state} /></details>;
}
