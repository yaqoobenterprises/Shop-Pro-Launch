import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { formatMoney } from "../../regional/format";
import { canManageInventory } from "../../lib/permissions";
import { partyService } from "../../services/partyService";
import { loadInventoryOutstanding, type OutstandingInventory } from "../../services/inventoryService";
import { loadSampleOutstanding } from "../inventory/inventorySample";
import { Skeleton } from "../ui/skeleton";

export function OverviewOutstanding() {
  const { organization, isDemoMode, user } = useAuth();
  const { setCurrentView } = useApp();
  const [result, setResult] = useState<OutstandingInventory | Awaited<ReturnType<typeof partyService.outstanding>>>();
  const books = !isDemoMode && canManageInventory(user?.role);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(async () => { setAttempt(value => value + 1); }, []);
  useLedgerRefresh(refresh);

  useEffect(() => {
    let active = true;
    setResult(undefined);
    setError(false);
    async function load() {
      const totals = await (isDemoMode ? loadSampleOutstanding : books ? partyService.outstanding : loadInventoryOutstanding)(organization.id);
      if (active) setResult(totals);
    }
    void load().catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [organization.id, isDemoMode, books, attempt]);

  return <section className="panel overview-outstanding" aria-label="Current obligations">
    <div className="panel-heading"><h2>Outstanding</h2></div>
    {error ? <p className="overview-inline-state" role="status"><span>Balances unavailable.</span><button type="button" className="sp-chart-link" onClick={() => void refresh()}>Retry</button></p>
      : !result ? <div className="overview-inline-state" role="status"><Skeleton className="h-5 w-28" /><span className="sr-only">Loading outstanding balances</span></div>
        : <ul className="overview-activity-list">
          {(["receivables", "payables"] as const).map(view => <li key={view}>
            <button type="button" onClick={() => setCurrentView(view)}>
              <span><strong>{view === "receivables" ? "To collect" : "To pay"}</strong><small>{result[view].count} {result[view].count === 1 ? "document" : "documents"}</small></span>
              <strong className="num">{formatMoney(BigInt(result[view].amount))} <ArrowUpRight size={14} aria-hidden="true" /></strong>
            </button>
          </li>)}
        </ul>}
  </section>;
}
