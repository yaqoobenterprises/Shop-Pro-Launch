/** Parse a complete decimal amount without passing its cents through floating point. */
export function decimalToMinorUnits(value: string): { minor: number; error?: 'format' | 'range' } {
  if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) {
    return { minor: 0, error: 'format' };
  }
  const negative = value.startsWith('-');
  const [whole, fraction = ''] = value.replace(/^[+-]/, '').replaceAll(',', '').split('.');
  const minor = BigInt(whole || '0') * 100n + BigInt(fraction.padEnd(2, '0'));
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return { minor: 0, error: 'range' };
  return { minor: Number(negative ? -minor : minor) };
}

/** Machine-readable decimal for exports; never divide minor units through floating point. */
export function minorUnitsToDecimal(value: number | bigint): string {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new Error('Amount must be safe integer minor units.');
  const minor = BigInt(value);
  const absolute = minor < 0n ? -minor : minor;
  return `${minor < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}
