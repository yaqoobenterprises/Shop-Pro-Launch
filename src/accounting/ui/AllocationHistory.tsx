import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { AccountingWorkspaceProps, Allocation, BookData } from './types';
import { Alert, AsyncForm, Badge, Field, Modal } from './common';
import { dateLabel, money, today } from './format';

export function AllocationHistory({
  book,
  partyId,
  asOf,
  onReverse,
}: {
  book: BookData;
  partyId: string;
  asOf: string;
  onReverse?: AccountingWorkspaceProps['onReverseAllocation'];
}) {
  const [reversing, setReversing] = useState<Allocation>();
  const documents = new Map(book.documents.filter((document) => document.partyId === partyId).map((document) => [document.id, document]));
  const rows = book.allocations
    .filter((allocation) => documents.has(allocation.documentId) && allocation.date <= asOf)
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!rows.length) return null;
  return (
    <section className="ac-panel ac-section-gap">
      <div className="ac-panel-heading">
        <div>
          <h2>Allocation history</h2>
          <p>Payments linked to documents, including dated reversals</p>
        </div>
      </div>
      <div className="ac-table-scroll">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Document</th>
              <th>Payment</th>
              <th className="ac-number">Amount · PKR</th>
              <th>Status</th>
              <th>
                <span className="ac-sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((allocation) => {
              const reversed = allocation.voidedDate && allocation.voidedDate <= asOf;
              return (
                <tr key={allocation.id}>
                  <td>{dateLabel(allocation.date)}</td>
                  <td>{documents.get(allocation.documentId)?.reference}</td>
                  <td>{documents.get(allocation.paymentId)?.reference}</td>
                  <td className="ac-number">{money(allocation.amount)}</td>
                  <td>
                    <Badge tone={reversed ? 'neutral' : 'green'}>{reversed ? 'Reversed' : 'Active'}</Badge>
                    {reversed && (
                      <span className="ac-cell-secondary">
                        {dateLabel(allocation.voidedDate || '')} · {allocation.voidReason}
                      </span>
                    )}
                  </td>
                  <td>
                    {!allocation.voidedDate && onReverse && (
                      <button className="ac-text-button" onClick={() => setReversing(allocation)}>
                        <RotateCcw size={12} />
                        Reverse allocation
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {reversing && onReverse && <ReverseAllocationForm allocation={reversing} onSave={onReverse} onClose={() => setReversing(undefined)} />}
    </section>
  );
}
function ReverseAllocationForm({
  allocation,
  onSave,
  onClose,
}: {
  allocation: Allocation;
  onSave: NonNullable<AccountingWorkspaceProps['onReverseAllocation']>;
  onClose: () => void;
}) {
  const [date, setDate] = useState(today());
  const [reason, setReason] = useState('');
  return (
    <Modal
      title="Reverse allocation"
      description="Reopen the document balance and the unallocated payment. The original allocation stays in the audit history."
      onClose={onClose}
    >
      <AsyncForm onClose={onClose} submitLabel="Reverse allocation" submit={() => onSave(allocation.id, date, reason.trim())}>
        <Alert>This changes the settlement link only. The payment and its journal remain recorded.</Alert>
        <Field label="Reversal date">
          <input type="date" required min={allocation.date} value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Reason">
          <textarea required rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
      </AsyncForm>
    </Modal>
  );
}
