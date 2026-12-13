import { useState } from 'react';

import { ChevronDown, ChevronRight, Download, Plus, RotateCcw } from 'lucide-react';

import type { AccountingWorkspaceProps, BookData, Journal } from './types';

import { Badge, DateRangeFields, Empty, PageHeader, Reference, SearchInput } from './common';

import { dateLabel, exportCsv, money, moneyInput, today } from './format';
import { ReverseJournalForm } from './ReverseJournalForm';

export function JournalView({ book, onPost, onReverse }: { book: BookData; onPost: () => void; onReverse: AccountingWorkspaceProps['onReverseJournal'] }) {
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(today());
  const [status, setStatus] = useState('all');
  const [expanded, setExpanded] = useState<string>();
  const [page, setPage] = useState(0);
  const [reversing, setReversing] = useState<Journal>();

  const query = search.trim().toLowerCase();
  const journals = [...book.journals]
    .filter(
      (journal) =>
        (!from || journal.date >= from) &&
        (!to || journal.date <= to) &&
        (status === 'all' || journal.status === status) &&
        (!query || `${journal.reference} ${journal.memo} ${journal.sourceId || ''}`.toLowerCase().includes(query)),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  const currentPage = Math.min(page, Math.max(0, Math.ceil(journals.length / 25) - 1));
  const visible = journals.slice(currentPage * 25, currentPage * 25 + 25);
  const accounts = new Map(book.accounts.map((account) => [account.id, account]));

  return (
    <>
      <PageHeader
        title="Journal"
        description="The complete, auditable record of every accounting entry."
        actions={
          <>
            <button
              className="ac-button"
              disabled={!journals.length}
              onClick={() =>
                exportCsv(
                  'general-journal',
                  ['Date', 'Reference', 'Description', 'Status', 'Source ID', 'Account code', 'Account', 'Debit PKR', 'Credit PKR'],
                  journals.flatMap((journal) =>
                    journal.lines.map((line) => [
                      journal.date,
                      journal.reference,
                      line.description || journal.memo,
                      journal.status,
                      journal.sourceId || '',
                      accounts.get(line.accountId)?.code || line.accountId,
                      accounts.get(line.accountId)?.name || '',
                      moneyInput(line.debit),
                      moneyInput(line.credit),
                    ]),
                  ),
                )
              }
            >
              <Download size={15} />
              Export
            </button>
            <button className="ac-button ac-button-primary" onClick={onPost}>
              <Plus size={16} />
              New transaction
            </button>
          </>
        }
      />

      <section className="ac-panel">
        <div className="ac-toolbar">
          <SearchInput
            value={search}
            onChange={(value) => {
              setSearch(value);
              setPage(0);
            }}
            placeholder="Search reference or description"
          />
          <DateRangeFields
            from={from}
            to={to}
            onFrom={(value) => {
              setFrom(value);
              if (to && value > to) setTo(value);
              setPage(0);
            }}
            onTo={(value) => {
              setTo(value);
              if (from && value < from) setFrom(value);
              setPage(0);
            }}
          />
          <select
            aria-label="Filter journal status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(0);
            }}
          >
            <option value="all">All statuses</option>
            <option value="posted">Posted</option>
            <option value="void">Void</option>
            <option value="draft">Draft</option>
          </select>
        </div>

        {visible.length ? (
          <div className="ac-table-scroll">
            <table className="ac-journal-table">
              <thead>
                <tr>
                  <th className="ac-expand-cell">
                    <span className="ac-sr-only">Details</span>
                  </th>
                  <th>Date</th>
                  <th>Reference</th>
                  <th>Description</th>
                  <th>Status</th>
                  <th className="ac-number">Amount · PKR</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((journal) => (
                  <JournalRows
                    key={journal.id}
                    journal={journal}
                    book={book}
                    expanded={expanded === journal.id}
                    toggle={() => setExpanded(expanded === journal.id ? undefined : journal.id)}
                    reverse={() => setReversing(journal)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={book.journals.length ? 'No entries match these filters' : 'Your journal starts here'}
            detail={
              book.journals.length
                ? 'Change the date range or search to see more entries.'
                : 'Create a receipt, payment, transfer or general journal. Every posting preserves its accounting effect.'
            }
            action={
              !book.journals.length && (
                <button className="ac-button" onClick={onPost}>
                  <Plus size={14} />
                  New transaction
                </button>
              )
            }
          />
        )}

        <div className="ac-pagination">
          <span>
            {journals.length ? `${currentPage * 25 + 1}–${Math.min((currentPage + 1) * 25, journals.length)} of ${journals.length} entries` : '0 entries'}
          </span>
          <div>
            <button className="ac-button ac-button-small" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
              Previous
            </button>
            <button className="ac-button ac-button-small" disabled={(currentPage + 1) * 25 >= journals.length} onClick={() => setPage(currentPage + 1)}>
              Next
            </button>
          </div>
        </div>
      </section>
      {reversing && <ReverseJournalForm journal={reversing} onSave={onReverse} onClose={() => setReversing(undefined)} />}
    </>
  );
}

function JournalRows({
  journal,
  book,
  expanded,
  toggle,
  reverse,
}: {
  journal: Journal;
  book: BookData;
  expanded: boolean;
  toggle: () => void;
  reverse: () => void;
}) {
  const reversed = book.journals.some((item) => item.reversalOf === journal.id && item.status === 'posted');

  return (
    <>
      <tr className={expanded ? 'ac-row-open' : ''}>
        <td>
          <button
            className="ac-icon-button"
            aria-label={`${expanded ? 'Hide' : 'View'} ${journal.reference} details`}
            aria-expanded={expanded}
            onClick={toggle}
          >
            {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
        </td>
        <td className="ac-nowrap">{dateLabel(journal.date)}</td>
        <td>
          <button className="ac-link" onClick={toggle}>
            <Reference value={journal.reference} />
          </button>
        </td>
        <td>
          <span className="ac-cell-primary ac-truncate">{journal.memo}</span>
        </td>
        <td>
          <Badge tone={journal.status === 'void' ? 'neutral' : reversed || journal.reversalOf ? 'amber' : 'green'}>
            {journal.status === 'void' ? 'Void' : reversed ? 'Reversed' : journal.reversalOf ? 'Reversal' : journal.status}
          </Badge>
        </td>
        <td className="ac-number">{money(journal.lines.reduce((sum, line) => sum + line.debit, 0))}</td>
      </tr>
      {expanded && (
        <tr className="ac-detail-row">
          <td colSpan={6}>
            <div className="ac-entry-detail">
              <div className="ac-entry-meta">
                <span>
                  Original reference <code>{journal.reference}</code>
                </span>
                <span>
                  Entry ID <code>{journal.id}</code>
                </span>
                {journal.sourceId && (
                  <span>
                    Source ID <code>{journal.sourceId}</code>
                  </span>
                )}
                <span>Recorded {new Date(journal.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Karachi' })} · Pakistan time</span>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Description / contact</th>
                    <th className="ac-number">Debit · PKR</th>
                    <th className="ac-number">Credit · PKR</th>
                  </tr>
                </thead>
                <tbody>
                  {journal.lines.map((line) => {
                    const account = book.accounts.find((item) => item.id === line.accountId);
                    const party = book.parties.find((item) => item.id === line.partyId);
                    return (
                      <tr key={line.id}>
                        <td>
                          <code>{account?.code}</code> {account?.name || line.accountId}
                        </td>
                        <td>{line.description || party?.name || '—'}</td>
                        <td className="ac-number">{line.debit ? money(line.debit) : '—'}</td>
                        <td className="ac-number">{line.credit ? money(line.credit) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {journal.status === 'posted' && !journal.reversalOf && !reversed && (
                <button className="ac-text-button ac-negative" onClick={reverse}>
                  <RotateCcw size={13} />
                  Reverse this entry
                </button>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
