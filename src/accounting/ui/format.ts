import { moneyDecimal, parseMoney } from '../core/money';

export function referenceLabel(value: string): string {
  const match = /^LEGACY-(TRANSFER-)?(.+)$/i.exec(value);
  return match ? `MIG-${match[1] ? 'TRF-' : ''}${match[2].replaceAll('-', '').slice(0, 8).toUpperCase()}` : value;
}

export function money(minor: number): string {
  if (!Number.isSafeInteger(minor)) return 'Invalid amount';
  const negative = minor < 0;
  const digits = String(Math.abs(minor)).padStart(3, '0');
  const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const amount = `${whole}.${digits.slice(-2)}`;
  return negative ? `(${amount})` : amount;
}
export function minorInput(value: string): number {
  const amount = parseMoney(value);
  if (amount < 0) throw new Error('Enter a nonnegative amount.');
  return amount;
}
export function moneyInput(value: number): string {
  return moneyDecimal(value);
}
export function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function dateLabel(value: string): string {
  return value
    ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`))
    : '—';
}
export function fiscalStart(value = today()): string {
  const year = Number(value.slice(0, 4));
  return `${Number(value.slice(5, 7)) >= 7 ? year : year - 1}-07-01`;
}
export function exportCsv(name: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (value: string | number) => {
    const text = String(value);
    return `"${(/^-?\d+(\.\d+)?$/.test(text) ? text : text.replace(/^[\t\r\n ]*[=+@-]/, (match) => `'${match}`)).replaceAll('"', '""')}"`;
  };
  const csv = '\ufeff' + [headers, ...rows].map((row) => row.map(escape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
