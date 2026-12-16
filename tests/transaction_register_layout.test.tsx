import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TransactionRegister } from '../src/components/sales/TransactionRegister';
import type { Transaction } from '../src/types/ledger';

const entry: Transaction = {
  id: 'one', type: 'income', amount_paisa: 2000, category_id: null,
  account_id: 'cash', business_date: '2026-12-15', device_entry_time: '',
  raw_text: 'First entry', status: 'active', idempotency_key: 'one',
  created_by: 'owner', created_by_name: 'Owner', created_at: '', updated_at: '',
};

describe('Transaction register presentation', () => {
  it('contains only records in the scroll region and resets it when changing pages', () => {
    const onPageChange = vi.fn();
    const props = {
      transactions: [entry], total: 26, page: 0, pageSize: 25,
      loading: false, error: '', onView: vi.fn(), onRetry: vi.fn(), onPageChange,
      toolbar: <input aria-label="Search transactions" />,
    };
    const view = render(<TransactionRegister {...props} />);
    const list = screen.getByRole('region', { name: 'Transaction list' });
    expect(within(list).getByRole('list', { name: 'Transaction records' })).toBeInTheDocument();
    expect(list).not.toContainElement(screen.getByRole('textbox', { name: 'Search transactions' }));
    const next = screen.getByRole('button', { name: 'Next transaction page' });
    expect(list).not.toContainElement(next);
    list.scrollTop = 250;
    fireEvent.click(next);
    expect(onPageChange).toHaveBeenCalledWith(1);
    view.rerender(<TransactionRegister {...props} page={1} />);
    expect(list.scrollTop).toBe(0);
    expect(list).toHaveFocus();
    const search = screen.getByRole('textbox', { name: 'Search transactions' });
    search.focus();
    view.rerender(<TransactionRegister {...props} page={0} />);
    expect(search).toHaveFocus();
  });

  it('preserves supplied order, signs, and pending receipt restrictions', () => {
    const pending: Transaction = { ...entry, id: 'two', business_date: '2026-12-12',
      type: 'expense', raw_text: 'Pending entry', posting_state: 'pending' };
    const onView = vi.fn();
    render(<TransactionRegister transactions={[entry,pending]} total={2} page={0} pageSize={25}
      loading={false} error="" onView={onView} onRetry={vi.fn()} onPageChange={vi.fn()} />);
    const rows = within(screen.getByRole('region', { name: 'Transaction list' })).getAllByRole('button');
    expect(rows[0]).toHaveTextContent('+Rs 20');
    expect(rows[1]).toHaveTextContent('−Rs 20');
    expect(rows[1]).toHaveTextContent('Pending on this device');
    expect(rows[1]).toBeDisabled();
    fireEvent.click(rows[1]);
    expect(onView).not.toHaveBeenCalled();
    fireEvent.click(rows[0]);
    expect(onView).toHaveBeenCalledWith(entry);
  });
  it('groups contiguous business dates without reordering records or hiding special financial types', () => {
    const rows: Transaction[] = [entry, { ...entry, id: 'two', raw_text: 'Contribution', type: 'capital_in' },
      { ...entry, id: 'three', raw_text: 'Voided adjustment', business_date: '2026-12-14', type: 'adjustment', adjustment_dir: 'out', status: 'voided', amount_paisa: Number.MAX_SAFE_INTEGER }];
    render(<TransactionRegister transactions={rows} total={3} page={0} pageSize={25}
      loading={false} error="" onView={vi.fn()} onRetry={vi.fn()} onPageChange={vi.fn()} />);
    const list = within(screen.getByRole('list', { name: 'Transaction records' }));
    expect(list.getAllByRole('heading', { level: 3 })).toHaveLength(2);
    const buttons = list.getAllByRole('button');
    expect(buttons[1]).toHaveTextContent('Capital added');
    expect(buttons[2]).toHaveTextContent('Voided');
    expect(buttons[2]).toHaveTextContent('90,071,992,547,409.91');
    expect(buttons[2]).toHaveAttribute('data-long-amount', 'true');
  });
});
