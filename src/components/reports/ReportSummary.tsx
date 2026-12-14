import { ArrowDownLeft, ArrowUpRight, ReceiptText, TrendingUp } from "lucide-react";
import type { calculateReportTotals } from "../../lib/reportAnalytics";
import { FinancialMetric } from "../common/FinancialMetric";
import { Skeleton } from "../ui/skeleton";

interface Props { totals: ReturnType<typeof calculateReportTotals>; loading: boolean; unavailable: boolean }

export function ReportSummary({ totals, loading, unavailable }: Props) {
  const state = loading ? "loading" : unavailable ? "unavailable" : "ready";
  return <section className="sp-financial-summary" aria-label="Cash Book totals for the selected filters" aria-busy={loading}>
    <div className="sp-financial-summary__header">
      <h2 className="sp-financial-summary__heading">Cash Book totals</h2>
      <div className="sp-financial-summary__count"><ReceiptText size={16} aria-hidden="true" />{loading ? <Skeleton className="h-4 w-20" /> : unavailable ? "Entry count unavailable" : `${totals.transaction_count.toLocaleString()} ${totals.transaction_count === 1 ? "entry" : "entries"}`}</div>
    </div>
    <div className="sp-financial-grid">
      <FinancialMetric label="Income" amountPaisa={totals.income_paisa} icon={ArrowDownLeft} tone="income" state={state} />
      <FinancialMetric label="Expenses" amountPaisa={totals.expense_paisa} icon={ArrowUpRight} tone="expense" state={state} />
      <FinancialMetric label="Net result" amountPaisa={totals.net_profit_paisa} icon={TrendingUp}
        tone={totals.net_profit_paisa < 0 ? "expense" : totals.net_profit_paisa > 0 ? "income" : "default"} state={state} />
    </div>
  </section>;
}
