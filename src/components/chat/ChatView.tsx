import React, { useState, useRef } from "react";
import { useCashbookDay } from "./useCashbookDay";
import { TodayStrip } from "./TodayStrip";
import { ChatFeed } from "./ChatFeed";
import { ChatComposer } from "./ChatComposer";
import { ConfirmationModal } from "./ConfirmationModal";
import { UndoToast } from "./UndoToast";
import { VoidModal } from "./VoidModal";
import { EditModal } from "./EditModal";
import { StandardEntryForm } from "./StandardEntryForm";
import { useEntryInputMode } from "./useEntryInputMode";
import {
  ledgerService,
} from "../../services/ledgerService";
import { parseMessage, ParseResult } from "../../parser";
import {
  Transaction,
  TransactionDraft,
} from "../../types/ledger";
import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { hasPermission } from "../../lib/permissions";
import { useI18n } from "../../i18n";
import { inventoryEnabled } from "../../config/inventory";
import { InventoryCashActivity } from "../inventory/InventoryCashActivity";
import { getProfileDisplayName } from "../../lib/profileDisplay";

interface UndoState {
  transactionId: string;
  categoryName: string;
  amountPaisa: number;
  updatedAt: string;
}

export const ChatView: React.FC = () => {
  const { user, organization, isDemoMode } = useAuth();
  const { showToast, setCurrentView, entryMode, entryStartType, newEntryRequestId, dataVersion, setInventoryEntryKind } = useApp();
  const { t } = useI18n();
  const currentUserId = user?.id || "offline-user";
  const currentUserName = getProfileDisplayName(user, "Shop Brother");
  const canManageTransactions = hasPermission(user?.role, "VOID_EXPENSE");

  const { date, transactions, drafts, accounts, parserCategories, suggestedCategories, summary,
    loading, dayLoadError, metadataLoading, metadataError, loadDayData, loadEntries, loadMetadata,
    setParserCategories, setSuggestedCategories } = useCashbookDay();
  const reviewReturnFocus = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const retryRead = async (load: () => Promise<void>) => {
    await load();
    if (document.activeElement === document.body) heading.current?.focus();
  };

  // Modals & Popups
  const [activeClarification, setActiveClarification] =
    useState<ParseResult | null>(null);
  const [batchEntries, setBatchEntries] = useState<ParseResult[] | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [isSavingBatch, setIsSavingBatch] = useState(false);
  const [entryCompleted, setEntryCompleted] = useState(0);
  const [undoState, setUndoState] = useState<UndoState | null>(null);
  const [editingTransaction, setEditingTransaction] =
    useState<Transaction | null>(null);
  const [voidingTransaction, setVoidingTransaction] =
    useState<Transaction | null>(null);
  const { activeEntryInput, setActiveEntryInput } = useEntryInputMode(
    entryMode,
    newEntryRequestId,
  );

  // Execute Save Transaction
  const executeSave = async (
    entry: ParseResult,
    accountId: string,
  ): Promise<boolean> => {
    try {
      if (entry.amountPaisa === null) {
        throw new Error("Enter and verify a transaction amount.");
      }
      let targetAccountId = accountId;
      if (!targetAccountId) {
        const defaultAcc =
          accounts.find((a) => a.is_default && a.is_active) ||
          accounts.find((a) => a.is_active) ||
          accounts[0];
        if (defaultAcc) targetAccountId = defaultAcc.id;
      }
      if (!targetAccountId) {
        const freshAccounts = await ledgerService.getPaymentAccounts();
        const defaultAcc =
          freshAccounts.find((a) => a.is_default && a.is_active) ||
          freshAccounts.find((a) => a.is_active) ||
          freshAccounts[0];
        if (defaultAcc) targetAccountId = defaultAcc.id;
      }
      if (!targetAccountId) throw new Error("Choose an account before posting.");

      const draft = await ledgerService.createTransactionDraft(
        {
          type: entry.type,
          categoryId: entry.categoryId,
          categoryName: entry.categoryName || entry.type,
          amountPaisa: entry.amountPaisa,
          adjustmentDir: entry.adjustmentDir,
          businessDate: entry.businessDate,
          rawText: entry.raw,
          createdByName: currentUserName,
          note: entry.note,
        },
        currentUserId,
      );
      const posting = await ledgerService.postTransactionDraft(draft.id, targetAccountId);
      await loadDayData();
      const undoAvailable = canManageTransactions && !posting.isQueuedOffline && Boolean(posting.transaction?.updated_at);
      if (undoAvailable && posting.transaction) {
        setUndoState({
          transactionId: posting.transaction.id,
          categoryName: entry.categoryName || entry.type,
          amountPaisa: entry.amountPaisa,
          updatedAt: posting.transaction.updated_at,
        });
      }
      if (entry.isFuzzyOrPhonetic && entry.categoryId && entry.suggestedAlias) {
        try {
          await ledgerService.learnAlias(entry.categoryId, entry.suggestedAlias);
        } catch (error) {
          console.error("Could not save confirmed category alias:", error);
        }
      }
      if (!undoAvailable) showToast(
        posting.isQueuedOffline ? "warning" : "success",
        posting.isQueuedOffline ? "Entry pending" : "Transaction posted",
        posting.isQueuedOffline
          ? "Retained on this device. It will post when connected."
          : `${entry.categoryName || entry.type} was posted to ${accounts.find((account) => account.id === accountId)?.name || "the selected account"}.`,
      );
      return true;
    } catch (err) {
      console.error("Failed to record transaction:", err);
      showToast(
        "error",
        "Transaction not posted",
        err instanceof Error ? err.message : "Please check the entry and try again.",
      );
      return false;
    }
  };

  // Handler for text sent from ChatComposer
  const handleSendMessage = async (rawInput: string) => {
    reviewReturnFocus.current = document.getElementById("ledger-entry");
    // Recent transactions for duplicate checking (< 3 min)
    const recent = transactions.map((t) => ({
      categoryId: t.category_id,
      amountPaisa: t.amount_paisa,
      entryTimeUtc: t.device_entry_time,
      type: t.type,
    }));

    const categories = await ledgerService.getParserCategories();
    setParserCategories(categories);
    setSuggestedCategories(
      await ledgerService.getSuggestedParserCategories(categories),
    );
    const parsed = parseMessage(rawInput, recent, new Date(), categories);

    if (parsed.isBatch) {
      setBatchError(null);
      setBatchEntries(parsed.entries);
      return;
    }

    if (parsed.entries.length === 1) {
      setActiveClarification(parsed.entries[0]);
    }
  };

  // Confirmation modal callbacks
  const handleConfirmSingle = (
    entry: ParseResult,
    accountId: string,
  ): Promise<void> => {
    return executeSave(entry, accountId).then((saved) => {
      if (!saved) throw new Error("The transaction was not posted. Review the error and try again.");
      setActiveClarification(null);
      setEntryCompleted(value => value + 1);
    });
  };

  const handleConfirmBatch = async (entries: ParseResult[], accountIds: string[]) => {
    setBatchError(null);
    setIsSavingBatch(true);
    const failedEntries: ParseResult[] = [];

    try {
      for (const [index, entry] of entries.entries()) {
        if (!(await executeSave(entry, accountIds[index]))) failedEntries.push(entry);
      }
    } finally {
      setIsSavingBatch(false);
    }

    if (failedEntries.length > 0) {
      const savedCount = entries.length - failedEntries.length;
      setBatchEntries(failedEntries);
      setBatchError(
        `${savedCount} saved; ${failedEntries.length} failed. Only failed entries are shown for retry.`,
      );
    } else {
      setBatchEntries(null);
    }
  };

  const handleAssignDraft = async (draft: TransactionDraft, accountId: string) => {
    try {
      const result = await ledgerService.postTransactionDraft(draft.id, accountId);
      await loadDayData();
      showToast(
        "success",
        result.isQueuedOffline ? "Posting queued" : "Balance updated",
        result.isQueuedOffline
          ? "This entry will post to the selected account when you reconnect."
          : `${draft.category_name || draft.type} was posted to the selected account.`,
      );
    } catch (error) {
      console.error("Could not post transaction draft:", error);
      showToast("error", "Could not update balance", "Check the account and try again.");
    }
  };

  // A failed acknowledgement is surfaced by UndoToast; it is never retried automatically.
  const handleUndo = async (transactionId: string) => {
    if (!undoState || undoState.transactionId !== transactionId) throw new Error("Review the entry in Entries.");
    await ledgerService.voidTransaction(transactionId, "Immediate undo from Cashbook", undoState.updatedAt);
    void loadDayData();
    showToast("success", "Entry undone", "The entry was voided. Its history is retained.");
  };

  // Void Action
  const handleConfirmVoid = async (
    id: string,
    reason: string,
    currentUpdatedAt: string,
  ) => {
    await ledgerService.voidTransaction(id, reason, currentUpdatedAt);
    await loadDayData();
  };

  // Restore Action
  const handleRestore = async (tx: Transaction) => {
    try {
      await ledgerService.restoreTransaction(tx.id, tx.updated_at);
      await loadDayData();
      showToast("success", "Transaction restored", "The account balance has been updated.");
    } catch (err) {
      console.error("Failed to restore transaction:", err);
      showToast(
        "error",
        "Transaction not restored",
        err instanceof Error ? err.message : "Reconnect and try again.",
      );
    }
  };

  // Edit Action
  const handleConfirmEdit = async (
    id: string,
    updates: { amount_paisa?: number; note?: string | null },
    currentUpdatedAt: string,
  ) => {
    await ledgerService.editTransaction(id, updates, currentUpdatedAt);
    await loadDayData();
  };

  return (
    <div className="sp-workspace-page ledger-page--workspace">
      {/* 1. Today Strip with Income, Expense, Net */}
      <TodayStrip
        summary={summary} loading={loading} unavailable={Boolean(dayLoadError)} showInventoryScope={inventoryEnabled && !isDemoMode} headingRef={heading}
      />

      <>
      {dayLoadError && (
        <div
          role="alert"
          className="cashbook-read-error cashbook-read-error--danger"
        >
          <span>
            Ledger data could not be refreshed. Entries and totals may be incomplete. {dayLoadError}
          </span>
          <button
            type="button"
            onClick={() => void retryRead(loadEntries)}
            disabled={loading}
            className="min-h-11 shrink-0 rounded-md border border-danger-border bg-surface-bright px-3 font-semibold text-danger hover:bg-danger-bg"
          >
            Retry activity
          </button>
        </div>
      )}

      {metadataLoading && <p role="status" className="cashbook-read-state">Loading entry choices…</p>}
      {metadataError && <div role="alert" className="cashbook-read-error"><span>Entry choices: {metadataError}</span><button type="button" className="button button-secondary" onClick={() => void retryRead(loadMetadata)}>Retry entry choices</button></div>}
      <div className="cashbook-workbench">
        <section className="panel cashbook-entry-panel" aria-label="Transaction entry">
      {entryMode === "both" && (
        <div role="group" aria-label={t("entry.switchMode")} className="cashbook-mode-switch clarity-segment">
          {(["chat", "standard"] as const).map((method) => (
            <button
              key={method}
              type="button"
              aria-pressed={activeEntryInput === method}
              onClick={() => setActiveEntryInput(method)}
              className="min-h-10"
            >
              {method === "chat" ? t("entry.chat") : t("entry.standard")}
            </button>
          ))}
        </div>
      )}

      {activeEntryInput === "chat" ? (
        <ChatComposer
          onSend={handleSendMessage}
          categories={suggestedCategories}
          disabled={isSavingBatch}
          autoFocus={false}
          focusRequestId={newEntryRequestId}
        />
      ) : (
        <StandardEntryForm
          initialType={entryStartType}
          resetSignal={entryCompleted}
          categories={parserCategories}
          onReview={entry => {
            reviewReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            setActiveClarification(entry);
          }}
          onAddCategory={() => setCurrentView("settings")}
          focusRequestId={newEntryRequestId}
        />
      )}

      {inventoryEnabled && !isDemoMode && hasPermission(user?.role, "MANAGE_INVENTORY") && (
        <div className="mx-3 flex flex-wrap items-center gap-1 sm:mx-5" aria-label="Inventory entries">
          <button type="button" className="min-h-11 px-2 text-sm font-semibold text-primary" onClick={() => {
            setInventoryEntryKind("sale");
            setCurrentView("inventory");
          }}>Record stock or service sale</button>
          <button type="button" className="min-h-11 px-2 text-sm font-semibold text-primary" onClick={() => {
            setInventoryEntryKind("purchase");
            setCurrentView("inventory");
          }}>Record stock purchase</button>
        </div>
      )}
        </section>
        <section className="cashbook-activity-panel">
      {inventoryEnabled && !isDemoMode && <InventoryCashActivity shop={organization.id} date={date} revision={dataVersion}
        onOpen={() => setCurrentView("inventory")} />}
      {/* 2. Chat Feed (Bubbles) */}
      <ChatFeed
        transactions={transactions}
        loading={loading}
        unavailable={Boolean(dayLoadError)}
        drafts={drafts}
        accounts={accounts}
        canManageTransactions={canManageTransactions}
        onEdit={(tx) => setEditingTransaction(tx)}
        onVoid={(tx) => setVoidingTransaction(tx)}
        onRestore={handleRestore}
        onAssignDraft={handleAssignDraft}
        onStartEntry={() => document.getElementById(activeEntryInput === "chat" ? "ledger-entry" : "standard-entry-amount")?.focus()}
      />

        </section>
      </div>

      {/* 4. Undo Toast (6-Second countdown) */}
      {undoState && (
        <UndoToast
          key={undoState.transactionId}
          transactionId={undoState.transactionId}
          categoryName={undoState.categoryName}
          amountPaisa={undoState.amountPaisa}
          onUndo={handleUndo}
          onDismiss={() => setUndoState(current => current?.transactionId === undoState.transactionId ? null : current)}
          onReview={() => setCurrentView("sales")}
          returnFocusRef={reviewReturnFocus}
        />
      )}

      {/* 5. Confirmation / Clarification / Batch Modal */}
      {(activeClarification || batchEntries) && (
        <ConfirmationModal
          result={activeClarification}
          batchEntries={batchEntries || undefined}
          accounts={accounts}
          categories={parserCategories}
          onConfirmSingle={handleConfirmSingle}
          onConfirmBatch={handleConfirmBatch}
          batchError={batchError}
          isSavingBatch={isSavingBatch}
          returnFocusRef={reviewReturnFocus}
          onCancel={() => {
            setActiveClarification(null);
            setBatchEntries(null);
            setBatchError(null);
          }}
        />
      )}

      {/* 6. Void Modal */}
      {voidingTransaction && (
        <VoidModal
          transaction={voidingTransaction}
          onConfirmVoid={handleConfirmVoid}
          onClose={() => setVoidingTransaction(null)}
        />
      )}

      {/* 7. Edit Modal */}
      {editingTransaction && (
        <EditModal
          transaction={editingTransaction}
          onConfirmEdit={handleConfirmEdit}
          onClose={() => setEditingTransaction(null)}
        />
      )}


      </>
    </div>
  );
};
