import { useState } from "react";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
import { CustomerCreditError } from "../../services/customerCreditService";
import { postSupplierCredit, type SupplierPostingAction } from "../../services/partyBalanceService";

type Attempt = { operation: string; action: SupplierPostingAction; input: Record<string, string> };
export function useSupplierPosting(storageKey: string, onPosted: () => void) {
  const [pending, setPending] = useState<Attempt | null>(() => {
    try {
      const saved = storageKey ? JSON.parse(sessionStorage.getItem(storageKey) || "null") as Attempt | null : null;
      return saved?.operation && saved.action && saved.input?.supplierId ? saved : null;
    } catch { return null; }
  });
  const [error, setError] = useState("");
  const { busy, run } = useSubmissionGuard();
  const submit = (action?: SupplierPostingAction, input?: Record<string, string>) => run(async () => {
    if (!storageKey || (!pending && (!action || !input))) return;
    const attempt = pending ?? { operation: crypto.randomUUID(), action: action!, input: input! };
    setError("");
    try { sessionStorage.setItem(storageKey, JSON.stringify(attempt)); }
    catch { setError("Allow session storage to safely recover this posting."); return; }
    setPending(attempt);
    try { await postSupplierCredit(attempt.operation, attempt.action, attempt.input); }
    catch (failure) {
      if (!pending && failure instanceof CustomerCreditError && !failure.uncertain) {
        try { sessionStorage.removeItem(storageKey); } catch { /* Replaying the same operation is safe. */ }
        setPending(null);
      }
      setError(failure instanceof Error ? failure.message : "Posting could not be confirmed.");
      return;
    }
    try { sessionStorage.removeItem(storageKey); } catch { /* Replaying the same operation is safe. */ }
    setPending(null); onPosted();
  });
  return { pending, error, busy, submit, clearError: () => setError("") };
}
