import { describe, expect, it } from 'vitest';
import { formatPKR, formatQuantity, lineTotalMinor, minorFromRupees, packToBase, rupeesFromMinor } from '../src/lib/financeMoney';
describe('exact PKR and pack arithmetic', () => {
  it('prints quantities without padding or losing precision on large values', () => {
    expect(formatQuantity('1.000000')).toBe('1');
    expect(formatQuantity('9007199254740993.250000')).toBe('9007199254740993.25');
    expect(formatQuantity('0.000001')).toBe('0.000001');
    expect(formatQuantity('-0.000000')).toBe('0');
    expect(formatQuantity('100')).toBe('100');
  });
  it('retains paisa beyond the JavaScript safe integer range', () => {
    expect(minorFromRupees('90071992547409.93')).toBe('9007199254740993');
    expect(rupeesFromMinor('9007199254740993')).toBe('90071992547409.93');
    expect(formatPKR('-1')).toBe('Rs -0.01');
  });
  it('rounds once to paisa, discounts the line and converts base units exactly', () => {
    expect(lineTotalMinor('0.5', '101', '1')).toBe('50');
    expect(packToBase('2', '500')).toBe('1000.000000');
    expect(() => packToBase('0.000001', '0.5')).toThrow(/six decimal/);
  });
  it('rejects floating syntax, negative values, excessive precision and discounts', () => {
    for (const value of ['1e3', '-1', '0.001', 'Infinity', 'NaN']) expect(() => minorFromRupees(value)).toThrow();
    expect(() => lineTotalMinor('1', '100', '101')).toThrow(/Discount/);
  });
});
