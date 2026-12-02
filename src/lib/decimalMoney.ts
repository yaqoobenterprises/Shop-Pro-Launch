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
