import { minorFromRupees } from './financeMoney';
export interface BankRow { id: string; date: string; description: string; amountMinor: string }
export interface BankMapping { date: number; description: number; amount: number; credit: number; debit: number; split: boolean; dateFormat: 'ISO' | 'DMY' | 'MDY' }
export function parseBankCsv(input: string): string[][] {
  if (input.length > 2097152) throw new Error('Choose a CSV smaller than 2 MB.');
  const text = input.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n').replaceAll('\r', '\n'), rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false, closed = false;
  const field = () => { row.push(cell); cell = ''; closed = false; if (row.length > 64) throw new Error('CSV has too many columns.'); };
  const line = () => { field(); if (row.some(value => value.trim() !== '')) rows.push(row); row = []; if (rows.length > 10001) throw new Error('Use at most 10,000 statement rows.'); };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) { if (char === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; closed = true; } } else cell += char; }
    else if (char === ',') field();
    else if (char === '\n') line();
    else if (closed && /\s/.test(char)) continue;
    else if (closed) throw new Error('Unexpected text after a quoted CSV field.');
    else if (char === '"') { if (cell) throw new Error('Unexpected quote in CSV.'); quoted = true; }
    else cell += char;
    if (cell.length > 10000) throw new Error('A CSV field is too long.');
  }
  if (quoted) throw new Error('CSV contains an unfinished quoted field.');
  if (cell || row.length || closed) line();
  if (rows.length < 2 || rows[0].length < 2 || rows.some(row => row.length !== rows[0].length)) throw new Error('Choose a CSV with a header and consistently sized rows.');
  return rows;
}
export function bankMinor(input: string): string {
  let value = input.trim().replace(/^(?:PKR|Rs\.?)\s*/i, '').replaceAll('\u2212', '-');
  const negative = value.startsWith('-') || (value.startsWith('(') && value.endsWith(')'));
  value = value.replace(/^[+-]/, '');
  if (value.startsWith('(') && value.endsWith(')')) value = value.slice(1, -1);
  if (value.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(value)) throw new Error('Check the comma grouping in statement amounts.');
  const minor = minorFromRupees(value.replaceAll(',', ''));
  return negative && minor !== '0' ? `-${minor}` : minor;
}
function bankDate(input: string, format: BankMapping['dateFormat']): string {
  const raw = input.trim(), parts = format === 'ISO' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw) : /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(raw);
  if (!parts) throw new Error('A statement date does not match the selected date format.');
  const year = Number(format === 'ISO' ? parts[1] : parts[3]);
  const month = Number(format === 'ISO' || format === 'MDY' ? parts[format === 'ISO' ? 2 : 1] : parts[2]);
  const day = Number(format === 'ISO' ? parts[3] : format === 'DMY' ? parts[1] : parts[2]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) throw new Error('Statement contains an invalid calendar date.');
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
export function mapBankRows(csv: string[][], mapping: BankMapping, from: string, to: string): BankRow[] {
  return csv.slice(1).map((row, index) => {
    try {
      const date = bankDate(row[mapping.date] || '', mapping.dateFormat);
      if (date < from || date > to) throw new Error('Date falls outside this Shop Pro statement range.');
      let amountMinor: string;
      if (mapping.split) {
        const credit = BigInt(bankMinor(row[mapping.credit] || '0')), debit = BigInt(bankMinor(row[mapping.debit] || '0'));
        if (credit < 0n || debit < 0n || (credit > 0n && debit > 0n)) throw new Error('Use positive amounts in either credit or debit, not both.');
        amountMinor = (credit - debit).toString();
      } else amountMinor = bankMinor(row[mapping.amount] || '');
      return { id: String(index + 2), date, description: mapping.description >= 0 ? row[mapping.description] : '', amountMinor };
    } catch (error) { throw new Error(`CSV row ${index + 2}: ${error instanceof Error ? error.message : 'Check this row.'}`, { cause: error }); }
  });
}
export function uniqueBankMatches(bank: BankRow[], books: { id: string; businessDate: string; movementMinor: string }[]): Record<string, string> {
  const groups = <T,>(rows: T[], key: (row: T) => string) => {
    const result = new Map<string, T[]>(); for (const row of rows) { const group = key(row); result.set(group, [...(result.get(group) || []), row]); } return result;
  };
  const bankGroups = groups(bank, row => `${row.date}:${row.amountMinor}`), bookGroups = groups(books, row => `${row.businessDate}:${row.movementMinor}`), matches: Record<string, string> = {};
  for (const [key, rows] of bankGroups) if (rows.length === 1 && bookGroups.get(key)?.length === 1) matches[rows[0].id] = bookGroups.get(key)![0].id;
  return matches;
}
