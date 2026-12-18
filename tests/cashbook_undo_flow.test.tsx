import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CashbookView } from '../src/components/chat/CashbookView';
import { ledgerService } from '../src/services/ledgerService';
import { readCustomers, postCustomerCredit, CustomerCreditError } from '../src/services/customerCreditService';
import { readSuppliers, postSupplierCredit } from '../src/services/partyBalanceService';
import { SEED_CATEGORIES } from '../src/parser';
import { getKarachiBusinessDate } from '../src/lib/dates';
import { FEATURES } from '../src/config/features';
import { postPerson, readPeople, readPerson } from '../src/services/peopleService';

const setCurrentView = vi.fn();
let personEntry: {personId: string; action: 'RECEIVE' | 'PAY'} | undefined;
let journalEntry = false;
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner', role: 'OWNER', organization_id: 'shop' } }) }));
vi.mock('../src/context/AppContext', () => ({ useApp: () => ({ setCurrentView, newEntryRequestId: 0, personEntry, journalEntry }) }));
vi.mock('../src/services/peopleService', () => ({ readPeople: vi.fn(), readPerson: vi.fn(), postPerson: vi.fn() }));
vi.mock('../src/services/ledgerService', () => ({ OFFLINE_SYNC_COMPLETE_EVENT: 'offline-sync-complete', ledgerService: {
  getTransactionsForDate: vi.fn(), getTransactionDrafts: vi.fn(), getDailySummary: vi.fn(),
  getPaymentAccounts: vi.fn(), getParserCategories: vi.fn(),
  createTransactionDraft: vi.fn(), postTransactionDraft: vi.fn(), voidTransaction: vi.fn(),
  subscribeToLiveTransactions: vi.fn(() => () => {}),
} }));

vi.mock('../src/services/customerCreditService', async original => ({ ...(await original<typeof import('../src/services/customerCreditService')>()), readCustomers: vi.fn(), postCustomerCredit: vi.fn() }));
vi.mock('../src/services/partyBalanceService', () => ({ readSuppliers: vi.fn(), postSupplierCredit: vi.fn() }));
const receivable = { id: 'customer', name: 'Raza', accountNumber: '1100-000001', dueMinor: '0', active: true };
const payable = { id: 'creditor', name: 'Ali', accountNumber: '2100-000001', dueMinor: '0', active: true };
const person = { id: 'person', name: 'Raza', active: true, receivable, payable };
beforeEach(() => {
  personEntry = undefined;
  journalEntry = false;
  sessionStorage.clear();
  vi.resetAllMocks();
  vi.mocked(readCustomers).mockResolvedValue({ rows: [receivable], hasMore: false } as never);
  vi.mocked(readSuppliers).mockResolvedValue({ rows: [payable], hasMore: false } as never);
  vi.mocked(postCustomerCredit).mockResolvedValue({} as never);
  vi.mocked(postSupplierCredit).mockResolvedValue({} as never);
  vi.mocked(readPeople).mockResolvedValue({people:[person],hasMore:false} as never);
  vi.mocked(readPerson).mockResolvedValue(person as never);
  vi.mocked(postPerson).mockResolvedValue({} as never);
  vi.mocked(ledgerService.subscribeToLiveTransactions).mockReturnValue(() => {});
  vi.mocked(ledgerService.getTransactionsForDate).mockResolvedValue([]);
  vi.mocked(ledgerService.getDailySummary).mockImplementation(async date => ({ business_date: date || getKarachiBusinessDate(), income_paisa: 80000, expense_paisa: 35000, net_profit_paisa: 45000, capital_in_paisa: 0, withdrawal_paisa: 0, adjustment_in_paisa: 0, adjustment_out_paisa: 0, transaction_count: 12 }));
  vi.mocked(ledgerService.getTransactionDrafts).mockResolvedValue([]);
  vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([{ id: 'cash', name: 'Till', type: 'CASH', is_active: true, is_default: true },{ id: 'bank', name: 'Bank', type: 'BANK', is_active: true }] as never);
  vi.mocked(ledgerService.getParserCategories).mockResolvedValue(SEED_CATEGORIES);
  vi.mocked(ledgerService.createTransactionDraft).mockResolvedValue({ id: 'draft' } as never);
  vi.mocked(ledgerService.postTransactionDraft).mockResolvedValue({ isQueuedOffline: false,
    transaction: { id: 'posted', updated_at: 'ack-version' } } as never);
});

async function fill(type = 'Income') {
  render(<CashbookView />);
  const form = within(screen.getByRole('form', { name: 'New Cash Book entry' }));
  await waitFor(() => expect(form.getByRole('combobox', { name: 'Account' })).toHaveTextContent('Till'));
  fireEvent.click(form.getByRole('button', { name: type, exact: true }));
  fireEvent.change(form.getByRole('textbox', { name: 'Amount' }), { target: { value: '300.50' } });
  const post = form.getByRole('button', { name: 'Post entry' });
  return { form, post };
}

describe('Inline Cash Book posting', () => {
  it('keeps only Income and Expense, routes online to the bank, and posts credit expenses as bills', async () => {
    const original = FEATURES.accounting;
    FEATURES.accounting = true;
    try {
      render(<CashbookView />);
      const form = within(screen.getByRole('form', { name: 'New Cash Book entry' }));
      const types = within(form.getByRole('group', { name: 'Entry type' }));
      expect(types.getAllByRole('button').map(button => button.textContent)).toEqual(['Income','Expense']);
      fireEvent.click(form.getByRole('button', { name: 'Online', exact: true }));
      await waitFor(() => expect(form.getByRole('combobox', { name: 'Account' })).toHaveTextContent('Bank'));
      fireEvent.click(types.getByRole('button', { name: 'Expense' }));
      fireEvent.click(form.getByRole('button', { name: 'Credit', exact: true }));
      fireEvent.click(await form.findByRole('combobox', { name: 'Credit account' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Raza', exact: true }));
      expect(form.queryByRole('combobox', { name: 'Account' })).toBeNull();
      expect(form.queryByText('Paid now',{exact:true})).toBeNull();
      fireEvent.change(form.getByRole('textbox', { name: 'Amount' }), { target: { value: '300.50' } });
      fireEvent.click(form.getByRole('button', { name: 'Post entry' }));
      await waitFor(() => expect(postPerson).toHaveBeenCalledWith(expect.any(String),{action:'BILL',data:expect.objectContaining({personId:'person',amountMinor:'30050',paidMinor:'0',classification:'OPERATING_EXPENSE'})}));
      expect(ledgerService.createTransactionDraft).not.toHaveBeenCalled();
    } finally {
      FEATURES.accounting = original;
    }
  });
  it('preselects a ledger credit account and posts its settlement separately', async () => {
    const original=FEATURES.accounting;
    FEATURES.accounting=true;
    personEntry={personId:'customer',action:'RECEIVE'};
    try {
      render(<CashbookView />);
      const form=within(screen.getByRole('form',{name:'New Cash Book entry'}));
      expect(form.getByRole('heading',{name:'Receive payment'})).toBeInTheDocument();
      await waitFor(()=>expect(form.getByRole('combobox',{name:'Credit account'})).toHaveTextContent('Raza'));
      fireEvent.change(form.getByRole('textbox',{name:'Amount'}),{target:{value:'25'}});
      fireEvent.click(form.getByRole('button',{name:'Post entry'}));
      await waitFor(()=>expect(postPerson).toHaveBeenCalledWith(expect.any(String),{action:'RECEIVE',data:expect.objectContaining({personId:'person',amountMinor:'2500',accountId:'cash'})}));
      expect(ledgerService.createTransactionDraft).not.toHaveBeenCalled();
    } finally { FEATURES.accounting=original; }
  });
  it('returns from Journal entry to ordinary income without carrying over an owner withdrawal', async () => {
    const original=FEATURES.accounting;
    FEATURES.accounting=true;
    journalEntry=true;
    try {
      const view=render(<CashbookView />);
      fireEvent.click(screen.getByRole('combobox',{name:'Journal entry type'}));
      fireEvent.click(await screen.findByRole('option',{name:'Withdrawal',exact:true}));
      journalEntry=false;
      view.rerender(<CashbookView />);
      expect(screen.getByRole('button',{name:'Income',exact:true})).toHaveAttribute('aria-pressed','true');
      expect(screen.getByRole('button',{name:'Cash',exact:true})).toHaveAttribute('aria-pressed','true');
    } finally { FEATURES.accounting=original; }
  });
  it('preserves an optional note and the exact amount when the note disclosure is closed again', async () => {
    const { form, post } = await fill();
    fireEvent.click(form.getByRole('button', { name: 'Add a note', exact: true }));
    fireEvent.change(form.getByRole('textbox', { name: 'Description' }), { target: { value: 'Counter printing' } });
    fireEvent.click(form.getByRole('button', { name: 'Hide note', exact: true }));
    fireEvent.click(post);
    await screen.findByText('Entry posted.');
    expect(ledgerService.createTransactionDraft).toHaveBeenCalledWith(expect.objectContaining({ note: 'Counter printing', amountPaisa: 30050 }), 'owner');
  });
  it('keeps the amount field clean without a visible currency prefix and posts exact paisa', async () => {
    const { form, post } = await fill();
    const amount = form.getByRole('textbox', { name: 'Amount' });
    expect(amount.closest('.cashbook-amount-input')).not.toHaveTextContent(/PKR/);
    expect(amount).toHaveValue('300.50');
    fireEvent.click(post);
    await screen.findByText('Entry posted.');
    expect(ledgerService.createTransactionDraft).toHaveBeenCalledWith(expect.objectContaining({ amountPaisa: 30050 }), 'owner');
  });
  it('posts capital as a contribution without opening a review dialog', async () => {
    const { form, post } = await fill('Capital');
    expect(form.queryByLabelText(/Category/)).toBeNull();
    fireEvent.click(post);
    await screen.findByText('Entry posted.');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(ledgerService.createTransactionDraft).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      type: 'capital_in', amountPaisa: 30050, categoryId: null,
    }), 'owner');
    expect(ledgerService.postTransactionDraft).toHaveBeenCalledExactlyOnceWith('draft', 'cash');
  });

  it('retries the same draft and account if posting fails after creating a draft', async () => {
    vi.mocked(ledgerService.postTransactionDraft).mockRejectedValueOnce(new Error('Could not confirm posting.'));
    const { post } = await fill();
    fireEvent.click(post);
    await screen.findByText('Could not confirm posting.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry posting' }));
    await screen.findByText('Entry posted.');
    expect(ledgerService.createTransactionDraft).toHaveBeenCalledTimes(1);
    expect(vi.mocked(ledgerService.postTransactionDraft).mock.calls).toEqual([['draft', 'cash'], ['draft', 'cash']]);
  });

  it('passes the acknowledged version to Undo once and leaves the register available', async () => {
    let finish!: () => void;
    vi.mocked(ledgerService.voidTransaction).mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    const { post } = await fill();
    fireEvent.click(post);
    const undo = await screen.findByRole('button', { name: 'Undo' });
    fireEvent.click(undo); fireEvent.click(undo);
    expect(ledgerService.voidTransaction).toHaveBeenCalledExactlyOnceWith('posted', 'Immediate undo from Cashbook', 'ack-version');
    vi.mocked(ledgerService.getTransactionsForDate).mockReturnValue(new Promise(() => {}));
    await act(async () => finish());
    await waitFor(() => expect(screen.getByText('Entry undone.')).toBeTruthy());
    expect(screen.queryByText('Loading entries…')).toBeNull();
  });

  it('surfaces an uncertain Undo with an Entries route and no automatic retry', async () => {
    vi.mocked(ledgerService.voidTransaction).mockRejectedValue(new Error('Connection lost.'));
    const { post } = await fill();
    fireEvent.click(post);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Undo could not be verified.');
    fireEvent.click(screen.getByRole('button', { name: 'All transactions' }));
    expect(setCurrentView).toHaveBeenCalledWith('sales');
    expect(ledgerService.voidTransaction).toHaveBeenCalledTimes(1);
  });
});

describe('Cash Book custom controls', () => {
  it('uses blank amount, accessible account and category menus and a custom calendar', async () => {
    render(<CashbookView />);
    const form = within(screen.getByRole('form', { name: 'New Cash Book entry' }));
    const amount = form.getByRole('textbox', { name: 'Amount' });
    expect(amount).toHaveValue('');
    expect(amount).not.toHaveAttribute('placeholder');
    const account = form.getByRole('combobox', { name: 'Account' });
    await waitFor(() => expect(account).toHaveTextContent('Till'));
    fireEvent.click(account);
    fireEvent.click(await screen.findByRole('option', { name: 'Till' }));
    expect(account).toHaveTextContent('Till');
    fireEvent.click(form.getByRole('combobox', { name: 'Category' }));
    fireEvent.click(await screen.findByRole('option', { name: 'No category' }));
    fireEvent.click(form.getByRole('combobox', { name: 'Date', exact: true }));
    expect(await screen.findByRole('dialog', { name: 'Date calendar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeInTheDocument();
  });
});

describe('Compact daily Cash Book metrics', () => {
  it('shows verified current-day totals above New entry, not month totals', async () => {
    render(<CashbookView />);
    const section = screen.getByRole('region', { name: "Today's Cash Book totals" });
    const daily = within(section);
    expect(await daily.findByText('Rs 800')).toBeInTheDocument();
    expect(daily.getByText('Rs 350')).toBeInTheDocument();
    expect(daily.getByText('Rs 450').closest('[data-kind]')).toHaveAttribute('data-kind', 'net');
    expect(daily.getAllByText('Today')).toHaveLength(3);
    expect(ledgerService.getDailySummary).toHaveBeenCalledWith(getKarachiBusinessDate());
    expect(section.compareDocumentPosition(screen.getByRole('heading', { name: 'New entry' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('does not present a partial offline total as the complete day', async () => {
    vi.mocked(ledgerService.getDailySummary).mockResolvedValueOnce({ business_date: getKarachiBusinessDate(), is_partial: true, income_paisa: 0, expense_paisa: 0, net_profit_paisa: 0, capital_in_paisa: 0, withdrawal_paisa: 0, adjustment_in_paisa: 0, adjustment_out_paisa: 0, transaction_count: 0 });
    render(<CashbookView />);
    const daily = within(screen.getByRole('region', { name: "Today's Cash Book totals" }));
    fireEvent.click(await daily.findByRole('button', { name: 'Retry totals' }));
    expect(await daily.findByText('Rs 800')).toBeInTheDocument();
  });
});

describe('Cash Book category shortcuts', () => {
  it('includes all categories for the active type and posts the selected category', async () => {
    const extra = Array.from({ length: 6 }, (_, i) => ({ ...SEED_CATEGORIES[0], id: 'extra-' + i, name: 'Extra income ' + i }));
    vi.mocked(ledgerService.getParserCategories).mockResolvedValue([...SEED_CATEGORIES, ...extra]);
    const { form, post } = await fill();
    const shortcuts = within(await form.findByRole('group', { name: 'Income category shortcuts' }));
    expect(shortcuts.queryByRole('button', { name: 'Extra income 5' })).toBeNull();
    fireEvent.click(shortcuts.getByRole('button', { name: 'More categories' }));
    expect(shortcuts.getAllByRole('button')).toHaveLength(SEED_CATEGORIES.filter(c => c.kind === 'income').length + 7);
    fireEvent.click(shortcuts.getByRole('button', { name: 'Extra income 5' }));
    expect(form.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Extra income 5');
    fireEvent.click(post);
    await screen.findByText('Entry posted.');
    expect(ledgerService.createTransactionDraft).toHaveBeenCalledWith(expect.objectContaining({ categoryId: 'extra-5', type: 'income' }), 'owner');
  });
  it('switches to expense shortcuts and preserves uncategorized capital accounting', async () => {
    const { form, post } = await fill('Expense');
    const expenses = within(await form.findByRole('group', { name: 'Expense category shortcuts' }));
    expect(expenses.getByRole('button', { name: 'Paper Stock' })).toBeInTheDocument();
    expect(form.queryByRole('group', { name: 'Income category shortcuts' })).toBeNull();
    fireEvent.click(expenses.getByRole('button', { name: 'Paper Stock' }));
    fireEvent.click(form.getByRole('button', { name: 'Capital', exact: true }));
    fireEvent.click(within(form.getByRole('group', { name: 'Capital shortcuts' })).getByRole('button', { name: 'Owner contribution' }));
    expect(form.queryByRole('combobox', { name: 'Category' })).toBeNull();
    fireEvent.click(post);
    await screen.findByText('Entry posted.');
    expect(ledgerService.createTransactionDraft).toHaveBeenCalledWith(expect.objectContaining({ type: 'capital_in', categoryId: null, note: 'Owner contribution' }), 'owner');
  });
});

describe('Unified Quick Entry account routing', () => {
  async function choose(label: string, option: RegExp | string) {
    const select = await screen.findByRole('combobox', { name: label, exact: true });
    await waitFor(() => expect(select).toBeEnabled());
    fireEvent.click(select);
    fireEvent.click(await screen.findByRole('option', { name: option }));
  }
  it.each([
    ['Liabilities', 'Cash borrowed', 'Payable account', /Ali/, 'BORROW', 'supplier', 'Receiving account'],
    ['Liabilities', 'Pay payable', 'Payable account', /Ali/, 'PAY', 'supplier', 'Paying account'],
    ['Liabilities', 'Cash lent', 'Receivable account', /Raza/, 'LEND', 'customer', 'Paying account'],
    ['Liabilities', 'Receive receivable', 'Receivable account', /Raza/, 'RECEIVE', 'customer', 'Receiving account'],
    ['Income', 'Receivable (credit sale)', 'Receivable account', /Raza/, 'SALE', 'customer', ''],
    ['Expense', 'Payable (credit expense)', 'Payable account', /Ali/, 'BILL', 'supplier', ''],
  ] as const)('posts %s / %s inline to the correct account family', async (tab, option, partyLabel, partyName, action, family, moneyLabel) => {
    render(<CashbookView />);
    expect(screen.queryByText(/Receivable entry \(sale/)).toBeNull();
    expect(screen.queryByText(/Payable entry \(expense/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: tab, exact: true }));
    await choose(tab === 'Liabilities' ? 'Liability entry type' : 'Account type', option);
    await choose(partyLabel, partyName);
    expect(screen.queryByRole('combobox', { name: partyLabel === 'Payable account' ? 'Receivable account' : 'Payable account' })).toBeNull();
    if (moneyLabel) expect(screen.getByRole('combobox', { name: moneyLabel })).toHaveTextContent('Till');
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '123.45' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post entry' }));
    await screen.findByText('Entry posted.');
    const data = { amountMinor: '12345', ...(moneyLabel ? { accountId: 'cash' } : {}) };
    if (family === 'customer') {
      expect(postCustomerCredit).toHaveBeenCalledExactlyOnceWith(expect.any(String), { action, data: expect.objectContaining({ ...data, customerId: 'customer' }) });
      expect(postSupplierCredit).not.toHaveBeenCalled();
    } else {
      expect(postSupplierCredit).toHaveBeenCalledExactlyOnceWith(expect.any(String), action, expect.objectContaining({ ...data, supplierId: 'creditor' }));
      expect(postCustomerCredit).not.toHaveBeenCalled();
    }
    expect(ledgerService.createTransactionDraft).not.toHaveBeenCalled();
  });
  it('retains the same loan posting across a remount after an uncertain response', async () => {
    vi.mocked(postCustomerCredit).mockRejectedValueOnce(new CustomerCreditError('Connection interrupted', true));
    const view = render(<CashbookView />);
    fireEvent.click(screen.getByRole('button', { name: 'Liabilities', exact: true }));
    await choose('Liability entry type', 'Cash lent');
    await choose('Receivable account', /Raza/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post entry' }));
    await screen.findByText('Connection interrupted');
    const first = vi.mocked(postCustomerCredit).mock.calls[0];
    view.unmount();
    render(<CashbookView />);
    expect(screen.getByRole('button', { name: 'Income', exact: true })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Check posting' }));
    await screen.findByText('Entry posted.');
    expect(vi.mocked(postCustomerCredit).mock.calls[1]).toEqual(first);
    expect(sessionStorage.getItem('shop-pro:customer-credit:shop:owner')).toBeNull();
  });
});
