export const LEGACY_HEADERS = ['ID', 'Business Date', 'Device Time', 'Type', 'Category', 'Amount (PKR)', 'Raw Text', 'Status', 'Void Reason', 'Created By', 'Account ID', 'Account', 'Adjustment Direction'];

/** RFC 4180 parser: quoted commas/newlines/escaped quotes retain their source values. */
export function parseLegacyCsv(text: string): Record<string, string>[] {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const records: string[][] = [];
  let row: string[] = [], field = '', quoted = false, closedQuote = false;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (quoted) {
      if (character === '"') {
        if (input[index + 1] === '"') { field += '"'; index++; }
        else { quoted = false; closedQuote = true; }
      } else field += character;
      continue;
    }
    if (character === '"') {
      if (field || closedQuote) throw new Error('Malformed CSV quote.');
      quoted = true;
    } else if (character === ',' || character === '\r' || character === '\n') {
      row.push(field); field = ''; closedQuote = false;
      if (character !== ',') {
        if (character === '\r' && input[index + 1] === '\n') index++;
        if (row.length > 1 || row[0] !== '') records.push(row);
        row = [];
      }
    } else {
      if (closedQuote) throw new Error('Unexpected text after a quoted CSV field.');
      field += character;
    }
  }
  if (quoted) throw new Error('CSV contains an unterminated quoted field.');
  if (field || row.length || closedQuote) { row.push(field); if (row.length > 1 || row[0] !== '') records.push(row); }
  const headers = records.shift();
  if (!headers || headers.length !== LEGACY_HEADERS.length || headers.some((value, index) => value !== LEGACY_HEADERS[index])) throw new Error('This file does not match the Shop Pro ledger export columns.');
  return records.map((values, index) => {
    if (values.length !== headers.length) throw new Error(`CSV row ${index + 2} has ${values.length} values; expected ${headers.length}.`);
    return Object.fromEntries(headers.map((key, column) => [key, values[column]]));
  });
}

export async function sourceHash(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Import requires a secure browser context for source-file integrity checks.');
  const bytes = new TextEncoder().encode(text);
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map(value => value.toString(16).padStart(2, '0')).join('');
}
