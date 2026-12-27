import { useCallback, useState } from "react";
import type { Book } from "../../engine/book";
import type { Draft } from "../../engine/types";
import { paymentDue } from "../../engine/daily-reports";
import { object } from "../../engine/validation";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { dateLabel, money } from "./shared";

/** How a payment splits: what it clears, and what is left over. Null when it is not a payment to or from a person. */
export function paymentSplit(book: Book, draft: Pick<Draft, "id" | "kind" | "date" | "input">, editing = false) {
  const i = object(draft.input), person = book.people.get(String(i.person_id ?? "")), amount = Number(i.amount);
  if (!["receive", "pay", "loan_out"].includes(draft.kind) || !person || !Number.isSafeInteger(amount)) return null;
  const due = paymentDue(book, draft.kind, person.id, draft.date, editing ? draft.id : undefined);
  return { kind: draft.kind, person, date: draft.date, amount, due, extra: Math.max(0, amount - due) };
}
type Split = NonNullable<ReturnType<typeof paymentSplit>>;
const extraOf = (split: Split | null) => split?.extra ?? 0;
/** Money above what is due is never kept as an advance by surprise: the split shows and the person decides.
 *  An edit asks only when it makes the extra part bigger. Focus starts on closing, so a second Enter never agrees. */
export function useAdvanceCheck() {
  const [ask, setAsk] = useState<(Split & { answer: (ok: boolean) => void }) | null>(null);
  const check = useCallback((book: Book, draft: Pick<Draft, "id" | "kind" | "date" | "input">, editing = false): Promise<boolean> => {
    const split = paymentSplit(book, draft, editing), saved = editing ? book.entries.get(draft.id) : undefined;
    if (!split || split.extra <= (saved ? extraOf(paymentSplit(book, saved, true)) : 0)) return Promise.resolve(true);
    return new Promise(resolve => setAsk({ ...split, answer: ok => { setAsk(null); resolve(ok); } }));
  }, []);
  const name = ask?.person.name ?? "", loan = ask?.kind === "loan_out";
  const dialog = ask && <Dialog open title={loan ? `Pay ${money(ask.extra)} more than the loan?` : `Keep ${money(ask.extra)} as an advance?`} onOpenChange={open => { if (!open) ask.answer(false); }} footer={<>
    <Button onClick={() => ask.answer(false)}>Change amount</Button>
    <Button variant="primary" onClick={() => ask.answer(true)}>{loan ? "Pay anyway" : "Keep as advance"}</Button>
  </>}>
    <dl className="split">
      <div><dt>{ask.kind === "receive" ? `${name} owes` : `You owe ${name}`}{` on ${dateLabel(ask.date)}`}</dt><dd className="number">{money(ask.due)}</dd></div>
      <div><dt>{ask.kind === "receive" ? "You receive" : "You pay"}</dt><dd className="number">{money(ask.amount)}</dd></div>
      <div className="total"><dt>{loan ? "Extra" : "Advance"}</dt><dd className="number">{money(ask.extra)}</dd></div>
    </dl>
  </Dialog>;
  return { check, dialog };
}
