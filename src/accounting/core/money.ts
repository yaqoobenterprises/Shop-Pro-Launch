import { decimalToMinorUnits, minorUnitsToDecimal } from '../../lib/decimalMoney';

export function minor(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error('Amounts must be safe integer minor units.');
  return value;
}
export function positiveMinor(value: unknown): number {
  const amount = minor(value);
  if (amount <= 0) throw new Error('Amount must be greater than zero.');
  return amount;
}
export function sumMinor(values: Iterable<number>): number {
  let total = 0n;
  for (const value of values) total += BigInt(minor(value));
  if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER)) throw new Error('Total exceeds supported integer precision.');
  return Number(total);
}
export function parseMoney(value: string): number {
  const result = decimalToMinorUnits(value.trim());
  if (result.error) throw new Error(result.error === 'range' ? 'Amount exceeds supported precision.' : 'Enter a valid amount with at most two decimal places.');
  return result.minor;
}
export const moneyDecimal = minorUnitsToDecimal;

export function businessDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use a valid YYYY-MM-DD business date.');
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new Error('Use a valid calendar date.');
  return value;
}
