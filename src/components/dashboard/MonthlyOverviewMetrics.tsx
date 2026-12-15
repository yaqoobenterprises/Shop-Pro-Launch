import { useRef } from "react";
import { ArrowDownLeft, ArrowUpRight, TrendingUp, ReceiptText } from "lucide-react";
import type { PeriodAnalytics } from "../../services/periodAnalyticsService";
import { formatPaisa } from "../../lib/money";
import { smoothPath, useOverviewEntrance, useAnimatedNumber } from "./overviewPresentation";
import { useDelayedLoading } from "../../hooks/useDelayedLoading";

function NetTrend({ rows }: { rows: PeriodAnalytics["trend"] }) {
  if (!rows.length) return null;
  const values = rows.map(row => row.net_profit_paisa);
  const low = Math.min(...values), high = Math.max(...values);
  const path = values.length === 1 ? "M2 15H94" : smoothPath(values.map((v, i) => [
    2 + 92 * i / (values.length - 1), high === low ? 15 : 27 - 24 * (v - low) / (high - low),
  ]));
  return <svg className="overview-spark" width="96" height="30" viewBox="0 0 96 30" aria-hidden="true">
    <path pathLength="1" d={path} />
  </svg>;
}

export function MonthlyOverviewMetrics({ totals, trend, loading, error, onRetry, onOpen }: {
  totals: Pick<PeriodAnalytics["totals"], "income_paisa" | "expense_paisa" | "net_profit_paisa" | "transaction_count"> | null;
  trend: PeriodAnalytics["trend"];
  loading: boolean; error: string | null; onRetry: () => void; onOpen?: (kind: string) => void;
}) {
  const band = useRef<HTMLDivElement>(null);
  const { progress } = useOverviewEntrance(band, !!totals, 1300, true, 250, "monthly");
  const showLoading = useDelayedLoading(loading);
  const animated = [useAnimatedNumber("monthly:income", totals?.income_paisa, progress),
    useAnimatedNumber("monthly:expense", totals?.expense_paisa, progress),
    useAnimatedNumber("monthly:net", totals?.net_profit_paisa, progress),
    useAnimatedNumber("monthly:count", totals?.transaction_count, progress, false)];
  const Card = onOpen ? "button" : "div";
  const metrics = [
    { label: "Income", amount: totals?.income_paisa, icon: ArrowDownLeft, kind: "income" },
    { label: "Expenses", amount: totals?.expense_paisa, icon: ArrowUpRight, kind: "expense" },
    { label: "Net Result", amount: totals?.net_profit_paisa, icon: TrendingUp, kind: "net" },
    { label: "Transactions", amount: totals?.transaction_count, icon: ReceiptText, kind: "count" },
  ];
  return <section className="overview-monthly" aria-label="Current month Cash Book totals" aria-busy={loading}>
    <div className="overview-monthly-grid" ref={band}>
      {metrics.map(({ label, amount, icon: Icon, kind }, index) => {
        const count = kind === "count";
        const value = amount === undefined ? "—" : count ? amount.toLocaleString() : formatPaisa(amount);
        const intermediate = animated[index];
        const display = intermediate === undefined ? "—" : count ? intermediate.toLocaleString() : formatPaisa(intermediate);
        return <Card key={kind} className="overview-monthly-card" data-kind={kind} data-long={value.length > 15}
          {...(onOpen ? { type: "button" as const, onClick: () => onOpen(kind), "aria-label": `Open ${label} for this month, ${value}` } : {})}>
          <span className="overview-monthly-label">
            <span>{label}</span>
            <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
          </span>
          <strong className="overview-value" style={{ "--digits": value.length } as React.CSSProperties}>
            {loading ? <span className="sp-load-value" aria-hidden="true" style={{ visibility: showLoading ? "visible" : "hidden" }} /> : display}
          </strong>
          <span className="overview-monthly-foot">This month{kind === "net" && totals && <NetTrend rows={trend} />}</span>
        </Card>;
      })}
    </div>
    {error && <p className="overview-state"><button type="button" aria-label="Retry monthly totals" className="overview-link" onClick={onRetry}>Retry</button></p>}
  </section>;
}
