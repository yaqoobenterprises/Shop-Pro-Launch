import { useState } from 'react';
import { useSubmissionGuard } from '../../hooks/useSubmissionGuard';
import { CustomerCreditError, postCustomerCredit } from '../../services/customerCreditService';
import type { CreditPostingReceipt, CreditRequest } from '../../types/customerCredit';

interface Attempt { operation: string; request: CreditRequest }
export function useCustomerPosting(storageKey: string, onPosted: (receipt: CreditPostingReceipt) => void) {
  const [pending,setPending] = useState<Attempt | null>(() => {
    try {
      const saved = storageKey ? JSON.parse(sessionStorage.getItem(storageKey) || 'null') as Attempt | null : null;
      return saved?.operation && saved.request?.action && saved.request.data ? saved : null;
    } catch { return null; }
  });
  const [error,setError] = useState('');
  const { busy,run } = useSubmissionGuard();
  const submit = (request?: CreditRequest) => run(async () => {
    if (!storageKey || (!pending && !request)) return;
    const attempt = pending ?? { operation:crypto.randomUUID(),request:request as CreditRequest };
    setError('');
    try { sessionStorage.setItem(storageKey,JSON.stringify(attempt)); }
    catch { setError('Allow session storage so this posting can be recovered safely.'); return; }
    setPending(attempt);
    let receipt: CreditPostingReceipt;
    try { receipt = await postCustomerCredit(attempt.operation,attempt.request); }
    catch (failure) {
      if (!pending && failure instanceof CustomerCreditError && !failure.uncertain) {
        try { sessionStorage.removeItem(storageKey); } catch { /* The retained ID remains safe to replay. */ }
        setPending(null);
      }
      setError(failure instanceof Error ? failure.message : 'The posting could not be confirmed. Retry the same posting.');
      return;
    }
    try { sessionStorage.removeItem(storageKey); } catch { /* Replaying a confirmed ID is idempotent. */ }
    setPending(null);
    onPosted(receipt);
  });
  return { pending,error,busy,submit,clearError:() => setError('') };
}
