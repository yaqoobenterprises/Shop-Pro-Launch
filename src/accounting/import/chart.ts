import { DEFAULT_CHART, validateChart } from '../core/chart';
import type { Account } from '../core/types';
import { sourceHash } from './csv';
import type { LegacyImportOptions } from './types';

export const normalizedCategory = (value: string): string => value.trim().replace(/\s+/g, ' ');
export const requiresReview = (type: string, category: string): boolean =>
  !category || (type === 'expense' && ['Home', 'Paper Stock Purchase', 'Stamp Paper Purchase'].includes(category)) || (type === 'income' && category === 'Etc');

export async function prepareChart(rows: Record<string, string>[], options: LegacyImportOptions): Promise<{ accounts: Account[]; paymentIds: Map<string, string>; categoryIds: Map<string, string> }> {
  const accounts = (options.accounts ?? DEFAULT_CHART).map(item => ({ ...item }));
  const codes = new Set(accounts.map(item => item.code));
  const nextCode = (start: number): string => { let code = start; while (codes.has(String(code))) code++; codes.add(String(code)); return String(code); };
  const paymentIds = new Map<string, string>();
  const sources = [...rows.map(row => ({ id: row['Account ID'], name: row.Account })), ...(options.supplement?.paymentAccounts ?? [])];
  for (const source of sources.sort((a, b) => a.id.localeCompare(b.id))) {
    if (!source.id || paymentIds.has(source.id)) continue;
    const mapped = options.paymentAccountMappings?.[source.id] ?? accounts.find(item => item.legacyAccountId === source.id)?.id;
    if (mapped) { paymentIds.set(source.id, mapped); continue; }
    const item: Account = { id: `legacy-cash-${source.id}`, code: nextCode(1101), name: source.name || 'Unnamed legacy payment account', type: 'asset', parentId: 'coa-1100', posting: true, active: true, cash: true, legacyAccountId: source.id };
    accounts.push(item); paymentIds.set(source.id, item.id);
  }
  const categoryIds = new Map<string, string>();
  const categories = new Map<string, { type: 'income' | 'expense'; name: string }>();
  for (const row of rows) {
    const type = row.Type;
    const name = normalizedCategory(row.Category);
    if ((type !== 'income' && type !== 'expense') || requiresReview(type, name)) continue;
    categories.set(`${type}:${name}`, { type, name });
  }
  for (const [key, source] of [...categories].sort(([a], [b]) => a.localeCompare(b))) {
    const id = `legacy-category-${(await sourceHash(key)).slice(0, 24)}`;
    const existing = accounts.find(item => item.id === id);
    if (!existing) accounts.push({ id, code: nextCode(source.type === 'income' ? 4001 : 5001), name: source.name, type: source.type, parentId: source.type === 'income' ? 'coa-4000' : 'coa-5000', posting: true, active: true, cash: false, cashFlowCategory: 'operating' });
    categoryIds.set(key, id);
  }
  validateChart(accounts);
  return { accounts, paymentIds, categoryIds };
}
