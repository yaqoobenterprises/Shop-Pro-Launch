import { useMemo } from "react";
import type { Book } from "../../engine/book";
import { lowestCash, type itemRowTotals } from "../../engine/daily-reports";
import { accountBalances } from "../../engine/reports";
import type { Entry } from "../../engine/types";
import { parseAmount } from "../../lib/money";
import { Picker } from "../../ui/Picker";
import { Choice, type ChoiceOption } from "./Choice";
import { canCredit, itemsMode, type FormDraft } from "./draft";
import { FormField } from "./FormField";
import { money } from "./shared";

const outKinds = ["expense", "purchase", "pay", "owner_out", "loan_out"];

/** Cash and the banks a person can choose from, and what each holds on the entry's date. */
function useMoneyAccounts(book: Book, q: FormDraft) {
  const balances = useMemo(
    () => new Map(accountBalances(book, q.date).map(a => [a.account_id, a.balance])),
    [book, q.date],
  );
  const cash = book.roleAccount("cash");
  const banks = [...book.accounts.values()]
    .filter(a => a.role === "bank" && (!a.archived_at || a.id === q.account || a.id === q.to))
    .sort((a, b) => a.code - b.code);
  const bal = (id: string) => money(balances.get(id) ?? 0);
  return { cash, banks, bal };
}

/** Where the money came in, was paid from, or "Credit". */
export function MethodField({
  q,
  book,
  sale,
  soldTo,
  totals,
  editing,
  error,
  patch,
}: {
  q: FormDraft;
  book: Book;
  /** The sale being returned, when it is known, and the customer it was sold to. */
  sale?: Entry;
  soldTo: unknown;
  totals: ReturnType<typeof itemRowTotals> | null;
  editing: boolean;
  error?: string;
  patch: (values: Partial<FormDraft>) => void;
}) {
  const { cash, banks, bal } = useMoneyAccounts(book, q);
  const itemMode = itemsMode(q);
  const returning = q.kind === "sale_return" || q.kind === "purchase_return";
  // Cash paid out that is not there shows while typing; saving asks once more.
  const cashOut = q.method === "cash" && (outKinds.includes(q.kind) || q.kind === "sale_return"),
    low = useMemo(
      () => (cashOut ? lowestCash(book, q.date, editing ? q.id : undefined).low : 0),
      [book, cashOut, q.date, q.id, editing],
    );
  const paidOut = itemMode
      ? (totals?.total ?? 0)
      : cashOut
        ? (p => (p.ok ? p.paisa : 0))(parseAmount(q.amount))
        : 0,
    cashLeft = cashOut && paidOut > 0 ? low - paidOut : 0;
  /* Cash, then up to two banks as their own buttons; a third bank or more sits behind "Other bank". */
  const shownBank = banks.find(b => q.method === "bank" && b.id === q.account) ?? banks[0];
  const bankSlots = banks.length <= 2 ? banks : [shownBank!];
  const method: ChoiceOption[] = [
    {
      key: "cash",
      label: "Cash",
      sub: bal(cash.id),
      pressed: q.method === "cash",
      onPick: () => patch({ method: "cash", account: cash.id }),
    },
    ...bankSlots.map(b => ({
      key: b.id,
      label: b.name,
      sub: bal(b.id),
      pressed: q.method === "bank" && q.account === b.id,
      onPick: () => patch({ method: "bank" as const, account: b.id }),
    })),
    ...(banks.length > 2
      ? [
          {
            key: "other",
            label: "Other bank",
            pressed: false,
            menu: banks
              .filter(b => b.id !== shownBank!.id && !b.archived_at)
              .map(b => ({
                label: `${b.name} · ${bal(b.id)}`,
                onSelect: () => patch({ method: "bank" as const, account: b.id }),
              })),
          },
        ]
      : []),
    ...(canCredit(q.kind) && (!sale || soldTo)
      ? [
          {
            key: "credit",
            label: returning ? "Their account" : "Credit",
            sub: returning ? "Their balance" : "Pay later",
            pressed: q.method === "credit",
            onPick: () => patch({ method: "credit" as const, account: "" }),
          },
        ]
      : []),
  ];
  const methodLabel = returning
    ? q.kind === "sale_return"
      ? "Refund from"
      : "Refund into"
    : outKinds.includes(q.kind)
      ? "Paid from"
      : "Received in";
  return (
    <FormField
      label={methodLabel}
      error={error}
      group
      side={
        cashLeft < 0 ? (
          <span className="tone-warn" role="status">
            Cash would be {money(cashLeft)}
          </span>
        ) : undefined
      }
    >
      <Choice large={!itemMode} options={method} />
    </FormField>
  );
}

/** The two sides of a transfer. Choosing the same account on both sides moves the other side. */
export function TransferFields({
  q,
  book,
  errors,
  patch,
}: {
  q: FormDraft;
  book: Book;
  errors: Record<string, string>;
  patch: (values: Partial<FormDraft>) => void;
}) {
  const { cash, banks, bal } = useMoneyAccounts(book, q);
  const moneyAccounts = [cash, ...banks.filter(b => !b.archived_at || b.id === q.account || b.id === q.to)];
  const other = (id: string) => moneyAccounts.find(a => a.id !== id)?.id ?? "";
  const moneyChoice = (side: "account" | "to"): ChoiceOption[] =>
    moneyAccounts.map(a => ({
      key: a.id,
      label: a.role === "cash" ? "Cash" : a.name,
      sub: bal(a.id),
      pressed: q[side] === a.id,
      onPick: () =>
        patch(
          side === "account"
            ? { account: a.id, to: q.to === a.id ? other(a.id) : q.to }
            : { to: a.id, account: q.account === a.id ? other(a.id) : q.account },
        ),
    }));
  const moneyField = (side: "account" | "to") =>
    moneyAccounts.length <= 3 ? (
      <Choice options={moneyChoice(side)} />
    ) : (
      <Picker
        label={side === "account" ? "Choose from account" : "Choose to account"}
        value={q[side]}
        onValueChange={v => patch({ [side]: v })}
        options={moneyAccounts.map(a => ({ value: a.id, label: a.name, meta: bal(a.id) }))}
        showMeta
      />
    );

  return (
    <>
      <FormField label="From" group error={errors.account ?? errors.category}>
        {moneyField("account")}
      </FormField>
      <FormField label="To" group error={errors.to}>
        {moneyField("to")}
      </FormField>
    </>
  );
}
