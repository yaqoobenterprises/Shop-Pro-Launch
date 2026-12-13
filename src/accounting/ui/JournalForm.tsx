import { useState } from 'react';
import { Plus, Trash2, ArrowRight } from 'lucide-react';
import type { Account, AccountingWorkspaceProps, JournalDraft } from './types';
import { Alert, AsyncForm, Field, Modal } from './common';
import { minorInput, money, today } from './format';

type EntryMode = 'receipt' | 'payment' | 'transfer' | 'journal';
interface EditableLine {
  key: string;
  accountId: string;
  debit: string;
  credit: string;
  description: string;
}
const titles: Record<EntryMode, string> = { receipt: 'Cash receipt', payment: 'Cash payment', transfer: 'Account transfer', journal: 'General journal' };
export function JournalForm({
  accounts,
  onSave,
  onClose,
  initialMode = 'receipt',
  lockDate,
}: {
  accounts: Account[];
  onSave: AccountingWorkspaceProps['onPostJournal'];
  onClose: () => void;
  initialMode?: EntryMode;
  lockDate?: string;
}) {
  const [mode, setMode] = useState<EntryMode>(initialMode);
  const [date, setDate] = useState(today());
  const [reference, setReference] = useState('');
  const [memo, setMemo] = useState('');
  const available = accounts.filter((account) => account.active && account.posting && !account.control);
  const cash = available.filter((account) => account.cash);
  const other = available.filter((account) => !account.cash);
  const [cashId, setCashId] = useState(cash[0]?.id || '');
  const [otherId, setOtherId] = useState('');
  const [amount, setAmount] = useState('');
  const [lines, setLines] = useState<EditableLine[]>([
    { key: '1', accountId: '', debit: '', credit: '', description: '' },
    { key: '2', accountId: '', debit: '', credit: '', description: '' },
  ]);
  const updateLine = (key: string, field: keyof EditableLine, value: string) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, [field]: value } : line)));
  const total = (field: 'debit' | 'credit') =>
    lines.reduce((sum, line) => {
      try {
        return sum + BigInt(minorInput(line[field] || '0'));
      } catch {
        return sum;
      }
    }, 0n);
  const debit = total('debit');
  const credit = total('credit');
  return (
    <Modal title="New transaction" description="Review the accounting effect before posting. Posted entries are corrected by reversal." onClose={onClose} wide>
      <div className="ac-tab-row ac-entry-tabs">
        {(['receipt', 'payment', 'transfer', 'journal'] as EntryMode[]).map((value) => (
          <button
            key={value}
            className={mode === value ? 'active' : ''}
            onClick={() => {
              setMode(value);
              setOtherId('');
            }}
          >
            {titles[value]}
          </button>
        ))}
      </div>
      <AsyncForm
        onClose={onClose}
        submitLabel="Post transaction"
        submit={async () => {
          if (lockDate && date <= lockDate) throw new Error(`This period is locked through ${lockDate}.`);
          let postingLines: JournalDraft['lines'];
          if (mode === 'journal') {
            postingLines = lines.map((line) => ({
              accountId: line.accountId,
              debit: minorInput(line.debit || '0'),
              credit: minorInput(line.credit || '0'),
              description: line.description || undefined,
            }));
            if (debit !== credit || debit <= 0n) throw new Error('Total debits and credits must be equal and greater than zero.');
          } else {
            const minor = minorInput(amount);
            if (minor <= 0) throw new Error('Amount must be greater than zero.');
            if (!cashId || !otherId || cashId === otherId) throw new Error('Choose two different posting accounts.');
            const from = mode === 'receipt' ? otherId : cashId;
            const to = mode === 'receipt' ? cashId : otherId;
            postingLines = [
              { accountId: to, debit: minor, credit: 0 },
              { accountId: from, debit: 0, credit: minor },
            ];
          }
          await onSave({ date, reference: reference.trim(), memo: memo.trim(), lines: postingLines });
        }}
      >
        <div className="ac-form-grid">
          <Field label="Business date">
            <input type="date" required value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
          <Field label="Reference">
            <input required maxLength={100} placeholder="e.g. RCPT-001" value={reference} onChange={(event) => setReference(event.target.value)} />
          </Field>
        </div>
        <Field label="Description">
          <input required maxLength={500} placeholder="What is this transaction for?" value={memo} onChange={(event) => setMemo(event.target.value)} />
        </Field>
        {mode !== 'journal' ? (
          <>
            <div className="ac-form-grid">
              <Field label={mode === 'transfer' ? 'From account' : mode === 'receipt' ? 'Deposit to' : 'Pay from'}>
                <select required value={cashId} onChange={(event) => setCashId(event.target.value)}>
                  <option value="">Choose cash or bank</option>
                  {cash.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.code} · {account.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={mode === 'transfer' ? 'To account' : mode === 'receipt' ? 'Income or other account' : 'Expense or other account'}>
                <select required value={otherId} onChange={(event) => setOtherId(event.target.value)}>
                  <option value="">Choose account</option>
                  {(mode === 'transfer' ? cash : other)
                    .filter((account) => account.id !== cashId)
                    .map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.code} · {account.name}
                      </option>
                    ))}
                </select>
              </Field>
            </div>
            <Field label="Amount · PKR">
              <input required inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value)} />
            </Field>
            <p className="ac-form-note">
              For credit invoices, bills, customer receipts or supplier payments, use the contact’s ledger so the control account and settlement stay in sync.
            </p>
          </>
        ) : (
          <div className="ac-journal-editor">
            <div className="ac-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Description</th>
                    <th className="ac-number">Debit · PKR</th>
                    <th className="ac-number">Credit · PKR</th>
                    <th>
                      <span className="ac-sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, index) => (
                    <tr key={line.key}>
                      <td>
                        <select
                          aria-label={`Account for line ${index + 1}`}
                          required
                          value={line.accountId}
                          onChange={(event) => updateLine(line.key, 'accountId', event.target.value)}
                        >
                          <option value="">Choose account</option>
                          {available.map((account) => (
                            <option key={account.id} value={account.id}>
                              {account.code} · {account.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          aria-label={`Description for line ${index + 1}`}
                          value={line.description}
                          onChange={(event) => updateLine(line.key, 'description', event.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Debit for line ${index + 1}`}
                          inputMode="decimal"
                          placeholder="0.00"
                          value={line.debit}
                          onChange={(event) => updateLine(line.key, 'debit', event.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Credit for line ${index + 1}`}
                          inputMode="decimal"
                          placeholder="0.00"
                          value={line.credit}
                          onChange={(event) => updateLine(line.key, 'credit', event.target.value)}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="ac-icon-button"
                          disabled={lines.length <= 2}
                          aria-label={`Remove line ${index + 1}`}
                          onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan={2}>Total</th>
                    <td className="ac-number">{money(Number(debit))}</td>
                    <td className="ac-number">{money(Number(credit))}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="ac-editor-footer">
              <button
                type="button"
                className="ac-text-button"
                onClick={() => setLines((current) => [...current, { key: crypto.randomUUID(), accountId: '', debit: '', credit: '', description: '' }])}
              >
                <Plus size={14} />
                Add line
              </button>
              <span className={debit === credit && debit > 0n ? 'ac-positive' : 'ac-muted'}>
                {debit === credit ? 'Balanced' : `Difference ${money(Number(debit - credit))}`}
              </span>
            </div>
          </div>
        )}
        <Alert tone="green">
          <span className="ac-posting-note">
            {titles[mode]}
            <ArrowRight size={14} />
            One balanced journal. No direct edits after posting.
          </span>
        </Alert>
      </AsyncForm>
    </Modal>
  );
}
