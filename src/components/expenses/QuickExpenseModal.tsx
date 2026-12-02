import React, { useState, useEffect } from "react";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
import { Select } from "../common/Select";
import { Modal } from "../common/Modal";
import { Input } from "../common/Input";
import { DatePicker } from "../common/DatePicker";
import { getProfileDisplayName } from "../../lib/profileDisplay";
import { Button } from "../common/Button";
import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { ledgerService } from "../../services/ledgerService";
import { Category, LedgerAccount } from "../../types/ledger";
import { formatPaisa, parseInputToPaisa } from "../../lib/money";
import { getKarachiBusinessDate } from "../../lib/dates";
import { useI18n } from "../../i18n";
import { Check, AlertCircle } from "lucide-react";

export const QuickExpenseModal: React.FC = () => {
  const { t } = useI18n();
  const { organization, user } = useAuth();
  const { isQuickExpenseOpen, setIsQuickExpenseOpen, refreshData, showToast } =
    useApp();

  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [draftId, setDraftId] = useState<string | null>(null);

  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(false);
  const [metadataError, setMetadataError] = useState("");
  const [amount, setAmount] = useState<string>("");
  const [description, setDescription] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [date, setDate] = useState(getKarachiBusinessDate());
  const [notes, setNotes] = useState("");
  const { busy: isSubmitting, run } = useSubmissionGuard();
  useEffect(() => {
    if (isQuickExpenseOpen) {
      let isCurrent = true;
      async function loadMeta() {
        setIsLoadingMetadata(true);
        setMetadataError("");
        try {
          const [cats, accs] = await Promise.all([
            ledgerService.getCategories(),
            ledgerService.getPaymentAccounts(),
          ]);
          if (!isCurrent) return;
          const expenseCategories = cats.filter((category) => category.kind === "expense" && category.is_active);
          const activeAccounts = accs.filter((account) => account.is_active && account.organization_id === organization.id);
          setCategories(expenseCategories);
          setAccounts(activeAccounts);
          setCategoryId((current) =>
            expenseCategories.some((category) => category.id === current)
              ? current
              : expenseCategories[0]?.id || "",
          );
          setAccountId((current) =>
            activeAccounts.some((account) => account.id === current)
              ? current
              : (activeAccounts.find((account) => account.is_default) || activeAccounts[0])?.id || "",
          );
        } catch (error) {
          console.error("Could not load expense categories and accounts:", error);
          if (isCurrent) {
            setMetadataError(
              "Expense categories and accounts could not be loaded. Close this form and try again.",
            );
          }
        } finally {
          if (isCurrent) setIsLoadingMetadata(false);
        }
      }
      void loadMeta();
      setCategories([]);
      setAccounts([]);
      setDraftId(null);
      setAmount("");
      setDescription("");
      setReferenceNumber("");
      setNotes("");
      setDate(getKarachiBusinessDate());
      return () => {
        isCurrent = false;
      };
    }
  }, [isQuickExpenseOpen, organization.id]);

  if (!isQuickExpenseOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseInputToPaisa(amount);
    if (!parsedAmount.isValid) {
      showToast(
        "error",
        "Invalid Amount",
        "Enter a positive amount with up to two decimal places.",
      );
      return;
    }
    if (!description.trim()) {
      showToast(
        "error",
        "Description Required",
        "Please explain what this expense was for.",
      );
      return;
    }
    const selectedCategory = categories.find((category) => category.id === categoryId);
    if (!selectedCategory || !accounts.some((account) => account.id === accountId) || !user) {
      showToast(
        "error",
        "Missing Selection",
        "Please select both a category and payment account.",
      );
      return;
    }

    await run(async () => {
      try {
        let postingDraftId = draftId;
        if (!postingDraftId) {
          const draft = await ledgerService.createTransactionDraft({
            type: "expense",
            categoryId: selectedCategory.id,
            categoryName: selectedCategory.name,
            amountPaisa: parsedAmount.paisa,
            businessDate: date,
            rawText: description.trim(),
            note: [referenceNumber.trim() ? `Receipt: ${referenceNumber.trim()}` : "", notes.trim()].filter(Boolean).join("\n") || null,
            createdByName: getProfileDisplayName(user),
          }, user.id);
          postingDraftId = draft.id;
          setDraftId(draft.id);
        }
        const result = await ledgerService.postTransactionDraft(postingDraftId, accountId);
        showToast(
          result.isQueuedOffline ? "warning" : "success",
          result.isQueuedOffline ? "Expense pending" : "Expense posted",
          result.isQueuedOffline
            ? "Retained on this device. It will post when connected."
            : `${formatPaisa(parsedAmount.paisa)} paid from ${accounts.find((account) => account.id === accountId)?.name}`,
        );
        setIsQuickExpenseOpen(false);
        refreshData();
      } catch (err: unknown) {
        showToast("error", "Expense not posted", err instanceof Error ? err.message : "Could not post expense. Try again.");
      }
    });
  };

  const selectedAccount = accounts.find((a) => a.id === accountId);

  return (
    <Modal
      isOpen={isQuickExpenseOpen}
      isBusy={isSubmitting}
      onClose={() => setIsQuickExpenseOpen(false)}
      title="Log Business Expense"
      description="Record a business expense and its payment source."
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4 py-1">
      {draftId && <p role="status" className="text-sm text-secondary">Draft retained. Retry this expense, or find it in Cashbook after closing.</p>}
      <fieldset disabled={isSubmitting || Boolean(draftId)} className="space-y-4">
      {metadataError && (
        <p role="alert" className="rounded-lg border border-danger-border bg-danger-bg p-3 text-sm text-danger">
          {metadataError}
        </p>
      )}
      {!isLoadingMetadata && !metadataError && categories.length === 0 && (
        <p role="status" className="rounded-lg border border-warning-border bg-warning-bg p-3 text-sm text-warning">
          No expense categories are configured for this shop yet.
        </p>
      )}
      {!isLoadingMetadata && !metadataError && accounts.length === 0 && (
        <p role="status" className="rounded-lg border border-warning-border bg-warning-bg p-3 text-sm text-warning">
          Add an active payment account before recording an expense.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <label className="block space-y-1 text-xs font-semibold text-secondary">
          <span>{t("expenses.category")}</span>
          <Select
            required
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
            disabled={isLoadingMetadata || categories.length === 0}
            className="workspace-control h-10 w-full px-3 text-sm font-normal text-on-surface focus:border-primary focus:outline-none disabled:opacity-60"
          >
            <option value="">
              {isLoadingMetadata ? "Loading categories…" : "Select category"}
            </option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="block space-y-1 text-xs font-semibold text-secondary">
          <span>{t("expenses.paidFrom")}</span>
          <Select
            required
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
            disabled={isLoadingMetadata || accounts.length === 0}
            className="workspace-control h-10 w-full px-3 text-sm font-normal text-on-surface focus:border-primary focus:outline-none disabled:opacity-60"
          >
            <option value="">
              {isLoadingMetadata ? "Loading accounts…" : "Select account"}
            </option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </Select>
        </label>
      </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <Input
              label={`Amount (${organization.currency_symbol})`}
              type="text"
              inputMode="decimal"
              required
              autoFocus
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="font-mono text-base font-bold text-danger"
            />
          </div>

          <div>
            <label className="block w-full space-y-1.5 text-left">
              <span className="block text-xs font-semibold text-on-surface">Expense Date</span>
              <DatePicker
                value={date}
                onChange={setDate}
                ariaLabel="Expense date"
                required
              />
            </label>
          </div>
        </div>
        <Input
          label="Description / Purpose"
          required
          placeholder="e.g. Restocking, transport, maintenance"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <details className="rounded-lg border border-border-standard px-3 py-2">
          <summary className="cursor-pointer text-xs font-semibold text-secondary">
            Add receipt reference or notes
          </summary>
          <div className="mt-3 space-y-3">
          <Input
            label="Bill / Receipt Ref # (Optional)"
            placeholder="e.g. INV-12345"
            value={referenceNumber}
            onChange={(e) => setReferenceNumber(e.target.value)}
          />

          <Input
            label="Additional Notes / Payee (Optional)"
            placeholder="e.g. Supplier or payee"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          </div>
        </details>
        </fieldset>
        <div className="flex items-start gap-2 rounded-lg border border-border-standard bg-surface p-3 text-xs text-text-muted">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>
            Posting this expense deducts from{" "}
            <strong className="text-on-surface">
              {selectedAccount ? selectedAccount.name : "the selected account"}
            </strong>. Offline entries stay pending until posted.
          </span>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border-standard pt-3">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setIsQuickExpenseOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            isLoading={isSubmitting}
            disabled={
              isLoadingMetadata ||
              Boolean(metadataError) ||
              categories.length === 0 ||
              accounts.length === 0
            }
          >
            <Check className="h-4 w-4" />
            <span>{draftId ? "Retry expense" : t("expenses.save")}</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
};
