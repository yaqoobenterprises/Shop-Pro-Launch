import { useState } from 'react';
import type { AccountingWorkspaceProps, BookData, Document, Party } from './types';
import { settlement } from '../core/subledgers';
import { Alert, AsyncForm, Field, Modal } from './common';
import { minorInput, money, moneyInput, today } from './format';

export function AllocationForm({
  book,
  party,
  document,
  onSave,
  onClose,
}: {
  book: BookData;
  party: Party;
  document: Document;
  onSave: AccountingWorkspaceProps['onAllocate'];
  onClose: () => void;
}) {
  const isPayment = document.kind === 'receipt' || document.kind === 'payment';
  const [target, setTarget] = useState('');
  const [date, setDate] = useState(today());
  const remaining = settlement(book, document.id, today()).outstanding;
  const [amount, setAmount] = useState(moneyInput(remaining));

  const options = book.documents.filter(
    (item) =>
      item.partyId === party.id &&
      item.status === 'posted' &&
      (isPayment ? ['invoice', 'bill'].includes(item.kind) : ['receipt', 'payment'].includes(item.kind)) &&
      settlement(book, item.id, today()).outstanding > 0,
  );

  return (
    <Modal title="Allocate payment" description={`${document.reference} · Remaining ${money(remaining)} PKR`} onClose={onClose}>
      <AsyncForm
        onClose={onClose}
        submitLabel="Save allocation"
        submit={async () => {
          const minor = minorInput(amount);
          if (minor <= 0) throw new Error('Allocation must be greater than zero.');
          await onSave({ documentId: isPayment ? target : document.id, paymentId: isPayment ? document.id : target, amount: minor, date });
        }}
      >
        {!options.length && (
          <Alert>
            There are no matching {isPayment ? 'outstanding documents' : 'unallocated payments'}. Post the {isPayment ? 'invoice or bill' : 'payment'} first,
            then return here.
          </Alert>
        )}
        <Field label={isPayment ? 'Document to settle' : 'Payment to allocate'}>
          <select required value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value="">Choose {isPayment ? 'document' : 'payment'}</option>
            {options.map((item) => (
              <option key={item.id} value={item.id}>
                {item.reference} · {money(settlement(book, item.id, today()).outstanding)} PKR remaining
              </option>
            ))}
          </select>
        </Field>
        <Field label="Allocation date">
          <input type="date" required min={document.date} value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Amount · PKR">
          <input required inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Field>
      </AsyncForm>
    </Modal>
  );
}
