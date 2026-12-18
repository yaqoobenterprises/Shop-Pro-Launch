import { useMemo, useState } from "react";
import { EChart } from "../charts/EChart";
import { useChartTheme } from "../charts/useChartTheme";
import { axisAmount } from "../charts/echartsOptions";
import { formatPaisa } from "../../lib/money";

export interface OverviewMovementTotals {
  net_profit_paisa: number; capital_in_paisa: number; withdrawal_paisa: number;
  adjustment_in_paisa: number; adjustment_out_paisa: number;
  credit_sales_paisa?: number; customer_receipts_paisa?: number; credit_bills_paisa?: number; supplier_payments_paisa?: number; loan_lent_paisa?: number; loan_borrowed_paisa?: number;
}
/** Exact financial contributions; only chart coordinates are approximate. */
export function overviewMovements(totals: OverviewMovementTotals) {
  const rows = [
    { key: "net", label: "Net result", amount: totals.net_profit_paisa, explanation: "Income minus operating expenses." },
    { key: "capital", label: "Capital added", amount: totals.capital_in_paisa, explanation: "Money the owner put into the shop; separate from income." },
    { key: "withdrawal", label: "Owner withdrawals", amount: -totals.withdrawal_paisa, explanation: "Money the owner took out; separate from operating expenses." },
    { key: "increase", label: "Balance increases", amount: totals.adjustment_in_paisa, explanation: "Recorded upward balance corrections." },
    { key: "decrease", label: "Balance decreases", amount: -totals.adjustment_out_paisa, explanation: "Recorded downward balance corrections." },
    ...(totals.credit_sales_paisa || totals.customer_receipts_paisa ? [
      { key: 'credit_sales',label: 'Credit sales',amount: -(totals.credit_sales_paisa ?? 0),explanation: 'Remove credit-sale income to calculate cash movement.' },
      { key: 'customer_receipts',label: 'Customer payments',amount: totals.customer_receipts_paisa ?? 0,explanation: 'Payments and advances received; these do not generate income again.' },
    ] : []),
    ...(totals.loan_lent_paisa || totals.loan_borrowed_paisa ? [
      { key: "loan_lent", label: "Cash lent", amount: -(totals.loan_lent_paisa ?? 0), explanation: "Cash lent; not expense." },
      { key: "loan_borrowed", label: "Cash borrowed", amount: totals.loan_borrowed_paisa ?? 0, explanation: "Cash borrowed; not income." },
    ] : []),
    ...(totals.credit_bills_paisa || totals.supplier_payments_paisa ? [
      { key: 'credit_bills',label: 'Credit expenses',amount: totals.credit_bills_paisa ?? 0,explanation: 'Add back credit expenses to calculate cash movement.' },
      { key: 'supplier_payments',label: 'Payable payments',amount: -(totals.supplier_payments_paisa ?? 0),explanation: 'Cash paid against payable accounts; not a second expense.' },
    ] : []),
  ];
  if (rows.some(row => !Number.isSafeInteger(row.amount))) return null;
  const net = rows.reduce((sum, row) => sum + BigInt(row.amount), 0n);
  return { rows, net: net <= BigInt(Number.MAX_SAFE_INTEGER) && net >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(net) : null };
}

export function OverviewMovement({ totals, loading, unavailable, range }: {
  totals: OverviewMovementTotals | null; loading: boolean; unavailable: boolean; range: string;
}) {
  const theme = useChartTheme();
  const [selected, setSelected] = useState("net");
  const movement = useMemo(() => totals ? overviewMovements(totals) : null, [totals]);
  const chartRows = useMemo(() => movement?.rows.filter(row => row.amount !== 0) || [], [movement]);
  const active = chartRows.find(row => row.key === selected) || chartRows[0];
  const zeroRows = movement?.rows.filter(row => row.amount === 0) || [];
  const option = useMemo(() => ({
    grid: { left: 4, right: 20, top: 12, bottom: 8, containLabel: true },
    textStyle: { fontFamily: theme.font },
    tooltip: { trigger: "item", renderMode: "richText", confine: true, backgroundColor: theme.surface, borderColor: theme.border, textStyle: { color: theme.text }, valueFormatter: (value: unknown) => formatPaisa(Number(value)) },
    xAxis: { type: "value", axisLabel: { color: theme.muted, formatter: axisAmount }, splitLine: { lineStyle: { color: theme.grid, type: "dashed" } } },
    yAxis: { type: "category", inverse: true, data: chartRows.map(row => row.label), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: theme.muted, width: 96, overflow: "break" } },
    series: [{ type: "bar", barMaxWidth: 20, data: chartRows.map(row => ({ value: row.amount, itemStyle: { color: row.amount < 0 ? theme.expense : theme.income, opacity: row.key === active?.key ? 1 : .6, borderRadius: 3 } })), markLine: { silent: true, symbol: "none", label: { show: false }, lineStyle: { color: theme.zero, type: "solid" }, data: [{ xAxis: 0 }] } }],
  }), [chartRows, active?.key, theme]);
  return <section className="panel overview-movement">
    <div className="panel-heading"><div><h2>From result to money movement</h2><p className="overview-chart-range">{range}</p></div></div>
    {loading ? <p role="status" className="aq-overview__empty">Loading money movement…</p>
      : unavailable || !movement ? <p className="aq-overview__empty">Money movement unavailable.</p>
        : <>
          <div className="overview-movement__result"><span>Recorded net movement</span><strong className="num">{movement.net === null ? "Amount exceeds supported range" : formatPaisa(movement.net)}</strong></div>
          {chartRows.length > 1 && <EChart option={option} height={80 + chartRows.length * 36} label="Contributions to recorded net movement. Positive bars add money; negative bars take money out. Exact amounts follow." onSelect={index => setSelected(chartRows[index]?.key || "net")} />}
          {chartRows.length === 0 && <p className="overview-movement__summary">No money movement recorded for this period.</p>}
          {active && <p className="sr-only" role="status">{active.label}: {active.explanation}</p>}
          {chartRows.length > 0 && <ul className="overview-movement__rows" aria-label="Exact contributions to money movement">{chartRows.map(row => <li key={row.key}><button type="button" aria-pressed={active?.key === row.key} onClick={() => setSelected(row.key)}><span>{row.label}</span><strong className="num">{row.amount > 0 ? "+" : ""}{formatPaisa(row.amount)}</strong></button></li>)}</ul>}
          {zeroRows.length > 0 && <details className="overview-movement__zeros"><summary>{zeroRows.length} {zeroRows.length === 1 ? "type" : "types"} with no movement</summary><dl>{zeroRows.map(row => <div key={row.key}><dt>{row.label}</dt><dd className="num">{formatPaisa(0)}</dd></div>)}</dl></details>}
        </>}
  </section>;
}
