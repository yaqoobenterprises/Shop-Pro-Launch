import { useRef, useState } from "react";
import { useBook, useWorkspace } from "../../data/hooks";
import type { Person } from "../../engine/types";
import { EngineError } from "../../engine/types";
import { accountBalances } from "../../engine/reports";
import { formatMoney, parseAmount } from "../../lib/money";
import { Dialog } from "../../ui/Dialog";
import { Button } from "../../ui/Button";
import { AmountInput } from "../../ui/AmountInput";
import { Field } from "../../ui/Field";
import { toast } from "../../ui/Toast";
import { PersonAvatar } from "../PersonAvatar";
import { entryError } from "../daily/EntryDrawer";
import { useSaveChecks } from "../daily/SaveChecks";
import { paymentDue } from "../../engine/daily-reports";

/** Receive from a customer or pay a supplier, straight from the Overview. It posts the same
 *  Payment in / Payment out entry as Quick entry: cash and the person's balance move, profit never does. */
export function SettleDialog({
  kind,
  person,
  onClose,
  onSettled,
}: {
  kind: "receive" | "pay";
  person: Person;
  onClose: () => void;
  onSettled: (full: boolean) => void;
}) {
  const book = useBook(b => b)!,
    { book: writes } = useWorkspace();
  // The balance on the day this posts, not the one the report period ended with.
  const owed = paymentDue(book, kind, person.id, book.today),
    checks = useSaveChecks();
  const money = accountBalances(book, book.today).filter(r => r.role === "cash" || r.role === "bank");
  const [account, setAccount] = useState(
    () =>
      (kind === "pay" ? money.find(r => r.role === "bank") : undefined)?.account_id ??
      book.roleAccount("cash").id,
  );
  const [text, setText] = useState(owed ? formatMoney(owed) : ""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    guard = useRef(false),
    id = useRef(crypto.randomUUID());
  const parsed = parseAmount(text),
    paisa = parsed.ok ? parsed.paisa : 0,
    chosen = money.find(r => r.account_id === account);
  const after = (chosen?.balance ?? 0) + (kind === "receive" ? paisa : -paisa),
    first = person.name.split(" ")[0];
  async function save() {
    if (guard.current || !writes) return;
    guard.current = true;
    setError("");
    try {
      if (!parsed.ok || paisa <= 0) throw new EngineError("amount", "Enter an amount above zero");
      const now = writes.getSnapshot()!,
        draft = {
          id: id.current,
          kind,
          date: now.today,
          memo: "",
          input: { money_account_id: account, person_id: person.id, amount: paisa },
        };
      if (!(await checks.check(now, draft))) return;
      setBusy(true);
      await writes.post(draft);
      toast(
        kind === "receive"
          ? `Received ${formatMoney(paisa, { rs: true })} from ${person.name}`
          : `Paid ${formatMoney(paisa, { rs: true })} to ${person.name}`,
        {
          label: "Undo",
          onClick: () => {
            void writes
              .remove(id.current)
              .then(() => toast("Undone"))
              .catch(e => toast(e.message));
          },
        },
      );
      onSettled(paisa >= owed);
      onClose();
    } catch (e) {
      setError(Object.values(entryError(e))[0] ?? "Could not save. Try again.");
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      title={kind === "receive" ? "Receive payment" : "Record payment"}
      onOpenChange={v => {
        if (!v && !busy) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            {kind === "receive" ? "Receive payment" : "Record payment"}
          </Button>
        </>
      }
    >
      <form
        className="settle"
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="who">
          <PersonAvatar person={person} size={40} />
          <div>
            <strong>{person.name}</strong>
            <span className="number">
              {kind === "receive" ? "Owes you" : "You owe"} {formatMoney(owed, { rs: true })}
            </span>
          </div>
        </div>
        <Field label="Amount" error={error || undefined}>
          <AmountInput
            autoFocus
            textValue={text}
            onTextChange={t => {
              setText(t);
              setError("");
            }}
            onValueChange={() => {}}
          />
        </Field>
        <div className="opt-row">
          {owed > 0 && (
            <button type="button" className="opt" onClick={() => setText(formatMoney(owed))}>
              Full {formatMoney(owed, { rs: true })}
            </button>
          )}
          {owed >= 20000 && (
            <button type="button" className="opt" onClick={() => setText(formatMoney(Math.round(owed / 2)))}>
              Half
            </button>
          )}
        </div>
        <div className="field">
          <span className="field-label">{kind === "receive" ? "Into" : "From"}</span>
          <div className="opt-row" role="group" aria-label={kind === "receive" ? "Into" : "From"}>
            {money.map(r => (
              <button
                key={r.account_id}
                type="button"
                className="opt"
                aria-pressed={r.account_id === account}
                onClick={() => setAccount(r.account_id)}
              >
                {r.name}
                <span className="bal number">{formatMoney(r.balance, { rs: true })}</span>
              </button>
            ))}
          </div>
        </div>
        <p className="preview">
          {chosen?.name} goes to <b className="number">{formatMoney(after, { rs: true })}</b>.{" "}
          {paisa > owed ? (
            <>
              <b className="number">{formatMoney(paisa - owed, { rs: true })}</b> is kept as an advance.
            </>
          ) : paisa === owed ? (
            `${first}'s balance is cleared.`
          ) : (
            <>
              <b className="number">{formatMoney(Math.max(0, owed - paisa), { rs: true })}</b> stays open.
            </>
          )}
        </p>
        <button type="submit" hidden aria-hidden="true" />
      </form>
      {checks.dialog}
    </Dialog>
  );
}
