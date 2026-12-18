import { useCallback, useEffect, useRef, useState } from "react";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { readAccountCatalog, type LedgerAccountCode } from "../../services/accountLedgerService";

export function useAccountCatalog(organizationId: string) {
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [accounts, setAccounts] = useState<LedgerAccountCode[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef(0);

  const load = useCallback(async () => {
    const token = ++request.current;
    setLoading(true);
    setError("");
    try {
      const result = await readAccountCatalog(term);
      if (token !== request.current) return;
      if (result.organizationId !== organizationId) throw new Error("Accounts could not be verified.");
      setAccounts(result.accounts);
      setMore(result.hasMore);
    } catch (failure) {
      if (token !== request.current) return;
      setAccounts([]);
      setMore(false);
      setError(failure instanceof Error ? failure.message : "Accounts could not load.");
    } finally {
      if (token === request.current) setLoading(false);
    }
  }, [organizationId, term]);

  const cancel = useCallback(() => { request.current++; }, []);
  useEffect(() => {
    void load();
    return cancel;
  }, [load, cancel]);
  useLedgerRefresh(load, organizationId);

  function applySearch() {
    const next = search.trim();
    if (term === next) void load();
    else setTerm(next);
  }

  return { accounts, more, loading, error, search, term, setSearch, applySearch, load };
}
