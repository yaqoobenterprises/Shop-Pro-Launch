import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, TrendingUp, ReceiptText } from "lucide-react";
import { loadPeriodAnalytics, type PeriodAnalytics } from "../../services/periodAnalyticsService";
import { formatPaisa } from "../../lib/money";

export function MonthlyOverviewMetrics({ today, version, onOpen }: { today: string; version: number; onOpen?: (kind: string) => void }) {
  const from = `${today.slice(0, 7)}-01`;
  const [retry, setRetry] = useState(0);
  const key = `${today}:${version}:${retry}`;
  const [state, setState] = useState<{ key: string; totals?: PeriodAnalytics["totals"]; error?: boolean }>();
  useEffect(() => {
    let active = true;
    if (version === 0) return;
    void loadPeriodAnalytics({ startDate: from, endDate: today }).then(({ totals }) => {
      if (![totals.income_paisa, totals.expense_paisa, totals.net_profit_paisa, totals.transaction_count].every(Number.isSafeInteger)) throw new Error("Monthly amounts unavailable.");
      if (active) setState({ key, totals });
    }).catch(() => { if (active) setState({ key, error: true }); });
    return () => { active = false; };
  }, [from, today, key, version]);
  const current = state?.key === key ? state : undefined;
  const totals = current?.totals;
  const Card = onOpen ? "button" : "div";
  const metrics = [
    { label: "Revenue", amount: totals?.income_paisa, icon: ArrowDownLeft, kind: "income" },
    { label: "Expenses", amount: totals?.expense_paisa, icon: ArrowUpRight, kind: "expense" },
    { label: "Net Result", amount: totals?.net_profit_paisa, icon: TrendingUp, kind: "net" },
    { label: "Transactions", amount: totals?.transaction_count, icon: ReceiptText, kind: "count" },
  ];
  return <section className="overview-monthly" aria-label="Current month Cash Book totals" aria-busy={!current}>
    <div className="overview-monthly-grid">
      {metrics.map(({ label, amount, icon: Icon, kind }) => <Card key={kind} {...(onOpen ? { type: "button" as const, onClick: () => onOpen(kind), "aria-label": `Open ${label} for this month` } : {})} className="overview-monthly-card" data-kind={kind} data-negative={kind === "net" && typeof amount === "number" && amount < 0}>
        <span className="overview-monthly-label"><span title={kind === "income" ? "Recorded Cash Book income" : undefined}>{label}</span><Icon size={18} aria-hidden="true" /></span>
        <strong className="overview-value">{amount === undefined ? "—" : kind === "count" ? amount.toLocaleString() : formatPaisa(amount)}</strong>
        <small>This month</small>
      </Card>)}
    </div>
    {current?.error && <p className="overview-state" role="alert">Monthly totals unavailable. <button type="button" className="overview-link" onClick={() => setRetry(value => value + 1)}>Retry monthly totals</button></p>}
  </section>;
}
