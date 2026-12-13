import { getKarachiBusinessDate } from '../../lib/dates';
import { minorUnitsToDecimal } from '../../lib/decimalMoney';
import { exportToCSV } from '../../lib/utils';
import { partyService } from '../../services/partyService';
import type { PartyStatement } from '../../types/parties';

export async function exportPartyLedger(shop: string, initial: PartyStatement, sample: boolean) {
  const partyId = initial.contact.id;
  const statement = sample ? initial : await partyService.statement(shop, partyId);
  const documents = [...statement.documents], payments = [...statement.payments];
  if (!sample) {
    let documentsCursor = statement.documentsCursor;
    let paymentsCursor = statement.paymentsCursor;
    while (documentsCursor || paymentsCursor) {
      const next = await partyService.statement(shop, partyId, {
        ...(documentsCursor && { documentsAfter: documentsCursor }),
        ...(paymentsCursor && { paymentsAfter: paymentsCursor }),
      });
      if (documentsCursor) {
        documents.push(...next.documents);
        if (next.documentsCursor?.id === documentsCursor.id) throw new Error('Document pages could not be verified.');
        documentsCursor = next.documentsCursor;
      }
      if (paymentsCursor) {
        payments.push(...next.payments);
        if (next.paymentsCursor?.id === paymentsCursor.id) throw new Error('Payment pages could not be verified.');
        paymentsCursor = next.paymentsCursor;
      }
    }
  }

  const contact = statement.contact;
  const decimal = (minor: string) => minorUnitsToDecimal(BigInt(minor));
  const rows = [
    ...documents.map(record => [
      record.date, contact.name, record.kind === 'SALE' ? 'Sale' : record.kind === 'BILL' ? 'Bill' : 'Opening balance',
      record.reference, record.note, record.dueDate || '', '', decimal(record.amountMinor),
      record.voidedAt ? '' : decimal(record.remainingMinor), '', record.voidedAt ? 'Cancelled' : 'Posted', record.voidReason || '',
      record.id,
    ]),
    ...payments.map(record => [
      record.date, contact.name, record.opening ? 'Opening advance' : contact.kind === 'CUSTOMER' ? 'Receipt' : 'Payment',
      record.reference, record.note, '', record.accountName || '', decimal(record.amountMinor), '',
      record.voidedAt ? '' : decimal(record.remainingMinor), record.voidedAt ? 'Cancelled' : 'Posted', record.voidReason || '', record.id,
    ]),
  ].sort((first, second) => second[0].localeCompare(first[0]));
  exportToCSV(contact.kind === 'CUSTOMER' ? 'shop_pro_customer_ledger' : 'shop_pro_supplier_ledger',
    ['Date', 'Contact', 'Record', 'Reference', 'Note', 'Due date', 'Account', 'Amount', 'Outstanding', 'Unapplied advance', 'Status', 'Cancellation reason', 'Record ID'],
    rows, getKarachiBusinessDate());
}

