import { useCallback, useState, type ReactNode } from "react";
import type { Book } from "../../engine/book";
import type { Draft } from "../../engine/types";
import { cashShort, paymentDue, returnEstimate } from "../../engine/daily-reports";
import { object } from "../../engine/validation";
import { formatQty } from "../../lib/qty";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { dateLabel, money } from "./shared";

/** How a payment splits: what it clears, and what is left over. Null when it is not a payment to or from a person. */
export function paymentSplit(
  book: Book,
  draft: Pick<Draft, "id" | "kind" | "date" | "input">,
  editing = false,
) {
  const i = object(draft.input),
    person = book.people.get(String(i.person_id ?? "")),
    amount = Number(i.amount);
  if (!["receive", "pay", "loan_out"].includes(draft.kind) || !person || !Number.isSafeInteger(amount))
    return null;
  const due = paymentDue(book, draft.kind, person.id, draft.date, editing ? draft.id : undefined);
  return { kind: draft.kind, person, date: draft.date, amount, due, extra: Math.max(0, amount - due) };
}
type Sent = Pick<Draft, "id" | "kind" | "date" | "input">;
type Question = { title: string; no: string; yes: string; body: ReactNode };
const Row = ({ label, value, total }: { label: string; value: number; total?: boolean }) => (
  <div className={total ? "total" : undefined}>
    <dt>{label}</dt>
    <dd className="number">{money(value)}</dd>
  </div>
);

/** Money above what is due is never kept as an advance by surprise. An edit asks only when it makes the extra part bigger. */
function advanceQuestion(book: Book, draft: Sent, editing: boolean): Question | null {
  const split = paymentSplit(book, draft, editing),
    saved = editing ? book.entries.get(draft.id) : undefined;
  if (!split || split.extra <= ((saved && paymentSplit(book, saved, true)?.extra) ?? 0)) return null;
  const name = split.person.name,
    loan = split.kind === "loan_out";
  return {
    title: loan
      ? `Pay ${money(split.extra)} more than the loan?`
      : `Keep ${money(split.extra)} as an advance?`,
    no: "Change amount",
    yes: loan ? "Pay anyway" : "Keep as advance",
    body: (
      <dl className="split">
        <Row
          label={`${split.kind === "receive" ? `${name} owes` : `You owe ${name}`} on ${dateLabel(split.date)}`}
          value={split.due}
        />
        <Row label={split.kind === "receive" ? "You receive" : "You pay"} value={split.amount} />
        <Row total label={loan ? "Extra" : "Advance"} value={split.extra} />
      </dl>
    ),
  };
}
/** Goods that come back without their sale go into stock at an estimated cost, so the estimate shows first. */
function returnQuestion(book: Book, draft: Sent, editing: boolean): Question | null {
  const estimate = returnEstimate(book, draft, editing);
  if (!estimate) return null;
  const name = (id: string, qty: number) => {
      const it = book.items.get(id);
      return `${formatQty(qty)} ${it?.unit ?? ""} ${it?.name ?? "item"}`.replace(/ {2,}/g, " ");
    },
    less = estimate.refund - estimate.cost;
  return {
    title: "Take it back without the sale?",
    no: "Go back",
    yes: "Take it back",
    body: (
      <>
        <dl className="split">
          <Row label="You refund" value={estimate.refund} />
          {estimate.rows.map((r, i) => (
            <Row key={i} label={`${name(r.item, r.qtyMilli)} back in stock, estimated cost`} value={r.cost} />
          ))}
          <Row total label={less < 0 ? "Profit goes up by" : "Profit goes down by"} value={Math.abs(less)} />
        </dl>
        <p className="meta">
          The cost is the average of the units sold and not yet returned. For the exact cost, open the sale
          and choose Return.
        </p>
      </>
    ),
  };
}
/** Cash in hand cannot really be below zero, so something is missing or mistyped. A warning, never a block. */
function cashQuestion(book: Book, draft: Sent, editing: boolean): Question | null {
  const short = cashShort(book, draft, editing);
  if (!short) return null;
  return {
    title: "Cash would go below zero",
    no: "Go back",
    yes: "Save anyway",
    body: (
      <>
        <dl className="split">
          <Row label={`Cash in hand on ${dateLabel(short.on)}`} value={short.before} />
          <Row label="This entry takes" value={short.out} />
          <Row total label="Cash left" value={short.after} />
        </dl>
        <p className="meta">
          Check the amount and what it was paid from. A sale, a payment or the opening cash may not be entered
          yet.
        </p>
      </>
    ),
  };
}
/** What the person should see before an entry is saved, one question at a time. Focus starts on closing, so a
 *  second Enter never agrees. An entry that is not complete asks nothing here: saving it says what is missing. */
export function useSaveChecks() {
  const [ask, setAsk] = useState<(Question & { answer: (ok: boolean) => void }) | null>(null);
  const check = useCallback(async (book: Book, draft: Sent, editing = false): Promise<boolean> => {
    for (const question of [advanceQuestion, returnQuestion, cashQuestion]) {
      let next: Question | null = null;
      try {
        next = question(book, draft, editing);
      } catch {
        return true;
      }
      if (
        next &&
        !(await new Promise<boolean>(resolve =>
          setAsk({
            ...next,
            answer: ok => {
              setAsk(null);
              resolve(ok);
            },
          }),
        ))
      )
        return false;
    }
    return true;
  }, []);
  const dialog = ask && (
    <Dialog
      key={ask.title}
      open
      title={ask.title}
      onOpenChange={open => {
        if (!open) ask.answer(false);
      }}
      footer={
        <>
          <Button onClick={() => ask.answer(false)}>{ask.no}</Button>
          <Button variant="primary" onClick={() => ask.answer(true)}>
            {ask.yes}
          </Button>
        </>
      }
    >
      {ask.body}
    </Dialog>
  );
  return { check, dialog };
}
