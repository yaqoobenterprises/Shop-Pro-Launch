import { getKarachiBusinessDate } from '../../lib/dates';
import { loadSampleCatalog, loadSampleDetail, loadSampleDocuments } from '../inventory/inventorySample';
import type { PartyContact, PartyDocument, PartyPage, PartyPayment, PartyStatement } from '../../types/parties';
import type { InventoryDocument } from '../../services/inventoryService';

function stockDocument(source: InventoryDocument): PartyDocument {
  return {
    id: source.id, kind: source.kind === 'sale' ? 'SALE' : 'BILL', date: source.business_date,
    dueDate: source.due_date, reference: source.reference || '#' + source.document_number,
    amountMinor: String(source.total_paisa), remainingMinor: String(source.due_paisa),
    createdAt: source.business_date, note: source.note || '', voidedAt: source.reversed_on, voidReason: source.reversal_reason,
    stockLinked: true, stockAppliedMinor: '0',
  };
}

const sampleAdvances: Record<string, string> = { ali: '220000', 'paper-mill': '350000' };

async function sampleStatement(shop: string, id: string): Promise<PartyStatement> {
  const { parties } = await loadSampleCatalog();
  const source = parties.find(party => party.id === id);
  if (!source) throw new Error('Sample contact unavailable.');
  const { documents: rows } = await loadSampleDocuments(shop, 'activity', 0, id);
  const documents = rows.map(stockDocument);
  const date = getKarachiBusinessDate();
  const basis = {
    dueMinor: String(rows.reduce((sum, row) => sum + row.due_paisa, 0)),
    advanceMinor: sampleAdvances[id] || '0',
    overdueMinor: String(rows.reduce((sum, row) => sum + (row.due_date && row.due_date < date ? row.due_paisa : 0), 0)),
  };
  const contact: PartyContact = {
    ...basis, id, name: source.name, phone: '', notes: '', active: true, version: 1,
    kind: source.kind === 'customer' ? 'CUSTOMER' : 'SUPPLIER',
  };
  const payments: PartyPayment[] = rows.flatMap(row => row.paid_paisa ? [{
    id: row.id + '-receipt', date: row.business_date, createdAt: row.business_date, reference: row.reference || '',
    note: '', amountMinor: String(row.paid_paisa), remainingMinor: '0', opening: false,
    accountName: 'Cash Drawer', accountId: 'cash', stockDocumentId: row.id, voidedAt: null, voidReason: null,
  }] : []);
  if (sampleAdvances[id]) payments.push({
    id: id + '-advance', date, createdAt: date, reference: 'Opening advance', amountMinor: basis.advanceMinor,
    remainingMinor: basis.advanceMinor, note: '', opening: true, accountName: null, accountId: null,
    stockDocumentId: null, voidedAt: null, voidReason: null,
  });
  return {
    contact, summary: basis, documents, payments, documentsMore: false, paymentsMore: false,
    documentsCursor: null, paymentsCursor: null, asOf: date,
  };
}

export const partySample = {
  statement: sampleStatement,
  async list(shop: string, filters: Record<string, unknown>): Promise<PartyPage> {
    const { parties } = await loadSampleCatalog();
    const contacts = (await Promise.all(parties.map(party => sampleStatement(shop, party.id))))
      .map(row => row.contact).filter(party => party.kind === filters.kind);
    const total = (field: 'dueMinor' | 'advanceMinor' | 'overdueMinor') =>
      contacts.reduce((sum, contact) => sum + BigInt(contact[field]), 0n).toString();
    return {
      summary: { contacts: String(contacts.length), dueMinor: total('dueMinor'), advanceMinor: total('advanceMinor'), overdueMinor: total('overdueMinor') },
      rows: filters.state === 'archived' ? [] : contacts.filter(contact =>
        contact.name.toLowerCase().includes(String(filters.search || '').trim().toLowerCase()) &&
        (filters.scope !== 'unpaid' || BigInt(contact.dueMinor) > 0n) &&
        (filters.scope !== 'overdue' || BigInt(contact.overdueMinor) > 0n)),
      hasMore: false, cursor: null, asOf: getKarachiBusinessDate(),
    };
  },
  detail: loadSampleDetail,
};
