import { useState } from 'react';
import type { AccountingWorkspaceProps, Journal } from './types';
import { Alert, AsyncForm, Field, Modal } from './common';
import { today } from './format';

export function ReverseJournalForm({
  journal,
  onSave,
  onClose,
}: {
  journal: Journal;
  onSave: AccountingWorkspaceProps['onReverseJournal'];
  onClose: () => void;
}) {
  const [date, setDate] = useState(today());
  const [reason, setReason] = useState('');

  return (
    <Modal
      title={`Reverse ${journal.reference}`}
      description="The original remains in the journal. A new entry offsets its debits and credits."
      onClose={onClose}
    >
      <AsyncForm onClose={onClose} submitLabel="Post reversal" submit={() => onSave(journal.id, date, reason.trim())}>
        <Alert>
          For linked invoices, bills or payments, the system also protects settlement history. Allocated documents may require additional corrections first.
        </Alert>
        <Field label="Reversal date">
          <input type="date" required value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Reason">
          <textarea required rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
      </AsyncForm>
    </Modal>
  );
}
