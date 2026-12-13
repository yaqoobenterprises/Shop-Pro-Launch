import React, { useEffect, useMemo, useRef, useState } from "react";
import { Select } from "../common/Select";
import { ArrowRight } from "lucide-react";
import { DatePicker } from "../common/DatePicker";
import { ENTRY_TYPE_LABELS } from "../../lib/entryLabels";
import type { TransactionType } from "../../types/ledger";
import type { ParseResult, SeedCategory } from "../../parser";
import { getKarachiBusinessDate } from "../../lib/dates";
import { parseLocalizedMoneyInput } from "../../regional/format";
import { minorUnitsToDecimal } from "../../lib/decimalMoney";
import { useI18n } from "../../i18n";

interface StandardEntryFormProps {
  categories: SeedCategory[];
  onReview: (entry: ParseResult) => void;
  onAddCategory: () => void;
  focusRequestId?: number;
  initialType?: "income" | "expense";
  resetSignal?: number;
}

export const StandardEntryForm: React.FC<StandardEntryFormProps> = ({
  categories,
  onReview,
  onAddCategory,
  focusRequestId = 0,
  initialType = "income",
  resetSignal = 0,
}) => {
  const { t } = useI18n();
  const [type, setType] = useState<TransactionType>(initialType);
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState(getKarachiBusinessDate);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusRequestId > 0) {
      setType(initialType);
      setCategoryId("");
      amountInputRef.current?.focus();
    }
  }, [focusRequestId, initialType]);

  useEffect(() => {
    if (resetSignal) {
      setAmount("");
      setNote("");
    }
  }, [resetSignal]);

  const availableCategories = useMemo(
    () => categories.filter((category) => category.kind === type),
    [categories, type],
  );

  const needsCategory = type === "income" || type === "expense";

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedAmount = parseLocalizedMoneyInput(amount);
    const category = availableCategories.find((item) => item.id === categoryId);
    if (!parsedAmount.isValid || (needsCategory && !category)) {
      setError(!parsedAmount.isValid ? t("entry.amountRequired") : t("entry.chooseCategory"));
      return;
    }

    setError(null);
    const isUnusualAmount = parsedAmount.minor > (category?.unusualLimitPaisa || 5_000_000);
    const label = category?.name ?? ENTRY_TYPE_LABELS[type];
    const entry: ParseResult = {
      raw: `${type === "expense" ? "-" : ""}${label} ${minorUnitsToDecimal(parsedAmount.minor)}`,
      action: "needs_confirmation",
      type,
      categoryId: category?.id ?? null,
      categoryName: label,
      amountPaisa: parsedAmount.minor,
      businessDate: date || getKarachiBusinessDate(),
      note: note.trim() || null,
      isUnusualAmount,
      canAutoSave: false,
    };
    onReview(entry);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="standard-entry-form grid w-full gap-4 sm:grid-cols-2"
      aria-labelledby="entry-form-title"
      noValidate
    >
      <h2 id="entry-form-title" className="sm:col-span-2">New entry</h2>
      <div>
        <label htmlFor="standard-entry-type" className="mb-1 block text-xs font-semibold text-secondary">
          {t("entry.type")}
        </label>
        <Select
          id="standard-entry-type"
          value={type}
          onChange={(event) => {
            const nextType = event.target.value;
            setType(nextType as TransactionType);
            setCategoryId("");
          }}
          className="workspace-control min-h-10 w-full px-3 py-2 text-sm"
        >
          <option value="income">{t("entry.income")}</option>
          <option value="expense">{t("entry.expense")}</option>
          {(["capital_in", "withdrawal", "adjustment"] as const).map(value => <option key={value} value={value}>{ENTRY_TYPE_LABELS[value]}</option>)}
        </Select>
      </div>

      {needsCategory && <div>
        <label htmlFor="standard-entry-category" className="mb-1 block text-xs font-semibold text-secondary">
          {t("entry.category")}
        </label>
        <Select
          id="standard-entry-category"
          required
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
          className="workspace-control min-h-10 w-full px-3 py-2 text-sm"
        >
          <option value="">{t("entry.chooseCategory")}</option>
          {availableCategories.map((category) => (
            <option key={category.id} value={category.id}>{category.name}</option>
          ))}
        </Select>
        {availableCategories.length === 0 && (
          <button type="button" onClick={onAddCategory} className="mt-1 text-xs font-semibold text-primary underline">
            {t("entry.addCategory")}
          </button>
        )}
      </div>}

      <div>
        <label htmlFor="standard-entry-amount" className="mb-1 block text-xs font-semibold text-secondary">
          {t("entry.amount")}
        </label>
        <input
          ref={amountInputRef}
          id="standard-entry-amount"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          required
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          className="workspace-control min-h-10 w-full px-3 py-2 text-sm"
          dir="ltr"
        />
      </div>

      <div>
        <span className="mb-1 block text-xs font-semibold text-secondary">Business date</span>
        <DatePicker value={date} onChange={setDate} ariaLabel="Entry business date" max={getKarachiBusinessDate()} />
      </div>

      <div className="sm:col-span-2">
        <label htmlFor="standard-entry-note" className="mb-1 block text-xs font-semibold text-secondary">
          {t("entry.note")}
        </label>
        <input
          id="standard-entry-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="workspace-control min-h-10 w-full px-3 py-2 text-sm"
        />
      </div>

      {error && <p role="alert" className="text-xs text-danger sm:col-span-2">{error}</p>}
      <button
        type="submit"
        className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition hover:bg-primary-hover justify-self-stretch sm:col-span-2 sm:justify-self-end"
      >
        {t("entry.review")} <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </form>
  );
};
