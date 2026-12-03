import React, { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuickExpenseModal } from "../src/components/expenses/QuickExpenseModal";
import { ledgerService } from "../src/services/ledgerService";

const { showToast, setIsQuickExpenseOpen, refreshData } = vi.hoisted(() => ({
  showToast: vi.fn(),
  setIsQuickExpenseOpen: vi.fn(),
  refreshData: vi.fn(),
}));

vi.mock("../src/context/AuthContext", () => ({
  useAuth: () => ({
    organization: {
      id: "shop-1",
      currency_symbol: "Rs",
    },
    user: { id: "operator-1", full_name: "Shop Operator" },
  }),
}));

vi.mock("../src/context/AppContext", () => ({
  useApp: () => ({
    isQuickExpenseOpen: true,
    setIsQuickExpenseOpen,
    refreshData,
    showToast,
  }),
}));

vi.mock("../src/services/ledgerService", () => ({
  ledgerService: {
    getCategories: vi.fn(),
    getPaymentAccounts: vi.fn(),
    createTransactionDraft: vi.fn(),
    postTransactionDraft: vi.fn(),
  },
}));

const expenseCategories = [
  { id: "rent", organization_id: "shop-1", name: "Rent", kind: "expense", is_active: true },
  { id: "transport", organization_id: "shop-1", name: "Transport", kind: "expense", is_active: true },
];
const accounts = [
  {
    id: "cash",
    organization_id: "shop-1",
    name: "Cash",
    is_active: true,
    is_default: true,
    current_balance: 2_000,
  },
  {
    id: "bank",
    organization_id: "shop-1",
    name: "Bank",
    is_active: true,
    is_default: false,
    current_balance: 20_000,
  },
];

afterEach(() => {
  vi.resetAllMocks();
});

describe("shop-configured quick expense form", () => {
  async function fillExpense(amount = "0.50") {
    vi.mocked(ledgerService.getCategories).mockResolvedValue(expenseCategories as never);
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue(accounts as never);
    vi.mocked(ledgerService.createTransactionDraft).mockResolvedValue({ id: "expense-draft" } as never);
    render(<QuickExpenseModal />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Post expense/ })).toBeEnabled());
    fireEvent.change(screen.getByRole("textbox", { name: /Amount/ }), { target: { value: amount } });
    fireEvent.change(screen.getByRole("textbox", { name: /Description/ }), { target: { value: "Courier delivery" } });
  }

  it.each(["1.001", "12oops", "1e3", "0", "-2"])("rejects invalid amount %s before creating a draft", async (amount) => {
    await fillExpense(amount);
    fireEvent.click(screen.getByRole("button", { name: /Post expense/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a positive amount with up to two decimal places.");
    expect(screen.getByRole("textbox", { name: /Amount/ })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox", { name: /Amount/ })).toHaveFocus();
    expect(ledgerService.createTransactionDraft).not.toHaveBeenCalled();
    expect(ledgerService.postTransactionDraft).not.toHaveBeenCalled();
  });

  it("acknowledges a pending half-rupee expense without claiming it was posted", async () => {
    vi.mocked(ledgerService.postTransactionDraft).mockResolvedValue({ isQueuedOffline: true });
    await fillExpense();
    fireEvent.click(screen.getByRole("button", { name: /Post expense/ }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("warning", "Expense pending", expect.any(String)));
    expect(ledgerService.createTransactionDraft).toHaveBeenCalledWith(expect.objectContaining({ amountPaisa: 50 }), "operator-1");
    expect(setIsQuickExpenseOpen).toHaveBeenCalledWith(false);
    expect(refreshData).toHaveBeenCalledOnce();
  });

  it("retries the retained draft after a posting error without creating another expense", async () => {
    vi.mocked(ledgerService.postTransactionDraft)
      .mockRejectedValueOnce(new Error("Posting unavailable"))
      .mockResolvedValueOnce({ isQueuedOffline: false });
    await fillExpense();
    fireEvent.click(screen.getByRole("button", { name: /Post expense/ }));
    const retry = await screen.findByRole("button", { name: "Retry posting" });
    await waitFor(() => expect(retry).toBeEnabled());
    expect(screen.getByRole('alert')).toHaveTextContent('Posting not confirmed');
    expect(screen.getByRole('alert')).toHaveFocus();
    expect(setIsQuickExpenseOpen).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: /Amount/ })).toBeDisabled();
    fireEvent.click(retry);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("success", "Expense posted", expect.any(String)));
    expect(ledgerService.createTransactionDraft).toHaveBeenCalledOnce();
    expect(vi.mocked(ledgerService.postTransactionDraft).mock.calls).toEqual([["expense-draft", "cash"], ["expense-draft", "cash"]]);
  });

  const chooseOption = (label: string, optionName: string) => {
    fireEvent.click(screen.getByRole("combobox", { name: label }));
    fireEvent.click(screen.getByRole("option", { name: optionName }));
  };

  it("lets the user choose the shop's category and payment account", async () => {
    vi.mocked(ledgerService.getCategories).mockResolvedValue(expenseCategories as never);
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue(accounts as never);
    vi.mocked(ledgerService.createTransactionDraft).mockResolvedValue({ id: "expense-draft" } as never);
    vi.mocked(ledgerService.postTransactionDraft).mockResolvedValue({ isQueuedOffline: false });

    render(<QuickExpenseModal />);

    const category = await screen.findByRole("combobox", { name: "Expense category" });
    const paymentAccount = screen.getByRole("combobox", { name: "Paid from" });
    expect(category.textContent).toContain("Rent");
    expect(paymentAccount.textContent).toContain("Cash");

    chooseOption("Expense category", "Transport");
    chooseOption("Paid from", "Bank");
    fireEvent.change(screen.getByRole("textbox", { name: /Amount/ }), {
      target: { value: "125.50" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /Description/ }), {
      target: { value: "Courier delivery" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Post expense/ }));

    await waitFor(() => expect(ledgerService.createTransactionDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "expense",
        categoryId: "transport",
        amountPaisa: 12550,
        rawText: "Courier delivery",
      }),
      "operator-1",
    ));
    expect(ledgerService.postTransactionDraft).toHaveBeenCalledWith("expense-draft", "bank");
  });

  it("surfaces missing shop expense configuration instead of hiding the required choices", async () => {
    vi.mocked(ledgerService.getCategories).mockResolvedValue([]);
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([]);

    render(<QuickExpenseModal />);

    expect(await screen.findByText(/No expense categories are configured/)).toBeTruthy();
    expect(screen.getByText(/Add an active payment account/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Post expense/ })).toBeDisabled();
  });

  it("shows a recoverable error when the shop's expense metadata cannot be loaded", async () => {
    vi.mocked(ledgerService.getCategories).mockRejectedValue(new Error("Network unavailable"));
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue(accounts as never);

    render(<QuickExpenseModal />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Expense categories and accounts could not be loaded.",
    );
    expect(screen.getByRole("button", { name: /Post expense/ })).toBeDisabled();
  });

  it('retries supporting reads in place while preserving entered work and optional details', async () => {
    vi.mocked(ledgerService.getCategories).mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce(expenseCategories as never);
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue(accounts as never);
    vi.mocked(ledgerService.createTransactionDraft).mockResolvedValue({ id: 'expense-draft' } as never);
    vi.mocked(ledgerService.postTransactionDraft).mockResolvedValue({ isQueuedOffline: false });
    render(<QuickExpenseModal />);
    await screen.findByRole('alert');
    fireEvent.change(screen.getByRole('textbox', { name: /Amount/ }), { target: { value: '0.50' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'Courier delivery' } });
    fireEvent.click(screen.getByText('Receipt & notes'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Receipt reference (optional)' }), { target: { value: 'INV-123' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Notes / payee (optional)' }), { target: { value: 'Local courier' } });
    const retry = screen.getByRole('button', { name: 'Retry loading' });
    retry.focus();
    fireEvent.click(retry);
    const post = screen.getByRole('button', { name: 'Post expense' });
    await waitFor(() => expect(post).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('textbox', { name: /Amount/ })).toHaveValue('0.50');
    expect(screen.getByRole('textbox', { name: /Amount/ })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('Courier delivery');
    expect(screen.getByRole('textbox', { name: 'Receipt reference (optional)' })).toHaveValue('INV-123');
    expect(within(screen.getByRole('region', { name: 'Expense preview' })).getByText('−Rs 0.50')).toBeTruthy();
    expect(ledgerService.createTransactionDraft).not.toHaveBeenCalled();
    fireEvent.click(post);
    await waitFor(() => expect(ledgerService.createTransactionDraft).toHaveBeenCalledWith(
      expect.objectContaining({ amountPaisa: 50, note: 'Receipt: INV-123\nLocal courier', rawText: 'Courier delivery' }), 'operator-1'));
    expect(ledgerService.getCategories).toHaveBeenCalledTimes(2);
  });

  it('keeps the exact preview aligned with a chosen account and hides invented values for invalid input', async () => {
    await fillExpense('125.50');
    chooseOption('Paid from', 'Bank');
    const preview = within(screen.getByRole('region', { name: 'Expense preview' }));
    expect(preview.getByText('−Rs 125.50')).toBeTruthy();
    expect(preview.getByText('Bank')).toBeTruthy();
    expect(ledgerService.createTransactionDraft).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: /Amount/ }), { target: { value: '1.001' } });
    expect(preview.getByText('Enter an amount')).toBeTruthy();
    expect(preview.queryByText(/−Rs/)).toBeNull();
  });

  it('prevents dismissal and duplicate posting while a financial response is pending', async () => {
    let complete: (value: { isQueuedOffline: boolean }) => void;
    vi.mocked(ledgerService.postTransactionDraft).mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    await fillExpense();
    fireEvent.submit(screen.getByRole('form', { name: 'New expense' }));
    fireEvent.submit(screen.getByRole('form', { name: 'New expense' }));
    await waitFor(() => expect(ledgerService.postTransactionDraft).toHaveBeenCalledOnce());
    expect(ledgerService.createTransactionDraft).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(setIsQuickExpenseOpen).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Posting expense…')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Posting…/ })).toBeDisabled();
    complete!({ isQueuedOffline: true });
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('warning', 'Expense pending', expect.any(String)));
  });

  it('keeps fields editable when a device draft could not be retained', async () => {
    await fillExpense();
    vi.mocked(ledgerService.createTransactionDraft).mockRejectedValueOnce(new Error('Device storage unavailable'));
    fireEvent.click(screen.getByRole('button', { name: 'Post expense' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Device storage unavailable');
    expect(screen.getByRole('textbox', { name: /Amount/ })).toBeEnabled();
    expect(screen.getByRole('textbox', { name: /Amount/ })).toHaveValue('0.50');
    expect(screen.queryByText(/Pending on this device/)).toBeNull();
    expect(ledgerService.postTransactionDraft).not.toHaveBeenCalled();
    expect(setIsQuickExpenseOpen).not.toHaveBeenCalled();
  });

  it('focuses the amount through the dialog and returns to its opener on cancel', async () => {
    vi.mocked(ledgerService.getCategories).mockResolvedValue(expenseCategories as never);
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue(accounts as never);
    function Journey() {
      const [open, setOpen] = useState(false);
      setIsQuickExpenseOpen.mockImplementation(value => { if (!value) setOpen(false); });
      return <><button onClick={() => setOpen(true)}>Open sample expense</button>{open && <QuickExpenseModal />}</>;
    }
    render(<Journey />);
    const opener = screen.getByRole('button', { name: 'Open sample expense' });
    opener.focus(); fireEvent.click(opener);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Post expense' })).toBeEnabled());
    expect(screen.getByRole('textbox', { name: /Amount/ })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(opener).toHaveFocus());
  });
});
