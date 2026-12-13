import { emptyBook, validateChart } from '../core/chart';
import { assertOpenDate, assertPostingDate, immutableJournal, validateJournal } from '../core/journal';
import { parseMoney, positiveMinor, sumMinor } from '../core/money';
import { accountLedger } from '../core/reports';
import type { BookData, Journal } from '../core/types';
import { normalizedCategory, prepareChart } from './chart';
import { parseLegacyCsv, sourceHash } from './csv';
import { supplementalJournals } from './supplement';
import { draftsFromSupplement } from './sourceDrafts';
import type { ImportIssue, ImportPreview, ImportRow, LegacyImportOptions } from './types';
export * from './types';
export { parseLegacyCsv, sourceHash } from './csv';
export { preservedSourceDrafts } from './sourceDrafts';

export async function previewLegacyImport(csv: string, options: LegacyImportOptions = {}): Promise<ImportPreview> {
  const sourceRows = parseLegacyCsv(csv);
  if (!sourceRows.length) throw new Error('The export contains no transactions.');
  const fileHash = await sourceHash(csv), fileName = options.fileName || 'shop-pro-ledger.csv';
  const { accounts, paymentIds, categoryIds } = await prepareChart(sourceRows, options);
  const rows: ImportRow[] = [], journals: Journal[] = [], issues: ImportIssue[] = [], seen = new Set<string>();
  let duplicateRows = 0;
  for (const [index, source] of sourceRows.entries()) {
    const row: ImportRow = { rowNumber: index + 2, sourceId: source.ID, source: { ...source }, active: source.Status === 'active', amount: 0 };
    rows.push(row);
    const issue = (code: string, message: string) => issues.push({ severity: 'error', row: row.rowNumber, sourceId: row.sourceId, code, message });
    if (!source.ID || seen.has(source.ID)) { duplicateRows++; issue('duplicate-source', 'Missing or duplicate transaction ID; no records have been discarded.'); continue; }
    seen.add(source.ID);
    if (source.Status !== 'active' && source.Status !== 'voided') { issue('invalid-status', 'Source status must be active or voided.'); continue; }
    try { row.amount = positiveMinor(parseMoney(source['Amount (PKR)'])); assertPostingDate(source['Business Date']); }
    catch (error) { issue('invalid-source', error instanceof Error ? error.message : String(error)); continue; }
    // Voids are immutable source history, never new postings or invented reversing entries.
    if (!row.active) continue;
    if (!Number.isFinite(Date.parse(source['Device Time']))) { issue('invalid-timestamp', 'The source device timestamp is missing or invalid.'); continue; }
    const cashId = paymentIds.get(source['Account ID']);
    const cash = accounts.find(item => item.id === cashId);
    if (!cash || !cash.active || !cash.cash || !source.Account) { issue('invalid-payment-account', 'An identified cash or bank account is required.'); continue; }
    const category = normalizedCategory(source.Category), key = `${source.Type}:${category}`;
    let counterpartId = options.rowMappings?.[source.ID] ?? options.categoryMappings?.[key] ?? categoryIds.get(key);
    if (source.Type === 'capital_in') counterpartId ??= accounts.find(item => item.code === '3100')?.id;
    if (source.Type === 'capital_out') counterpartId ??= accounts.find(item => item.code === '3200')?.id;
    if (!['income', 'expense', 'capital_in', 'capital_out'].includes(source.Type)) { issue('unsupported-type', 'This source transaction type requires an explicitly reviewed migration rule.'); continue; }
    const counterpart = accounts.find(item => item.id === counterpartId);
    if (!counterpart) { issue('classification-required', `Review the ${source.Type} classification for “${source.Category || 'uncategorized'}”.`); continue; }
    if (!counterpart.posting || !counterpart.active || counterpart.cash || counterpart.control) { issue('invalid-classification', 'Select an active non-cash posting account without a subsidiary control.'); continue; }
    row.counterpartAccountId = counterpart.id;
    const incoming = source.Type === 'income' || source.Type === 'capital_in';
    const id = `legacy-transaction-${source.ID}`;
    const journal: Journal = { id, date: source['Business Date'], reference: `LEGACY-${source.ID}`, memo: source['Raw Text'] || source.Category || 'Legacy cashbook transaction', createdAt: source['Device Time'], status: 'posted', sourceId: source.ID,
      lines: [{ id: `${id}-cash`, accountId: cash.id, debit: incoming ? row.amount : 0, credit: incoming ? 0 : row.amount },
        { id: `${id}-counterpart`, accountId: counterpart.id, debit: incoming ? 0 : row.amount, credit: incoming ? row.amount : 0, description: source.Category || undefined }] };
    validateJournal(journal, accounts, { skipChart: true }); journals.push(journal); row.journalId = id;
  }
  const supplemental = options.supplement ? supplementalJournals(options.supplement, paymentIds, issues) : [];
  if (options.supplement?.transactions) {
    const transactions = new Map(options.supplement.transactions.map(item => [item.id, item]));
    if (transactions.size !== sourceRows.length) issues.push({ severity: 'error', code: 'source-count-mismatch', message: 'CSV and authoritative source transaction counts differ.' });
    for (const row of rows) {
      const authoritative = transactions.get(row.sourceId);
      if (!authoritative || authoritative.amount_paisa !== row.amount || authoritative.business_date !== row.source['Business Date'] || authoritative.account_id !== row.source['Account ID'] || authoritative.status !== row.source.Status || authoritative.type !== row.source.Type) issues.push({ severity: 'error', code: 'source-row-mismatch', row: row.rowNumber, sourceId: row.sourceId, message: 'CSV financial fields disagree with the authoritative source record.' });
    }
  }
  journals.push(...supplemental);
  const staged: BookData = { ...emptyBook(), accounts, journals };
  const reconciliations = [...paymentIds].map(([legacyAccountId, accountId]) => {
    const item = accounts.find(account => account.id === accountId)!;
    const sourceNet = sumMinor(rows.filter(row => row.active && row.source['Account ID'] === legacyAccountId).map(row => row.amount * (row.source.Type === 'expense' || row.source.Type === 'capital_out' ? -1 : 1)));
    const transferNet = sumMinor(supplemental.flatMap(journal => journal.lines.filter(line => line.accountId === accountId)).map(line => sumMinor([line.debit, -line.credit])));
    const stagedNet = accountLedger(staged, accountId).closing;
    const expectedBalance = options.supplement?.paymentAccounts.find(account => account.id === legacyAccountId)?.balance_paisa;
    const sourceClosing = sumMinor([sourceNet, transferNet]);
    return { legacyAccountId, accountId, name: item.name, sourceNet, transferNet, sourceClosing, stagedNet, expectedBalance,
      difference: sumMinor([stagedNet, -sourceClosing]), sourceDifference: expectedBalance === undefined ? undefined : sumMinor([sourceClosing, -expectedBalance]), stagedDifference: expectedBalance === undefined ? undefined : sumMinor([stagedNet, -expectedBalance]) };
  });
  if (!options.supplement) issues.push({ severity: options.acknowledgeIncompleteCashbook ? 'warning' : 'error', code: 'incomplete-cashbook-source', message: 'This CSV omits internal transfers, source movements and opening balances. Import needs an authoritative supplement or explicit acknowledgment; it cannot establish bank reconciliation.' });
  if (options.supplement && reconciliations.some(item => item.stagedDifference !== 0)) issues.push({ severity: 'error', code: 'staged-balance-mismatch', message: 'Staged cash balances do not match the authoritative source. Resolve all classifications and source differences before migration.' });
  const pendingReviewRows = rows.filter(row => row.active && accounts.some(account => account.id === row.counterpartAccountId && account.reviewRequired));
  if (pendingReviewRows.length) issues.push({ severity: 'warning', code: 'preserved-classification-review', message: `${pendingReviewRows.length} transactions retain their explicitly approved historical classification. Their economic purpose remains unconfirmed and requires review.` });
  const unpostedDrafts = options.supplement ? draftsFromSupplement(options.supplement).filter(draft => draft.status === 'unposted-review') : [];
  if (unpostedDrafts.length) issues.push({ severity: 'warning', code: 'preserved-unposted-source-drafts', message: `${unpostedDrafts.length} source ${unpostedDrafts.length === 1 ? 'draft remained' : 'drafts remained'} unposted at migration and ${unpostedDrafts.length === 1 ? 'is' : 'are'} preserved for review. No financial entries have been created from ${unpostedDrafts.length === 1 ? 'it' : 'them'}.` });
  const archives = sourceRows.map(row => ({ ...row }));
  if (options.supplement) archives.push({ kind: 'authoritative-supplement', sha256: await sourceHash(JSON.stringify(options.supplement)), json: JSON.stringify(options.supplement) });
  if (options.categoryMappings || options.rowMappings || options.paymentAccountMappings) archives.push({ kind: 'reviewed-classification-mappings', json: JSON.stringify({ categoryMappings: options.categoryMappings ?? {}, rowMappings: options.rowMappings ?? {}, paymentAccountMappings: options.paymentAccountMappings ?? {} }) });
  if (pendingReviewRows.length) archives.push({ kind: 'pending-accounting-review', json: JSON.stringify({ reason: 'Original accounting treatment preserved by explicit migration policy; economic purpose remains unconfirmed.', records: pendingReviewRows.map(row => ({ sourceId: row.sourceId, accountId: row.counterpartAccountId })) }) });
  const dates = sourceRows.map(row => row['Business Date']).filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort();
  return { id: `legacy-import-${fileHash}`, fileHash, fileName, rows, accounts, journals, issues,
    blocked: issues.some(item => item.severity === 'error'), archive: { id: `legacy-import-${fileHash}`, fileHash, fileName, importedAt: new Date().toISOString(), rows: archives },
    summary: { totalRows: rows.length, activeRows: rows.filter(row => row.active).length, voidRows: rows.filter(row => row.source.Status === 'voided').length, stagedJournals: journals.length,
      unresolvedRows: new Set(issues.filter(issue => issue.severity === 'error' && issue.row).map(issue => issue.row)).size, pendingReviewRows: pendingReviewRows.length, duplicateRows,
      from: dates[0], to: dates.at(-1), sourceCashNet: sumMinor(reconciliations.map(item => item.sourceNet)), stagedCashNet: sumMinor(reconciliations.map(item => item.stagedNet)), supplementalTransfers: supplemental.length, completeSource: Boolean(options.supplement), reconciliations } };
}

/** Idempotent exact-file import. Financial data is copied, never embedded in application assets. */
export function applyLegacyImport(book: BookData, preview: ImportPreview): BookData {
  if (book.importArchives?.some(item => item.fileHash === preview.fileHash)) return book;
  if (preview.blocked || preview.issues.some(item => item.severity === 'error')) throw new Error('Resolve every migration blocker before importing.');
  const sourceIds = new Set(book.journals.flatMap(item => item.sourceId ? [item.sourceId] : []));
  if (preview.journals.some(item => sourceIds.has(item.sourceId!) || book.journals.some(existing => existing.id === item.id || existing.reference === item.reference))) throw new Error('Overlapping source records require review; no transactions were duplicated or discarded.');
  const accounts = [...book.accounts];
  for (const item of preview.accounts) {
    const existing = accounts.find(account => account.id === item.id);
    if (!existing) accounts.push({ ...item });
    else if (existing.code !== item.code || existing.type !== item.type || existing.cash !== item.cash || existing.control !== item.control || existing.posting !== item.posting) throw new Error('Imported account conflicts with an existing account.');
  }
  validateChart(accounts);
  for (const journal of preview.journals) { assertOpenDate(book, journal.date); validateJournal(journal, accounts, { skipChart: true }); }
  return { ...book, accounts, journals: [...book.journals, ...preview.journals.map(immutableJournal)], importArchives: [...(book.importArchives ?? []), structuredClone(preview.archive)] };
}
