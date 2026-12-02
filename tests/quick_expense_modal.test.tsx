import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    await waitFor(() => expect(screen.getByRole("button", { name: /Save Expense/ })).toBeEnabled());
    fireEvent.change(screen.getByRole("textbox", { name: /Amount/ }), { target: { value: amount } });
    fireEvent.change(screen.getByRole("textbox", { name: /Description/ }), { target: { value: "Courier delivery" } });
  }

  it.each(["1.001", "12oops", "1e3", "0", "-2"])("rejects invalid amount %s before creating a draft", async (amount) => {
    await fillExpense(amount);
    fireEvent.click(screen.getByRole("button", { name: /Save Expense/ }));
    expect(showToast).toHaveBeenCalledWith("error", "Invalid Amount", expect.any(String));
    expect(ledgerService.createTransactionDraft).not.toHaveBeenCalled();
    expect(ledgerService.postTransactionDraft).not.toHaveBeenCalled();
  });

  it("acknowledges a pending half-rupee expense without claiming it was posted", async () => {
    vi.mocked(ledgerService.postTransactionDraft).mockResolvedValue({ isQueuedOffline: true });
    await fillExpense();
    fireEvent.click(screen.getByRole("button", { name: /Save Expense/ }));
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
    fireEvent.click(screen.getByRole("button", { name: /Save Expense/ }));
    const retry = await screen.findByRole("button", { name: "Retry expense" });
    await waitFor(() => expect(retry).toBeEnabled());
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
    fireEvent.click(screen.getByRole("button", { name: /Save Expense/ }));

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
    expect(screen.getByRole("button", { name: /Save Expense/ })).toBeDisabled();
  });

  it("shows a recoverable error when the shop's expense metadata cannot be loaded", async () => {
    vi.mocked(ledgerService.getCategories).mockRejectedValue(new Error("Network unavailable"));
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue(accounts as never);

    render(<QuickExpenseModal />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Expense categories and accounts could not be loaded.",
    );
    expect(screen.getByRole("button", { name: /Save Expense/ })).toBeDisabled();
  });
});
