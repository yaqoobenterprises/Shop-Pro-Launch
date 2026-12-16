import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AccountsView } from "../src/components/accounts/AccountsView";
import { ledgerService } from "../src/services/ledgerService";

vi.mock("../src/services/ledgerService", () => ({
  OFFLINE_SYNC_COMPLETE_EVENT: "shop-pro:offline-sync-complete",
  ledgerService: {
    subscribeToLiveTransactions: vi.fn(() => () => {}),
    transferBetweenAccounts: vi.fn(),
    getPaymentAccounts: vi.fn(async () => [
      { id: "cash", name: "Cash Drawer", type: "CASH", balance_paisa: 100000,
        is_active: true, is_default: true },
      { id: "bank", name: "Bank", type: "BANK", balance_paisa: 200000,
        is_active: true, is_default: false },
    ]),
  },
}));

describe("AQVORA real payment-account page", () => {
  beforeEach(() => vi.clearAllMocks());
  it("previews exact balances and acknowledges a queued transfer as pending", async () => {
    vi.mocked(ledgerService.transferBetweenAccounts).mockResolvedValue(true);
    render(<AccountsView />);
    const move = screen.getByRole("button", { name: "Move money" });
    await waitFor(() => expect(move).toBeEnabled());
    fireEvent.click(move);
    fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "0.50" } });
    expect(screen.getByRole("region", { name: "Transfer preview" })).toHaveTextContent("Rs 999.50");
    expect(screen.getByRole("region", { name: "Transfer preview" })).toHaveTextContent("Rs 2,000.50");
    fireEvent.click(screen.getByRole("button", { name: "Post transfer" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Transfer pending on this device"));
    expect(ledgerService.transferBetweenAccounts).toHaveBeenCalledWith(expect.objectContaining({ fromAccountId: "cash", toAccountId: "bank", amountPaisa: 50 }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not refetch the account list when choosing a transfer source", async () => {
    render(<AccountsView />);
    const move = screen.getByRole("button", { name: "Move money" });
    await waitFor(() => expect(move).toBeEnabled());
    fireEvent.click(move);
    const reads = vi.mocked(ledgerService.getPaymentAccounts).mock.calls.length;
    fireEvent.click(screen.getByRole("combobox", { name: "From" }));
    fireEvent.click(screen.getByRole("option", { name: /Bank/ }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "From" })).toHaveTextContent("Bank"));
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(reads);
  });
  it("starts with concise cards and exposes exactly one functional form on demand", async () => {
    render(<AccountsView />);
    await waitFor(() => expect(screen.getAllByText("Cash Drawer").length).toBeGreaterThan(0));
    const create = screen.getByRole("button", { name: "New account" });
    const transfer = screen.getByRole("button", { name: "Move money" });
    expect(create.getAttribute("aria-expanded")).toBe("false");
    expect(transfer.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("combobox", { name: "Account name" })).toBeNull();
    fireEvent.click(create);
    expect(create.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("combobox", { name: "Account name" })).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Add an account" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close", exact: true }));
    fireEvent.click(transfer);
    expect(create.getAttribute("aria-expanded")).toBe("false");
    expect(transfer.getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByRole("combobox", { name: "Account name" })).toBeNull();
    expect(screen.getByRole("button", { name: "Post transfer" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close", exact: true }));
    expect(transfer.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "Post transfer" })).toBeNull();
  });
});
