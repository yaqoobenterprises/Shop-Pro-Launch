import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SecuritySettingsSection } from "../src/components/settings/SecuritySettingsSection";
const mocks = vi.hoisted(() => ({
  changePassword: vi.fn(), updatePassword: vi.fn(), listFactors: vi.fn(), challengeAndVerify: vi.fn(), unenroll: vi.fn(), confirm: vi.fn()
}));
vi.mock("../src/context/AuthContext", () => ({ useAuth: () => ({ user: { id: "test-owner" }, hasPasswordAccount: true, isCloudAccount: true, changePassword: mocks.changePassword, updatePassword: mocks.updatePassword }) }));
vi.mock("../src/lib/supabase", () => ({ isSupabaseConfigured: () => true, getSupabaseClient: () => ({ auth: { mfa: { listFactors: mocks.listFactors, challengeAndVerify: mocks.challengeAndVerify, unenroll: mocks.unenroll } } }) }));
vi.mock("../src/components/common/useConfirmation", () => ({ useConfirmation: () => ({ confirm: mocks.confirm, confirmationDialog: null }) }));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.listFactors.mockResolvedValue({ data: { all: [{ id: "factor", factor_type: "totp", status: "verified" }] }, error: null });
  mocks.confirm.mockResolvedValue(true);
  mocks.changePassword.mockResolvedValue({ success: true });
});
afterEach(cleanup);
describe("Settings security disclosure and fresh confirmation", () => {
  it("keeps password fields hidden and clears them on cancel", async () => {
    render(<SecuritySettingsSection />);
    expect(screen.queryByLabelText("Current password")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "test-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Show passwords" }));
    expect(screen.getByLabelText("Current password")).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    expect(screen.getByLabelText("Current password")).toHaveAttribute("type", "password");
    expect(mocks.changePassword).not.toHaveBeenCalled();
    await screen.findByText("Authenticator app is enabled");
  });
  it("never removes a factor when a fresh authenticator challenge fails", async () => {
    mocks.challengeAndVerify.mockResolvedValue({ error: new Error("Invalid code") });
    render(<SecuritySettingsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn off", exact: true }));
    expect(mocks.unenroll).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Current authenticator code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and turn off" }));
    await waitFor(() => expect(mocks.challengeAndVerify).toHaveBeenCalledWith({ factorId: "factor", code: "123456" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid code");
    expect(mocks.unenroll).not.toHaveBeenCalled();
  });
  it("requires successful verification before factor removal", async () => {
    mocks.challengeAndVerify.mockResolvedValue({ error: null });
    mocks.unenroll.mockResolvedValue({ error: null });
    render(<SecuritySettingsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn off", exact: true }));
    fireEvent.change(screen.getByLabelText("Current authenticator code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and turn off" }));
    await waitFor(() => expect(mocks.unenroll).toHaveBeenCalledWith({ factorId: "factor" }));
    expect(mocks.challengeAndVerify.mock.invocationCallOrder[0]).toBeLessThan(mocks.unenroll.mock.invocationCallOrder[0]);
  });
});
