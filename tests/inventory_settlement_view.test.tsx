import 'fake-indexeddb/auto';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {setSecurityPrincipal} from '../src/lib/security';
import { InventoryView } from '../src/components/inventory/InventoryView';
import { formatPaisa } from '../src/lib/money';
import type { InventoryDocument } from '../src/services/inventoryService';

beforeEach(()=>{window.location.hash='';setSecurityPrincipal({id:'test-owner',organizationId:'test-shop',role:'OWNER',fullName:'Owner'});});
const service = vi.hoisted(() => ({
  loadInventory: vi.fn(), loadInventoryDocuments: vi.fn(), loadInventoryDetail: vi.fn(), recordInventoryPayment: vi.fn(), recordInventoryDocument: vi.fn(),
}));
vi.mock('../src/services/inventoryService', async importOriginal => ({ ...await importOriginal<object>(), ...service }));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ organization: { id: 'test-shop' }, user: { role: 'OWNER' } }) }));
vi.mock('../src/context/AppContext', () => ({ useApp: () => ({ refreshData: vi.fn(), showToast: vi.fn() }) }));

it('offers inline stock item setup from a first purchase', async () => {
  service.loadInventory.mockResolvedValue({ items: [], parties: [], components: [], accounts: [] });
  render(<InventoryView />);
  expect(await screen.findByText('No items yet')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add item' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Opening stock' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'New purchase' }));
  expect(screen.getByText('Add the stock item you bought.')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Item name' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();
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
  await waitFor(()=>expect(dialog.getByRole('button', {name:'Record receipt'})).toBeEnabled());
  fireEvent.click(dialog.getByRole('button', { name: 'Record receipt' }));

  expect(await dialog.findByRole('heading', { name: 'Receipts' })).toBeInTheDocument();
  expect(dialog.getByText('Outstanding')).toHaveTextContent(`Outstanding ${formatPaisa(0)}`);
  expect(dialog.queryByRole('button', { name: 'Record receipt' })).toBeNull();
  expect(await screen.findByText('No outstanding documents.')).toBeInTheDocument();
});

it('posts a service sale with actual stock usage in the same inventory document as the payment', async () => {
  service.loadInventory.mockResolvedValue({
    items: [
      { id: 'paper', kind: 'stock', name: 'A4 paper', unit: 'sheet', quantity: '100', value_paisa: 5000 },
      { id: 'copy', kind: 'service', name: 'Photocopy', unit: 'copy', quantity: '0', value_paisa: 0 },
    ],
    components: [{ service_id: 'copy', item_id: 'paper', quantity: '1' }],
    accounts: [{ id: 'till', name: 'Shop till' }], parties: [],
  });
  service.recordInventoryDocument.mockResolvedValue(undefined);
  render(<InventoryView />);
  await screen.findByText('A4 paper');
  fireEvent.click(screen.getByRole('button', { name: 'New sale' }));
  const form = within(screen.getByRole('form', { name: 'Sale' }));
  await waitFor(()=>expect(form.getByRole('button',{name:'Post sale'})).toBeEnabled());
  fireEvent.click(form.getByRole('combobox', { name: 'Item or service' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Photocopy · Service' }));
  fireEvent.change(form.getByRole('textbox', { name: 'Quantity (copy)' }), { target: { value: '10' } });
  fireEvent.change(form.getByRole('textbox', { name: 'Price per unit' }), { target: { value: '5' } });
  expect(form.getByText('10 sheet')).toBeInTheDocument();
  fireEvent.click(form.getByText('Materials', {selector:'summary'}));
  fireEvent.click(form.getByRole('button', { name: 'Enter actual usage' }));
  const quantity = form.getByRole('textbox', { name: 'Quantity used' });
  expect(quantity).toHaveValue('10');
  fireEvent.change(quantity, { target: { value: '8' } });
  fireEvent.click(form.getByRole('button', { name: 'Post sale' }));
  await screen.findByText('A4 paper');
  expect(service.recordInventoryDocument).toHaveBeenCalledExactlyOnceWith('test-shop', expect.any(String), expect.objectContaining({
    kind: 'sale', paid_paisa: 5000, account_id: 'till', party_id: null,
    lines: [{ item_id: 'copy', quantity: '10', unit_price_paisa: 500, materials_used: [{ item_id: 'paper', quantity: '8' }] }],
  }));
});
