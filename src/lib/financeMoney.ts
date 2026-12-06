const MAX_MINOR = 9223372036854775807n;
const SCALE = 1000000n;
export function minorFromRupees(value: string): string {
  if (!/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(value.trim())) throw new Error('Enter a non-negative PKR amount with at most two decimal places.');
  const [whole, fraction = ''] = value.trim().split('.');
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (amount > MAX_MINOR) throw new Error('Amount exceeds the supported limit.');
  return amount.toString();
}
export function signedMinorFromRupees(value: string): string {
  const text = value.trim(), negative = text.startsWith('-');
  const amount = minorFromRupees(negative ? text.slice(1) : text);
  return negative && amount !== '0' ? `-${amount}` : amount;
}
export function rupeesFromMinor(value: string): string {
  const amount = BigInt(value), absolute = amount < 0n ? -amount : amount;
  return `${amount < 0n ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
}
export function formatPKR(value: string): string {
  const amount = BigInt(value), [whole, fraction] = rupeesFromMinor((amount < 0n ? -amount : amount).toString()).split('.');
  return `Rs ${amount < 0n ? '-' : ''}${BigInt(whole).toLocaleString('en-PK')}.${fraction}`;
}
export function formatQuantity(value: string): string {
  const text = value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
  return text === '-0' ? '0' : text;
}
export function quantityMicros(value: string): bigint {
  if (!/^(0|[1-9]\d*)(\.\d{1,6})?$/.test(value)) throw new Error('Quantity needs at most six decimal places.');
  const [whole, fraction = ''] = value.split('.');
  const result = BigInt(whole) * SCALE + BigInt(fraction.padEnd(6, '0'));
  if (result >= 100000000000000n * SCALE) throw new Error('Quantity exceeds the supported limit.');
  return result;
}
export function packToBase(quantity: string, pack: string): string {
  const result = quantityMicros(quantity) * quantityMicros(pack);
  if (result % SCALE !== 0n) throw new Error('Pack conversion exceeds six decimal places.');
  const micros = result / SCALE;
  return `${micros / SCALE}.${(micros % SCALE).toString().padStart(6, '0')}`;
}
export function ratePerBaseMinor(packRate: string, pack: string): string {
  const factor = quantityMicros(pack);
  if (factor <= 0n || !/^\d+$/.test(packRate)) throw new Error('Choose a valid pack size and rate.');
  return ((BigInt(packRate) * SCALE + factor / 2n) / factor).toString();
}
export function lineTotalMinor(quantity: string, rate: string, discount = '0'): string {
  const micros = quantityMicros(quantity);
  if (micros <= 0n || !/^\d+$/.test(rate) || !/^\d+$/.test(discount)) throw new Error('Enter a positive quantity and exact amounts.');
  const total = (micros * BigInt(rate) + SCALE / 2n) / SCALE - BigInt(discount);
  if (total < 0n) throw new Error('Discount exceeds the line amount.');
  if (total > MAX_MINOR) throw new Error('Line amount exceeds the supported limit.');
  return total.toString();
}
export function shopToday(): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  return ['year', 'month', 'day'].map(type => parts.find(p => p.type === type)?.value).join('-');
}
