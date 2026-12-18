import { ArrowDownLeft, ArrowUpRight, ReceiptText, TrendingUp } from "lucide-react";
import type { calculateReportTotals } from "../../lib/reportAnalytics";
import { FinancialMetric } from "../common/FinancialMetric";
import { formatPaisa } from "../../lib/money";
import { Skeleton } from "../ui/skeleton";

interface Props { totals: ReturnType<typeof calculateReportTotals>; loading: boolean; unavailable: boolean; previous?: ReturnType<typeof calculateReportTotals> }

export function ReportSummary({ totals, loading, unavailable, previous }: Props) {
  const state = loading ? "loading" : unavailable ? "unavailable" : "ready";
  const percent=(value:number,prior:number)=>prior===0?(value===0?"0.0%":"No prior baseline"):`${value-prior>=0?"+":"−"}${Math.abs((value-prior)/Math.abs(prior)*100).toFixed(1)}%`;
  const delta=(value:number,prior:number)=>`${percent(value,prior)} · ${value-prior>=0?"+":"−"}${formatPaisa(Math.abs(value-prior))} vs previous`;
  return <section className="sp-financial-summary" aria-label="Cash Book totals for the selected filters" aria-busy={loading}>
    <div className="sp-financial-grid">
    <div className="sp-financial-summary__header">
      <h2 className="sp-financial-summary__heading">Activity<ReceiptText size={16} aria-hidden="true" /></h2>
      <div className="sp-financial-summary__count">{loading ? <Skeleton className="h-4 w-20" /> : unavailable ? "Entry count unavailable" : `${totals.transaction_count.toLocaleString()} ${totals.transaction_count === 1 ? "entry" : "entries"}`}</div>
      {state==="ready"&&<small>{previous?`${percent(totals.transaction_count,previous.transaction_count)} vs previous`:"This period"}</small>}
    </div>
      <FinancialMetric label="Income" amountPaisa={totals.income_paisa} icon={ArrowDownLeft} tone="income" state={state} detail={previous&&state==="ready"?delta(totals.income_paisa,previous.income_paisa):state==="ready"?"This period":undefined} />
      <FinancialMetric label="Expenses" amountPaisa={totals.expense_paisa} icon={ArrowUpRight} tone="expense" state={state} detail={previous&&state==="ready"?delta(totals.expense_paisa,previous.expense_paisa):state==="ready"?"This period":undefined} />
      <FinancialMetric label="Net result" amountPaisa={totals.net_profit_paisa} icon={TrendingUp}
        tone={totals.net_profit_paisa < 0 ? "expense" : totals.net_profit_paisa > 0 ? "income" : "default"} state={state} detail={previous&&state==="ready"?delta(totals.net_profit_paisa,previous.net_profit_paisa):state==="ready"?"This period":undefined} />
    </div>
    {state==='ready' && Boolean(totals.credit_sales_paisa || totals.customer_receipts_paisa) && <p className="text-sm text-text-muted mt-3">
      Income includes {formatPaisa(totals.credit_sales_paisa ?? 0)} in credit sales. Customer payments / advances of {formatPaisa(totals.customer_receipts_paisa ?? 0)} are excluded from income.
    </p>}
    {state==='ready' && Boolean(totals.credit_bills_paisa || totals.supplier_payments_paisa) && <p className="text-sm text-text-muted mt-3">Expenses include {formatPaisa(totals.credit_bills_paisa ?? 0)} in credit expenses. Payable payments of {formatPaisa(totals.supplier_payments_paisa ?? 0)} are excluded from expenses.</p>}
    {state==='ready' && Boolean(totals.loan_lent_paisa || totals.loan_borrowed_paisa) && <p className="text-sm text-text-muted mt-3">Cash lent: {formatPaisa(totals.loan_lent_paisa ?? 0)} · Cash borrowed: {formatPaisa(totals.loan_borrowed_paisa ?? 0)}. Excluded from profit.</p>}
  </section>;
}
