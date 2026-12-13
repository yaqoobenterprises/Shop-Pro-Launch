import type { Account, AccountType, BookData, CashFlowCategory } from './types';

const account = (code: string, name: string, type: AccountType, parentCode?: string, extra: Partial<Account> = {}): Account => ({
  id: `coa-${code}`, code, name, type, parentId: parentCode ? `coa-${parentCode}` : undefined,
  posting: true, active: true, cash: false, ...extra,
});
const group = (code: string, name: string, type: AccountType): Account => account(code, name, type, undefined, { posting: false });
const classified = (cashFlowCategory: CashFlowCategory): Partial<Account> => ({ cashFlowCategory });

/** A small sole proprietor chart. Subsidiary contacts are not duplicated GL accounts. */
export const DEFAULT_CHART: readonly Account[] = Object.freeze([
  group('1000', 'Assets', 'asset'),
  account('1100', 'Cash and bank', 'asset', '1000', { posting: false }),
  account('1110', 'Cash on hand', 'asset', '1100', { cash: true }),
  account('1120', 'Bank current account', 'asset', '1100', { cash: true }),
  account('1200', 'Accounts receivable', 'asset', '1000', { control: 'receivable', ...classified('operating') }),
  account('1300', 'Inventory', 'asset', '1000', classified('operating')),
  account('1400', 'Prepayments', 'asset', '1000', classified('operating')),
  account('1450', 'Supplier advances', 'asset', '1000', classified('operating')),
  account('1500', 'Property and equipment', 'asset', '1000', { posting: false }),
  account('1510', 'Equipment at cost', 'asset', '1500', classified('investing')),
  account('1590', 'Accumulated depreciation', 'asset', '1500'),
  group('2000', 'Liabilities', 'liability'),
  account('2100', 'Accounts payable', 'liability', '2000', { control: 'payable', ...classified('operating') }),
  account('2200', 'Tax payable', 'liability', '2000', classified('operating')),
  account('2300', 'Borrowings', 'liability', '2000', classified('financing')),
  account('2400', 'Customer advances', 'liability', '2000', classified('operating')),
  group('3000', "Owner's equity", 'equity'),
  account('3100', "Owner's capital", 'equity', '3000', classified('financing')),
  account('3200', "Owner's drawings", 'equity', '3000', classified('financing')),
  account('3300', 'Retained earnings', 'equity', '3000'),
  group('4000', 'Income', 'income'),
  account('4100', 'Service revenue', 'income', '4000', classified('operating')),
  account('4190', 'Other service income', 'income', '4000', classified('operating')),
  account('4200', 'Goods sales', 'income', '4000', classified('operating')),
  account('4900', 'Other income', 'income', '4000', classified('operating')),
  group('5000', 'Expenses', 'expense'),
  account('5100', 'Materials consumed', 'expense', '5000', classified('operating')),
  account('5200', 'Shop supplies', 'expense', '5000', classified('operating')),
  account('5300', 'Rent', 'expense', '5000', classified('operating')),
  account('5400', 'Utilities', 'expense', '5000', classified('operating')),
  account('5500', 'Telephone and internet', 'expense', '5000', classified('operating')),
  account('5600', 'Staff costs', 'expense', '5000', classified('operating')),
  account('5700', 'Bank charges', 'expense', '5000', classified('operating')),
  account('5800', 'Depreciation expense', 'expense', '5000'),
  account('5900', 'Other operating expenses', 'expense', '5000', classified('operating')),
  account('5950', 'Home expenses — review pending', 'expense', '5000', { ...classified('operating'), reviewRequired: true }),
].map(item => Object.freeze(item)));

export function emptyBook(): BookData {
  return { accounts: DEFAULT_CHART.map(item => ({ ...item })), journals: [], parties: [], documents: [], allocations: [] };
}

export function validateChart(accounts: readonly Account[]): void {
  const ids = new Set<string>(), codes = new Set<string>();
  const controls = new Set<string>();
  for (const item of accounts) {
    if (!item.id || ids.has(item.id)) throw new Error('Account IDs must be unique.');
    if (!/^\d{4,8}$/.test(item.code) || codes.has(item.code)) throw new Error('Account codes must be unique, with 4–8 digits.');
    if (!item.name.trim()) throw new Error('Account name is required.');
    if (!['asset', 'liability', 'equity', 'income', 'expense'].includes(item.type)) throw new Error('Invalid account type.');
    if ([item.posting, item.active, item.cash].some(value => typeof value !== 'boolean')) throw new Error('Account posting, active and cash flags must be boolean.');
    if (item.reviewRequired !== undefined && typeof item.reviewRequired !== 'boolean') throw new Error('Account review flag must be boolean.');
    if (item.control && !['receivable', 'payable'].includes(item.control)) throw new Error('Invalid subsidiary control.');
    if (item.cashFlowCategory && !['operating', 'investing', 'financing'].includes(item.cashFlowCategory)) throw new Error('Invalid cash flow category.');
    if (item.cash && (item.type !== 'asset' || !item.posting || item.control)) throw new Error('Cash accounts must be posting asset accounts without a subsidiary control.');
    if (item.control && (item.type !== (item.control === 'receivable' ? 'asset' : 'liability') || !item.posting)) throw new Error('Invalid control account.');
    if (item.control && controls.has(item.control)) throw new Error('Each book has one receivables control and one payables control.');
    if (item.control) controls.add(item.control);
    ids.add(item.id); codes.add(item.code);
  }
  const byId = new Map(accounts.map(item => [item.id, item]));
  for (const item of accounts) {
    const visited = new Set([item.id]); let child = item;
    while (child.parentId) {
      const parent = byId.get(child.parentId);
      if (!parent || parent.posting || parent.type !== item.type || visited.has(parent.id)) throw new Error('Account hierarchy requires a same-type non-posting parent and no cycles.');
      visited.add(parent.id); child = parent;
    }
  }
}
