import { readWorkspace, useWorkspaceReadCache } from "../../context/WorkspaceReadCache";
import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, TrendingUp } from "lucide-react";
import { ledgerService } from "../../services/ledgerService";
import { formatPaisa } from "../../lib/money";
import type { DailySummary, Transaction } from "../../types/ledger";

export function CashbookDailyMetrics({ today, revision, refreshing }: {
  today: string; revision: readonly Transaction[]; refreshing: boolean;
}) {
  const cache = useWorkspaceReadCache();
  const key = `daily-summary:${today}`;
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ date: string; revision: readonly Transaction[]; retry: number; totals?: DailySummary; error?: boolean }>(() => { const totals = cache?.get<DailySummary>(key); return totals ? { date: today, revision, retry: 0, totals } : undefined; });
  useEffect(() => {
    if (refreshing) return;
    let active = true;
    void readWorkspace(cache, key, async () => {
      const totals = await ledgerService.getDailySummary(today);
      if (totals.business_date !== today || totals.is_partial || ![totals.income_paisa, totals.expense_paisa, totals.net_profit_paisa].every(Number.isSafeInteger)) {
        throw new Error("Daily totals unavailable");
      }
      return totals;
    }).then(totals => {
      if (active) setResult({ date: today, revision, retry, totals });
    }).catch(() => {
      if (active) setResult({ date: today, revision, retry, error: true });
    });
    return () => { active = false; };
  }, [today, revision, refreshing, retry, cache, key]);
  const current = !refreshing && result?.date === today && result.revision === revision && result.retry === retry ? result : undefined;
  const totals = result?.date === today && !result.error ? result.totals : undefined;
  const cards = [
    { label: "Income", amount: totals?.income_paisa, kind: "income", Icon: ArrowDownLeft },
    { label: "Expenses", amount: totals?.expense_paisa, kind: "expense", Icon: ArrowUpRight },
    { label: "Net Result", amount: totals?.net_profit_paisa, kind: "net", Icon: TrendingUp },
  ];
  return <section className="cashbook-daily" aria-label="Today's Cash Book totals" aria-busy={!current}>
    <div className="cashbook-daily-grid">
      {cards.map(({ label, amount, kind, Icon }) => <div key={kind} className="cashbook-daily-card" data-kind={kind} data-negative={kind === "net" && typeof amount === "number" && amount < 0}>
        <span className="cashbook-daily-label">{label}<Icon size={15} aria-hidden="true" /></span>
        <strong data-long={amount !== undefined && formatPaisa(amount).length > 11}>{amount === undefined ? current?.error ? "—" : <span className="sp-load-value" aria-hidden="true" /> : formatPaisa(amount)}</strong>
        <small className="sr-only">Today</small>
      </div>)}
    </div>
    {totals && Boolean(totals.credit_sales_paisa || totals.customer_receipts_paisa) && <p className="cashbook-muted text-xs mt-2">Income includes {formatPaisa(totals.credit_sales_paisa ?? 0)} in credit sales. Customer payments / advances: {formatPaisa(totals.customer_receipts_paisa ?? 0)}; excluded from income.</p>}
    {totals && Boolean(totals.credit_bills_paisa || totals.supplier_payments_paisa) && <p className="cashbook-muted text-xs mt-2">Credit expenses: {formatPaisa(totals.credit_bills_paisa ?? 0)}. Payable payments: {formatPaisa(totals.supplier_payments_paisa ?? 0)}; excluded from expenses.</p>}
    {totals && Boolean(totals.loan_lent_paisa || totals.loan_borrowed_paisa) && <p className="cashbook-muted text-xs mt-2">Cash lent: {formatPaisa(totals.loan_lent_paisa ?? 0)} · Cash borrowed: {formatPaisa(totals.loan_borrowed_paisa ?? 0)}. Excluded from profit.</p>}
    {current?.error && <p className="cashbook-daily-error">Daily totals unavailable. <button type="button" className="cashbook-link" onClick={() => setRetry(value => value + 1)}>Retry totals</button></p>}
  </section>;
}
