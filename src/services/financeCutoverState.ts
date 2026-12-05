const activeBooks = new Set<string>();
export function rememberActiveBooks(org: string) {
  activeBooks.add(org);
  try { localStorage.setItem(`shop-pro:active-books:${org}`, 'ACTIVE'); } catch { /* The database still enforces cutover. */ }
}
export function legacyBooksReadOnly(org?: string): boolean {
  if (!org) return false;
  if (activeBooks.has(org)) return true;
  try { return localStorage.getItem(`shop-pro:active-books:${org}`) === 'ACTIVE'; } catch { return false; }
}
export function assertLegacyFinancialWrite(org?: string) {
  if (legacyBooksReadOnly(org)) throw new Error('The historical cashbook is read-only. Use Business books for new entries; saved historical work remains available for owner review.');
}
