import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataTable } from '../src/components/tables/DataTable';
import { transactionColumns } from '../src/components/tables/transactionColumns';
import { TransactionMobileRow } from '../src/components/tables/TransactionMobileRow';
import { minorUnitsToDecimal } from '../src/lib/decimalMoney';
import type { Transaction } from '../src/types/ledger';

describe('register financial meaning and exact CSV boundary', () => {
  it.each([[Number.MAX_SAFE_INTEGER, '90071992547409.91'], [-Number.MAX_SAFE_INTEGER, '-90071992547409.91'], [50, '0.50'], [0, '0.00']])('retains %s minor units in machine-readable decimal', (minor, decimal) => {
    expect(minorUnitsToDecimal(Number(minor))).toBe(decimal);
  });
  it.each([NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1])('refuses unsupported export minor units: %s', value => {
    expect(() => minorUnitsToDecimal(value)).toThrow(/safe integer/);
  });
  it.each([['in', '+Rs 0.50', 'Increase'], ['out', '−Rs 0.50', 'Decrease'], [undefined, 'Rs 0.50', 'Direction unavailable']] as const)('agrees between desktop and phone for adjustment direction %s', (adjustment_dir, amount, label) => {
    const transaction = { id: 'legacy-entry', type: 'adjustment', adjustment_dir, amount_paisa: 50, raw_text: 'Correction', business_date: '2026-12-03', status: 'active', created_at: '2026-12-03T08:00:00Z' } as Transaction;
    render(<><DataTable data={[transaction]} columns={transactionColumns()} label="Register" getRowId={tx => tx.id} /><TransactionMobileRow transaction={transaction} onView={vi.fn()} /></>);
    expect(screen.getByRole('table')).toHaveTextContent(`Balance adjustment · ${label}`);
    expect(screen.getByRole('table')).toHaveTextContent(amount);
    expect(screen.getByRole('button', { name: /Correction/ })).toHaveTextContent(`Balance adjustment · ${label}`);
    expect(screen.getByRole('table')).toHaveTextContent('Account name unavailable');
    expect(screen.getByRole('button', { name: /Correction/ })).toHaveTextContent('Account name unavailable');
    if (!adjustment_dir) expect(screen.queryByText('−Rs 0.50')).not.toBeInTheDocument();
  });
});
