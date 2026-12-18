import { useState, type FormEvent } from "react";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
import { parseInputToPaisa } from "../../lib/money";
import { CustomerCreditError } from "../../services/customerCreditService";
import { manageSupplier, type SupplierAction, type SupplierBalance, type SupplierOpening } from "../../services/partyBalanceService";
import { Modal } from "../common/Modal";
import { Button } from "../common/Button";
import { Input } from "../common/Input";
import { Select } from "../common/Select";

type Attempt = { operation: string; action?: SupplierAction; input: Record<string, string | number> };
export function SupplierOpeningForm({ storageKey, onClose, onPosted, supplier, action = "CREATE" }: {
  storageKey: string; onClose: () => void; onPosted: (supplier: SupplierBalance) => void;
  supplier?: SupplierBalance; action?: SupplierAction;
}) {
  const today = useBusinessDate();
  const [name, setName] = useState(supplier?.name || "");
  const [phone, setPhone] = useState(supplier?.phone || "");
  const [notes, setNotes] = useState(supplier?.notes || "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [direction, setDirection] = useState<SupplierOpening["openingDirection"]>("DUE");
  const [pending, setPending] = useState<Attempt | null>(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey) || "null") as Attempt | null; }
    catch { return null; }
  });
  const [error, setError] = useState("");
  const { busy, run } = useSubmissionGuard();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      setError("");
      const parsed = parseInputToPaisa(amount || "0", { allowZero: true });
      if (!pending && ((action === "CREATE" && (!name.trim() || !parsed.isValid || parsed.paisa < 0 || parsed.paisa > 99_999_999_999_999 || !date || date > today)) || (action === "EDIT" && !name.trim()) || (action !== "CREATE" && !supplier))) {
        setError("Enter an account name, valid opening balance and date."); return;
      }
      const input: Record<string, string | number> = action === "CREATE" ? { name: name.trim(), phone: phone.trim(), notes,
        openingMinor: String(parsed.paisa), openingDirection: direction, date } : {
        partyId: supplier!.id, version: supplier!.version, ...(action === "EDIT" ? { name: name.trim(), phone: phone.trim(), notes } : {}),
      };
      const attempt = pending ?? { operation: crypto.randomUUID(), action, input };
      try { sessionStorage.setItem(storageKey, JSON.stringify(attempt)); }
      catch { setError("Allow session storage to recover this posting safely."); return; }
      setPending(attempt);
      try {
        const supplier = await manageSupplier(attempt.operation, attempt.action ?? "CREATE", attempt.input);
        try { sessionStorage.removeItem(storageKey); } catch { /* Replaying the operation is idempotent. */ }
        setPending(null); onPosted(supplier);
      } catch (failure) {
        if (!pending && failure instanceof CustomerCreditError && !failure.uncertain) {
          try { sessionStorage.removeItem(storageKey); } catch { /* Retain the original reference if blocked. */ }
          setPending(null);
        }
        setError(failure instanceof Error ? failure.message : "Creation could not be confirmed.");
      }
    });
  };
  const title = { CREATE: "Add payable account", EDIT: "Edit payable account", ARCHIVE: "Remove payable account", RESTORE: "Restore payable account" }[action];
  return <Modal isOpen isBusy={busy} title={title} description={supplier?.name || "Manage a payable account."} onClose={onClose}>
    <form className="credit-form" onSubmit={submit}>
      {pending ? <p role="status">An earlier account change needs confirmation. Check the same operation before continuing.</p> :
      <fieldset disabled={busy}>
        {action === "ARCHIVE" || action === "RESTORE" ? <p>{action === "ARCHIVE" ? "Remove this settled account from the active list? Its transaction history will remain available." : "Restore this account to the active list?"}</p> : <>
        <Input label="Account name" required maxLength={100} value={name} onChange={e => setName(e.target.value)} />
        <Input label="Phone (optional)" maxLength={40} value={phone} onChange={e => setPhone(e.target.value)} />
        <Input label="Notes (optional)" maxLength={500} value={notes} onChange={e => setNotes(e.target.value)} />
        {action === "CREATE" && <><label className="credit-field">Opening amount type<Select aria-label="Opening amount type" value={direction} onChange={e => setDirection(e.target.value as SupplierOpening["openingDirection"])}>
          <option value="DUE">We owe this person</option><option value="ADVANCE">Advance already paid</option>
        </Select></label>
        <Input label="Opening amount (optional)" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
        <Input label="Opening date" required type="date" max={today} value={date} onChange={e => setDate(e.target.value)} />
        <p className="credit-help">Opening balances do not change Cash/Bank or profit. Use only for balances brought forward.</p></>}
        </>}
      </fieldset>}
      {error && <p className="credit-error" role="alert">{error}</p>}
      <div className="credit-form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Close</Button>
      <Button type="submit" isLoading={busy}>{pending ? "Check change" : action === "ARCHIVE" ? "Remove account" : action === "RESTORE" ? "Restore account" : "Save account"}</Button></div>
    </form>
  </Modal>;
}
