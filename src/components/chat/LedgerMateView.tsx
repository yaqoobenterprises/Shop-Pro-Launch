import React, { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { readWorkspace, useWorkspaceReadCache } from "../../context/WorkspaceReadCache";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { getKarachiBusinessDate } from "../../lib/dates";
import { ledgerService } from "../../services/ledgerService";
import type { DailySummary } from "../../types/ledger";
import { isFeatureEnabled } from "../../config/features";
import { AiAccountantPanel } from "./AiAccountantPanel";
import { DemoLedgerMate } from "./DemoLedgerMate";

const emptySummary = (): DailySummary => ({
  business_date: getKarachiBusinessDate(),
  income_paisa: 0,
  expense_paisa: 0,
  net_profit_paisa: 0,
  capital_in_paisa: 0,
  withdrawal_paisa: 0,
  adjustment_in_paisa: 0,
  adjustment_out_paisa: 0,
  transaction_count: 0,
});

export const LedgerMateView: React.FC = () => {
  const { user, organization, isCloudAccount, isDemoMode } = useAuth();
  const cache = useWorkspaceReadCache();
  const [summary, setSummary] = useState<DailySummary>(emptySummary);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      const next = await readWorkspace(cache, `mate:summary:${getKarachiBusinessDate()}`, () => ledgerService.getDailySummary(getKarachiBusinessDate()));
      if (id === request.current) { setSummary(next); setLoadError(null); }
    } catch (error) {
      if (id === request.current) setLoadError(error instanceof Error ? error.message : "Summary unavailable");
    } finally { if (id === request.current) setLoading(false); }
  }, [cache]);
  const cancel = useCallback(() => { request.current++; }, []);
  useEffect(() => { void load(); return cancel; }, [load, cancel]);
  useLedgerRefresh(load);

  if (!isFeatureEnabled("chatQueries")) {
    return <section className="flex min-h-0 flex-1 items-center justify-center p-6 text-sm text-text-muted">LedgerMate AI is currently unavailable.</section>;
  }

  return <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
    {loading && <span className="sr-only" role="status">Loading Shop Pro ledger context…</span>}
    {loadError && <div className="px-4 py-2"><button type="button" aria-label="Retry ledger context" onClick={() => void load()}>Retry</button></div>}
    {isDemoMode ? <DemoLedgerMate/> : <AiAccountantPanel key={`${organization.id}:${user?.id}:${isCloudAccount}`} summary={summary} userId={user?.id || ""} organizationId={organization.id} isCloudAccount={isCloudAccount} isDemoMode={isDemoMode} />}
  </div>;
};
