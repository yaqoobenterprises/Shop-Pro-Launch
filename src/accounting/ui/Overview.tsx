import { ArrowDownLeft, ArrowUpRight, ArrowRight, CheckCircle2, Circle, Plus, Upload } from 'lucide-react';

import type { AccountingWorkspaceProps, BookData } from './types';

import { balanceSheet, profitAndLoss, trialBalance } from '../core/reports';

import { Alert, Badge, Empty, PageHeader, Reference } from './common';

import { classificationReviewCount, reviewNotice } from './review';
import { SourceDraftNotice } from './SourceDraftsPanel';

import { dateLabel, fiscalStart, money, today } from './format';

export function Overview({
  book,
  businessName,
  onPost,
  onImport,
  onJournal,
  onAccount,
  onContacts,
  onReconcile,
  sourceDrafts,
  onReviewSourceDrafts,
}: {
  book: BookData;
  businessName: string;
  onPost: () => void;
  onImport: () => void;
  onJournal: () => void;
  onAccount: (id: string) => void;
  onContacts: () => void;
  onReconcile: () => void;
  sourceDrafts?: AccountingWorkspaceProps['sourceDrafts'];
  onReviewSourceDrafts?: () => void;
}) {
  const date = today();
  const from = fiscalStart(date);
  const tb = trialBalance(book, date);
  const pnl = profitAndLoss(book, { from, to: date });
  const bs = balanceSheet(book, date);

  const cashAccounts = tb.rows.filter((row) => row.account.cash);
  const cash = cashAccounts.reduce((sum, row) => sum + BigInt(row.balance), 0n);

  const receivable = tb.rows.filter((row) => row.account.control === 'receivable').reduce((sum, row) => sum + BigInt(row.balance), 0n);
  const payable = tb.rows.filter((row) => row.account.control === 'payable').reduce((sum, row) => sum + BigInt(row.balance), 0n);

  const latest = [...book.journals].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, 6);
  const hasEntries = book.journals.some((journal) => journal.status === 'posted');

  const reviewCount = classificationReviewCount(book, date);

  return (
    <>
      <PageHeader
        eyebrow={businessName}
        title="Overview"
        description={`Your books at a glance · ${dateLabel(date)}`}
        actions={
          <>
            <button className="ac-button" onClick={onImport}>
              <Upload size={15} />
              Import transactions
            </button>
            <button className="ac-button ac-button-primary" onClick={onPost}>
              <Plus size={16} />
              New transaction
            </button>
          </>
        }
      />

      <SourceDraftNotice drafts={sourceDrafts} onReview={onReviewSourceDrafts} />
      {reviewCount > 0 && (
        <Alert>
          <strong>{reviewCount} imported expenses await classification review</strong>
          {reviewNotice}
        </Alert>
      )}

      <div className="ac-period-line">
        <span>
          Financial year {dateLabel(from)} — {dateLabel(`${Number(from.slice(0, 4)) + 1}-06-30`)}
        </span>
        <span>
          <span className="ac-status-dot" />
          Accrual basis · PKR
        </span>
      </div>

      <section className="ac-metrics" aria-label="Financial summary">
        <div>
          <span>Cash & bank</span>
          <strong>{money(Number(cash))}</strong>
          <small>Combined account balances</small>
        </div>
        <div>
          <span>Operating result</span>
          <strong className={pnl.netProfit < 0 ? 'ac-negative' : ''}>{money(pnl.netProfit)}</strong>
          <small>Income less expenses · this financial year</small>
        </div>
        <button onClick={onContacts}>
          <span>Accounts receivable</span>
          <strong>{money(Number(receivable))}</strong>
          <small>
            Customer control account <ArrowRight size={12} />
          </small>
        </button>
        <button onClick={onContacts}>
          <span>Accounts payable</span>
          <strong>{money(Number(payable))}</strong>
          <small>
            Supplier control account <ArrowRight size={12} />
          </small>
        </button>
      </section>

      {!hasEntries && (
        <section className="ac-get-started">
          <div className="ac-get-started-icon">
            <Upload size={22} strokeWidth={1.5} />
          </div>
          <div>
            <h2>Bring your books into focus</h2>
            <p>Your chart is ready. Import your existing transactions with a reconciliation preview, or post your first entry.</p>
          </div>
          <button className="ac-button" onClick={onImport}>
            Review an import
            <ArrowRight size={15} />
          </button>
        </section>
      )}

      <div className="ac-overview-grid">
        <section className="ac-panel">
          <div className="ac-panel-heading">
            <div>
              <h2>Recent activity</h2>
              <p>Latest entries in the general journal</p>
            </div>
            <button className="ac-text-button" onClick={onJournal}>
              View journal
              <ArrowRight size={13} />
            </button>
          </div>
          {latest.length ? (
            <div className="ac-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Date / reference</th>
                    <th>Description</th>
                    <th>Status</th>
                    <th className="ac-number">Amount · PKR</th>
                  </tr>
                </thead>
                <tbody>
                  {latest.map((journal) => (
                    <tr key={journal.id}>
                      <td>
                        <span className="ac-cell-primary">{dateLabel(journal.date)}</span>
                        <span className="ac-cell-secondary">
                          <Reference value={journal.reference} />
                        </span>
                      </td>
                      <td>
                        <span className="ac-cell-primary ac-truncate">{journal.memo}</span>
                        {journal.sourceId && <span className="ac-cell-secondary">Imported source</span>}
                      </td>
                      <td>
                        <Badge tone={journal.status === 'posted' ? 'green' : 'neutral'}>{journal.reversalOf ? 'Reversal' : journal.status}</Badge>
                      </td>
                      <td className="ac-number">{money(journal.lines.reduce((sum, line) => sum + line.debit, 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No activity yet"
              detail="Posted transactions will appear here with their original references."
              action={
                <button className="ac-text-button" onClick={onPost}>
                  Create a transaction
                  <ArrowRight size={13} />
                </button>
              }
            />
          )}
        </section>

        <section className="ac-panel">
          <div className="ac-panel-heading">
            <div>
              <h2>Bookkeeping checks</h2>
              <p>Controls that protect your records</p>
            </div>
          </div>
          <div className="ac-checklist">
            <div>
              {tb.balanced ? <CheckCircle2 size={18} className="ac-positive" /> : <Circle size={18} className="ac-negative" />}
              <div>
                <strong>Trial balance</strong>
                <span>{tb.balanced ? 'Debits and credits agree' : `Difference ${money(tb.difference)}`}</span>
              </div>
            </div>
            <div>
              {bs.balanced ? <CheckCircle2 size={18} className="ac-positive" /> : <Circle size={18} className="ac-negative" />}
              <div>
                <strong>Accounting equation</strong>
                <span>{bs.balanced ? 'Assets equal liabilities and equity' : 'Review your journal entries'}</span>
              </div>
            </div>
            <button onClick={onReconcile}>
              <Circle size={18} />
              <div>
                <strong>Reconcile cash & bank</strong>
                <span>Compare the ledger to your statements</span>
              </div>
              <ArrowRight size={14} />
            </button>
          </div>
          <div className="ac-panel-note">Every posted transaction is balanced. Corrections preserve the original entry and create a reversing journal.</div>
        </section>

        <section className="ac-panel">
          <div className="ac-panel-heading">
            <div>
              <h2>Cash & bank accounts</h2>
              <p>Balances through {dateLabel(date)}</p>
            </div>
            <Badge>PKR</Badge>
          </div>
          <div className="ac-account-list">
            {cashAccounts.length ? (
              cashAccounts.map(({ account, balance }) => (
                <button key={account.id} onClick={() => onAccount(account.id)}>
                  <span className="ac-account-mark">{account.name.slice(0, 1)}</span>
                  <div>
                    <strong>{account.name}</strong>
                    <span>{account.code}</span>
                  </div>
                  <strong className="ac-number">{money(balance)}</strong>
                  <ArrowRight size={14} />
                </button>
              ))
            ) : (
              <Empty title="No cash accounts" detail="Add your cash or bank accounts to the Chart of Accounts." />
            )}
          </div>
        </section>

        <section className="ac-panel">
          <div className="ac-panel-heading">
            <div>
              <h2>Income & expenses</h2>
              <p>Financial year to date · {dateLabel(from)}</p>
            </div>
          </div>
          <div className="ac-result-list">
            <div>
              <span>
                <ArrowDownLeft size={17} />
                Income
              </span>
              <strong>{money(pnl.totalIncome)}</strong>
            </div>
            <div>
              <span>
                <ArrowUpRight size={17} />
                Expenses
              </span>
              <strong>{money(pnl.totalExpenses)}</strong>
            </div>
            <div className="ac-result-total">
              <span>Operating result</span>
              <strong>{money(pnl.netProfit)}</strong>
            </div>
          </div>
          <div className="ac-panel-note">Owner contributions and drawings are recorded in equity. They do not inflate operating income or expenses.</div>
        </section>
      </div>
    </>
  );
}
