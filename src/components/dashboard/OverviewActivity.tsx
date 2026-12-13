import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { getSecurityPrincipal } from "../../lib/security";
import { isDemoOrganization } from "../../services/ledgerReadPolicy";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { formatDisplayDate } from "../../lib/dates";
import { receiptAmount, receiptTypeLabel } from "../../lib/receiptPresentation";
import { ledgerService } from "../../services/ledgerService";
import type { Transaction } from "../../types/ledger";
import { TransactionDetailModal } from "../common/TransactionDetailModal";
import { Skeleton } from "../ui/skeleton";

interface Activity {
  key: string;
  rows?: Transaction[];
  error?: boolean;
}

export function OverviewActivity({ start, end, onExploreTrend }: { start: string; end: string; onExploreTrend?: () => void }) {
  const { setCurrentView } = useApp();
  const isDemoMode = isDemoOrganization(getSecurityPrincipal()?.organizationId);
  const key = `${start}:${end}`;
  const [activity, setActivity] = useState<Activity>({ key });
  const [attempt, setAttempt] = useState(0);
  const [receipt, setReceipt] = useState<Transaction | null>(null);
  const reload = useCallback(async () => { setAttempt(value => value + 1); }, []);
  useLedgerRefresh(reload);

  useEffect(() => {
    let active = true;
    async function load() {
      if (start > end) {
        setActivity({ key, error: true });
        return;
      }
      setActivity({ key });
      try {
        const { transactions } = await ledgerService.getFilteredTransactions(
          { startDate: start, endDate: end, status: "active", limit: 5 },
          { requireCloudSource: !isDemoMode },
        );
        if (active) setActivity({ key, rows: transactions });
      } catch {
        if (active) setActivity({ key, error: true });
      }
    }
    void load();
    return () => { active = false; };
  }, [start, end, key, isDemoMode, attempt]);

  const result = activity.key === key ? activity : { key };
  return <section className="panel overview-activity" aria-labelledby="overview-activity-title">
    <div className="panel-heading">
      <h2 id="overview-activity-title">Recent entries</h2>
      <div className="overview-activity-actions">
        {onExploreTrend && <button type="button" className="sp-chart-link" onClick={onExploreTrend}>Explore weekly trend</button>}
        <button type="button" className="sp-chart-link" onClick={() => setCurrentView("sales")}>View entries <ArrowUpRight size={15} aria-hidden="true" /></button>
      </div>
    </div>
    {result.error ? <div className="overview-inline-state" role="status">
      <span>Recent entries are unavailable.</span>
      <button type="button" className="sp-chart-link" onClick={() => void reload()}>Retry entries</button>
    </div> : !result.rows ? <div className="overview-inline-state" role="status"><Skeleton className="h-5 w-40" /><span className="sr-only">Loading recent entries</span></div>
      : !result.rows.length ? <p className="overview-inline-state">No entries in this period.</p>
        : <ul className="overview-activity-list">
          {result.rows.map(row => <li key={row.id}>
            <button type="button" onClick={() => setReceipt(row)}>
              <span><strong dir="auto">{row.raw_text || receiptTypeLabel(row)}</strong><small>{formatDisplayDate(row.business_date)} · {row.account_name || "Account unavailable"}</small></span>
              <strong className="num">{receiptAmount(row)}</strong>
            </button>
          </li>)}
        </ul>}
    <TransactionDetailModal isOpen={Boolean(receipt)} transaction={receipt} onClose={() => setReceipt(null)} />
  </section>;
}
