/** Money entering arithmetic must already be integer minor units. Never coerce it. */
export function assertMinorUnits(value: number): void {
  if (!Number.isSafeInteger(value)) throw new Error('Amount must be safe integer minor units.');
}

export function addMinorUnits(left: number, right: number): number {
  assertMinorUnits(left);
  assertMinorUnits(right);
  const sum = BigInt(left) + BigInt(right);
  if (sum > BigInt(Number.MAX_SAFE_INTEGER) || sum < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error('Financial total exceeds supported amount precision.');
  }
  return Number(sum);
}

export function positiveMinorUnits(value: number): number {
  assertMinorUnits(value);
  if (value <= 0) throw new Error('Posted amount must be greater than zero.');
  return value;
}

/** Sum the whole set exactly, including valid large offsetting account balances. */
export function sumMinorUnits(values: Iterable<number>): number {
  let sum = 0n;
  for (const value of values) { assertMinorUnits(value); sum += BigInt(value); }
  if (sum > BigInt(Number.MAX_SAFE_INTEGER) || sum < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error('Financial total exceeds supported amount precision.');
  }
  return Number(sum);
}
