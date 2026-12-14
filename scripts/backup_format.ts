import { createHash } from 'node:crypto';

export const BACKUP_FORMAT = 'SHOP_PRO_SUPABASE_BACKUP_V1';
export const BACKUP_VERSION = '5.0.0';
export const BACKUP_SCHEMA_VERSION = '20261214090729';

const V3_BACKUP_TABLES = [
  { name: 'organizations', primaryKey: 'id' },
  { name: 'profiles', primaryKey: 'id' },
  { name: 'organization_members', primaryKey: 'id' },
  { name: 'categories', primaryKey: 'id' },
  { name: 'products', primaryKey: 'id' },
  { name: 'services', primaryKey: 'id' },
  { name: 'service_components', primaryKey: 'id' },
  { name: 'stock_movements', primaryKey: 'id' },
  { name: 'customers', primaryKey: 'id' },
  { name: 'payment_accounts', primaryKey: 'id' },
  { name: 'account_transfers', primaryKey: 'id' },
  { name: 'account_transactions', primaryKey: 'id' },
  { name: 'expense_categories', primaryKey: 'id' },
  { name: 'expenses', primaryKey: 'id' },
  { name: 'sales', primaryKey: 'id' },
  { name: 'sale_items', primaryKey: 'id' },
  { name: 'daily_closings', primaryKey: 'id' },
  { name: 'audit_logs', primaryKey: 'id' },
  { name: 'shop_members', primaryKey: 'user_id' },
  { name: 'category_aliases', primaryKey: 'id' },
  { name: 'transactions', primaryKey: 'id' },
  { name: 'audit_log', primaryKey: 'id' },
  { name: 'review_queue', primaryKey: 'id' },
  { name: 'account_ledger_entries', primaryKey: 'id' },
  { name: 'transaction_drafts', primaryKey: 'id' },
] as const;

const V4_BACKUP_TABLES = [
  ...V3_BACKUP_TABLES,
  { name: 'inventory_items', primaryKey: 'id' },
  { name: 'inventory_components', primaryKey: 'id' },
  { name: 'inventory_parties', primaryKey: 'id' },
  { name: 'inventory_documents', primaryKey: 'id' },
  { name: 'inventory_lines', primaryKey: 'id' },
  { name: 'inventory_movements', primaryKey: 'id' },
  { name: 'inventory_payments', primaryKey: 'id' },
  { name: 'inventory_document_reversals', primaryKey: 'id' },
  { name: 'ai_accountant_conversations', primaryKey: 'id' },
  { name: 'ai_accountant_messages', primaryKey: 'id' },
  { name: 'user_preferences', primaryKey: 'user_id' },
] as const;

export const BACKUP_TABLES = [
 ...V4_BACKUP_TABLES,
 {name:'party_documents',primaryKey:'id'}, {name:'party_payments',primaryKey:'id'},
 {name:'party_allocations',primaryKey:'id'}, {name:'party_operations',primaryKey:'operation',scopeKey:'organization_id'},
 {name:'ticket_bookings',primaryKey:'id'}, {name:'inventory_corrections',primaryKey:'id'},
 {name:'accounting_books',primaryKey:'id'},
 ...(['accounting_accounts','accounting_parties','accounting_journals','accounting_documents','accounting_lines',
 'accounting_allocations','accounting_import_archives','accounting_reconciliations'] as const).map(name=>({name,primaryKey:'id',scopeKey:'book_id'} as const)),
 {name:'accounting_reconciliation_lines',primaryKey:'line_id',scopeKey:'book_id'},
 {name:'accounting_operations',primaryKey:'operation',scopeKey:'book_id'}, {name:'accounting_audit',primaryKey:'id'},
] as const;

const BACKUP_RELATIONSHIPS = [
  ['organization_members', 'organization_id', 'organizations'],
  ['profiles', 'organization_id', 'organizations', true],
  ['categories', 'organization_id', 'organizations'],
  ['products', 'organization_id', 'organizations'],
  ['products', 'category_id', 'categories', true],
  ['services', 'organization_id', 'organizations'],
  ['services', 'category_id', 'categories', true],
  ['service_components', 'organization_id', 'organizations'],
  ['service_components', 'service_id', 'services'],
  ['service_components', 'product_id', 'products'],
  ['stock_movements', 'organization_id', 'organizations'],
  ['stock_movements', 'product_id', 'products'],
  ['customers', 'organization_id', 'organizations'],
  ['payment_accounts', 'organization_id', 'organizations'],
  ['account_transfers', 'organization_id', 'organizations'],
  ['account_transfers', 'from_account_id', 'payment_accounts'],
  ['account_transfers', 'to_account_id', 'payment_accounts'],
  ['account_transactions', 'organization_id', 'organizations'],
  ['account_transactions', 'account_id', 'payment_accounts'],
  ['expense_categories', 'organization_id', 'organizations'],
  ['expenses', 'organization_id', 'organizations'],
  ['expenses', 'category_id', 'expense_categories'],
  ['expenses', 'account_id', 'payment_accounts'],
  ['sales', 'organization_id', 'organizations'],
  ['sales', 'customer_id', 'customers', true],
  ['sale_items', 'organization_id', 'organizations'],
  ['sale_items', 'sale_id', 'sales'],
  ['daily_closings', 'organization_id', 'organizations'],
  ['audit_logs', 'organization_id', 'organizations'],
  ['shop_members', 'organization_id', 'organizations'],
  ['category_aliases', 'category_id', 'categories'],
  ['transactions', 'organization_id', 'organizations'],
  ['transactions', 'category_id', 'categories', true],
  ['transactions', 'account_id', 'payment_accounts'],
  ['audit_log', 'organization_id', 'organizations'],
  ['audit_log', 'transaction_id', 'transactions'],
  ['review_queue', 'organization_id', 'organizations'],
  ['review_queue', 'suggested_category_id', 'categories', true],
  ['account_ledger_entries', 'organization_id', 'organizations'],
  ['account_ledger_entries', 'account_id', 'payment_accounts'],
  ['account_ledger_entries', 'transaction_id', 'transactions', true],
  ['account_ledger_entries', 'transfer_id', 'account_transfers', true],
  ['transaction_drafts', 'organization_id', 'organizations'],
  ['transaction_drafts', 'category_id', 'categories', true],
  ['inventory_items', 'organization_id', 'organizations'],
  ['inventory_parties', 'organization_id', 'organizations'],
  ['inventory_components', 'service_id', 'inventory_items'],
  ['inventory_components', 'item_id', 'inventory_items'],
  ['inventory_documents', 'organization_id', 'organizations'],
  ['inventory_documents', 'party_id', 'inventory_parties', true],
  ['inventory_lines', 'document_id', 'inventory_documents'],
  ['inventory_lines', 'item_id', 'inventory_items'],
  ['inventory_movements', 'line_id', 'inventory_lines'],
  ['inventory_movements', 'item_id', 'inventory_items'],
  ['inventory_movements', 'reverses_movement_id', 'inventory_movements', true],
  ['inventory_movements', 'document_reversal_id', 'inventory_document_reversals', true],
  ['inventory_payments', 'document_id', 'inventory_documents'],
  ['inventory_payments', 'account_id', 'payment_accounts'],
  ['inventory_payments', 'reverses_payment_id', 'inventory_payments', true],
  ['inventory_payments', 'document_reversal_id', 'inventory_document_reversals', true],
  ['inventory_document_reversals', 'document_id', 'inventory_documents'],
  ['account_ledger_entries', 'inventory_payment_id', 'inventory_payments', true],
  ['ai_accountant_conversations', 'organization_id', 'organizations'],
  ['ai_accountant_messages', 'organization_id', 'organizations'],
  ['ai_accountant_messages', 'conversation_id', 'ai_accountant_conversations'],
] as const;

export type BackupTableName = (typeof BACKUP_TABLES)[number]['name'];
export type BackupRows = Record<string, unknown>[];
export type BackupTables = Record<BackupTableName, BackupRows>;
type V3BackupTables = Pick<BackupTables, (typeof V3_BACKUP_TABLES)[number]['name']>;

export interface FullBackupArchive<Tables extends Partial<BackupTables> = BackupTables> {
  format: typeof BACKUP_FORMAT;
  metadata: {
    exportedAt: string;
    supabaseUrl: string;
    version: typeof BACKUP_VERSION | '3.0.0';
    schemaVersion: typeof BACKUP_SCHEMA_VERSION | '20261004007000';
    tableCounts: Record<keyof Tables, number>;
    sha256: string;
  };
  tables: Tables;
}

export interface LegacyBackupArchive {
  metadata: { rowCount: number; supabaseUrl?: string; version: '2.0.0' };
  data: BackupRows;
}

export type ValidatedBackup = FullBackupArchive | FullBackupArchive<V3BackupTables> | LegacyBackupArchive;

export function hashBackupTables(tables: Partial<BackupTables>): string {
  return createHash('sha256').update(JSON.stringify(tables), 'utf8').digest('hex');
}

export function assertUniquePrimaryKeys(tableName: BackupTableName, rows: BackupRows): void {
  const spec = BACKUP_TABLES.find((table) => table.name === tableName)!;
  const {primaryKey}=spec;
  const seen = new Set<unknown>();

  for (const [index, row] of rows.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error(`Invalid row ${index} in ${tableName}: expected an object`);
    }

    const key = 'scopeKey' in spec ? JSON.stringify([row[spec.scopeKey],row[primaryKey]]) : row[primaryKey];
    if (row[primaryKey] === null || row[primaryKey] === undefined || ('scopeKey' in spec && row[spec.scopeKey] == null) || seen.has(key)) {
      throw new Error(`Invalid or duplicate ${primaryKey} in ${tableName} at row ${index}`);
    }
    seen.add(key);
  }
}

export function assertBackupRelationships(tables: Partial<BackupTables>): void {
  const indexes = new Map<BackupTableName, Map<unknown, Record<string, unknown>>>();
  for (const { name, primaryKey } of BACKUP_TABLES) {
    const rows = tables[name];
    if (rows) indexes.set(name, new Map(rows.map(row => [row[primaryKey], row])));
  }

  for (const [sourceName, foreignKey, targetName, nullable = false] of BACKUP_RELATIONSHIPS) {
    const rows = tables[sourceName];
    const targets = indexes.get(targetName);
    if (!rows || !targets) continue;
    for (const [index, source] of rows.entries()) {
      const foreignId = source[foreignKey];
      if (nullable && (foreignId === null || foreignId === undefined)) continue;

      const target = targets.get(foreignId);
      if (!target) {
        throw new Error(
          `Backup relationship mismatch: ${sourceName}.${foreignKey} at row ${index} references a missing ${targetName} record`,
        );
      }
      if (
        typeof source.organization_id === 'string'
        && typeof target.organization_id === 'string'
        && source.organization_id !== target.organization_id
      ) {
        throw new Error(
          `Backup tenant mismatch: ${sourceName}.${foreignKey} at row ${index} references another organization's ${targetName} record`,
        );
      }
    }
  }
}

export function createBackupArchive(
  tables: BackupTables,
  supabaseUrl: string,
  exportedAt = new Date().toISOString(),
): FullBackupArchive {
  const tableCounts = {} as Record<BackupTableName, number>;
  for (const { name } of BACKUP_TABLES) {
    const rows = tables[name];
    if (!Array.isArray(rows)) throw new Error(`Backup is missing table ${name}`);
    assertUniquePrimaryKeys(name, rows);
    tableCounts[name] = rows.length;
  }
  assertBackupRelationships(tables);

  return {
    format: BACKUP_FORMAT,
    metadata: {
      exportedAt,
      supabaseUrl,
      version: BACKUP_VERSION,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      tableCounts,
      sha256: hashBackupTables(tables),
    },
    tables,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function validateBackupArchive(value: unknown): ValidatedBackup {
  if (!isRecord(value) || !isRecord(value.metadata)) {
    throw new Error('Invalid backup: expected an archive with metadata');
  }

  if (value.format === BACKUP_FORMAT) {
    const { metadata } = value;
    const current = metadata.version === BACKUP_VERSION && metadata.schemaVersion === BACKUP_SCHEMA_VERSION;
    const v4 = metadata.version === '4.0.0' && metadata.schemaVersion === '20261210073959';
    const previous = metadata.version === '3.0.0' && metadata.schemaVersion === '20261004007000';
    if ((!current && !previous && !v4) || !isRecord(value.tables)) {
      throw new Error('Unsupported or malformed Shop Pro backup');
    }

    const schemaTables = current ? BACKUP_TABLES : v4 ? V4_BACKUP_TABLES : V3_BACKUP_TABLES;
    const expectedNames = schemaTables.map(({ name }) => name).sort();
    const actualNames = Object.keys(value.tables).sort();
    if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) {
      throw new Error('Backup table set is incomplete or contains unsupported tables');
    }

    if (!isRecord(metadata.tableCounts) || typeof metadata.sha256 !== 'string') {
      throw new Error('Backup is missing its row counts or SHA-256 checksum');
    }
    if (
      JSON.stringify(Object.keys(metadata.tableCounts).sort())
      !== JSON.stringify(expectedNames)
    ) {
      throw new Error('Backup table counts are incomplete or contain unsupported tables');
    }

    const tables = value.tables as Partial<BackupTables>;
    for (const { name } of schemaTables) {
      const rows = tables[name];
      if (!Array.isArray(rows) || metadata.tableCounts[name] !== rows.length) {
        throw new Error(`Backup row count mismatch for ${name}`);
      }
      assertUniquePrimaryKeys(name, rows);
    }
    if (!/^[a-f0-9]{64}$/i.test(metadata.sha256) || hashBackupTables(tables) !== metadata.sha256.toLowerCase()) {
      throw new Error('Backup checksum verification failed');
    }
    assertBackupRelationships(tables);

    if (typeof metadata.supabaseUrl !== 'string' || typeof metadata.exportedAt !== 'string') {
      throw new Error('Backup is missing its source URL or export timestamp');
    }

    return value as unknown as FullBackupArchive | FullBackupArchive<V3BackupTables>;
  }

  // Continue to recognize existing v2 transaction-only archives for offline inspection
  // and the separately guarded legacy restore path.
  if (
    value.metadata.version === '2.0.0'
    && Array.isArray(value.data)
    && value.metadata.rowCount === value.data.length
  ) {
    const idempotencyKeys = new Set<unknown>();
    for (const [index, row] of value.data.entries()) {
      if (!isRecord(row) || typeof row.idempotency_key !== 'string' || !row.idempotency_key) {
        throw new Error(`Invalid legacy transaction row at index ${index}`);
      }
      if (idempotencyKeys.has(row.idempotency_key)) {
        throw new Error(`Duplicate idempotency_key in legacy backup at row ${index}`);
      }
      idempotencyKeys.add(row.idempotency_key);
    }
    return value as unknown as LegacyBackupArchive;
  }

  throw new Error('Unsupported backup format or invalid legacy row count');
}
