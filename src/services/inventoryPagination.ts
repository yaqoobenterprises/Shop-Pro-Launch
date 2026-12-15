interface Row { id: string }
interface Page<T> { data: T[] | null; error: { message: string } | null; count?: number | null }
/** A detail screen must never silently present a truncated payment or movement history. */
export async function readInventoryPages<T extends Row>(
  load: (from: number, to: number) => PromiseLike<Page<T>>, verify: () => void,
): Promise<T[]> {
  const size = 500;
  const rows: T[] = [];
  const ids = new Set<string>();
  let expected: number | undefined;
  for (let from = 0; ; from += size) {
    verify();
    const { data, error, count } = await load(from, from + size - 1);
    verify();
    if (error) throw new Error(error.message);
    if (!Array.isArray(data)) throw new Error('Inventory history could not be verified. Please retry.');
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw new Error('Complete inventory history could not be verified. Please retry.');
    }
    if (expected !== undefined && count !== expected) throw new Error('Inventory history changed while loading. Please retry.');
    expected = count;
    for (const row of data) {
      if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id)) throw new Error('Inventory history changed while loading. Please retry.');
      ids.add(row.id);
      rows.push(row);
    }
    if (rows.length > expected || data.length > size || (data.length < size && rows.length !== expected)) {
      throw new Error('Complete inventory history could not be verified. Please retry.');
    }
    if (rows.length === expected) return rows;
    if (rows.length >= 100_000) throw new Error('Inventory history is too large to open completely. Contact support.');
  }
}
