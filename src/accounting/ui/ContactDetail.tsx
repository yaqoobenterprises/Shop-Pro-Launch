import { useState } from 'react';
import { Download, Link2, Pencil, Plus } from 'lucide-react';
import type { AccountingWorkspaceProps, BookData, Document, Party } from './types';
import { partyStatement, settlement } from '../core/subledgers';
import { DocumentForm } from './EntityForms';
import { AllocationForm } from './AllocationForm';
import { AllocationHistory } from './AllocationHistory';
import { Badge, DateRangeFields, Empty, PageHeader } from './common';
import { dateLabel, exportCsv, money, moneyInput, today } from './format';

export function ContactDetail({
  book,
  party,
  onBack,
  onEdit,
  onDocument,
  onAllocate,
  onReverseAllocation,
}: {
  book: BookData;
  party: Party;
  onBack: () => void;
  onEdit: () => void;
  onDocument: AccountingWorkspaceProps['onCreateDocument'];
  onAllocate: AccountingWorkspaceProps['onAllocate'];
  onReverseAllocation?: AccountingWorkspaceProps['onReverseAllocation'];
}) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(today());
  const [tab, setTab] = useState('statement');
  const [creating, setCreating] = useState<'document' | 'payment'>();
  const [allocation, setAllocation] = useState<Document>();

  const statement = partyStatement(book, party.id, { from: from || undefined, to: to || undefined });
  const asOf = to || today();
  const documents = book.documents
    .filter((document) => document.partyId === party.id && (!from || document.date >= from) && document.date <= asOf)
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <PageHeader
        back={onBack}
        eyebrow={`${party.code} · ${party.kind} ledger`}
        title={party.name}
        description={[party.email, party.phone].filter(Boolean).join(' · ') || 'All documents and payments, with a complete running balance.'}
        actions={
          <>
            <button className="ac-icon-button ac-bordered" aria-label="Edit contact" onClick={onEdit}>
              <Pencil size={15} />
            </button>
            <button className="ac-button" onClick={() => setCreating('payment')}>
              <Plus size={14} />
              {party.kind === 'customer' ? 'Receive payment' : 'Make payment'}
            </button>
            <button className="ac-button ac-button-primary" onClick={() => setCreating('document')}>
              <Plus size={15} />
              {party.kind === 'customer' ? 'New invoice' : 'New bill'}
            </button>
          </>
        }
      />

      <div className="ac-ledger-summary">
        <div>
          <span>Opening balance</span>
          <strong>{money(statement.opening)}</strong>
        </div>
        <div>
          <span>Documents outstanding</span>
          <strong>{money(statement.outstanding)}</strong>
        </div>
        <div>
          <span>Unallocated payments</span>
          <strong>{money(statement.unallocated)}</strong>
        </div>
        <div>
          <span>Ledger balance · PKR</span>
          <strong>{money(statement.closing)}</strong>
        </div>
      </div>

      <section className="ac-panel">
        <div className="ac-toolbar">
          <div className="ac-tab-row">
            <button className={tab === 'statement' ? 'active' : ''} onClick={() => setTab('statement')}>
              Statement
            </button>
            <button className={tab === 'documents' ? 'active' : ''} onClick={() => setTab('documents')}>
              Documents & settlement
            </button>
          </div>
          <DateRangeFields
            from={from}
            to={to}
            onFrom={(value) => {
              setFrom(value);
              if (to && value > to) setTo(value);
            }}
            onTo={(value) => {
              setTo(value);
              if (from && value < from) setFrom(value);
            }}
          />
          <button
            className="ac-icon-button"
            aria-label="Export contact statement"
            disabled={!statement.rows.length}
            onClick={() =>
              exportCsv(
                `statement-${party.code}`,
                ['Date', 'Reference', 'Description', 'Debit PKR', 'Credit PKR', 'Running balance PKR'],
                statement.rows.map((row) => [row.date, row.reference, row.memo, moneyInput(row.debit), moneyInput(row.credit), moneyInput(row.balance)]),
              )
            }
          >
            <Download size={16} />
          </button>
        </div>

        {tab === 'statement' ? (
          <>
            <div className="ac-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Reference</th>
                    <th>Description</th>
                    <th className="ac-number">Debit · PKR</th>
                    <th className="ac-number">Credit · PKR</th>
                    <th className="ac-number">Balance · PKR</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="ac-opening-row">
                    <td>{from ? dateLabel(from) : 'Beginning'}</td>
                    <td colSpan={4}>Opening balance</td>
                    <td className="ac-number">{money(statement.opening)}</td>
                  </tr>
                  {statement.rows.map((row) => (
                    <tr key={row.lineId}>
                      <td>{dateLabel(row.date)}</td>
                      <td>{row.reference}</td>
                      <td>{row.memo}</td>
                      <td className="ac-number">{row.debit ? money(row.debit) : '—'}</td>
                      <td className="ac-number">{row.credit ? money(row.credit) : '—'}</td>
                      <td className="ac-number ac-balance-cell">{money(row.balance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan={3}>Closing balance</th>
                    <td className="ac-number">{money(statement.debit)}</td>
                    <td className="ac-number">{money(statement.credit)}</td>
                    <td className="ac-number">{money(statement.closing)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {!statement.rows.length && (
              <Empty title="No transactions in this period" detail="Post an invoice, bill or payment to build this contact’s statement." />
            )}
          </>
        ) : documents.length ? (
          <div className="ac-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date / due date</th>
                  <th>Document</th>
                  <th className="ac-number">Total · PKR</th>
                  <th className="ac-number">Settled · PKR</th>
                  <th className="ac-number">Remaining · PKR</th>
                  <th>Status</th>
                  <th>
                    <span className="ac-sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {documents.map((document) => {
                  const state = settlement(book, document.id, asOf);
                  const payment = document.kind === 'receipt' || document.kind === 'payment';
                  return (
                    <tr key={document.id}>
                      <td>
                        <span className="ac-cell-primary">{dateLabel(document.date)}</span>
                        {document.dueDate && <span className="ac-cell-secondary">Due {dateLabel(document.dueDate)}</span>}
                      </td>
                      <td>
                        <span className="ac-cell-primary">{document.reference}</span>
                        <span className="ac-cell-secondary ac-capitalize">{document.kind}</span>
                      </td>
                      <td className="ac-number">{money(document.total)}</td>
                      <td className="ac-number">{money(state.paid)}</td>
                      <td className="ac-number">{money(state.outstanding)}</td>
                      <td>
                        <Badge tone={state.status === 'settled' ? 'green' : state.overdue ? 'red' : state.status === 'void' ? 'neutral' : 'amber'}>
                          {state.status === 'void'
                            ? 'Void'
                            : payment && state.status !== 'settled'
                              ? 'Unallocated'
                              : state.overdue
                                ? 'Overdue'
                                : state.status === 'partial'
                                  ? 'Part paid'
                                  : state.status === 'settled'
                                    ? 'Settled'
                                    : 'Unpaid'}
                        </Badge>
                      </td>
                      <td>
                        {state.outstanding > 0 && document.status === 'posted' && (
                          <button className="ac-text-button" onClick={() => setAllocation(document)}>
                            <Link2 size={13} />
                            Allocate
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No documents in this period" detail="Documents and their payment allocations will appear here." />
        )}

        <div className="ac-table-footer">
          <span>{tab === 'statement' ? `${statement.rows.length} movements` : `${documents.length} documents`}</span>
          <span>{party.kind === 'customer' ? 'Positive balance is receivable' : 'Positive balance is payable'} · PKR</span>
        </div>
      </section>

      {tab === 'documents' && <AllocationHistory book={book} partyId={party.id} asOf={asOf} onReverse={onReverseAllocation} />}

      {creating && (
        <DocumentForm
          party={party}
          accounts={book.accounts}
          onSave={onDocument}
          initialPayment={creating === 'payment'}
          onClose={() => setCreating(undefined)}
        />
      )}
      {allocation && <AllocationForm book={book} party={party} document={allocation} onSave={onAllocate} onClose={() => setAllocation(undefined)} />}
    </>
  );
}
