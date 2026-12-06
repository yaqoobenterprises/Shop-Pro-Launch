/**
 * Integer Paisa Money Engine
 * In Pakistan, 1 Rupee = 100 Paisa.
 * All ledger amounts are strictly stored and computed as integer paisa (BIGINT in Postgres).
 * Zero floating-point rounding errors.
 */

import { formatMoney } from '../regional/format';
import { decimalToMinorUnits } from './decimalMoney';

/** Convert Rupee number (e.g. 300 or 300.50) to integer paisa (30000 or 30050) */
export function rupeesToPaisa(rupees: number): number {
  if (!Number.isFinite(rupees)) {
    throw new Error('Invalid rupee amount: must be a finite number');
  }
  const paisa = Math.round(rupees * 100);
  if (!Number.isSafeInteger(paisa)) throw new Error('Amount exceeds safe integer range');
  return paisa;
}

/** Convert integer paisa to floating rupee value for display or calculation */
export function paisaToRupees(paisa: number): number {
  if (!Number.isSafeInteger(paisa)) {
    throw new Error('Paisa amount must be a safe integer');
  }
  return paisa / 100;
}

/** Format integer minor units using the shop currency, retaining the historical PKR format by default. */
export function formatPaisa(paisa: number, options?: { showPaisaIfFraction?: boolean }): string {
  return formatMoney(paisa, { showFractional: options?.showPaisaIfFraction });
}

/** Parse an amount string from user input or parser (e.g. "300", "2000", "12.50", "200,000") into integer paisa */
export function parseInputToPaisa(input: string, options: { allowZero?: boolean } = {}): { paisa: number; isValid: boolean; error?: string } {
  if (!input || typeof input !== 'string') {
    return { paisa: 0, isValid: false, error: 'Empty amount input' };
  }

  // Clean commas, spaces, currency symbols
  const cleaned = input
    .trim()
    .replace(/^(?:rs\.?|pkr)\s*/i, '')
    .replace(/\s*(?:rs\.?|pkr)$/i, '')
    .replace(/=?\/-$/, '')
    .trim();

  const parsed = decimalToMinorUnits(cleaned);
  if (parsed.error === 'range') {
    return { paisa: 0, isValid: false, error: 'Amount exceeds safe integer range' };
  }
  if (parsed.error) {
    return { paisa: 0, isValid: false, error: `Invalid number format: "${input}"` };
  }

  if (parsed.minor < 0 || (!options.allowZero && parsed.minor === 0)) {
    return { paisa: 0, isValid: false, error: options.allowZero ? 'Amount cannot be negative' : 'Amount must be greater than zero' };
  }

  return { paisa: parsed.minor, isValid: true };
}

/** Calculate Net Profit strictly as Income - Expense */
export function calculateNetProfitPaisa(incomePaisa: number, expensePaisa: number): number {
  return addMinorUnits(incomePaisa, -expensePaisa);
}

export function requirePositiveMinorUnits(value: unknown): number {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error('Amounts must be positive safe integer minor units.');
  }
  return amount;
}

/** Fail before an aggregate silently rounds outside supported integer precision. */
export function addMinorUnits(total: number, amount: number): number {
  const result = total + amount;
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(amount) || !Number.isSafeInteger(result)) {
    throw new Error('Totals exceed the supported integer precision.');
  }
  return result;
}
