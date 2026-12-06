// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { databaseConfig, financeChecks } from '../scripts/recovery/database.mjs';
import { snapshotDatabase } from '../scripts/snapshot_database.mjs';
import { validateRecoveryConfig } from '../scripts/recovery/config.mjs';

describe('production recovery safeguards', () => {
  it('refuses a bare reviewed flag without the required recovery coverage', () => {
    expect(() => validateRecoveryConfig({ reviewed: true })).toThrow(/versioned/);
    expect(() => validateRecoveryConfig({ reviewed: true, schemaVersion: 1, application: { productionCommit: 'a'.repeat(40) } })).toThrow(/database/);
  });
  it('rejects transaction poolers and keeps hosted TLS verification enabled despite URL options', () => {
    expect(() => databaseConfig('postgres://user:private@example.invalid:6543/postgres')).toThrow(/direct connection/);
    expect(() => databaseConfig('postgres://user:private@localhost/postgres')).toThrow(/hosted/);
    expect(databaseConfig('postgres://user:private@example.invalid/postgres?sslmode=disable').ssl).toMatchObject({ rejectUnauthorized: true });
    expect(databaseConfig('postgres://user:private@localhost/postgres', true).ssl).toBe(false);
  });

  it('refuses an output outside ignored backup storage before opening any connection', async () => {
    await expect(snapshotDatabase({ directory: '../outside-backups', databaseUrl: '', apiUrl: '', serviceKey: '' })).rejects.toThrow(/inside the ignored backups/);
  });

  it('verifies historical money and transfer movements even before the new books exist', async () => {
    const db = new PGlite();
    try {
      await db.exec(`CREATE TABLE payment_accounts(id UUID PRIMARY KEY,organization_id UUID,balance_paisa BIGINT);
        CREATE TABLE account_ledger_entries(account_id UUID,organization_id UUID,transfer_id UUID,amount_paisa BIGINT);
        INSERT INTO payment_accounts VALUES('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222',100);
        INSERT INTO account_ledger_entries SELECT id,organization_id,NULL,100 FROM payment_accounts;`);
      const verified = await financeChecks(db);
      expect(verified.books).toBe('LEGACY_ONLY'); expect(verified.legacy.balances[0].balance).toBe('100');
      await db.exec('UPDATE payment_accounts SET balance_paisa=101');
      await expect(financeChecks(db)).rejects.toThrow(/historical account ledger/);
      await db.exec("UPDATE payment_accounts SET balance_paisa=100; UPDATE account_ledger_entries SET transfer_id='33333333-3333-3333-3333-333333333333'");
      await expect(financeChecks(db)).rejects.toThrow(/historical account ledger/);
    } finally { await db.close(); }
  });
});
