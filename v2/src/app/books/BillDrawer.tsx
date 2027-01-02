import { useMemo, useRef, useState } from "react";
import { useBook, useSaveBill } from "../../data/hooks";
import type { Bill } from "../../engine/types";
import { popularAccounts } from "../../engine/daily-reports";
import { monthName, monthOf } from "../../engine/bills";
import { parseAmount, formatMoney } from "../../lib/money";
import { Drawer } from "../../ui/Drawer";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { AmountInput } from "../../ui/AmountInput";
import { Button } from "../../ui/Button";
import { Picker } from "../../ui/Picker";
import { Segmented } from "../../ui/Segmented";
import { toast } from "../../ui/Toast";
import { PersonDrawer } from "../daily/PersonDrawer";
import { PersonAvatar } from "../PersonAvatar";

const NOW = "now";
const shift = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number) as [number, number],
    t = y * 12 + m - 1 + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};
function months(from: string, count: number) {
  const [y, m] = from.split("-").map(Number) as [number, number];
  return Array.from({ length: count }, (_, n) => {
    const t = y * 12 + m - 1 + n;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
  });
}

/** Add or change a monthly bill: what it is, who it is owed to, the amount (or that it changes), the day it is due,
 *  and a known change, like rent going up from January. A bill is a reminder: it never posts by itself. */
export function BillDrawer({ bill, onClose }: { bill?: Bill; onClose: () => void }) {
  const book = useBook(b => b)!,
    save = useSaveBill(),
    id = useRef(bill?.id ?? crypto.randomUUID()),
    guard = useRef(false);
  const accounts = popularAccounts(book, "expense"),
    thisMonth = monthOf(book.today);
  const [name, setName] = useState(bill?.name ?? ""),
    [account, setAccount] = useState(
      bill?.expense_account_id ?? accounts.find(a => a.code === 5020)?.id ?? accounts[0]?.id ?? "",
    );
  const [person, setPerson] = useState(bill?.person_id ?? NOW),
    [fixed, setFixed] = useState(bill ? bill.amount !== null : true);
  const [amount, setAmount] = useState(bill?.amount ? formatMoney(bill.amount) : ""),
    [day, setDay] = useState(String(bill?.due_day ?? 1));
  const [starts, setStarts] = useState(bill ? monthOf(bill.starts_on) : thisMonth),
    [changes, setChanges] = useState(!!bill?.next_from);
  const [nextFrom, setNextFrom] = useState(
      bill?.next_from ? monthOf(bill.next_from) : months(thisMonth, 2)[1]!,
    ),
    [nextAmount, setNextAmount] = useState(bill?.next_amount ? formatMoney(bill.next_amount) : "");
  const [errors, setErrors] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false),
    [newPerson, setNewPerson] = useState(false);
  const suppliers = [...book.people.values()].filter(
    p => p.kind === "supplier" && (!p.archived_at || p.id === person),
  );
  // From two months back (or the bill's own first month) to a year ahead.
  const startOptions = useMemo(() => {
    const from =
      bill && monthOf(bill.starts_on) < shift(thisMonth, -2) ? monthOf(bill.starts_on) : shift(thisMonth, -2);
    return months(from, 15);
  }, [bill, thisMonth]);
  const changeOptions = months(starts, 25).slice(1);
  async function submit(archive?: boolean) {
    if (guard.current) return;
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Enter a name for the bill";
    if (!account) next.account = "Choose an expense account";
    const paisa = fixed ? parseAmount(amount) : null;
    if (fixed && !paisa?.ok) next.amount = "Enter the amount";
    const later = fixed && changes ? parseAmount(nextAmount) : null;
    if (fixed && changes && !later?.ok) next.next_amount = "Enter the new amount";
    if (fixed && changes && nextFrom <= starts) next.next_from = "Choose a month after the first one";
    setErrors(next);
    if (Object.keys(next).length && archive === undefined) return;
    guard.current = true;
    setBusy(true);
    try {
      await save({
        id: id.current,
        name: name.trim(),
        expense_account_id: account,
        person_id: person === NOW ? null : person,
        amount: paisa?.ok ? paisa.paisa : null,
        due_day: Number(day),
        starts_on: `${starts}-01`,
        next_amount: later?.ok ? later.paisa : null,
        next_from: fixed && changes ? `${nextFrom}-01` : null,
        ...(archive === undefined ? {} : { archived: archive }),
      });
      toast(
        archive ? `${name.trim()} stopped` : bill ? "Bill saved" : `${name.trim()} added to monthly bills`,
      );
      onClose();
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : "Could not save. Try again." });
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  return (
    <Drawer
      title={bill ? "Edit monthly bill" : "New monthly bill"}
      open
      onOpenChange={v => {
        if (!v && !busy) onClose();
      }}
      footer={
        <>
          {bill && (
            <Button variant="ghost" disabled={busy} onClick={() => void submit(!bill.archived_at)}>
              {bill.archived_at ? "Start again" : "Stop this bill"}
            </Button>
          )}
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            Save bill
          </Button>
        </>
      }
    >
      <form
        className="stack"
        aria-label="Monthly bill"
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}
      >
        {errors.form && (
          <p role="alert" className="error">
            {errors.form}
          </p>
        )}
        <p className="meta">Shop Pro reminds you each month. Nothing is posted until you record it.</p>
        <Field label="Name" error={errors.name}>
          <Input
            autoFocus
            value={name}
            maxLength={60}
            placeholder="Like Shop rent or Electricity"
            onChange={e => setName(e.target.value)}
          />
        </Field>
        <Field label="Expense account" error={errors.account}>
          <Picker
            label="Choose expense account"
            value={account}
            onValueChange={setAccount}
            options={accounts.map(a => ({ value: a.id, label: a.name, meta: String(a.code) }))}
          />
        </Field>
        <Field label="Paid to" hint="Choosing someone keeps it as owed to them until you pay">
          <Picker
            label="Choose who it is paid to"
            value={person}
            onValueChange={setPerson}
            addLabel="New supplier"
            onAdd={() => setNewPerson(true)}
            options={[
              { value: NOW, label: "Nobody, I pay it at once" },
              ...suppliers.map(p => ({
                value: p.id,
                label: p.name,
                icon: <PersonAvatar person={p} size={24} />,
              })),
            ]}
          />
        </Field>
        <div className="field">
          <span className="field-label">Amount</span>
          <Segmented
            label="Amount"
            value={fixed ? "fixed" : "varies"}
            onValueChange={v => setFixed(v === "fixed")}
            options={[
              { value: "fixed", label: "Same every month" },
              { value: "varies", label: "Changes every month" },
            ]}
          />
        </div>
        {fixed ? (
          <Field label="Amount every month" error={errors.amount}>
            <AmountInput textValue={amount} onTextChange={setAmount} onValueChange={() => {}} />
          </Field>
        ) : (
          <p className="meta">
            You type the amount when the bill comes. Last month's amount is shown to help.
          </p>
        )}
        <div className="opening-fields">
          <Field label="Due on day">
            <Picker
              label="Choose the day"
              value={day}
              onValueChange={setDay}
              options={Array.from({ length: 28 }, (_, n) => ({ value: String(n + 1), label: String(n + 1) }))}
            />
          </Field>
          <Field label="First month">
            <Picker
              label="Choose the first month"
              value={starts}
              onValueChange={setStarts}
              options={startOptions.map(m => ({ value: m, label: monthName(m) }))}
            />
          </Field>
        </div>
        {fixed && (
          <label className="checkbox-label">
            <input type="checkbox" checked={changes} onChange={e => setChanges(e.target.checked)} />
            The amount changes from a month I know
          </label>
        )}
        {fixed && changes && (
          <div className="opening-fields">
            <Field label="From" error={errors.next_from}>
              <Picker
                label="Choose the month it changes"
                value={nextFrom}
                onValueChange={setNextFrom}
                options={changeOptions.map(m => ({ value: m, label: monthName(m) }))}
              />
            </Field>
            <Field label="New amount" error={errors.next_amount}>
              <AmountInput textValue={nextAmount} onTextChange={setNextAmount} onValueChange={() => {}} />
            </Field>
          </div>
        )}
        <button type="submit" hidden />
      </form>
      {newPerson && <PersonDrawer kind="supplier" onClose={() => setNewPerson(false)} onSaved={setPerson} />}
    </Drawer>
  );
}
