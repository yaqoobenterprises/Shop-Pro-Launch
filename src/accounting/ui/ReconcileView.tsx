import { useState } from 'react';
import { Check, CheckCircle2 } from 'lucide-react';
import type { AccountingWorkspaceProps, BookData, Reconciliation } from './types';
import { accountLedger } from '../core/reports';
import { Alert, Badge, Empty, Field, PageHeader, Reference } from './common';
import { dateLabel, minorInput, money, today } from './format';

export function ReconcileView({
  book,
  reconciliations = [],
  onSave,
}: {
  book: BookData;
  reconciliations?: Reconciliation[];
  onSave: AccountingWorkspaceProps['onSaveReconciliation'];
}) {
  const cash = book.accounts.filter((account) => account.cash && account.active);
  const [accountId, setAccountId] = useState(cash[0]?.id || '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(today());
  const [opening, setOpening] = useState('');
  const [closing, setClosing] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const ledger = accountId ? accountLedger(book, accountId, { from: from || undefined, to: to || undefined }) : undefined;
  const locked = new Set(reconciliations.filter((item) => item.accountId === accountId).flatMap((item) => item.lineIds));
  const rows = (ledger?.rows || []).filter((row) => !locked.has(row.lineId));
  const currentSelected = rows.filter((row) => selected.has(row.lineId));
  const movement = currentSelected.reduce((sum, row) => sum + BigInt(row.debit) - BigInt(row.credit), 0n);
  const signedInput = (value: string) => (value.trim().startsWith('-') ? -minorInput(value.trim().slice(1)) : minorInput(value));
  let statementOpening: number | undefined;
  let statementClosing: number | undefined;
  try {
    if (opening.trim()) statementOpening = signedInput(opening);
    if (closing.trim()) statementClosing = signedInput(closing);
  } catch {
    /* Inputs stay editable; validation appears on submit. */
  }
  const difference =
    statementOpening !== undefined && statementClosing !== undefined ? BigInt(statementClosing) - BigInt(statementOpening) - movement : undefined;
  const reset = () => {
    setSelected(new Set());
    setSaved(false);
    setError('');
  };
  return (
    <>
      <PageHeader title="Reconcile" description="Match the cash or bank ledger to an independent statement. Close only when the difference is zero." />
      {saved && <Alert tone="green">Reconciliation saved. The matched movements are retained in your reconciliation history.</Alert>}
      <section className="ac-panel ac-reconciliation-config">
        <div className="ac-form-grid ac-grid-three">
          <Field label="Cash or bank account">
            <select
              value={accountId}
              onChange={(event) => {
                setAccountId(event.target.value);
                reset();
              }}
            >
              <option value="">Choose account</option>
              {cash.map((account) => (
                <option value={account.id} key={account.id}>
                  {account.code} · {account.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Statement from">
            <input
              type="date"
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                if (to && event.target.value > to) setTo(event.target.value);
                reset();
              }}
            />
          </Field>
          <Field label="Statement to">
            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(event) => {
                setTo(event.target.value);
                if (from && event.target.value < from) setFrom(event.target.value);
                reset();
              }}
            />
          </Field>
        </div>
        <div className="ac-form-grid">
          <Field label="Statement opening balance · PKR">
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={opening}
              onChange={(event) => {
                setOpening(event.target.value);
                setSaved(false);
              }}
            />
          </Field>
          <Field label="Statement closing balance · PKR">
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={closing}
              onChange={(event) => {
                setClosing(event.target.value);
                setSaved(false);
              }}
            />
          </Field>
        </div>
      </section>
      <div className="ac-reconciliation-summary">
        <div>
          <span>Statement movement</span>
          <strong>{statementOpening !== undefined && statementClosing !== undefined ? money(statementClosing - statementOpening) : '—'}</strong>
        </div>
        <div>
          <span>Selected ledger movements</span>
          <strong>{money(Number(movement))}</strong>
        </div>
        <div className={difference === 0n ? 'ac-positive' : ''}>
          <span>Difference · PKR</span>
          <strong>{difference === undefined ? '—' : money(Number(difference))}</strong>
        </div>
        <button
          className="ac-button ac-button-primary"
          disabled={busy || !accountId || !from || !to || difference !== 0n}
          onClick={async () => {
            setError('');
            setBusy(true);
            try {
              if (statementOpening === undefined || statementClosing === undefined) throw new Error('Enter valid statement balances.');
              await onSave({
                id: crypto.randomUUID(),
                accountId,
                from,
                to,
                opening: statementOpening,
                closing: statementClosing,
                lineIds: currentSelected.map((row) => row.lineId),
                completedAt: new Date().toISOString(),
              });
              reset();
              setSaved(true);
            } catch (error) {
              setError(error instanceof Error ? error.message : 'Reconciliation could not be saved.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <Check size={15} />
          {busy ? 'Saving…' : 'Complete reconciliation'}
        </button>
      </div>
      {error && <Alert tone="red">{error}</Alert>}
      <section className="ac-panel">
        <div className="ac-panel-heading">
          <div>
            <h2>Unreconciled movements</h2>
            <p>Select the entries that appear on this statement.</p>
          </div>
          <Badge>{currentSelected.length} selected</Badge>
        </div>
        {rows.length ? (
          <div className="ac-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>
                    <input
                      aria-label="Select all unreconciled movements"
                      type="checkbox"
                      checked={rows.length > 0 && currentSelected.length === rows.length}
                      onChange={(event) => setSelected(event.target.checked ? new Set(rows.map((row) => row.lineId)) : new Set())}
                    />
                  </th>
                  <th>Date</th>
                  <th>Reference</th>
                  <th>Description</th>
                  <th className="ac-number">Money in · PKR</th>
                  <th className="ac-number">Money out · PKR</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.lineId} className={selected.has(row.lineId) ? 'ac-selected-row' : ''}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Match ${row.reference} ${row.lineId}`}
                        checked={selected.has(row.lineId)}
                        onChange={(event) =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(row.lineId);
                            else next.delete(row.lineId);
                            return next;
                          })
                        }
                      />
                    </td>
                    <td className="ac-nowrap">{dateLabel(row.date)}</td>
                    <td>
                      <Reference value={row.reference} />
                    </td>
                    <td>{row.memo}</td>
                    <td className="ac-number">{row.debit ? money(row.debit) : '—'}</td>
                    <td className="ac-number">{row.credit ? money(row.credit) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No unreconciled movements"
            detail={accountId ? 'Choose the statement period or post the missing cash and bank entries.' : 'Select a cash or bank account to begin.'}
          />
        )}
      </section>
      {reconciliations.length > 0 && (
        <section className="ac-panel ac-section-gap">
          <div className="ac-panel-heading">
            <div>
              <h2>Reconciliation history</h2>
              <p>Completed statement comparisons</p>
            </div>
            <CheckCircle2 className="ac-positive" size={18} />
          </div>
          <div className="ac-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Statement period</th>
                  <th className="ac-number">Closing balance · PKR</th>
                  <th>Matched</th>
                  <th>Completed</th>
                </tr>
              </thead>
              <tbody>
                {[...reconciliations]
                  .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
                  .map((item) => (
                    <tr key={item.id}>
                      <td>{book.accounts.find((account) => account.id === item.accountId)?.name || item.accountId}</td>
                      <td>
                        {dateLabel(item.from)} — {dateLabel(item.to)}
                      </td>
                      <td className="ac-number">{money(item.closing)}</td>
                      <td>{item.lineIds.length} movements</td>
                      <td>{dateLabel(item.completedAt.slice(0, 10))}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
