import { useState } from 'react';

import { ArrowDownLeft, ArrowRight, Pencil, Plus, Trash2 } from 'lucide-react';

import { trialBalance } from '../core/reports';

import type { Account, AccountingWorkspaceProps, BookData } from './types';

import { AccountForm } from './EntityForms';
import { AccountLedgerView } from './AccountLedgerView';

import { requiresReview } from './review';

import { Alert, AsyncForm, Badge, Empty, Modal, PageHeader, SearchInput } from './common';

import { dateLabel, money, today } from './format';

interface Props {
  book: BookData;
  selectedId?: string;
  onSelect: (id?: string) => void;
  onSave: AccountingWorkspaceProps['onSaveAccount'];
  onDelete?: AccountingWorkspaceProps['onDeleteAccount'];
}

export function AccountsView({ book, selectedId, onSelect, onSave, onDelete }: Props) {
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<Account | 'new'>();
  const [deleting, setDeleting] = useState<Account>();

  const tb = trialBalance(book, today());
  const balances = new Map(tb.rows.map((row) => [row.account.id, row.balance]));
  const query = search.trim().toLowerCase();

  const filtered = [...book.accounts]
    .filter(
      (account) =>
        (type === 'all' || account.type === type) &&
        (showInactive || account.active) &&
        (!query || `${account.code} ${account.name}`.toLowerCase().includes(query)),
    )
    .sort((a, b) => a.code.localeCompare(b.code));

  const selected = book.accounts.find((account) => account.id === selectedId);

  return (
    <>
      {selected ? (
        <AccountLedgerView book={book} account={selected} onBack={() => onSelect(undefined)} onEdit={() => setEditing(selected)} />
      ) : (
        <>
          <PageHeader
            title="Chart of Accounts"
            description="One structured chart, with a complete ledger behind every balance."
            actions={
              <button className="ac-button ac-button-primary" onClick={() => setEditing('new')}>
                <Plus size={16} />
                New account
              </button>
            }
          />

          <div className="ac-caption-line">
            <span>{book.accounts.filter((account) => account.active && account.posting).length} active posting accounts</span>
            <span>Balances as at {dateLabel(today())} · PKR</span>
          </div>

          <section className="ac-panel">
            <div className="ac-toolbar">
              <SearchInput value={search} onChange={setSearch} placeholder="Search account name or code" />
              <select aria-label="Filter account type" value={type} onChange={(event) => setType(event.target.value)}>
                <option value="all">All account types</option>
                {['asset', 'liability', 'equity', 'income', 'expense'].map((value) => (
                  <option value={value} key={value}>
                    {value[0].toUpperCase() + value.slice(1)}
                  </option>
                ))}
              </select>
              <label className="ac-inline-check">
                <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />
                Show inactive
              </label>
            </div>

            {filtered.length ? (
              <div className="ac-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th className="ac-code-column">Code</th>
                      <th>Account name</th>
                      <th>Type</th>
                      <th>Classification</th>
                      <th className="ac-number">Balance · PKR</th>
                      <th>
                        <span className="ac-sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((account) => {
                      const unused =
                        !account.control &&
                        !book.journals.some((journal) => journal.lines.some((line) => line.accountId === account.id)) &&
                        !book.accounts.some((child) => child.parentId === account.id);
                      return (
                        <tr key={account.id} className={!account.posting ? 'ac-group-row' : ''}>
                          <td>
                            <code>{account.code}</code>
                          </td>
                          <td>
                            <button className="ac-link ac-account-name" style={{ paddingLeft: account.parentId ? 16 : 0 }} onClick={() => onSelect(account.id)}>
                              {account.parentId && <ArrowDownLeft size={12} className="ac-muted" />}
                              {account.name}
                            </button>
                            {requiresReview(account) && (
                              <span className="ac-review-account">
                                <Badge tone="amber">Review classification</Badge>
                              </span>
                            )}
                            {!account.active && <Badge>Inactive</Badge>}
                          </td>
                          <td className="ac-capitalize">{account.type}</td>
                          <td>
                            {account.control ? (
                              <Badge tone="green">{account.control === 'receivable' ? 'Receivables control' : 'Payables control'}</Badge>
                            ) : !account.posting ? (
                              <span className="ac-muted">Group account</span>
                            ) : account.cash ? (
                              <span className="ac-muted">Cash & bank</span>
                            ) : (
                              <span className="ac-muted">General ledger</span>
                            )}
                          </td>
                          <td className="ac-number">{account.posting ? money(balances.get(account.id) || 0) : '—'}</td>
                          <td>
                            <div className="ac-row-actions">
                              <button className="ac-icon-button" aria-label={`Edit ${account.name}`} onClick={() => setEditing(account)}>
                                <Pencil size={14} />
                              </button>
                              {onDelete && unused && (
                                <button className="ac-icon-button" aria-label={`Delete unused account ${account.name}`} onClick={() => setDeleting(account)}>
                                  <Trash2 size={14} />
                                </button>
                              )}
                              <button className="ac-icon-button" aria-label={`Open ${account.name} ledger`} onClick={() => onSelect(account.id)}>
                                <ArrowRight size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No accounts match" detail="Try another search or include inactive accounts." />
            )}

            <div className="ac-table-footer">
              <span>{filtered.length} accounts</span>
              <span>Used accounts can be deactivated. Their history is preserved.</span>
            </div>
          </section>
        </>
      )}

      {editing && (
        <AccountForm account={editing === 'new' ? undefined : editing} accounts={book.accounts} onSave={onSave} onClose={() => setEditing(undefined)} />
      )}
      {deleting && onDelete && (
        <Modal title="Delete unused account" description={`${deleting.code} · ${deleting.name}`} onClose={() => setDeleting(undefined)}>
          <AsyncForm onClose={() => setDeleting(undefined)} submitLabel="Delete account" submit={() => onDelete(deleting.id)}>
            <Alert>
              This account has no transactions or subsidiary accounts. Deletion removes it from the chart. Used and control accounts cannot be deleted.
            </Alert>
          </AsyncForm>
        </Modal>
      )}
    </>
  );
}
