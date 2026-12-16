import { decimalToMinorUnits } from './decimalMoney';

const quantityScale = 10_000n;
const maxAmount = 99_999_999_999_999;

export function inventoryQuantity(value: string): bigint | null {
  const raw = value.trim();
  if (!/^\d{1,14}(?:\.\d{1,4})?$/.test(raw)) return null;
  const [whole, fraction = ''] = raw.split('.');
  const quantity = BigInt(whole) * quantityScale + BigInt(fraction.padEnd(4, '0'));
  return quantity <= BigInt(maxAmount) * quantityScale ? quantity : null;
}

export function inventoryMoney(value: string): number | null {
  const { error, minor } = decimalToMinorUnits(value.trim());
  return !error && minor >= 0 && minor <= maxAmount ? minor : null;
}

export function inventoryLineAmount(quantity: bigint, unitPrice: number): number | null {
  if (typeof quantity !== 'bigint' || quantity < 0n || quantity > BigInt(maxAmount) * quantityScale ||
      !Number.isSafeInteger(unitPrice) || unitPrice < 0 || unitPrice > maxAmount) return null;
  const total = (quantity * BigInt(unitPrice) + quantityScale / 2n) / quantityScale;
  return total > BigInt(maxAmount) ? null : Number(total);
}

/** Quantity arrives as decimal text from PostgreSQL to retain all four places. */
export function displayInventoryQuantity(value: string): string {
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}
