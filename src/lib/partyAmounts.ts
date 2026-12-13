import { minorUnitsToDecimal } from './decimalMoney';
import { inventoryMoney } from './inventoryAmounts';
import { formatMoney } from '../regional/format';

export function parsePartyAmount(value: string): string {
  const minor = inventoryMoney(value);
  if (minor === null) throw new Error('Enter a valid amount with up to two decimal places.');
  return String(minor);
}

export function partyAmountInput(minor: string): string {
  return minorUnitsToDecimal(Number(minor));
}

export function formatPartyAmount(minor: string): string {
  return formatMoney(BigInt(minor));
}
