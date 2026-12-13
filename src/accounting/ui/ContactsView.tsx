import { useLayoutEffect, useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import type { AccountingWorkspaceProps, BookData, Party } from './types';
import { partyStatement, reconcileControls } from '../core/subledgers';
import { PartyForm } from './EntityForms';
import { ContactDetail } from './ContactDetail';
import { Empty, PageHeader, SearchInput } from './common';
import { dateLabel, money, today } from './format';

interface Props {
  book: BookData;
  onSave: AccountingWorkspaceProps['onSaveParty'];
  onDocument: AccountingWorkspaceProps['onCreateDocument'];
  onAllocate: AccountingWorkspaceProps['onAllocate'];
  onReverseAllocation?: AccountingWorkspaceProps['onReverseAllocation'];
  onNavigate?: () => void;
}

export function ContactsView({ book, onSave, onDocument, onAllocate, onReverseAllocation, onNavigate }: Props) {
  const [selectedId, setSelectedId] = useState<string>();
  useLayoutEffect(() => { onNavigate?.(); }, [selectedId, onNavigate]);
  const [editing, setEditing] = useState<Party | 'new'>();
  const [kind, setKind] = useState('all');
  const [search, setSearch] = useState('');
  const selected = book.parties.find((party) => party.id === selectedId);

  const statements = book.parties.map((party) => partyStatement(book, party.id, { to: today() }));

  const controls = reconcileControls(book, today());
  const controlBalance = (type: 'receivable' | 'payable') =>
    controls
      .filter((control) => book.accounts.find((account) => account.id === control.accountId)?.control === type)
      .reduce((sum, control) => sum + control.controlBalance, 0);

  const receivable = statements.filter((item) => item.party.kind === 'customer').reduce((sum, item) => sum + BigInt(item.outstanding), 0n);
  const payable = statements.filter((item) => item.party.kind === 'supplier').reduce((sum, item) => sum + BigInt(item.outstanding), 0n);

  const filtered = statements.filter(
    (item) =>
      (kind === 'all' || item.party.kind === kind) &&
      `${item.party.name} ${item.party.code} ${item.party.phone || ''}`.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <>
      {selected ? (
        <ContactDetail
          book={book}
          party={selected}
          onBack={() => setSelectedId(undefined)}
          onEdit={() => setEditing(selected)}
          onDocument={onDocument}
          onAllocate={onAllocate}
          onReverseAllocation={onReverseAllocation}
        />
      ) : (
        <>
          <PageHeader
            title="Contacts"
            description="Customer and supplier ledgers, documents, payments and settlement in one place."
            actions={
              <button className="ac-button ac-button-primary" onClick={() => setEditing('new')}>
                <Plus size={16} />
                New contact
              </button>
            }
          />

          <div className="ac-contact-summary">
            <div>
              <span>Accounts receivable · Control balance</span>
              <strong>
                {money(controlBalance('receivable'))}
                <small>PKR</small>
              </strong>
              <p className="ac-contact-detail">
                Documents outstanding {money(Number(receivable))} · Unallocated{' '}
                {money(statements.filter((item) => item.party.kind === 'customer').reduce((sum, item) => sum + item.unallocated, 0))}
              </p>
            </div>
            <div>
              <span>Accounts payable · Control balance</span>
              <strong>
                {money(controlBalance('payable'))}
                <small>PKR</small>
              </strong>
              <p className="ac-contact-detail">
                Documents outstanding {money(Number(payable))} · Unallocated{' '}
                {money(statements.filter((item) => item.party.kind === 'supplier').reduce((sum, item) => sum + item.unallocated, 0))}
              </p>
            </div>
            <p>Payments remain visible as unallocated credit until they are linked to a document.</p>
          </div>

          <section className="ac-panel">
            <div className="ac-toolbar">
              <SearchInput value={search} onChange={setSearch} placeholder="Search contacts" />
              <select aria-label="Filter contact type" value={kind} onChange={(event) => setKind(event.target.value)}>
                <option value="all">Customers & suppliers</option>
                <option value="customer">Customers</option>
                <option value="supplier">Suppliers</option>
              </select>
            </div>
            {filtered.length ? (
              <div className="ac-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Contact</th>
                      <th>Type</th>
                      <th className="ac-number">Outstanding · PKR</th>
                      <th className="ac-number">Unallocated · PKR</th>
                      <th className="ac-number">Ledger balance · PKR</th>
                      <th>
                        <span className="ac-sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((item) => (
                      <tr key={item.party.id}>
                        <td>
                          <button className="ac-link" onClick={() => setSelectedId(item.party.id)}>
                            {item.party.name}
                          </button>
                          <span className="ac-cell-secondary">
                            {item.party.code}
                            {item.party.phone ? ` · ${item.party.phone}` : ''}
                          </span>
                        </td>
                        <td className="ac-capitalize">{item.party.kind}</td>
                        <td className="ac-number">{money(item.outstanding)}</td>
                        <td className="ac-number">{money(item.unallocated)}</td>
                        <td className="ac-number ac-balance-cell">{money(item.closing)}</td>
                        <td>
                          <button className="ac-icon-button" aria-label={`Open ${item.party.name} ledger`} onClick={() => setSelectedId(item.party.id)}>
                            <ArrowRight size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty
                title={book.parties.length ? 'No contacts match' : 'Keep every balance connected'}
                detail={
                  book.parties.length
                    ? 'Try another contact name, code or type.'
                    : 'Add a customer or supplier to start their ledger. Invoices, bills and payments share one transaction history.'
                }
                action={
                  !book.parties.length && (
                    <button className="ac-button" onClick={() => setEditing('new')}>
                      <Plus size={14} />
                      Add your first contact
                    </button>
                  )
                }
              />
            )}
            <div className="ac-table-footer">
              <span>{filtered.length} contacts</span>
              <span>Balances as at {dateLabel(today())}</span>
            </div>
          </section>
        </>
      )}
      {editing && <PartyForm party={editing === 'new' ? undefined : editing} onSave={onSave} onClose={() => setEditing(undefined)} />}
    </>
  );
}
