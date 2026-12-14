import { ArrowDownLeft, ArrowUpRight, TrendingUp, ReceiptText } from "lucide-react";
import type { PeriodAnalytics } from "../../services/periodAnalyticsService";
import { formatPaisa } from "../../lib/money";

export function MonthlyOverviewMetrics({ totals, loading, error, onRetry, onOpen }: {
  totals: Pick<PeriodAnalytics["totals"], "income_paisa" | "expense_paisa" | "net_profit_paisa" | "transaction_count"> | null;
  loading: boolean; error: string | null; onRetry: () => void; onOpen?: (kind: string) => void;
}) {
  const Card = onOpen ? "button" : "div";
  const metrics = [
    { label: "Income", amount: totals?.income_paisa, icon: ArrowDownLeft, kind: "income" },
    { label: "Expenses", amount: totals?.expense_paisa, icon: ArrowUpRight, kind: "expense" },
    { label: "Net Result", amount: totals?.net_profit_paisa, icon: TrendingUp, kind: "net" },
    { label: "Transactions", amount: totals?.transaction_count, icon: ReceiptText, kind: "count" },
  ];
  return <section className="overview-monthly" aria-label="Current month Cash Book totals" aria-busy={loading}>
    <div className="overview-monthly-grid">
      {metrics.map(({ label, amount, icon: Icon, kind }) => <Card key={kind} {...(onOpen ? { type: "button" as const, onClick: () => onOpen(kind), "aria-label": `Open ${label} for this month` } : {})} className="overview-monthly-card" data-kind={kind} data-negative={kind === "net" && typeof amount === "number" && amount < 0}>
        <span className="overview-monthly-label"><span title={kind === "income" ? "Recorded Cash Book income" : undefined}>{label}</span><Icon size={18} aria-hidden="true" /></span>
        <strong className="overview-value">{amount === undefined ? loading ? <span className="sp-load-value" aria-hidden="true" /> : "—" : kind === "count" ? amount.toLocaleString() : formatPaisa(amount)}</strong>
        <small>This month</small>
      </Card>)}
    </div>
    {error && <p className="overview-state" role="alert">Monthly totals unavailable. <button type="button" className="overview-link" onClick={onRetry}>Retry monthly totals</button></p>}
  </section>;
}
