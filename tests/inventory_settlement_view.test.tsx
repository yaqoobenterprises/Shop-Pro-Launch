import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { InventoryView } from '../src/components/inventory/InventoryView';
import { formatPaisa } from '../src/lib/money';
import type { InventoryDocument } from '../src/services/inventoryService';

const service = vi.hoisted(() => ({
  loadInventory: vi.fn(), loadInventoryDocuments: vi.fn(), loadInventoryDetail: vi.fn(), recordInventoryPayment: vi.fn(),
}));
vi.mock('../src/services/inventoryService', async importOriginal => ({ ...await importOriginal<object>(), ...service }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ organization: { id: 'test-shop' }, user: { role: 'OWNER' } }) }));
vi.mock('../src/context/AppContext', () => ({ useApp: () => ({ refreshData: vi.fn(), showToast: vi.fn() }) }));

it('directs an empty inventory to item setup before opening stock or recording a purchase', async () => {
  service.loadInventory.mockResolvedValue({ items: [], parties: [], components: [], accounts: [] });
  render(<InventoryView />);
  expect(await screen.findByText('No items yet')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add item' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Opening stock' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'New purchase' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'New sale' })).toBeDisabled();
});

it('keeps the receipt visible after the final payment removes the invoice from Receivable', async () => {
  const invoice: InventoryDocument = { id: 'sale', document_number: 11, kind: 'sale', business_date: '2026-06-01',
    due_date: '2026-06-15', party_id: null, reference: null, note: null, total_paisa: 900, paid_paisa: 0, due_paisa: 900,
    cogs_paisa: 100, payment_revision: 0, reversal_id: null, reversed_on: null, reversal_reason: null };
  const paid = { ...invoice, paid_paisa: 900, due_paisa: 0, payment_revision: 1 };
  service.loadInventory.mockResolvedValue({ items: [], parties: [], components: [], accounts: [{ id: 'till', name: 'Shop till' }] });
  service.loadInventoryDocuments.mockResolvedValueOnce({ documents: [invoice], more: false }).mockResolvedValue({ documents: [], more: false });
  service.loadInventoryDetail.mockResolvedValueOnce({ document: invoice, lines: [], payments: [], movements: [] })
    .mockResolvedValue({ document: paid, lines: [], movements: [], payments: [{ id: 'receipt', amount_paisa: 900,
      business_date: '2026-06-01', payment_accounts: { name: 'Shop till' } }] });
  service.recordInventoryPayment.mockResolvedValue(undefined);

  render(<InventoryView />);
  fireEvent.click(screen.getByRole('button', { name: 'Receivable', exact: true }));
  expect(await screen.findByText(/Due .*Jun/)).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'View sale 11' }));
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(await dialog.findByRole('button', { name: 'Record receipt' }));
  fireEvent.change(dialog.getByRole('textbox', { name: 'Amount' }), { target: { value: '9.00' } });
  fireEvent.click(dialog.getByRole('combobox'));
  fireEvent.click(screen.getByRole('option', { name: 'Shop till' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Record receipt' }));

  expect(await dialog.findByRole('heading', { name: 'Receipts' })).toBeInTheDocument();
  expect(dialog.getByText('Outstanding')).toHaveTextContent(`Outstanding ${formatPaisa(0)}`);
  expect(dialog.queryByRole('button', { name: 'Record receipt' })).toBeNull();
  expect(await screen.findByText('No outstanding documents.')).toBeInTheDocument();
});
