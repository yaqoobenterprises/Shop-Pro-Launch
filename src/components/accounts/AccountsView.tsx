import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { TransferPreview } from "./TransferPreview";
import { PaymentAccountCard } from "./PaymentAccountCard";
import { Button } from "../common/Button";
import { LOCAL_LEDGER_CHANGE_EVENT } from "../../lib/ledgerRefresh";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "../common/Modal";
import { useConfirmation } from "../common/useConfirmation";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
import { Select } from "../common/Select";
import {
  ArrowLeftRight,
  Plus,
  RefreshCw,
  Check,
  Clock3,
} from "lucide-react";
import {
  ledgerService,
  OFFLINE_SYNC_COMPLETE_EVENT,
} from "../../services/ledgerService";
import { formatPaisa, parseInputToPaisa } from "../../lib/money";
import { AnimatedAmount } from "../common/AnimatedAmount";
import { PaymentAccountInsights } from "./PaymentAccountInsights";
import { LedgerAccount } from "../../types/ledger";
import {
  PAKISTAN_ACCOUNT_PROVIDERS,
} from "../../lib/accountProviders";

type AccountKind = LedgerAccount["type"];

export const AccountsView: React.FC<{ onLedger?: () => void; onLedgerAccount?: (account: LedgerAccount) => void }> = ({ onLedger, onLedgerAccount }) => {
  const { confirm, confirmationDialog } = useConfirmation();
  const { busy, run } = useSubmissionGuard();
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [editingAccountId, setEditingAccountId] = useState("");
  const [editingName, setEditingName] = useState("");
  const [nameError, setNameError] = useState("");
  const nameTrigger = useRef<HTMLButtonElement | null>(null);
  const returnNameFocus = useRef(false);
  const statusTrigger = useRef<HTMLButtonElement | null>(null);
  const returnStatusFocus = useRef(false);
  useEffect(() => {
    if (!busy && returnStatusFocus.current) {
      returnStatusFocus.current = false;
      statusTrigger.current?.focus();
    }
  }, [busy]);
  useEffect(() => {
    if (!editingAccountId && !busy && returnNameFocus.current) {
      returnNameFocus.current = false;
      nameTrigger.current?.focus();
    }
  }, [editingAccountId, busy]);
  const closeNameEditor = () => {
    returnNameFocus.current = true;
    setEditingAccountId("");
    setEditingName("");
    setNameError("");
  };
  const [activeTool, setActiveTool] = useState<"add" | "transfer" | null>(null);

  // Create form state
  const [accountName, setAccountName] = useState("");
  const [accountType, setAccountType] = useState<AccountKind>("CASH");
  const [openingAmount, setOpeningAmount] = useState("");

  // Transfer form state
  const [sourceAccountId, setSourceAccountId] = useState("");
  const [destinationAccountId, setDestinationAccountId] = useState("");
  const [transferAmount, setTransferAmount] = useState("");

  const sourceRef = useRef(sourceAccountId);
  useEffect(() => { sourceRef.current = sourceAccountId; }, [sourceAccountId]);
  const toolTrigger = useRef<HTMLButtonElement | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [messageQueued, setMessageQueued] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const toolError = useRef<HTMLParagraphElement>(null);
  const pageHeading = useRef<HTMLHeadingElement>(null);
  const readRetry = useRef<HTMLButtonElement>(null);
  const readFeedback = useRef<HTMLDivElement>(null);
  const requestedReadRetry = useRef(false);
  useEffect(() => { if (error && activeTool && !busy) toolError.current?.focus(); }, [error, activeTool, busy]);
  useEffect(() => {
    if (isLoading || !requestedReadRetry.current) return;
    requestedReadRetry.current = false;
    if (document.activeElement === document.body || document.activeElement === readRetry.current) {
      (loadError ? readFeedback.current : pageHeading.current)?.focus();
    }
  }, [isLoading, loadError]);

  const loadAccounts = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    setError("");
    try {
      const result = await ledgerService.getPaymentAccounts({ includeInactive: true });
      setAccounts(result);
      const activeResult = result.filter((account) => account.is_active);
      const nextSourceId = activeResult.some((account) => account.id === sourceRef.current)
        ? sourceRef.current
        : activeResult[0]?.id || "";
      setSourceAccountId(nextSourceId);
      setDestinationAccountId((current) =>
        activeResult.some((account) => account.id === current && account.id !== nextSourceId)
          ? current
          : activeResult.find((account) => account.id !== nextSourceId)?.id || "",
      );
      return true;
    } catch (loadError) {
      console.error("Could not load accounts:", loadError);
      setLoadError(true);
      setError("Accounts could not load. Retry loading.");
      return false;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccounts();
    const handleOnline = () => {
      void loadAccounts();
    };
    const handleOfflineSyncComplete = (event: Event) => {
      const syncResult = (event as CustomEvent<{
        syncedCount: number;
        errors: unknown[];
      }>).detail;
      void loadAccounts().then((refreshed) => {
        if (syncResult.errors.length > 0) {
          setError("Some offline changes could not sync yet. They will retry when connection is available.");
        } else if (refreshed && syncResult.syncedCount > 0) {
          setMessage("Offline changes synced. Account balances refreshed.");
        }
      });
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener(LOCAL_LEDGER_CHANGE_EVENT, handleOnline);
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, handleOfflineSyncComplete);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener(LOCAL_LEDGER_CHANGE_EVENT, handleOnline);
      window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, handleOfflineSyncComplete);
    };
  }, [loadAccounts]);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setMessageQueued(false);
    if (!accountName.trim()) {
      setError("Account name is required.");
      return;
    }
    const parsed = parseInputToPaisa(openingAmount.trim() || '0', { allowZero: true });
    if (!parsed.isValid) {
      setError("Enter a valid opening balance.");
      return;
    }
    await run(async () => {
      try {
        const { isQueuedOffline } = await ledgerService.createPaymentAccount({
          name: accountName.trim(),
          type: accountType,
          openingBalancePaisa: parsed.paisa,
      });
      setAccountName("");
      setOpeningAmount("");
      setMessageQueued(isQueuedOffline);
      setMessage(isQueuedOffline ? "Account pending on this device. It will sync when connected." : "Account added.");
      setActiveTool(null);
      await loadAccounts();
    } catch (createErr) {
      setError(createErr instanceof Error ? createErr.message : "Could not create account.");
    }
    });
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setMessageQueued(false);
    if (!sourceAccountId || !destinationAccountId) {
      setError("Please select both source and destination accounts.");
      return;
    }
    if (sourceAccountId === destinationAccountId) {
      setError("Source and destination accounts must be different.");
      return;
    }
    const parsed = parseInputToPaisa(transferAmount);
    if (!parsed.isValid || parsed.paisa <= 0) {
      setError("Transfer amount must be greater than zero.");
      return;
    }

    await run(async () => {
      try {
        const queued = await ledgerService.transferBetweenAccounts({
          fromAccountId: sourceAccountId,
          toAccountId: destinationAccountId,
          amountPaisa: parsed.paisa,
          notes: "Treasury transfer",
      });
      setTransferAmount("");
      setMessageQueued(queued);
      setMessage(queued ? "Transfer pending on this device. It will sync when connected." : "Transfer posted.");
      setActiveTool(null);
      await loadAccounts();
    } catch (transferErr) {
      setError(transferErr instanceof Error ? transferErr.message : "Transfer failed.");
    }
    });
  };

  const handleSaveName = async (accountId: string) => {
    setNameError("");
    if (!editingName.trim()) { setNameError("Enter an account name."); return; }
    setError("");
    setMessage("");
    setMessageQueued(false);
    await run(async () => {
      try {
        const isQueuedOffline = await ledgerService.updatePaymentAccount(accountId, {
          name: editingName.trim(),
      });
      closeNameEditor();
      setMessageQueued(isQueuedOffline);
      setMessage(isQueuedOffline ? "Account change saved offline. It will sync when you reconnect." : "Account name updated.");
      await loadAccounts();
    } catch (updateError) {
      setNameError(updateError instanceof Error ? updateError.message : "Could not update account name. Try again.");
    }
    });
  };

  const activeAccounts = accounts.filter((account) => account.is_active);
  const canDeactivate = (account: LedgerAccount) =>
    account.balance_paisa === 0 && activeAccounts.length > 1;

  const handleDeactivate = async (account: LedgerAccount) => {
    if (account.is_active && !canDeactivate(account)) return setError("Move the balance and keep at least one active account.");
    if (account.is_active && !await confirm({ title: `Deactivate ${account.name || 'this account'}?`, description: "This account will no longer be available for new entries. Its existing transactions are kept.", action: "Deactivate account" })) return;
    returnStatusFocus.current = true;
    setError("");
    setMessage("");
    setMessageQueued(false);
    await run(async () => {
      try {
        const isQueuedOffline = await ledgerService.updatePaymentAccount(account.id, {
          is_active: !account.is_active,
      });
      setMessageQueued(isQueuedOffline);
      setMessage(isQueuedOffline ? "Account change saved offline. It will sync when you reconnect." : account.is_active ? "Account deactivated." : "Account reactivated.");
      await loadAccounts();
    } catch (updateError) {
      console.error("Could not change account status:", updateError);
      setError("Account status could not be changed. Please try again.");
    }
    });
  };

  const total = activeAccounts.every(account => Number.isSafeInteger(account.balance_paisa))
    ? activeAccounts.reduce((sum, account) => sum + BigInt(account.balance_paisa), 0n) : null;
  const totalBalancePaisa = total === null ? NaN : Number(total);

  return (
    <div className="sp-workspace-page accounts-page">
      {confirmationDialog}
      <WorkspacePageHeader view="accounts" headingRef={pageHeading} actions={
        <div className="accounts-quick-actions" role="group" aria-label="Account management">
            {onLedger && <Button variant="ghost" onClick={onLedger}>General ledger</Button>}
          <button type="button" aria-expanded={activeTool === "add"} aria-controls={activeTool === "add" ? "aq-account-create" : undefined}
            onClick={event => { toolTrigger.current = event.currentTarget; setError(""); setActiveTool(current => current === "add" ? null : "add"); }}>
            <Plus className="h-4 w-4" aria-hidden="true"/> New account
          </button>
          <button type="button" aria-expanded={activeTool === "transfer"} aria-controls={activeTool === "transfer" ? "aq-account-transfer" : undefined}
            disabled={isLoading || activeAccounts.length < 2} onClick={event => { toolTrigger.current = event.currentTarget; setError(""); setActiveTool(current => current === "transfer" ? null : "transfer"); }}>
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true"/> Move money
          </button>
        </div>
      } />

      {message && (
        <div className={`toast-note ${messageQueued ? "account-message--pending" : ""}`} role="status">
          {messageQueued ? <Clock3 className="h-4 w-4" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div ref={readFeedback} tabIndex={-1} className="toast-note account-read-feedback" role="alert" style={{ background: "var(--danger-bg)", borderColor: "var(--danger)", color: "var(--danger)" }}>
          <span>{error}</span>
          {loadError && <Button ref={readRetry} type="button" variant="outline" disabled={isLoading} onClick={() => { requestedReadRetry.current = true; void loadAccounts(); }}>
            <RefreshCw size={16} aria-hidden="true" />Retry loading</Button>}
        </div>
      )}

      <section className="panel accounts-summary" aria-label="Current account balances">
        <div className="balance-total">
        <small>Active account total</small>
        <strong data-long={Number.isSafeInteger(totalBalancePaisa) && formatPaisa(totalBalancePaisa).length > 18}>
          <AnimatedAmount amountPaisa={totalBalancePaisa} loading={isLoading && accounts.length === 0} error={loadError} />
        </strong>
        </div>
        <div className="accounts-summary__status">
          {!loadError && !isLoading && <span>{activeAccounts.length} active · {accounts.length - activeAccounts.length} inactive</span>}
          {!loadError && <Button variant="outline" size="sm" disabled={isLoading} aria-label="Refresh payment-account balances" onClick={() => { requestedReadRetry.current = true; void loadAccounts(); }}>
            <RefreshCw size={15} aria-hidden="true" /> Refresh
          </Button>}
        </div>
      </section>
      {/* Account Grid */}
      {loadError && accounts.length > 0 && <p className="account-refresh-note">Previously loaded accounts may be out of date.</p>}
      {isLoading && accounts.length > 0 && <p className="account-refresh-note" role="status">Refreshing accounts…</p>}
      <div className="account-grid" aria-busy={isLoading}>
        {isLoading && accounts.length === 0 && (
          <div className="empty-state" role="status">
            <RefreshCw className="h-6 w-6 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <p>Loading accounts...</p>
          </div>
        )}
        {!isLoading && accounts.length === 0 && (
          <div className="empty-state">
            <strong>{error ? "Accounts are unavailable" : "No accounts yet"}</strong>
            <p>{error || "Add an account to start tracking money."}</p>
          </div>
        )}
        {accounts.map(account => <PaymentAccountCard key={account.id} account={account} busy={busy}
          onLedger={onLedgerAccount ? () => onLedgerAccount(account) : undefined}
          editing={editingAccountId === account.id} name={editingName} error={nameError}
          deactivateReason={!account.is_active ? '' : activeAccounts.length <= 1 ? 'Keep at least one active account.'
            : account.balance_paisa !== 0 ? "Move this account's balance before deactivating it." : ''}
          onEdit={trigger => { nameTrigger.current = trigger; setNameError(''); setEditingAccountId(account.id); setEditingName(account.name || ''); }}
          onNameChange={name => { setEditingName(name); setNameError(''); }} onSave={() => void handleSaveName(account.id)}
          onCancel={closeNameEditor} onStatusChange={trigger => { statusTrigger.current = trigger; void handleDeactivate(account); }} />)}
      </div>

      {!error && !isLoading && accounts.length > 0 &&
        <details className="account-disclosure">
          <summary>Balance allocation</summary>
          <PaymentAccountInsights accounts={accounts} />
        </details>}

      {activeTool && <Modal isOpen isBusy={busy} onClose={() => { if (!busy) setActiveTool(null); }} title={activeTool === "add" ? "Add an account" : "Move money"} maxWidth="lg" returnFocusRef={toolTrigger}>
        {error && <p ref={toolError} tabIndex={-1} role="alert" className="account-form-error">{error}</p>}
        {activeTool === "add" && <section id="aq-account-create" className="account-tool-panel">

          <form onSubmit={handleCreateAccount} aria-busy={busy}>
            <fieldset className="form-grid" disabled={busy}>
              <label className="full">
                Account name
                <input
                  type="text"
                  required
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  list="account-provider-suggestions"
                  placeholder="e.g. Counter Cash, Meezan Bank, HBL"
                />
                <datalist id="account-provider-suggestions">
                  {PAKISTAN_ACCOUNT_PROVIDERS.map((provider) => (
                    <option key={provider.key} value={provider.name} />
                  ))}
                </datalist>
              </label>

              <label>
                Account type
                <Select
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value as AccountKind)}
                >
                  <option value="CASH">Cash</option>
                  <option value="BANK">Bank</option>
                  <option value="DIGITAL_WALLET">Digital wallet</option>
                </Select>
              </label>

              <label>
                Opening balance
                <input
                  type="text"
                  inputMode="decimal"
                  value={openingAmount}
                  onChange={(e) => setOpeningAmount(e.target.value)}
                  placeholder="0.00"
                />
              </label>
            </fieldset>

            <div className="modal-actions">
              <button type="submit" className="button button-primary account-tool-submit" disabled={isLoading || busy}>
                {busy ? "Adding…" : "Add account"}
              </button>
            </div>
          </form>
        </section>}

        {activeTool === "transfer" && <section id="aq-account-transfer" className="account-tool-panel">

          <form onSubmit={handleTransfer} aria-busy={busy}>
            <fieldset className="form-grid" disabled={busy}>
              <label>
                From
                <Select
                  required
                  value={sourceAccountId}
                  onChange={(e) => {
                    const nextSourceId = e.target.value;
                    setSourceAccountId(nextSourceId);
                    setDestinationAccountId((current) =>
                      current === nextSourceId
                        ? activeAccounts.find((account) => account.id !== nextSourceId)?.id || ""
                        : current,
                    );
                  }}
                >
                  <option value="">Select account</option>
                  {activeAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} · {formatPaisa(account.balance_paisa)}
                    </option>
                  ))}
                </Select>
              </label>

              <label>
                To
                <Select
                  required
                  value={destinationAccountId}
                  onChange={(e) => setDestinationAccountId(e.target.value)}
                >
                  <option value="">Select account</option>
                  {activeAccounts
                    .filter((account) => account.id !== sourceAccountId)
                    .map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} · {formatPaisa(account.balance_paisa)}
                      </option>
                    ))}
                </Select>
              </label>

              <label className="full">
                Amount
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  placeholder="0.00"
                />
              </label>
            </fieldset>

            <TransferPreview from={activeAccounts.find(a => a.id === sourceAccountId)} to={activeAccounts.find(a => a.id === destinationAccountId)} amount={transferAmount} />
            <div className="modal-actions">
              <button
                type="submit"
                className="button button-primary account-tool-submit"
                disabled={isLoading || busy || activeAccounts.length < 2}
              >
                <ArrowLeftRight className="h-4 w-4" />
                {busy ? "Posting…" : "Post transfer"}
              </button>
            </div>
          </form>
        </section>}
      </Modal>}
    </div>
  );
};
