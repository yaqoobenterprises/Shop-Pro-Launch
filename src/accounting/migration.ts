import { applyLegacyImport, previewLegacyImport, type LegacyImportOptions, type ImportPreview as DomainPreview, type LegacySupplement } from './import';
import type { AccountingWorkspaceProps, ImportPreview } from './ui/types';
import type { AccountingAction, BookSnapshot } from './repository';
import { importReview } from './importReviewStore';

interface MigrationSession { text: string; options: LegacyImportOptions; preview: DomainPreview }
type Perform = (signature: string, prepare: () => { action: AccountingAction; data: unknown; apply: (current: BookSnapshot) => BookSnapshot }) => Promise<void>;
const approvedMappings = { 'income:Etc': 'coa-4190', 'expense:Paper Stock Purchase': 'coa-5100', 'expense:Stamp Paper Purchase': 'coa-5100', 'expense:Home': 'coa-5950' };

function uiPreview(session: MigrationSession, cloud = false): ImportPreview {
  const result = session.preview;
  return {
    fileName: result.fileName, sourceHash: result.fileHash, rowCount: result.summary.totalRows,
    activeCount: result.summary.activeRows, voidCount: result.summary.voidRows, duplicateCount: result.summary.duplicateRows,
    errors: result.issues.filter(item => item.severity === 'error').map(item => item.message),
    warnings: [...result.issues.filter(item => item.severity === 'warning').map(item => item.message), ...(cloud && session.options.supplement ? ['Confirming this cloud migration makes the original ledger read-only. Original records remain preserved.'] : [])],
    rows: result.rows.map(row => {
      const issue = result.issues.find(item => item.sourceId === row.sourceId && item.severity === 'error');
      return { id: row.sourceId, date: row.source['Business Date'], type: row.source.Type, category: row.source.Category,
        description: row.source['Raw Text'], account: row.source.Account, amount: row.amount, status: row.source.Status,
        issue: issue?.message, issueCode: issue?.code, resolvedAccountId: row.counterpartAccountId };
    }),
    accountTotals: result.summary.reconciliations.map(item => ({ name: item.name, amount: item.stagedNet,
      expected: item.expectedBalance, difference: item.stagedDifference, sourceClosing: item.sourceClosing })),
    payload: session,
  };
}
function sessionFrom(value: ImportPreview): MigrationSession {
  const session = value.payload as MigrationSession | undefined;
  if (!session || typeof session.text !== 'string' || !session.options || session.preview?.fileHash !== value.sourceHash) throw new Error('Select and validate the original source file again.');
  return session;
}
export function importCallbacks(book: BookSnapshot, perform: Perform, ownerKey: string, cloud = false): Pick<AccountingWorkspaceProps, 'onPreviewImport' | 'onResolveImport' | 'onImport' | 'onResumeImport'> {
  return {
    onResumeImport: async () => {
      const saved = await importReview<MigrationSession>(ownerKey);
      if (!saved) return undefined;
      const options = { ...saved.options, accounts: book.accounts };
      return uiPreview({ text: saved.text, options, preview: await previewLegacyImport(saved.text, options) }, cloud);
    },
    onPreviewImport: async (text, fileName, supplementText) => {
      if (text.length > 10_000_000 || (supplementText?.length || 0) > 20_000_000) throw new Error('This source is too large for an interactive import. Use a reviewed batch migration.');
      let supplement: LegacySupplement | undefined;
      if (supplementText) {
        try { supplement = JSON.parse(supplementText) as LegacySupplement; }
        catch { throw new Error('The supplemental source is not valid JSON.'); }
        if (!supplement || !Array.isArray(supplement.paymentAccounts) || !Array.isArray(supplement.transfers) || !Array.isArray(supplement.movements)) throw new Error('The supplemental source must include payment accounts, transfers and original ledger movements.');
      }
      const options: LegacyImportOptions = { fileName, accounts: book.accounts, categoryMappings: approvedMappings, rowMappings: {}, supplement };
      const preview = await previewLegacyImport(text, options);
      if (book.importArchives?.some(item => item.fileHash === preview.fileHash)) preview.issues.push({ severity: 'warning', code: 'already-imported', message: 'This exact source file has already been imported. Repeating it will not add transactions.' });
      const session = { text, options, preview };
      await importReview(ownerKey, { save: session }); return uiPreview(session, cloud);
    },
    onResolveImport: async (value, rowId, accountId) => {
      const session = sessionFrom(value);
      const row = session.preview.rows.find(item => item.sourceId === rowId);
      if (!row?.active) throw new Error('Only an active source row can receive an accounting classification.');
      const account = session.preview.accounts.find(item => item.id === accountId);
      if (!account?.active || !account.posting || account.cash || account.control) throw new Error('Choose an active non-cash posting account for this source row.');
      const options = { ...session.options, rowMappings: { ...session.options.rowMappings, [rowId]: accountId } };
      const updated = { text: session.text, options, preview: await previewLegacyImport(session.text, options) };
      await importReview(ownerKey, { save: updated }); return uiPreview(updated, cloud);
    },
    onImport: async (value, _allowSuspense) => {
      const session = sessionFrom(value);
      const preview = await previewLegacyImport(session.text, session.options);
      if (preview.blocked) throw new Error('Resolve every classification and source reconciliation blocker before importing.');
      if (book.importArchives?.some(item => item.fileHash === preview.fileHash)) { await importReview(ownerKey, { clear: true }); return; }
      const supplementHash = preview.archive.rows.find(row => row.kind === 'authoritative-supplement')?.sha256;
      await perform(JSON.stringify(['import', preview.fileHash, session.options.categoryMappings, session.options.rowMappings, supplementHash]), () => ({
        action: cloud && session.options.supplement ? 'MIGRATE_LEGACY' : 'IMPORT', data: { accounts: preview.accounts, journals: preview.journals, importArchives: [preview.archive] },
        apply: current => ({ ...current, ...applyLegacyImport(current, preview) }),
      }));
      await importReview(ownerKey, { clear: true });
    },
  };
}
