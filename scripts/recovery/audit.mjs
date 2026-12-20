import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Overrides are repository-root-relative when invoked by the documented runners.
// Use the same selection for snapshot and restore; v1 remains the local default.
export function readAuditSql() {
  return readFile(process.env.SHOP_PRO_AUDIT_SQL
    ? resolve(process.env.SHOP_PRO_AUDIT_SQL)
    : new URL('../audit_cashbook_readonly.sql', import.meta.url), 'utf8');
}

export async function invariantCounts(client, auditSql) {
  // Reuse the reviewed aggregate diagnostics inside the caller's snapshot.
  const sql = auditSql.replace(/^BEGIN READ ONLY;\s*$/m, '').replace(/^ROLLBACK;\s*$/m, '');
  const results = await client.query(sql);
  const result = (Array.isArray(results) ? results : [results]).find(item => item.rows[0]?.audit_counts);
  if (!result) throw new Error('No financial audit result was returned.');
  const { row_counts: rowCounts, ...counts } = result.rows[0].audit_counts;
  // Row inventory is informational, not a violation counter. Fingerprints
  // independently compare every archived table and row during restore.
  if (rowCounts !== undefined && (!rowCounts || typeof rowCounts !== 'object' || Array.isArray(rowCounts)
    || !Object.keys(rowCounts).length || Object.values(rowCounts).some(value => !Number.isSafeInteger(value) || value < 0))) {
    throw new Error('Invalid audit row inventory; do not mark this recovery point verified.');
  }
  if (!Object.keys(counts).length || Object.values(counts).some(value => !Number.isSafeInteger(value) || value !== 0)) {
    throw new Error('A financial/security invariant failed; do not mark this recovery point verified.');
  }
  return counts;
}
