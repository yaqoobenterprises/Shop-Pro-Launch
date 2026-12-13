import { getKarachiBusinessDate } from '../../lib/dates';
import { minorUnitsToDecimal } from '../../lib/decimalMoney';
import { getSecurityPrincipal, requireOrganization } from '../../lib/security';
import { getSupabaseClient } from '../../lib/supabase';
import { csvDecimal, exportToCSV } from '../../lib/utils';
import { requireAuthoritativeCloudRead } from '../../services/ledgerReadPolicy';

export interface PartyLedgerCursor {
  id: string;
  date: string;
  recordedAt: string;
  eventOrder: number;
  documentOrder: string;
}

export interface PartyLedgerEntry extends PartyLedgerCursor {
  description: string;
  source: string;
  sourceId: string;
  stockDocumentId: string | null;
  creditDocumentId: string | null;
  partyPaymentId: string | null;
  reference: string | null;
  note: string | null;
  dueDate: string | null;
  account: string | null;
  status: string;
  amountMinor: string;
  dueChangeMinor: string;
  advanceChangeMinor: string;
  cashMinor: string;
  runningDueMinor: string;
  runningAdvanceMinor: string;
}

export interface PartyLedgerPage {
  accountNumber: string;
  controlNumber: string;
  rows: PartyLedgerEntry[];
  hasMore: boolean;
}

const isInteger = (value: unknown): value is string => typeof value === 'string' && /^-?\d+$/.test(value);

function isEntry(value: unknown): value is PartyLedgerEntry {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<PartyLedgerEntry>;
  return [row.id, row.date, row.recordedAt, row.description, row.source, row.sourceId, row.status]
    .every(item => typeof item === 'string' && item.length > 0)
    && Number.isSafeInteger(row.eventOrder)
    && [row.documentOrder, row.amountMinor, row.dueChangeMinor, row.advanceChangeMinor,
      row.cashMinor, row.runningDueMinor, row.runningAdvanceMinor].every(isInteger)
    && [row.stockDocumentId, row.creditDocumentId, row.partyPaymentId, row.reference,
      row.note, row.dueDate, row.account].every(item => item === null || typeof item === 'string');
}

export async function loadPartyLedgerHistory(shop: string, partyId: string, after?: PartyLedgerCursor): Promise<PartyLedgerPage> {
  const principal = requireOrganization(shop);
  await requireAuthoritativeCloudRead(principal, 'transaction history');
  const { data, error } = await getSupabaseClient().rpc('shop_subledger_read', {
    p_org: shop, p_party: partyId, p_query: after ? { after } : {},
  });
  const current = getSecurityPrincipal();
  if (current?.id !== principal.id || current.organizationId !== shop || current.role !== principal.role) {
    throw new Error('Sign in again to view this ledger.');
  }
  if (error) {
    if (error.code === '42501') throw new Error('Owner or manager access is required to view this ledger.');
    throw new Error('Transaction history could not load. Reconnect and try again.');
  }
  const page = data as Partial<PartyLedgerPage> | null;
  if (!page || typeof page.accountNumber !== 'string' || typeof page.controlNumber !== 'string' ||
    !Array.isArray(page.rows) || !page.rows.every(isEntry) || typeof page.hasMore !== 'boolean' ||
    (page.hasMore && page.rows.length === 0) || new Set(page.rows.map(row => row.id)).size !== page.rows.length) {
    throw new Error('Transaction history could not be verified.');
  }
  return { accountNumber: page.accountNumber, controlNumber: page.controlNumber, rows: page.rows, hasMore: page.hasMore };
}

export function partyLedgerCursor({ id, date, recordedAt, eventOrder, documentOrder }: PartyLedgerEntry): PartyLedgerCursor {
  return { id, date, recordedAt, eventOrder, documentOrder };
}

export async function exportPartyLedgerHistory(shop: string, partyId: string, customer: boolean) {
  const rows: PartyLedgerEntry[] = [];
  const seen = new Set<string>();
  let page = await loadPartyLedgerHistory(shop, partyId);
  const { accountNumber, controlNumber } = page;

  for (;;) {
    for (const row of page.rows) {
      if (seen.has(row.id)) throw new Error('The complete ledger could not be verified. Try exporting again.');
      seen.add(row.id);
      rows.push(row);
    }
    if (!page.hasMore) break;
    const tail = page.rows.at(-1);
    if (!tail) throw new Error('The complete ledger could not be verified. Try exporting again.');
    page = await loadPartyLedgerHistory(shop, partyId, partyLedgerCursor(tail));
    if (page.accountNumber !== accountNumber || page.controlNumber !== controlNumber) {
      throw new Error('The account changed during the export. Try again.');
    }
  }

  const decimal = (minor: string) => csvDecimal(minorUnitsToDecimal(BigInt(minor)));
  exportToCSV(
    customer ? 'shop_pro_customer_ledger' : 'shop_pro_supplier_ledger',
    ['Account code', 'Control account', 'Date', 'Transaction', 'Reference', 'Source', 'Status',
      'Due date', 'Payment account', 'Amount', 'Change in due', customer ? 'Cash received' : 'Cash paid',
      'Change in advances', 'Running due', 'Running advance', 'Note', 'Source ID', 'Entry ID'],
    rows.map(row => [accountNumber, controlNumber, row.date, row.description, row.reference ?? '', row.source, row.status,
      row.dueDate ?? '', row.account ?? '', decimal(row.amountMinor), decimal(row.dueChangeMinor), decimal(row.cashMinor),
      decimal(row.advanceChangeMinor), decimal(row.runningDueMinor), decimal(row.runningAdvanceMinor), row.note ?? '', row.sourceId, row.id]),
    getKarachiBusinessDate(),
  );
}

