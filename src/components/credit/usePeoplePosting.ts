import { useState } from "react";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
import { CustomerCreditError } from "../../services/customerCreditService";
import { postPerson, type PersonReceipt, type PersonRequest } from "../../services/peopleService";

interface Attempt { operation: string; request: PersonRequest }
export function usePeoplePosting(storageKey: string,onPosted: (receipt: PersonReceipt) => void) {
  const [pending,setPending]=useState<Attempt|null>(()=>{
    try {
      const saved=storageKey ? JSON.parse(sessionStorage.getItem(storageKey)||"null") as Attempt|null : null;
      return saved?.operation && saved.request?.action && saved.request.data ? saved : null;
    } catch { return null; }
  });
  const [error,setError]=useState("");
  const {busy,run}=useSubmissionGuard();
  const submit=(request?: PersonRequest)=>run(async()=>{
    if(!storageKey || (!pending && !request)) return;
    const attempt=pending ?? {operation:crypto.randomUUID(),request:request!};
    setError("");
    try { sessionStorage.setItem(storageKey,JSON.stringify(attempt)); }
    catch { setError("Allow session storage to recover this posting."); return; }
    setPending(attempt);
    let receipt: PersonReceipt;
    try { receipt=await postPerson(attempt.operation,attempt.request); }
    catch(failure) {
      if(!pending && failure instanceof CustomerCreditError && !failure.uncertain) {
        try { sessionStorage.removeItem(storageKey); } catch { /* The retained reference is safe to replay. */ }
        setPending(null);
      }
      setError(failure instanceof Error ? failure.message : "The posting could not be confirmed.");
      return;
    }
    try { sessionStorage.removeItem(storageKey); } catch { /* A confirmed reference stays idempotent. */ }
    setPending(null);
    onPosted(receipt);
  });
  return {busy,pending,error,submit,clearError:()=>setError("")};
}
