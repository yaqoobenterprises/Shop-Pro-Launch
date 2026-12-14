import { accountColorIndex, accountColorSlots } from "../../lib/accountColors";
import { useSyncExternalStore } from "react";
import { ArrowUpRight, WalletCards } from "lucide-react";
import type { LedgerAccount } from "../../types/ledger";
import { formatPaisa } from "../../lib/money";
import { EChart } from "../charts/EChart";
import { useChartTheme } from "../charts/useChartTheme";
import { exactMoney } from "../charts/echartsOptions";

const queries = ["(min-width: 1200px) and (min-height: 980px)", "(min-width: 1000px) and (min-height: 800px)"];
function capacity() {
  if (typeof window === "undefined" || !window.matchMedia) return 3;
  return window.matchMedia(queries[0]).matches ? 5 : window.matchMedia(queries[1]).matches ? 4 : 3;
}
function subscribe(notify: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const media = queries.map(query => window.matchMedia(query));
  media.forEach(query => query.addEventListener?.("change", notify));
  return () => media.forEach(query => query.removeEventListener?.("change", notify));
}

export function OverviewAccountChart({ accounts, loading, error, onRetry, onOpen, onAccount }: {
  accounts: LedgerAccount[]; loading: boolean; error: string | null; onRetry: () => void; onOpen: () => void; onAccount?: (id: string) => void;
}) {
  const limit = useSyncExternalStore(subscribe, capacity, () => 3);
  const theme = useChartTheme();
  const slots = accountColorSlots(accounts.map(account => account.id));
  const colorIndex = (id: string) => slots.get(id) ?? accountColorIndex(id);
  const active = accounts.filter(account => account.is_active);
  const valid = active.every(account => Number.isSafeInteger(account.balance_paisa));
  const ordered = [...active].sort((a, b) => b.balance_paisa - a.balance_paisa || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const visible = ordered.slice(0, limit);
  const remaining = ordered.slice(limit);
  const net = valid ? active.reduce((sum, account) => sum + BigInt(account.balance_paisa), 0n) : 0n;
  const positive = valid ? active.reduce((sum, account) => sum + BigInt(Math.max(account.balance_paisa, 0)), 0n) : 0n;
  const other = valid ? remaining.reduce((sum, account) => sum + BigInt(Math.max(account.balance_paisa, 0)), 0n) : 0n;
  const safe = valid && net <= BigInt(Number.MAX_SAFE_INTEGER) && net >= BigInt(Number.MIN_SAFE_INTEGER);
  const hasChart = safe && positive > 0n && positive <= BigInt(Number.MAX_SAFE_INTEGER);
  const hasNegative = active.some(account => account.balance_paisa < 0);
  const slices = visible.flatMap((account) => account.balance_paisa > 0 ? [{
    id: account.id, name: account.name, value: account.balance_paisa, itemStyle: { color: theme.palette[colorIndex(account.id)] },
  }] : []);
  if (hasChart && other > 0n) slices.push({ id: "other-positive-balances", name: "Other accounts", value: Number(other), itemStyle: { color: theme.palette[5] } });
  const amount = safe ? formatPaisa(Number(net)) : "—";
  const option = {
    textStyle: { fontFamily: theme.font, color: theme.muted },
    tooltip: { trigger: "item", renderMode: "richText", confine: true, backgroundColor: theme.surface,
      borderColor: theme.border, textStyle: { color: theme.text, fontFamily: theme.font },
      valueFormatter: (value: unknown) => exactMoney(Number(value)) },
    series: [{ type: "pie", radius: ["64%", "88%"], center: ["50%", "50%"], startAngle: 90,
      label: { show: false }, labelLine: { show: false }, data: slices }],
  };
  return <section className="overview-panel overview-account-chart" aria-label="Account balances" aria-busy={loading}>
    <div className="overview-panel-head"><h2>Account balances</h2><button type="button" className="overview-link" onClick={onOpen} aria-label="View all accounts">Accounts <ArrowUpRight size={14} aria-hidden="true" /></button></div>
    {loading ? <p className="overview-state" role="status">Loading accounts…</p>
      : error || !safe ? <p className="overview-state" role="alert">{error || "Account balances unavailable."} <button type="button" className="overview-link" onClick={onRetry}>Retry accounts</button></p>
      : !active.length ? <div className="clarity-chart-empty"><WalletCards size={28} aria-hidden="true" /><strong>No active accounts.</strong></div>
      : <>
        {hasChart ? <div className="overview-account-figure clarity-donut-figure">
          <EChart option={option} height={210} onSelect={onAccount ? index => { const id = slices[index]?.id; if (id === "other-positive-balances") onOpen(); else if (id) onAccount(id); } : undefined} label="Positive account balances by account. Exact signed balances are listed below." />
          <div className="clarity-donut-center"><span>Total balance</span>{amount.length <= 18 && <strong>{amount}</strong>}<small>{active.length} {active.length === 1 ? "account" : "accounts"}</small></div>
        </div> : <div className="overview-account-total"><span>Total balance</span><strong className="overview-value">{amount}</strong></div>}
        {hasChart && amount.length > 18 && <strong className="overview-value overview-account-total">{amount}</strong>}
        {hasChart && hasNegative && <p className="overview-account-note">Chart shows positive balances only.</p>}
        <ul className="overview-account-legend" aria-label="Current balances by account">{visible.map((account) => <li key={account.id}>
          <i aria-hidden="true" style={{ background: `var(--sp-chart-${colorIndex(account.id) + 1})` }} />{onAccount ? <button type="button" className="overview-account-history" onClick={() => onAccount(account.id)} title={account.name}>{account.name}</button> : <span title={account.name}>{account.name}</span>}
          <strong data-negative={account.balance_paisa < 0}>{formatPaisa(account.balance_paisa)}</strong>
        </li>)}</ul>
        {remaining.length > 0 && <button type="button" className="overview-link overview-account-more" onClick={onOpen}>View {remaining.length} more {remaining.length === 1 ? "account" : "accounts"}</button>}
      </>}
  </section>;
}
