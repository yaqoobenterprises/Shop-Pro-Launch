import { useState, type FormEvent } from "react";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
import { parseInputToPaisa } from "../../lib/money";
import { CustomerCreditError } from "../../services/customerCreditService";
import { createSupplier, type SupplierBalance, type SupplierOpening } from "../../services/partyBalanceService";
import { Modal } from "../common/Modal";
import { Button } from "../common/Button";
import { Input } from "../common/Input";
import { Select } from "../common/Select";

type Attempt = { operation: string; input: SupplierOpening };
export function SupplierOpeningForm({ storageKey, onClose, onPosted }: {
  storageKey: string; onClose: () => void; onPosted: (supplier: SupplierBalance) => void;
}) {
  const today = useBusinessDate();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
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
      if (!pending && (!name.trim() || !parsed.isValid || parsed.paisa < 0 || parsed.paisa > 99_999_999_999_999 || !date || date > today)) {
        setError("Enter a supplier name, valid opening balance and date."); return;
      }
      const attempt = pending ?? { operation: crypto.randomUUID(), input: { name: name.trim(), phone: phone.trim(), notes,
        openingMinor: String(parsed.paisa), openingDirection: direction, date } };
      try { sessionStorage.setItem(storageKey, JSON.stringify(attempt)); }
      catch { setError("Allow session storage to recover this posting safely."); return; }
      setPending(attempt);
      try {
        const supplier = await createSupplier(attempt.operation, attempt.input);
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
  return <Modal isOpen isBusy={busy} title="Add supplier" description="Create a payable account with an optional opening balance." onClose={onClose}>
    <form className="credit-form" onSubmit={submit}>
      {pending ? <p role="status">An earlier supplier creation needs confirmation. Check the same operation before creating another account.</p> :
      <fieldset disabled={busy}>
        <Input label="Supplier name" required maxLength={100} value={name} onChange={e => setName(e.target.value)} />
        <Input label="Phone (optional)" maxLength={40} value={phone} onChange={e => setPhone(e.target.value)} />
        <Input label="Notes (optional)" maxLength={500} value={notes} onChange={e => setNotes(e.target.value)} />
        <label className="credit-field">Opening amount type<Select aria-label="Opening amount type" value={direction} onChange={e => setDirection(e.target.value as SupplierOpening["openingDirection"])}>
          <option value="DUE">We owe supplier</option><option value="ADVANCE">Advance paid to supplier</option>
        </Select></label>
        <Input label="Opening amount (optional)" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
        <Input label="Opening date" required type="date" max={today} value={date} onChange={e => setDate(e.target.value)} />
        <p className="credit-help">Opening balances do not change Cash/Bank or profit. Use only for balances brought forward.</p>
      </fieldset>}
      {error && <p className="credit-error" role="alert">{error}</p>}
      <div className="credit-form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Close</Button>
      <Button type="submit" isLoading={busy}>{pending ? "Check creation" : "Save supplier"}</Button></div>
    </form>
  </Modal>;
}
