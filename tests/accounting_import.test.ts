import { webcrypto } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { accountLedger, assertBook, emptyBook, profitAndLoss, trialBalance } from '../src/accounting/core';
import { applyLegacyImport, parseLegacyCsv, preservedSourceDrafts, previewLegacyImport } from '../src/accounting/import';
import type { LegacySupplement } from '../src/accounting/import';

beforeAll(() => vi.stubGlobal('crypto', webcrypto));
const headers = ['ID', 'Business Date', 'Device Time', 'Type', 'Category', 'Amount (PKR)', 'Raw Text', 'Status', 'Void Reason', 'Created By', 'Account ID', 'Account', 'Adjustment Direction'];
const cash = '10000000-0000-4000-8000-000000000001', bank = '10000000-0000-4000-8000-000000000002';
const source = (id: string, type = 'income', category = 'Typing', amount = '100.29', accountId = cash, status = 'active') => ({
  ID: id, 'Business Date': '2026-07-01', 'Device Time': '2026-07-01T10:00:00Z', Type: type, Category: category, 'Amount (PKR)': amount,
  'Raw Text': `'-raw, "${id}"\noriginal text`, Status: status, 'Void Reason': status === 'voided' ? 'Original reason' : '', 'Created By': 'Private proprietor',
  'Account ID': accountId, Account: accountId === cash ? 'Cash wallet' : 'Bank', 'Adjustment Direction': '',
});
const csv = (rows: Record<string, string>[]) => [headers, ...rows.map(item => headers.map(key => item[key]))].map(row => row.map(value => `"${value.replaceAll('"', '""')}"`).join(',')).join('\r\n');
const options = { acknowledgeIncompleteCashbook: true };

describe('conservative, lossless legacy migration', () => {
  it('parses quoted commas, quotes, newlines and BOM without changing source strings', () => {
    const rows = [source('a'), source('b', 'expense', 'Shop supplies', '20.03')];
    expect(parseLegacyCsv(`\ufeff${csv(rows)}\r\n`)).toEqual(rows);
    expect(() => parseLegacyCsv('ID,Amount\n1,1')).toThrow(/columns/);
    expect(() => parseLegacyCsv(`${csv(rows)}\n"unterminated`)).toThrow(/unterminated/);
  });

  it('archives void records without inventing reverse postings or unresolved classifications', async () => {
    const rows = [source('a'), source('b', 'expense', 'Shop supplies', '20.03'), source('void', 'income', '', '999.00', cash, 'voided')];
    const preview = await previewLegacyImport(csv(rows), options);
    expect(preview.blocked).toBe(false); expect(preview.summary).toMatchObject({ totalRows: 3, activeRows: 2, voidRows: 1, stagedJournals: 2, sourceCashNet: 8026, stagedCashNet: 8026, completeSource: false });
    expect(preview.archive.rows).toEqual(rows); expect(preview.rows[2].journalId).toBeUndefined();
    const book = applyLegacyImport(emptyBook(), preview);
    expect(trialBalance(book).balanced).toBe(true); expect(profitAndLoss(book).netProfit).toBe(8026);
    expect(book.importArchives?.[0].rows[0]['Raw Text']).toBe(rows[0]['Raw Text']);
    expect(() => assertBook(book)).not.toThrow();
  });

  it('requires individual Home decisions and explicit approved ambiguous category mappings', async () => {
    const text = csv([source('home', 'expense', 'Home', '5.00'), source('other', 'income', 'Etc'), source('paper', 'expense', 'Paper Stock Purchase', '20.03')]);
    const before = await previewLegacyImport(text, options);
    expect(before.summary.unresolvedRows).toBe(3); expect(before.blocked).toBe(true);
    expect(() => applyLegacyImport(emptyBook(), before)).toThrow(/blocker/);
    const mapped = await previewLegacyImport(text, { ...options, rowMappings: { home: 'coa-3200' }, categoryMappings: { 'income:Etc': 'coa-4190', 'expense:Paper Stock Purchase': 'coa-5100' } });
    expect(mapped.blocked).toBe(false); expect(mapped.rows.find(row => row.sourceId === 'home')?.counterpartAccountId).toBe('coa-3200');
    expect(profitAndLoss(applyLegacyImport(emptyBook(), mapped)).netProfit).toBe(8026);
  });

  it('preserves approved original expenses with an explicit account flag and source review provenance', async () => {
    const rows = [source('approved-home', 'expense', 'Home', '5.00')];
    const preview = await previewLegacyImport(csv(rows), { ...options, categoryMappings: { 'expense:Home': 'coa-5950' } });
    expect(preview.blocked).toBe(false); expect(preview.summary).toMatchObject({ unresolvedRows: 0, pendingReviewRows: 1 });
    expect(preview.accounts.find(account => account.id === 'coa-5950')).toMatchObject({ type: 'expense', reviewRequired: true });
    expect(preview.issues.find(issue => issue.code === 'preserved-classification-review')?.severity).toBe('warning');
    const provenance = JSON.parse(preview.archive.rows.find(row => row.kind === 'pending-accounting-review')!.json);
    expect(provenance.records).toEqual([{ sourceId: 'approved-home', accountId: 'coa-5950' }]);
    const book = applyLegacyImport(emptyBook(), preview);
    expect(profitAndLoss(book)).toMatchObject({ totalExpenses: 500, netProfit: -500 });
    expect(() => assertBook(book)).not.toThrow();
    expect(book.importArchives?.[0].rows[0]).toEqual(rows[0]);
  });

  it('refuses to claim a CSV-only account balance as an authoritative reconciliation', async () => {
    const preview = await previewLegacyImport(csv([source('a')]));
    expect(preview.blocked).toBe(true); expect(preview.issues.some(issue => issue.code === 'incomplete-cashbook-source' && issue.severity === 'error')).toBe(true);
  });

  it('blocks duplicate identities, invalid dates, extra precision and unknown transaction types without dropping rows', async () => {
    const invalidDate = { ...source('date'), 'Business Date': '2026-02-30' };
    const preview = await previewLegacyImport(csv([source('same'), source('same'), source('precision', 'income', 'Typing', '1.001'), invalidDate, source('adjustment', 'adjustment', 'Unknown')]), options);
    expect(preview.summary).toMatchObject({ totalRows: 5, duplicateRows: 1, unresolvedRows: 4 });
    expect(preview.archive.rows).toHaveLength(5); expect(preview.blocked).toBe(true);
    expect(preview.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(['duplicate-source', 'invalid-source', 'unsupported-type']));
  });

  it('blocks future and pre-1900 source postings while retaining every original row in the private archive', async () => {
    const rows = [{ ...source('future'), 'Business Date': '2099-01-01' }, { ...source('ancient'), 'Business Date': '1899-12-31' }];
    const preview = await previewLegacyImport(csv(rows), options);
    expect(preview.blocked).toBe(true); expect(preview.summary.unresolvedRows).toBe(2);
    expect(preview.journals).toHaveLength(0); expect(preview.archive.rows).toEqual(rows);
    expect(preview.issues.filter(issue => issue.code === 'invalid-source')).toHaveLength(2);
  });

  it('imports the same file idempotently and rejects overlapping different files', async () => {
    const original = await previewLegacyImport(csv([source('a')]), options);
    const same = await previewLegacyImport(csv([source('a')]), options);
    expect(original.fileHash).toBe(same.fileHash);
    const book = applyLegacyImport(emptyBook(), original);
    expect(applyLegacyImport(book, same)).toBe(book);
    const overlapping = await previewLegacyImport(csv([source('a'), source('b')]), { ...options, accounts: book.accounts });
    expect(() => applyLegacyImport(book, overlapping)).toThrow(/Overlapping/);
    expect(() => applyLegacyImport({ ...emptyBook(), lockDate: '2026-07-31' }, original)).toThrow(/locked/);
  });

  it('supplements omitted transfers and matches both original bank balances without changing financial records', async () => {
    const rows = [source('sale'), source('expense', 'expense', 'Shop supplies', '20.03', bank), source('void', 'income', '', '1.00', cash, 'voided')];
    const supplement: LegacySupplement = {
      paymentAccounts: [{ id: cash, name: 'Cash wallet', opening_balance: 0, balance_paisa: 9029 }, { id: bank, name: 'Bank', opening_balance: 0, balance_paisa: -1003 }],
      transfers: [{ id: 'transfer', date: '2026-07-02', notes: 'Cash deposited', amount: '10.00', status: 'ACTIVE', from_account_id: cash, to_account_id: bank, created_at: '2026-07-02T10:00:00Z' }],
      movements: [{ id: 'm1', account_id: cash, amount_paisa: 10029 }, { id: 'm2', account_id: cash, amount_paisa: -1000 }, { id: 'm3', account_id: bank, amount_paisa: -2003 }, { id: 'm4', account_id: bank, amount_paisa: 1000 }],
      transactions: rows.map(row => ({ id: row.ID, business_date: row['Business Date'], account_id: row['Account ID'], amount_paisa: Math.round(Number(row['Amount (PKR)']) * 100), status: row.Status, type: row.Type })),
    };
    const preview = await previewLegacyImport(csv(rows), { supplement });
    expect(preview.blocked).toBe(false); expect(preview.summary).toMatchObject({ supplementalTransfers: 1, stagedJournals: 3, sourceCashNet: 8026, stagedCashNet: 8026, completeSource: true });
    expect(preview.summary.reconciliations.every(row => row.difference === 0 && row.sourceDifference === 0)).toBe(true);
    expect(JSON.parse(preview.archive.rows.at(-1)!.json)).toEqual(supplement);
    const book = applyLegacyImport(emptyBook(), preview);
    expect(accountLedger(book, book.accounts.find(item => item.legacyAccountId === cash)!.id).closing).toBe(9029);
    expect(accountLedger(book, book.accounts.find(item => item.legacyAccountId === bank)!.id).closing).toBe(-1003);
    const mismatch = await previewLegacyImport(csv(rows), { supplement: { ...supplement, paymentAccounts: supplement.paymentAccounts.map(item => ({ ...item, balance_paisa: 0 })) } });
    expect(mismatch.blocked).toBe(true); expect(mismatch.issues.some(issue => issue.code === 'source-balance-mismatch')).toBe(true);
  });

  it('archives unposted proposals and linked void draft history without creating any additional financial postings', async () => {
    const rows = [source('sale'), source('void-transaction', 'income', '', '2.00', cash, 'voided')];
    const supplement: LegacySupplement = {
      organizationId: 'synthetic-shop',
      paymentAccounts: [{ id: cash, name: 'Cash wallet', opening_balance: 0, balance_paisa: 10029 }], transfers: [],
      movements: [{ id: 'sale-movement', account_id: cash, amount_paisa: 10029 }],
      transactions: rows.map(row => ({ id: row.ID, business_date: row['Business Date'], account_id: row['Account ID'], amount_paisa: Number(row['Amount (PKR)'].replace('.', '')), status: row.Status, type: row.Type,
        category_id: null, adjustment_dir: null, idempotency_key: row.ID === 'void-transaction' ? 'draft-linked-key' : 'sale-key', organization_id: 'synthetic-shop' })),
      drafts: [{ id: 'unposted-proposal', organization_id: 'synthetic-shop', type: 'income', amount_paisa: 20000, category_id: null, adjustment_dir: null, business_date: '2026-07-01', device_entry_time: '2026-07-01T10:00:00Z', note: null, raw_text: 'Unconfirmed proposal', idempotency_key: 'draft-unposted-key', created_at: '2026-07-01T10:00:00Z' },
        { id: 'linked-proposal', organization_id: 'synthetic-shop', type: 'income', amount_paisa: 200, category_id: null, adjustment_dir: null, business_date: '2026-07-01', device_entry_time: '2026-07-01T10:00:00Z', note: null, raw_text: 'Historical void draft', idempotency_key: 'draft-linked-key', created_at: '2026-07-01T10:00:00Z' }],
    };
    const preview = await previewLegacyImport(csv(rows), { supplement });
    expect(preview.blocked).toBe(false); expect(preview.journals).toHaveLength(1);
    expect(preview.issues.find(issue => issue.code === 'preserved-unposted-source-drafts')?.severity).toBe('warning');
    const book = applyLegacyImport(emptyBook(), preview), history = preservedSourceDrafts(book);
    expect(history).toHaveLength(2);
    expect(history.find(draft => draft.id === 'unposted-proposal')).toMatchObject({ status: 'unposted-review', amount: 20000, pendingReview: true });
    expect(history.find(draft => draft.id === 'linked-proposal')).toMatchObject({ status: 'linked-voided', linkedSourceId: 'void-transaction', pendingReview: false });
    expect(book.journals).toHaveLength(1); expect(profitAndLoss(book).netProfit).toBe(10029);
    expect(book.documents).toHaveLength(0); expect(book.allocations).toHaveLength(0);
    expect(JSON.parse(preview.archive.rows.find(row => row.kind === 'authoritative-supplement')!.json).drafts).toEqual(supplement.drafts);
  });

  it('marks mismatched or ambiguous draft links for historical review instead of claiming they were posted', () => {
    const draft = { id: 'proposal', type: 'income', amount_paisa: 200, category_id: null, adjustment_dir: null, business_date: '2026-07-01', device_entry_time: '2026-07-01T10:00:00Z', note: null, raw_text: 'Historical source', idempotency_key: 'draft-key', created_at: '2026-07-01T10:00:00Z' };
    const linked = { id: 'posted-source', type: 'income', amount_paisa: 201, category_id: null, adjustment_dir: null, business_date: '2026-07-01', account_id: cash, status: 'active', idempotency_key: 'draft-key' };
    const supplement: LegacySupplement = { paymentAccounts: [], transfers: [], movements: [], drafts: [draft], transactions: [linked] };
    const archived = (value: LegacySupplement) => ({ ...emptyBook(), importArchives: [{ id: 'archive', fileHash: 'a'.repeat(64), fileName: 'synthetic.csv', importedAt: '2026-07-01T10:00:00Z', rows: [{ kind: 'authoritative-supplement', json: JSON.stringify(value) }] }] });
    expect(preservedSourceDrafts(archived(supplement))[0]).toMatchObject({ status: 'unposted-review', linkedSourceId: 'posted-source', pendingReview: true });
    const ambiguous = { ...supplement, transactions: [linked, { ...linked, id: 'another-source' }] };
    expect(preservedSourceDrafts(archived(ambiguous))[0]).toMatchObject({ status: 'unposted-review', pendingReview: true });
    expect(preservedSourceDrafts(archived(ambiguous))[0].linkedSourceId).toBeUndefined();
    const active = { ...supplement, transactions: [{ ...linked, amount_paisa: 200 }] };
    expect(preservedSourceDrafts(archived(active))[0]).toMatchObject({ status: 'linked-active', pendingReview: false });
    expect(archived(active).journals).toHaveLength(0);
  });
});
