import { useState } from 'react';

import type { Account, AccountingWorkspaceProps, Party, DocumentDraft } from './types';

import { Alert, AsyncForm, Field, Modal } from './common';

import { minorInput, today } from './format';

export function AccountForm({
  account,
  accounts,
  onSave,
  onClose,
}: {
  account?: Account;
  accounts: Account[];
  onSave: AccountingWorkspaceProps['onSaveAccount'];
  onClose: () => void;
}) {
  const [code, setCode] = useState(account?.code || '');
  const [name, setName] = useState(account?.name || '');
  const [type, setType] = useState<Account['type']>(account?.type || 'expense');
  const [parentId, setParentId] = useState(account?.parentId || '');
  const [posting, setPosting] = useState(account?.posting ?? true);
  const [cash, setCash] = useState(account?.cash ?? false);
  const [active, setActive] = useState(account?.active ?? true);
  const [cashFlowCategory, setCashFlowCategory] = useState<Account['cashFlowCategory']>(account ? account.cashFlowCategory : 'operating');

  return (
    <Modal
      title={account ? 'Edit account' : 'New account'}
      description="Each account has one unique code. Used accounts stay in the audit history."
      onClose={onClose}
    >
      <AsyncForm
        onClose={onClose}
        submitLabel="Save account"
        submit={async () => {
          if (accounts.some((item) => item.code === code.trim() && item.id !== account?.id)) throw new Error('This account code is already in use.');

          if (parentId === account?.id) throw new Error('An account cannot be its own parent.');

          await onSave({
            ...account,
            id: account?.id || crypto.randomUUID(),
            code: code.trim(),
            name: name.trim(),
            type,
            parentId: parentId || undefined,
            posting,
            cash,
            active,
            cashFlowCategory,
          });
        }}
      >
        <div className="ac-form-grid">
          <Field label="Account code" hint="4 to 8 digits, unique in this book">
            <input required maxLength={8} pattern="[0-9]{4,8}" value={code} onChange={(event) => setCode(event.target.value)} />
          </Field>
          <Field label="Account type">
            <select
              value={type}
              disabled={!!account?.control}
              onChange={(event) => {
                setType(event.target.value as Account['type']);
                setParentId('');
                if (event.target.value !== 'asset') setCash(false);
              }}
            >
              {(['asset', 'liability', 'equity', 'income', 'expense'] as const).map((value) => (
                <option key={value} value={value}>
                  {value[0].toUpperCase() + value.slice(1)}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="Account name">
          <input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Parent account">
          <select value={parentId} onChange={(event) => setParentId(event.target.value)}>
            <option value="">No parent · top level</option>
            {accounts
              .filter((item) => !item.posting && item.type === type && item.id !== account?.id)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} · {item.name}
                </option>
              ))}
          </select>
        </Field>

        <Field label="Cash flow classification">
          <select value={cashFlowCategory || ''} onChange={(event) => setCashFlowCategory((event.target.value || undefined) as Account['cashFlowCategory'])}>
            <option value="">Automatic / not specified</option>
            <option value="operating">Operating</option>
            <option value="investing">Investing</option>
            <option value="financing">Financing</option>
          </select>
        </Field>

        <label className="ac-check">
          <input type="checkbox" checked={posting} disabled={!!account?.control} onChange={(event) => setPosting(event.target.checked)} />
          Allow transactions to post to this account
        </label>
        <label className="ac-check">
          <input type="checkbox" checked={cash} disabled={type !== 'asset' || !!account?.control} onChange={(event) => setCash(event.target.checked)} />
          Cash, bank or digital wallet
        </label>
        {account && (
          <label className="ac-check">
            <input type="checkbox" checked={active} disabled={!!account.control} onChange={(event) => setActive(event.target.checked)} />
            Active account
          </label>
        )}

        {account?.control && <Alert>This control account is maintained through customer or supplier documents.</Alert>}
      </AsyncForm>
    </Modal>
  );
}

export function PartyForm({ party, onSave, onClose }: { party?: Party; onSave: AccountingWorkspaceProps['onSaveParty']; onClose: () => void }) {
  const [name, setName] = useState(party?.name || '');
  const [code, setCode] = useState(party?.code || '');
  const [kind, setKind] = useState<Party['kind']>(party?.kind || 'customer');
  const [email, setEmail] = useState(party?.email || '');
  const [phone, setPhone] = useState(party?.phone || '');

  return (
    <Modal title={party ? 'Edit contact' : 'New contact'} description="Keep all documents, payments and outstanding balances in one ledger." onClose={onClose}>
      <AsyncForm
        onClose={onClose}
        submitLabel="Save contact"
        submit={async () =>
          onSave({
            id: party?.id || crypto.randomUUID(),
            code: code.trim(),
            name: name.trim(),
            kind,
            email: email.trim() || undefined,
            phone: phone.trim() || undefined,
          })
        }
      >
        <div className="ac-form-grid">
          <Field label="Contact code">
            <input required maxLength={20} value={code} placeholder="e.g. C-001" onChange={(event) => setCode(event.target.value)} />
          </Field>
          <Field label="Contact type">
            <select value={kind} disabled={!!party} onChange={(event) => setKind(event.target.value as Party['kind'])}>
              <option value="customer">Customer</option>
              <option value="supplier">Supplier</option>
            </select>
          </Field>
        </div>
        <Field label="Name">
          <input required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Email">
          <input type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
        </Field>
        <Field label="Phone">
          <input type="tel" maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} />
        </Field>
      </AsyncForm>
    </Modal>
  );
}

export function DocumentForm({
  party,
  accounts,
  onSave,
  onClose,
  initialPayment = false,
}: {
  party: Party;
  accounts: Account[];
  onSave: AccountingWorkspaceProps['onCreateDocument'];
  onClose: () => void;
  initialPayment?: boolean;
}) {
  const [isPayment, setIsPayment] = useState(initialPayment);
  const [date, setDate] = useState(today());
  const [dueDate, setDueDate] = useState(today());
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');

  const kind: DocumentDraft['kind'] = party.kind === 'customer' ? (isPayment ? 'receipt' : 'invoice') : isPayment ? 'payment' : 'bill';
  const label = kind[0].toUpperCase() + kind.slice(1);

  const options = accounts.filter(
    (account) =>
      account.active &&
      account.posting &&
      !account.control &&
      (isPayment ? account.cash : party.kind === 'customer' ? account.type === 'income' : ['expense', 'asset'].includes(account.type) && !account.cash),
  );

  return (
    <Modal
      title={`${label} · ${party.name}`}
      description={
        isPayment ? 'Record the payment, then allocate it to outstanding documents.' : 'The document posts to the contact’s control account automatically.'
      }
      onClose={onClose}
    >
      <div className="ac-tab-row ac-entry-tabs">
        <button
          className={!isPayment ? 'active' : ''}
          onClick={() => {
            setIsPayment(false);
            setAccountId('');
          }}
        >
          {party.kind === 'customer' ? 'Invoice' : 'Bill'}
        </button>
        <button
          className={isPayment ? 'active' : ''}
          onClick={() => {
            setIsPayment(true);
            setAccountId('');
          }}
        >
          {party.kind === 'customer' ? 'Receipt' : 'Payment'}
        </button>
      </div>
      <AsyncForm
        onClose={onClose}
        submitLabel={`Post ${kind}`}
        submit={async () => {
          const total = minorInput(amount);
          if (total <= 0) throw new Error('Amount must be greater than zero.');
          await onSave({
            kind,
            partyId: party.id,
            date,
            dueDate: isPayment ? undefined : dueDate,
            reference: reference.trim(),
            description: description.trim(),
            total,
            accountId,
          });
        }}
      >
        <div className="ac-form-grid">
          <Field label="Business date">
            <input type="date" required value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
          {!isPayment && (
            <Field label="Due date">
              <input type="date" required min={date} value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
            </Field>
          )}
        </div>
        <Field label="Reference">
          <input required maxLength={100} value={reference} onChange={(event) => setReference(event.target.value)} />
        </Field>
        <Field label="Description">
          <input required maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} />
        </Field>
        <Field label={isPayment ? 'Cash or bank account' : party.kind === 'customer' ? 'Income account' : 'Expense or asset account'}>
          <select required value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            <option value="">Choose account</option>
            {options.map((account) => (
              <option key={account.id} value={account.id}>
                {account.code} · {account.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount · PKR">
          <input required inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Field>
      </AsyncForm>
    </Modal>
  );
}
