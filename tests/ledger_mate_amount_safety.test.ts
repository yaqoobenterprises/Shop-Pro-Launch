import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/services/ledgerService', () => ({ ledgerService: { getCategories: vi.fn(), getPaymentAccounts: vi.fn() } }));
import { prepareLedgerMateAction } from '../src/services/ledgerMateActionService';
import { ledgerService } from '../src/services/ledgerService';
import type { DailySummary } from '../src/types/ledger';
import { formatAmount } from '../src/services/ledgerMateChatUtils';

const summary = { business_date: '2026-12-02' } as DailySummary;

describe('LedgerMate exact action amounts', () => {
  it('shows the exact boundary and negative sub-unit amount in action previews', () => {
    expect(formatAmount(Number.MAX_SAFE_INTEGER)).toBe('Rs 90,071,992,547,409.91');
    expect(formatAmount(-50)).toBe('Rs -0.50');
    expect(formatAmount(125000)).toBe('Rs 1,250.00');
    expect(() => formatAmount(9007199254740992n)).toThrow(/safe integer/);
  });
  it.each(['Rs 1.005', 'Rs 1e3', 'Rs 12,34', 'Rs 90071992547409.92', 'Rs 100 and Rs 200'])('clarifies an unsafe or ambiguous amount: %s', async (amount) => {
    const result = await prepareLedgerMateAction(`Add printing income ${amount}`, [], summary);
    expect(result).toHaveProperty('clarification');
  });

  it('preserves a valid decimal amount in the confirmation preview', async () => {
    vi.mocked(ledgerService.getCategories).mockResolvedValue([{ id: 'print', name: 'Printing', kind: 'income', is_active: true }] as never);
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([{ id: 'cash', name: 'Cash', type: 'CASH', is_active: true }] as never);
    const result = await prepareLedgerMateAction('Add printing income Rs 123456789.87', [], summary);
    expect(result).toMatchObject({ pending: { kind: 'create', payload: { amountPaisa: 12345678987 } } });
  });
});
