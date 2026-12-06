import pg from 'pg';
import { spawn } from 'node:child_process';
import { createWriteStream, createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';
export const digest = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
export function databaseConfig(connectionString, isolated = false) {
  const url = new URL(connectionString);
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (local && !isolated) throw new Error('Production backup requires its explicit hosted connection.');
  if (url.port === '6543' || url.searchParams.get('pgbouncer') === 'true') throw new Error('Use a direct connection or session pooler on port 5432 for a shared snapshot.');
  return { host: url.hostname, port: Number(url.port || 5432), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)), ssl: local && isolated ? false : { rejectUnauthorized: true, ...(process.env.SUPABASE_DB_CA_CERT ? { ca: process.env.SUPABASE_DB_CA_CERT } : {}) }, connectionTimeoutMillis: 15000, statement_timeout: 180000, application_name: 'shop-pro-recovery' };
}
export async function connect(config) { const client = new pg.Client(config); await client.connect(); return client; }
export async function pgTool(tool, args, config, { output, input, container, caFile } = {}) {
  if (!['pg_dump', 'pg_restore'].includes(tool)) throw new Error('Unsupported recovery tool.');
  const env = { ...process.env, PGHOST: config.host, PGPORT: String(config.port), PGUSER: config.user, PGPASSWORD: config.password,
    PGDATABASE: config.database, PGSSLMODE: config.ssl === false ? 'disable' : 'verify-full', PGSSLROOTCERT: caFile || 'system' };
  const dockerEnv = ['PGHOST','PGPORT','PGUSER','PGPASSWORD','PGDATABASE','PGSSLMODE','PGSSLROOTCERT'].flatMap(key => ['-e', key]);
  const command = container ? ['docker', ['exec', '-i', '-e', 'PGPASSWORD', container, tool, '-U', config.user, '-d', config.database, ...args]]
    : process.env.SHOP_PRO_PG_CLIENT_IMAGE ? ['docker', ['run', '--rm', '-i', '--network=host', ...dockerEnv,
      ...(caFile ? ['--mount', `type=bind,source=${caFile},target=${caFile},readonly`] : []), process.env.SHOP_PRO_PG_CLIENT_IMAGE, tool, ...args]]
    : [tool, args];
  const child = spawn(command[0], command[1], { env, stdio: [input ? 'pipe' : 'ignore', output ? 'pipe' : 'ignore', 'pipe'], windowsHide: true });
  let stderr = ''; child.stderr.on('data', chunk => { if (stderr.length < 2000) stderr += chunk.toString(); });
  const exit = new Promise((resolve, reject) => { child.on('error', () => reject(new Error(`${tool} could not start.`))); child.on('close', code => code === 0 ? resolve() : reject(new Error(`${tool} failed.${process.env.SHOP_PRO_ISOLATED_TESTS === '1' ? ' ' + stderr.replaceAll(config.password, '[redacted]') : ' Connection details are omitted.'}`))); });
  const work = output ? pipeline(child.stdout, createWriteStream(output, { mode: 0o600 })) : input ? pipeline((await import('node:fs')).createReadStream(input), child.stdin) : Promise.resolve();
  await Promise.all([exit, work]);
}
export async function inventory(client) {
  const tables = (await client.query("SELECT n.nspname schema,c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND NOT c.relispartition AND n.nspname!~'^pg_' AND n.nspname<>'information_schema' ORDER BY n.nspname,c.relname")).rows;
  const counts = {};
  for (const table of tables) {
    const quoted = value => '"' + value.replaceAll('"', '""') + '"';
    counts[`${table.schema}.${table.name}`] = (await client.query(`SELECT count(*)::TEXT count FROM ${quoted(table.schema)}.${quoted(table.name)}`)).rows[0].count;
  }
  return counts;
}
export async function financeChecks(client) {
  const standardInventory = await inventoryChecks(client);
  let legacy = { available: false };
  if ((await client.query("SELECT to_regclass('public.account_ledger_entries') present")).rows[0].present) {
    const balances = (await client.query(`SELECT a.organization_id::TEXT,a.id::TEXT,a.balance_paisa::TEXT balance,COALESCE(sum(l.amount_paisa),0)::TEXT movements
      FROM public.payment_accounts a LEFT JOIN public.account_ledger_entries l ON l.account_id=a.id AND l.organization_id=a.organization_id GROUP BY a.id ORDER BY a.organization_id,a.id`)).rows;
    const unbalancedTransfers = (await client.query('SELECT count(*)::TEXT count FROM (SELECT transfer_id FROM public.account_ledger_entries WHERE transfer_id IS NOT NULL GROUP BY transfer_id HAVING sum(amount_paisa)<>0) invalid')).rows[0].count;
    if (balances.some(row => row.balance !== row.movements) || unbalancedTransfers !== '0') throw new Error('The historical account ledger does not reconcile.');
    legacy = { available: true, balances, unbalancedTransfers };
  }
  if (!(await client.query("SELECT to_regclass('public.finance_journal_lines') present")).rows[0].present) return { books: standardInventory.available ? 'CASHBOOK_WITH_INVENTORY' : 'LEGACY_ONLY', legacy, standardInventory };
  const imbalance = (await client.query('SELECT count(*)::TEXT count FROM (SELECT journal_id FROM public.finance_journal_lines GROUP BY journal_id HAVING sum(amount_paisa)<>0) invalid')).rows[0].count;
  const stockErrors = (await client.query(`SELECT count(*)::TEXT count FROM public.finance_items i WHERE i.quantity<>COALESCE((SELECT sum(m.quantity) FROM public.finance_stock_movements m WHERE m.organization_id=i.organization_id AND m.item_id=i.id),0) OR i.value_paisa<>COALESCE((SELECT sum(m.value_paisa) FROM public.finance_stock_movements m WHERE m.organization_id=i.organization_id AND m.item_id=i.id),0)`)).rows[0].count;
  const balances = (await client.query('SELECT organization_id::TEXT,account_id::TEXT,sum(amount_paisa)::TEXT balance FROM public.finance_journal_lines GROUP BY organization_id,account_id ORDER BY organization_id,account_id')).rows;
  if (imbalance !== '0' || stockErrors !== '0') throw new Error('The books do not reconcile; this snapshot cannot be marked verified.');
  return { imbalance, stockErrors, balances, legacy, standardInventory };
}
async function inventoryChecks(client) {
  if (!(await client.query("SELECT to_regclass('public.inventory_items') present")).rows[0].present) return { available: false };
  const items = (await client.query(`SELECT i.organization_id::TEXT,i.id::TEXT,i.quantity::TEXT,i.active,
    i.quantity=COALESCE(sum(m.change),0) AND (i.active OR i.quantity=0) AS reconciled
    FROM public.inventory_items i LEFT JOIN public.inventory_movements m ON m.organization_id=i.organization_id AND m.item_id=i.id
    GROUP BY i.id ORDER BY i.organization_id,i.id`)).rows;
  const invalidHistory = (await client.query(`SELECT count(*)::TEXT count FROM (
    SELECT balance,sum(change) OVER(PARTITION BY organization_id,item_id ORDER BY sequence ROWS UNBOUNDED PRECEDING) expected
    FROM public.inventory_movements) history WHERE balance<>expected`)).rows[0].count;
  if (items.some(item => !item.reconciled) || invalidHistory !== '0') throw new Error('Inventory quantities or movement history do not reconcile.');
  return { available: true, items, invalidHistory };
}
export async function fileDigest(path) { const hash = createHash('sha256'); for await (const chunk of createReadStream(path)) hash.update(chunk); return hash.digest('hex'); }
