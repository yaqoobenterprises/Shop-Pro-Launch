import { useState } from 'react';
import { formatPaisa } from '../../lib/money';
import {
  reverseInventoryDocument, reverseInventoryPayment, type InventoryPayment, type InventoryDocument,
} from '../../services/inventoryService';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { documentLabels } from './InventoryDocumentForm';
import { useInventoryPosting } from './useInventoryPosting';

export type ReversalTarget = { kind: 'document'; record: InventoryDocument }
  | { kind: 'payment'; record: InventoryPayment; accountName: string };

export function InventoryReversalDialog({ shop, target, isSale, onClose, onReversed }: {
  shop: string; target: ReversalTarget; isSale: boolean; onClose: () => void; onReversed: (message: string) => void;
}) {
  const [reason, setReason] = useState('');
  const isDocument = target.kind === 'document';
  const label = isDocument ? documentLabels[target.record.kind].toLowerCase() : (isSale ? 'receipt' : 'payment');
  const { busy, pending, error, submit } = useInventoryPosting<{ reason: string; paymentRevision: number }>(
    `inventory:${shop}:reverse:${target.kind}:${target.record.id}`,
    (key, input) => isDocument
      ? reverseInventoryDocument(shop, key, target.record.id, input.reason, input.paymentRevision)
      : reverseInventoryPayment(shop, key, target.record.id, input.reason),
    () => onReversed(isDocument ? 'Inventory document reversed' : 'Payment reversed'),
  );

  return <Modal isOpen isBusy={busy} onClose={onClose} title={`Reverse ${label}`}>
    <form className="inventory-form" onSubmit={event => {
      event.preventDefault();
      if (pending) { void submit(); return; }
      if (!reason.trim()) return;
      void submit({ reason: reason.trim(), paymentRevision: isDocument ? target.record.payment_revision : 0 });
    }}>
      {isDocument && target.record.kind === 'use' ? <p>Restore the quantities and carrying cost to stock.</p> : isDocument
        ? <><p>This reverses the original stock entries and clears the outstanding balance. The original document stays in history.</p>
          {target.record.paid_paisa > 0 && <p>It also reverses {formatPaisa(target.record.paid_paisa)} across the original payment accounts.</p>}
          <p className="text-sm text-secondary">Use this to correct a posting. If money moved, the reversal should reflect the money returned.</p></>
        : <><p>This reverses {formatPaisa(target.record.amount_paisa)} in {target.accountName} and reopens that amount on the {isSale ? 'sale' : 'bill'}.</p>
          <p className="text-sm text-secondary">Use this when correcting a payment or recording money that has already been returned.</p></>}
      {pending ? <p>Retry using the same posting reference.</p> : <label className="settings-field">Reason for reversal
        <textarea value={reason} onChange={event => setReason(event.target.value)} maxLength={500} rows={3} required />
      </label>}
      {error && <p className="inventory-error" role="alert">{error}</p>}
      <div className="inventory-actions">
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="danger" isLoading={busy} disabled={!pending && !reason.trim()}>
          {pending ? 'Retry reversal' : `Reverse ${label}`}
        </Button>
      </div>
    </form>
  </Modal>;
}
