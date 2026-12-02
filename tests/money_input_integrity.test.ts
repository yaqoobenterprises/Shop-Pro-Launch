import { describe, expect, it } from 'vitest';
import { parseInputToPaisa, rupeesToPaisa } from '../src/lib/money';
import { parseLocalizedMoneyInput, parseMoneyInput } from '../src/regional/moneyInput';
import { parseMessage } from '../src/parser';

describe('complete and exact financial amounts', () => {
  it.each(['12abc', '100 200', '1.005', '1e3', '12,34', '1,2,3', '100.00.50', 'Infinity', '1rs2'])('rejects a partial or malformed amount: %s', (input) => {
    expect(parseInputToPaisa(input).isValid).toBe(false);
    expect(parseMoneyInput(input, 'PKR').isValid).toBe(false);
  });

  it.each(['0.29', '1.15', '.50', '123456789.87', '90071992547409.91'])('preserves every minor unit in %s', (input) => {
    const [whole, fraction] = input.split('.');
    const expected = Number(BigInt(whole) * 100n + BigInt(fraction));
    expect(parseInputToPaisa(input)).toEqual({ paisa: expected, isValid: true });
    expect(parseMoneyInput(input, 'PKR')).toEqual({ minor: expected, isValid: true });
    expect(parseLocalizedMoneyInput(input, 'en-US')).toEqual({ minor: expected, isValid: true });
  });

  it('rejects amounts beyond supported integer precision', () => {
    expect(parseInputToPaisa('90071992547409.92').isValid).toBe(false);
    expect(parseLocalizedMoneyInput('90071992547409,92', 'de-DE').isValid).toBe(false);
    expect(() => rupeesToPaisa(Number.MAX_SAFE_INTEGER)).toThrow(/safe integer/);
  });

  it.each(['PRINT 1.005', 'PRINT 1e3', 'PRINT 90071992547409.92', 'PRINT 12,34', 'PRINT 100.00.50', 'PRINT .500', 'PRINT 1.005 300'])('asks for clarification instead of posting a different number: %s', (input) => {
    const entry = parseMessage(input).entries[0];
    expect(entry.canAutoSave).toBe(false);
    expect(entry.amountPaisa).toBeNull();
  });

  it('preserves all separators in a large grouped cashbook amount', () => {
    expect(parseMessage('PRINT 1,000,000.29').entries[0].amountPaisa).toBe(100000029);
    expect(parseMessage('PRINT .50').entries[0].amountPaisa).toBe(50);
    expect(parseInputToPaisa('500.')).toEqual({ paisa: 50000, isValid: true });
  });
});
