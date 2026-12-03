import { useEffect, useState } from 'react';
import { ledgerService } from '../../services/ledgerService';
import type { Category, LedgerAccount } from '../../types/ledger';

/** Retry supporting reads independently of the user's unsaved expense fields. */
export function useExpenseOptions(open: boolean, shopId: string) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let current = true;
    setLoading(true);
    setError('');
    setCategories([]);
    setAccounts([]);
    Promise.all([ledgerService.getCategories(), ledgerService.getPaymentAccounts()])
      .then(([cats, accs]) => {
        if (!current) return;
        setCategories(cats.filter(category => category.kind === 'expense' && category.is_active));
        setAccounts(accs.filter(account => account.is_active && account.organization_id === shopId));
      })
      .catch(() => {
        if (current) setError('Expense categories and accounts could not be loaded. Your entered details are still here.');
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [open, shopId, attempt]);
  return { categories, accounts, loading, error, retry: () => setAttempt(value => value + 1) };
}
