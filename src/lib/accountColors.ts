/** Stable theme slot, independent of current balance or rank. */
export function accountColorIndex(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return (hash >>> 0) % 5;
}

/** Assign distinct slots to the first five accounts in stable ID order.
 * Balances and display order never affect the assignment. More than five
 * accounts reuse the palette; slot six is reserved for Other accounts.
 */
export function accountColorSlots(ids: readonly string[]): Map<string, number> {
  const result = new Map<string, number>();
  const used = new Set<number>();
  for (const id of [...new Set(ids)].sort()) {
    let slot = accountColorIndex(id);
    if (used.size < 5) {
      while (used.has(slot)) slot = (slot + 1) % 5;
    }
    result.set(id, slot);
    used.add(slot);
  }
  return result;
}
