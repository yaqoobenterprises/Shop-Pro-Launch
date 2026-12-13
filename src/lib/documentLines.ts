import { inventoryUnits } from './inventoryNumbers';
import type { DocumentLine } from '../types/parties';
export function documentLineTotal(lines: DocumentLine[]): string {
  return lines.reduce((total, line) => {
    const quantity = inventoryUnits(line.quantity);
    if (quantity <= 0n || !/^\d{1,12}$/.test(line.unitPriceMinor)) throw new Error('Review item quantities and prices.');
    return total + (quantity * BigInt(line.unitPriceMinor) + 500n) / 1000n;
  }, 0n).toString();
}
