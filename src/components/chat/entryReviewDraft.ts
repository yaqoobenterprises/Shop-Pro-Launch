import type { ParseResult, ClarificationOption, SeedCategory } from "../../parser";
import type { LedgerAccount, TransactionType } from "../../types/ledger";
import { parseInputToPaisa } from "../../lib/money";
import { minorUnitsToDecimal } from "../../lib/decimalMoney";
import { getKarachiBusinessDate } from "../../lib/dates";

export interface EntryDraft {
  entry: ParseResult;
  type: TransactionType;
  categoryId: string;
  amount: string;
  businessDate: string;
  note: string;
  adjustmentDir: "in" | "out" | "";
  accountId: string;
  selectedOption: ClarificationOption | null;
}

export function makeEntryDraft(
  entry: ParseResult,
  accounts: LedgerAccount[],
  categories: SeedCategory[] = [],
): EntryDraft {
  const activeAccounts = accounts.filter((account) => account.is_active !== false);
  const defaultAccount =
    activeAccounts.find((account) => account.is_default) ||
    activeAccounts[0] ||
    accounts[0];

  let resolvedCategoryId = entry.categoryId || "";
  if (categories.length > 0) {
    const existing = categories.find((c) => c.id === resolvedCategoryId);
    if (!existing) {
      const matchByName = categories.find(
        (c) =>
          c.kind === entry.type &&
          (c.name.toLowerCase() === (entry.categoryName || "").toLowerCase() ||
           c.name.toLowerCase().includes((entry.categoryName || "").toLowerCase()) ||
           (entry.categoryName || "").toLowerCase().includes(c.name.toLowerCase()))
      );
      if (matchByName) {
        resolvedCategoryId = matchByName.id;
      } else {
        const firstKind = categories.find((c) => c.kind === entry.type);
        if (firstKind) resolvedCategoryId = firstKind.id;
      }
    }
  }

  return {
    entry,
    type: entry.type,
    categoryId: resolvedCategoryId,
    amount: entry.amountPaisa === null ? "" : Number.isSafeInteger(entry.amountPaisa) ? minorUnitsToDecimal(entry.amountPaisa) : "",
    businessDate: entry.businessDate,
    note: entry.note || "",
    adjustmentDir: "",
    accountId: defaultAccount?.id || "",
    selectedOption: null,
  };
}

export function toParseResult(
  draft: EntryDraft,
  categories: SeedCategory[],
): ParseResult | null {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(draft.amount.trim())) {
    return null;
  }
  const parsedAmount = parseInputToPaisa(draft.amount);
  const amountPaisa = parsedAmount.paisa;
  if (!parsedAmount.isValid || !Number.isSafeInteger(amountPaisa)) {
    return null;
  }
  if (
    (draft.type === "income" || draft.type === "expense") &&
    !categories.some(category => category.id === draft.categoryId && category.kind === draft.type)
  ) {
    return null;
  }
  if (draft.type === "adjustment" && (!draft.adjustmentDir || !draft.note.trim())) {
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.businessDate)) return null;
  const date = new Date(`${draft.businessDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== draft.businessDate) {
    return null;
  }
  if (draft.businessDate > getKarachiBusinessDate()) return null;

  const category = categories.find((item) => item.id === draft.categoryId);
  return {
    ...draft.entry,
    type: draft.type,
    categoryId: draft.categoryId || null,
    categoryName: category?.name || draft.type.replace("_", " "),
    amountPaisa,
    businessDate: draft.businessDate,
    note: draft.note.trim() || null,
    adjustmentDir: draft.adjustmentDir || null,
    canAutoSave: false,
    options: draft.entry.options,
  };
}

export function updateDraft(
  draft: EntryDraft,
  field: Partial<EntryDraft>,
): EntryDraft {
  return { ...draft, ...field };
}

