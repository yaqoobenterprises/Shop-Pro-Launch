import { ArrowDownLeft, ArrowUpRight, ReceiptText, TrendingUp } from "lucide-react";
import { inventoryEnabled } from "../../config/inventory";
import type { calculateReportTotals } from "../../lib/reportAnalytics";
import { AnimatedAmount } from "../common/AnimatedAmount";
import { Skeleton } from "../ui/skeleton";

interface Props { totals: ReturnType<typeof calculateReportTotals>; loading: boolean; unavailable: boolean }

export function ReportSummary({ totals, loading, unavailable }: Props) {
  return <section className="report-summary" aria-label="Filtered report totals" aria-busy={loading}>
    <article className="report-summary__result" data-negative={totals.net_profit_paisa < 0}>
      <span><TrendingUp size={19} aria-hidden="true" />Net result</span>
      <strong className="num"><AnimatedAmount amountPaisa={totals.net_profit_paisa} loading={loading} error={unavailable} /></strong>
      <small>{inventoryEnabled ? "Cash Book income − Cash Book expenses" : "Income − expenses"}</small>
    </article>
    <div className="report-summary__detail">
      <article><span><ArrowDownLeft size={17} aria-hidden="true" />Income</span><strong className="num positive"><AnimatedAmount amountPaisa={totals.income_paisa} loading={loading} error={unavailable} /></strong></article>
      <article><span><ArrowUpRight size={17} aria-hidden="true" />Expenses</span><strong className="num negative"><AnimatedAmount amountPaisa={totals.expense_paisa} loading={loading} error={unavailable} /></strong></article>
      <div className="report-summary__count"><ReceiptText size={16} aria-hidden="true" />{loading ? <Skeleton className="h-4 w-20" /> : unavailable ? "Entry count unavailable" : `${totals.transaction_count.toLocaleString()} ${totals.transaction_count === 1 ? "entry" : "entries"}`}</div>
    </div>
  </section>;
}
