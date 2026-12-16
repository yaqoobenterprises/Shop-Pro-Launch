import { useCallback, useEffect, useRef, useState } from "react";
import { useWorkspaceReadCache, readWorkspace } from "../../context/WorkspaceReadCache";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { ledgerService } from "../../services/ledgerService";
import { loadReportSnapshot, type ReportScope, type ReportGrouping, type ReportSnapshot } from "../../services/reportsV2Service";
import type { Category, LedgerAccount } from "../../types/ledger";

export function useReportsV2(scope: ReportScope, grouping: ReportGrouping, previous: ReportScope | null) {
  const cache = useWorkspaceReadCache();
  const key = "report:" + JSON.stringify([scope, grouping, previous]);
  const [result, setResult] = useState<{ key: string; snapshot: ReportSnapshot } | undefined>(() => {
    const snapshot = cache?.get<ReportSnapshot>(key);
    return snapshot ? { key, snapshot } : undefined;
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [metadataError, setMetadataError] = useState("");
  const request = useRef(0);
  const lastKey = useRef(key);
  const loadMetadata = useCallback(async () => {
    try {
      const [cats, accs] = await Promise.all([
        readWorkspace(cache, "report:categories", () => ledgerService.getCategories()),
        readWorkspace(cache, "report:accounts", () => ledgerService.getPaymentAccounts({ includeInactive: true })),
      ]);
      setCategories(cats);
      setAccounts(accs);
      setMetadataError("");
    } catch {
      setMetadataError("Filter options unavailable. Retry.");
    }
  }, [cache]);
  useEffect(() => { void loadMetadata(); }, [loadMetadata]);
  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    if (lastKey.current !== key) setError("");
    lastKey.current = key;
    try {
      const snapshot = await readWorkspace(cache, key, () => loadReportSnapshot(scope, grouping, previous));
      if (id === request.current) { setResult({ key, snapshot }); setError(""); }
    } catch (failure) {
      if (id === request.current) {
        setResult(undefined);
        setError(failure instanceof Error ? failure.message : "Report unavailable.");
      }
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [cache, key, scope, grouping, previous]);
  const invalidate = useCallback(() => { request.current++; }, []);
  useEffect(() => { void load(); return invalidate; }, [load, invalidate]);
  useLedgerRefresh(async () => { await Promise.all([load(), loadMetadata()]); });
  return { snapshot: result?.key === key ? result.snapshot : null,
    loading: loading || (!error && result?.key !== key), error, categories, accounts, metadataError,
    reload: load, reloadMetadata: loadMetadata };
}
