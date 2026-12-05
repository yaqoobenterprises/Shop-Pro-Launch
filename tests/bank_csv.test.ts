import { describe, expect, it } from 'vitest';
import { bankMinor, mapBankRows, parseBankCsv, uniqueBankMatches, type BankMapping } from '../src/lib/bankCsv';

const mapping: BankMapping = { date: 0, description: 1, amount: 2, credit: 2, debit: 3, split: false, dateFormat: 'DMY' };
describe('exact bank CSV comparison', () => {
  it('reads quoted commas, escaped quotes and multiline text while preserving signed paisa', () => {
    const csv = parseBankCsv('\uFEFFDate,Description,Amount\r\n05/12/2026,"Transfer, ""customer""\nreference","1,234.50"\r\n05/12/2026,Fee,(10.25)\r\n');
    const rows = mapBankRows(csv, mapping, '2026-12-01', '2026-12-05');
    expect(rows[0]).toMatchObject({ date: '2026-12-05', amountMinor: '123450', description: 'Transfer, "customer"\nreference' });
    expect(rows[1].amountMinor).toBe('-1025');
    expect(bankMinor('90071992547409.93')).toBe('9007199254740993');
  });
  it('rejects bad dates, ambiguous formats, malformed files and out-of-range entries', () => {
    expect(() => parseBankCsv('Date,Amount\n2026-12-05,"unfinished')).toThrow(/unfinished/);
    expect(() => parseBankCsv('Date,Amount\n2026-12-05,1,extra')).toThrow(/consistently/);
    expect(() => mapBankRows([['Date','Description','Amount'], ['31/02/2026','Fee','1']], mapping, '2026-01-01', '2026-12-31')).toThrow(/invalid calendar/);
    expect(() => mapBankRows([['Date','Description','Amount'], ['06/12/2026','Fee','1']], mapping, '2026-12-01', '2026-12-05')).toThrow(/outside/);
    expect(() => bankMinor('12,34.50')).toThrow(/comma grouping/);
  });
  it('supports separate debit and credit columns without silently netting malformed rows', () => {
    const csv = parseBankCsv('Date,Text,Credit,Debit\n05/12/2026,Received,100,\n05/12/2026,Fee,,5');
    expect(mapBankRows(csv, { ...mapping, split: true }, '2026-12-01', '2026-12-05').map(row => row.amountMinor)).toEqual(['10000','-500']);
    csv[1][3] = '20'; expect(() => mapBankRows(csv, { ...mapping, split: true }, '2026-12-01', '2026-12-05')).toThrow(/not both/);
  });
  it('automatically pairs only unique date/amount matches on both sides', () => {
    const bank = [{ id: 'b1', date: '2026-12-05', description: '', amountMinor: '100' }, { id: 'b2', date: '2026-12-05', description: '', amountMinor: '200' }];
    const books = [{ id: 'd1', businessDate: '2026-12-05', movementMinor: '100' }, { id: 'd2', businessDate: '2026-12-05', movementMinor: '200' }, { id: 'd3', businessDate: '2026-12-05', movementMinor: '200' }];
    expect(uniqueBankMatches(bank, books)).toEqual({ b1: 'd1' });
    expect(uniqueBankMatches([...bank, { ...bank[0], id: 'b3' }], books)).toEqual({});
  });
});
