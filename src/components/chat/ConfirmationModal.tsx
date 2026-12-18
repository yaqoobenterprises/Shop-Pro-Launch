import { makeEntryDraft, toParseResult, updateDraft, type EntryDraft } from "./entryReviewDraft";
import { minorUnitsToDecimal } from "../../lib/decimalMoney";
import { ENTRY_TYPE_LABELS } from "../../lib/entryLabels";
import { ReviewDialog } from "./ReviewDialog";
import { DialogTitle } from "../ui/dialog";
import React, { useEffect, useId, useRef, useState } from "react";
import { Select } from "../common/Select";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  HelpCircle,
  Layers,
  X,
} from "lucide-react";
import { ParseResult, SeedCategory } from "../../parser";
import { formatPaisa, parseInputToPaisa } from "../../lib/money";
import { getKarachiBusinessDate, getYesterdayKarachiDate } from "../../lib/dates";
import { LedgerAccount, TransactionType } from "../../types/ledger";
import { useI18n } from "../../i18n";
import { DatePicker } from "../common/DatePicker";

interface ConfirmationModalProps {
  result: ParseResult | null;
  batchEntries?: ParseResult[];
  accounts: LedgerAccount[];
  categories: SeedCategory[];
  onConfirmSingle: (entry: ParseResult, accountId: string) => Promise<void>;
  onConfirmBatch: (entries: ParseResult[], accountIds: string[]) => Promise<void>;
  batchError?: string | null;
  isSavingBatch?: boolean;
  onCancel: () => void;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

const transactionTypes = (Object.entries(ENTRY_TYPE_LABELS) as [TransactionType, string][]).filter(([value]) => !['customer_receipt','supplier_payment','loan_lent','loan_borrowed'].includes(String(value))).map(([value, label]) => ({ value, label }));

export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  result,
  batchEntries,
  accounts,
  categories,
  onConfirmSingle,
  onConfirmBatch,
  batchError,
  isSavingBatch = false,
  onCancel,
  returnFocusRef,
}) => {
  const { t } = useI18n();
  const reviewId = useId();
  const isBatch = Boolean(batchEntries?.length);
  const [single, setSingle] = useState<EntryDraft | null>(null);
  const [rows, setRows] = useState<EntryDraft[]>([]);
  const [isSavingSingle, setIsSavingSingle] = useState(false);
  const [isSubmittingBatch, setIsSubmittingBatch] = useState(false);
  const batchBusy = isSavingBatch || isSubmittingBatch;
  const submissionRef = useRef(false);
  const submittedDrafts = useRef(new Map<ParseResult, EntryDraft>());
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  useEffect(() => {
    setSingle(current => result ? current?.entry === result ? current : makeEntryDraft(result, accounts, categories) : null);
  }, [result, accounts, categories]);

  useEffect(() => {
    setRows(current => batchEntries?.map(entry => current.find(row => row.entry === entry)
      || submittedDrafts.current.get(entry) || makeEntryDraft(entry, accounts, categories)) || []);
  }, [batchEntries, accounts, categories]);
  useEffect(() => { setValidationError(null); }, [result, batchEntries]);
  useEffect(() => {
    if ((validationError || batchError) && !isSavingSingle && !batchBusy) errorRef.current?.focus();
  }, [validationError, batchError, isSavingSingle, batchBusy]);

  if (!result && !isBatch) return null;

  const renderEditor = (
    draft: EntryDraft,
    onChange: (next: EntryDraft) => void,
    compact = false,
    index = 0,
  ) => {
    const needsClassification =
      Boolean(draft.entry.options?.length) && !draft.selectedOption;
    const eligibleCategories = categories.filter(
      (category) => category.kind === draft.type,
    );
    const selectedCategory = categories.find(
      (category) => category.id === draft.categoryId,
    );
    const strictAmount =
      /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(draft.amount.trim());
    const parsedAmount = parseInputToPaisa(draft.amount);
    const invalidAmount = !strictAmount || !parsedAmount.isValid;
    const previewId = `${reviewId}-${index}-amount-preview`;

    return (
      <fieldset disabled={isSavingSingle || batchBusy} className={compact ? "space-y-2" : "space-y-4"}>
        {draft.entry.clarificationPrompt && (
          <p className="text-sm font-medium leading-relaxed text-on-surface-variant">
            {draft.entry.clarificationPrompt}
          </p>
        )}
        {draft.entry.reason && (
          <div className="flex items-start gap-2 rounded-xl border border-warning-border bg-warning-bg p-3 text-xs text-on-surface">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span>{draft.entry.reason}</span>
          </div>
        )}
        {draft.entry.options && draft.entry.options.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Choose the correct classification
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {draft.entry.options.map((option, index) => (
                <button
                  key={`${option.label}-${index}`}
                  type="button"
                  aria-pressed={draft.selectedOption === option}
                  onClick={() =>
                    onChange(
                      updateDraft(draft, {
                        selectedOption: option,
                        type: option.type,
                        categoryId: option.categoryId || "",
                        amount: minorUnitsToDecimal(option.amountPaisa),
                        note: option.note ?? draft.note,
                        businessDate:
                          /yesterday/i.test(option.label)
                            ? getYesterdayKarachiDate()
                            : /today/i.test(option.label)
                              ? getKarachiBusinessDate()
                              : draft.businessDate,
                      }),
                    )
                  }
                  className={`entry-review-option flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm ${
                    draft.selectedOption === option
                      ? "border-primary bg-primary/10 font-semibold text-on-surface"
                      : "border-border-standard bg-surface-bright text-on-surface hover:bg-surface-container-low"
                  }`}
                >
                  <span>{option.label}</span>
                  <span className="shrink-0 font-mono text-xs tabular-nums">
                    {formatPaisa(option.amountPaisa)}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>
        )}

        <div className="entry-review-editor grid gap-3 sm:grid-cols-2">
          <label className="settings-field">
            Entry type
            <Select
              value={draft.type}
              onChange={(event) =>
                onChange(
                  updateDraft(draft, {
                    type: event.target.value as TransactionType,
                    categoryId: "",
                  }),
                )
              }
              className="workspace-control px-3 text-sm"
            >
              {transactionTypes.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="settings-field entry-review-amount">
            Amount
            <input
              aria-label="Amount"
              aria-describedby={invalidAmount ? undefined : previewId}
              inputMode="decimal"
              value={draft.amount}
              onChange={(event) =>
                onChange(updateDraft(draft, { amount: event.target.value }))
              }
              aria-invalid={!draft.amount || invalidAmount}
              className="workspace-control px-3 text-sm tabular-nums"
            />
            {!invalidAmount && <span id={previewId} className="entry-review-amount-preview num">{formatPaisa(parsedAmount.paisa)}</span>}
          </label>
          {(draft.type === "income" || draft.type === "expense") && (
            <label className="settings-field">
              Category
              <Select
                value={draft.categoryId}
                onChange={(event) =>
                  onChange(
                    updateDraft(draft, { categoryId: event.target.value }),
                  )
                }
                className="workspace-control px-3 text-sm"
              >
                <option value="">{t("entry.chooseCategory")}</option>
                {eligibleCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
              {!eligibleCategories.length && (
                <span className="text-xs text-danger">
                  Set up an active {draft.type} category before posting.
                </span>
              )}
            </label>
          )}
          <label className="settings-field">
            Business date
            <DatePicker
              value={draft.businessDate}
              ariaLabel="Business date"
              max={getKarachiBusinessDate()}
              onChange={(businessDate) =>
                onChange(updateDraft(draft, { businessDate }))
              }
            />
          </label>
          {draft.type === "adjustment" && (
            <label className="settings-field">
              Adjustment direction
              <Select
                value={draft.adjustmentDir}
                onChange={(event) =>
                  onChange(
                    updateDraft(draft, {
                      adjustmentDir: event.target.value as "in" | "out" | "",
                    }),
                  )
                }
                className="workspace-control px-3 text-sm"
              >
                <option value="">{t("entry.chooseDirection")}</option>
                <option value="in">{t("entry.increaseBalance")}</option>
                <option value="out">{t("entry.decreaseBalance")}</option>
              </Select>
            </label>
          )}
          <label className="settings-field sm:col-span-2">
            Description
            <input
              value={draft.note}
              onChange={(event) =>
                onChange(updateDraft(draft, { note: event.target.value }))
              }
              className="workspace-control px-3 text-sm"
            />
          </label>
          <label className="settings-field sm:col-span-2">
            Payment account
            <Select
              value={draft.accountId}
              onChange={(event) =>
                onChange(updateDraft(draft, { accountId: event.target.value }))
              }
              className="workspace-control px-3 text-sm"
              disabled={!accounts.length}
            >
              <option value="">{t("entry.chooseActiveAccount")}</option>
              {accounts
                .filter((account) => account.is_active)
                .map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} · {account.type.replace("_", " ")}
                  </option>
                ))}
            </Select>
          </label>
        </div>
        {needsClassification && (
          <p role="alert" className="text-xs font-medium text-danger">
            Choose an entry type before posting.
          </p>
        )}
        {draft.categoryId && selectedCategory && selectedCategory.kind !== draft.type && (
          <p role="alert" className="text-xs font-medium text-danger">
            {t("entry.categoryHint")}
          </p>
        )}
      </fieldset>
    );
  };

  if (!isBatch && result && single) {
    const hasOptions = Boolean(result.options?.length);
    const resolved = toParseResult(single, categories);
    const category = categories.find((item) => item.id === single.categoryId);
    const categoryMatches =
      !category ||
      (single.type !== "income" && single.type !== "expense") ||
      category.kind === single.type;
    const effectiveAccountId = single.accountId;
    const canSubmit =
      Boolean(resolved) &&
      /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(single.amount.trim()) &&
      Boolean(effectiveAccountId && accounts.some(
        (account) => account.id === effectiveAccountId && account.is_active,
      )) &&
      (!hasOptions || Boolean(single.selectedOption)) &&
      categoryMatches &&
      Boolean(single.businessDate) &&
      (!single.entry.reason || single.selectedOption || !hasOptions);

    const submitSingle = async () => {
      if (!resolved || !canSubmit || isSavingSingle || submissionRef.current) return;
      submissionRef.current = true;
      setIsSavingSingle(true);
      setValidationError(null);
      try {
        await onConfirmSingle(resolved, effectiveAccountId);
      } catch (error) {
        setValidationError(
          error instanceof Error ? error.message : "Entry could not be posted.",
        );
      } finally {
        submissionRef.current = false;
        setIsSavingSingle(false);
      }
    };

    const heading =
      result.isConflict ? "Review sign and category"
      : result.isUnusualAmount ? "Review unusual amount"
      : result.isDuplicate ? "Check possible duplicate"
      : result.isFuzzyOrPhonetic ? "Confirm suggested category"
      : hasOptions ? "Clarify transaction"
      : "Review entry";
    const Icon =
      result.isConflict ? AlertCircle
      : result.isUnusualAmount || result.isDuplicate ? AlertTriangle
      : hasOptions ? HelpCircle
      : CheckCircle;

    return (
      <ReviewDialog busy={isSavingSingle} onCancel={onCancel} returnFocusRef={returnFocusRef}>
          <header className="flex items-center justify-between border-b border-border-standard bg-surface-container-low px-5 py-4">
            <div className="flex items-center gap-2">
              <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
              <DialogTitle className="text-base font-bold text-on-surface">
                {heading}
              </DialogTitle>
            </div>
            <button
              type="button"
              aria-label="Close transaction review"
              disabled={isSavingSingle}
              onClick={onCancel}
              className="rounded-lg p-2 text-text-muted hover:bg-surface-container-high"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>
          <div className="space-y-4 overflow-y-auto p-4 sm:p-5">
            <details className="entry-review-source"><summary>Your input</summary><p>{result.raw}</p></details>
            {renderEditor(single, setSingle)}
            {!accounts.some((account) => account.is_active) && (
              <p role="alert" className="rounded-lg border border-warning-border bg-warning-bg p-3 text-sm text-on-surface">
                No active account. Reconnect or add an account in Accounts.
              </p>
            )}
            {validationError && (
              <p role="alert" ref={errorRef} tabIndex={-1} className="entry-review-error rounded-lg border border-danger-border bg-danger-bg p-3 text-sm text-on-surface">
                {validationError}
              </p>
            )}
          </div>
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border-standard bg-surface-container-low px-4 py-3 sm:px-5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSavingSingle}
                onClick={onCancel}
                className="min-h-10 rounded-lg px-3 text-sm font-semibold text-secondary hover:bg-surface-container-high"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void submitSingle()}
                disabled={!canSubmit || isSavingSingle}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CheckCircle className="h-4 w-4" aria-hidden="true" />
                {isSavingSingle ? "Posting…" : "Post entry"}
              </button>
            </div>
          </footer>
      </ReviewDialog>
    );
  }

  if (isBatch && batchEntries) {
    const hasInvalidRows = rows.length !== batchEntries.length || rows.some((row) => {
      const parsed = toParseResult(row, categories);
      const category = categories.find((item) => item.id === row.categoryId);
      return (
        !parsed ||
        !row.accountId ||
        !accounts.some((account) => account.id === row.accountId && account.is_active) ||
        (Boolean(row.entry.options?.length) && !row.selectedOption) ||
        (category && (row.type === "income" || row.type === "expense") && category.kind !== row.type)
      );
    });

    const submitBatch = async () => {
      if (hasInvalidRows || batchBusy || submissionRef.current) return;
      const entries = rows.map((row) => toParseResult(row, categories));
      const validEntries = entries.filter(
        (entry): entry is ParseResult => entry !== null,
      );
      if (validEntries.length !== entries.length) return;
      submissionRef.current = true;
      setIsSubmittingBatch(true);
      submittedDrafts.current = new Map(validEntries.map((entry, index) => [entry, { ...rows[index], entry }]));
      setValidationError(null);
      try {
        await onConfirmBatch(
          validEntries,
          rows.map((row) => row.accountId),
        );
      } catch (error) {
        setValidationError(
          error instanceof Error ? error.message : "Some entries could not be posted.",
        );
      } finally {
        submissionRef.current = false;
        setIsSubmittingBatch(false);
      }
    };

    return (
      <ReviewDialog busy={batchBusy} onCancel={onCancel} returnFocusRef={returnFocusRef} batch>
          <header className="flex items-center justify-between border-b border-border-standard bg-surface-container-low px-5 py-4">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-primary" aria-hidden="true" />
              <DialogTitle className="text-base font-bold text-on-surface">
                Review {batchEntries.length} {batchEntries.length === 1 ? "entry" : "entries"}
              </DialogTitle>
            </div>
            <button
              type="button"
              aria-label="Close batch review"
              disabled={batchBusy}
              onClick={onCancel}
              className="rounded-lg p-2 text-text-muted hover:bg-surface-container-high"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>
          <div className="space-y-3 overflow-y-auto p-4 sm:p-5">
            {batchError && (
              <p role="alert" ref={validationError ? undefined : errorRef} tabIndex={-1} className="entry-review-error rounded-lg border border-danger-border bg-danger-bg p-3 text-sm text-on-surface">
                {batchError}
              </p>
            )}
            {validationError && (
              <p role="alert" ref={errorRef} tabIndex={-1} className="entry-review-error rounded-lg border border-danger-border bg-danger-bg p-3 text-sm text-on-surface">
                {validationError}
              </p>
            )}
            {rows.map((row, index) => (
              <article
                key={`${row.entry.raw}-${index}`}
                className="space-y-3 rounded-xl border border-border-standard bg-surface p-3 sm:p-4"
              >
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                    Entry {index + 1}
                  </span>
                  <p className="mt-1 break-words font-mono text-sm font-semibold text-on-surface">
                    {row.entry.raw}
                  </p>
                </div>
                {renderEditor(row, (updated) =>
                  setRows((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index ? updated : item,
                    ),
                  ),
                  true,
                  index,
                )}
              </article>
            ))}
            {!accounts.some((account) => account.is_active) && (
              <p role="alert" className="rounded-lg border border-warning-border bg-warning-bg p-3 text-sm text-on-surface">
                No active shop accounts are available to post these entries.
              </p>
            )}
          </div>
          <footer className="flex items-center justify-end gap-2 border-t border-border-standard bg-surface-container-low px-4 py-3 sm:px-5">
            <button
              type="button"
              disabled={batchBusy}
              onClick={onCancel}
              className="min-h-10 rounded-lg px-3 text-sm font-semibold text-secondary hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void submitBatch()}
              disabled={hasInvalidRows || batchBusy}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckCircle className="h-4 w-4" aria-hidden="true" />
              {batchBusy
                ? "Posting…"
                : hasInvalidRows
                  ? "Complete required fields"
                  : batchEntries.length === 1 ? "Post entry" : "Post all entries"}
            </button>
          </footer>
      </ReviewDialog>
    );
  }

  return null;
};
