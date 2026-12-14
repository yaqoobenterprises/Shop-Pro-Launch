import { LoadingShape } from "../common/LoadingShape";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpRight, Banknote, Landmark, WalletCards } from "lucide-react";
import type { CategoryBreakdown, LedgerAccount } from "../../types/ledger";
import { formatPaisa } from "../../lib/money";
import { CategoryDonut } from "../charts/CategoryDonut";
import { overviewMovements, type OverviewMovementTotals } from "./OverviewMovement";

export function OverviewValue({ amount }: { amount?: number | null }) {
  return <strong className="overview-value">{typeof amount === "number" && Number.isSafeInteger(amount) ? formatPaisa(amount) : "—"}</strong>;
}

const accountLabels: Record<LedgerAccount["type"], string> = {
  CASH: "Cash", BANK: "Bank", DIGITAL_WALLET: "Wallet", OTHER: "Other",
};
const isCompact = () => window.matchMedia?.("(max-width: 767px)")?.matches ?? false;
function subscribeToCompact(notify: () => void) {
  const query = window.matchMedia?.("(max-width: 767px)");
  query?.addEventListener("change", notify);
  return () => query?.removeEventListener("change", notify);
}

export function OverviewCashPosition({ accounts, loading, error, onRetry, onOpen }: {
  accounts: LedgerAccount[]; loading: boolean; error: string | null; onRetry: () => void; onOpen: () => void;
}) {
  const active = accounts.filter(item => item.is_active);
  const total = active.length ? Number(active.reduce((sum, item) => sum + BigInt(item.balance_paisa), 0n)) : null;
  const ordered = [...active].sort((left, right) => right.balance_paisa - left.balance_paisa);
  const compact = useSyncExternalStore(subscribeToCompact, isCompact, () => false);
  const balances = <>
    {error ? <p className="overview-state" role="alert">{error} <button className="overview-link" type="button" onClick={onRetry}>Retry accounts</button></p>
      : !loading && !active.length ? <p className="overview-state">No active accounts.</p>
      : ordered.length > 0 && <>
        <AccountBalances items={ordered.slice(0, 3)} label="Current balances by account" />
        {ordered.length > 3 && <details className="overview-more"><summary>{ordered.length - 3} more</summary>
          <AccountBalances items={ordered.slice(3)} label="More account balances" /></details>}
      </>}
  </>;
  const accountLink = <button type="button" className="overview-link" aria-label="View accounts" onClick={onOpen}>
    Accounts <ArrowUpRight size={14} aria-hidden="true" />
  </button>;
  return <section className="overview-cash-position" aria-label="Current account balance">
    <div className="overview-cash-lead">
      <span className="overview-cash-label"><WalletCards size={18} aria-hidden="true" />Cash available now</span>
      <OverviewValue amount={loading || error ? undefined : total} />
      <span className="overview-cash-caption">{loading ? "Loading accounts…" : error ? "Balance unavailable" : `${active.length} active ${active.length === 1 ? "account" : "accounts"}`}</span>
    </div>
    {compact ? <details className="overview-cash-disclosure">
      <summary>Account balances</summary><div className="overview-cash-accounts">{balances}{accountLink}</div>
    </details> : <div className="overview-cash-accounts">
      <div className="overview-panel-head"><h2>Account balances</h2>{accountLink}</div>
      {balances}
    </div>}
  </section>;
}

function AccountBalances({ items, label }: { items: LedgerAccount[]; label: string }) {
  return <ul className="overview-account-rows" aria-label={label}>{items.map(account => {
    const Icon = account.type === "CASH" ? Banknote : account.type === "BANK" ? Landmark : WalletCards;
    return <li key={account.id}><Icon size={16} aria-hidden="true" />
      <span>{account.name}<small>{accountLabels[account.type]}</small></span>
      <OverviewValue amount={account.balance_paisa} />
    </li>;
  })}</ul>;
}

const roomyCategoryViewport = "(min-width: 1200px) and (min-height: 900px)";
function categoryCapacity() {
  return typeof window !== "undefined" && window.matchMedia?.(roomyCategoryViewport)?.matches ? 5 : 4;
}
function subscribeCategoryCapacity(notify: () => void) {
  if (typeof window === "undefined") return () => {};
  const media = window.matchMedia?.(roomyCategoryViewport);
  media?.addEventListener?.("change", notify);
  return () => media?.removeEventListener?.("change", notify);
}

export function OverviewCategories({ type, rows, total, loading, error, onRetry, animateEntrance = true }: {
  type: "income" | "expense"; rows: CategoryBreakdown[]; total?: number; animateEntrance?: boolean;
  loading: boolean; error: string | null; onRetry: () => void;
}) {
  const limit = useSyncExternalStore(subscribeCategoryCapacity, categoryCapacity, () => 4);
  const income = type === "income";
  const name = income ? "Income" : "Expense";
  const relevant = rows.filter(row => row.type === type);
  const ordered = relevant.filter(row => row.total_paisa > 0)
    .sort((a, b) => b.total_paisa - a.total_paisa || a.category_name.localeCompare(b.category_name));
  const sum = Number(ordered.reduce((result, row) => Number.isSafeInteger(row.total_paisa) ? result + BigInt(row.total_paisa) : result, 0n));
  const correct = Number.isSafeInteger(sum) && relevant.every(row => Number.isSafeInteger(row.total_paisa) && row.total_paisa >= 0);
  const complete = total === undefined || total === sum;
  return <section className="overview-panel" aria-label={`${name} categories`}>
    <div className="overview-panel-head"><h2>{income ? "Income sources" : "Expenses by category"}</h2></div>
    {loading ? <LoadingShape kind="categories" label="Loading categories…" />
      : error || !correct ? <p className="overview-state" role="alert">Categories unavailable. <button className="overview-link" type="button" onClick={onRetry}>Retry categories</button></p>
      : !ordered.length ? <p className="overview-state">{complete ? `No ${income ? "income" : "expenses"} for this period.` : "Category breakdown unavailable."}</p>
      : <>
        <CategoryRows animateEntrance={animateEntrance} rows={ordered.slice(0, limit)} total={complete ? sum : undefined} type={type} label={income ? "Income totals by category" : "Expense breakdown by category"} />
        {!complete && <p className="overview-state" role="status">Category totals are incomplete. <button type="button" className="overview-link" onClick={onRetry}>Retry categories</button></p>}
      </>}
  </section>;
}

function CategoryRows({ rows, total, type, label, offset = 0, animateEntrance }: {
  rows: CategoryBreakdown[]; total?: number; type: "income" | "expense"; label: string; offset?: number; animateEntrance: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [motion, setMotion] = useState<"static" | "pending" | "enter">(() => !animateEntrance || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "static" : typeof IntersectionObserver === "undefined" ? "enter" : "pending");
  useEffect(() => {
    if (motion !== "pending" || !list.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); setMotion("enter"); }
    }, { threshold: 0.1 });
    observer.observe(list.current);
    return () => observer.disconnect();
  }, [motion]);
  return <ul ref={list} className="overview-category-rows" data-motion={motion} aria-label={label}>{rows.map((row, index) => {
    const share = total ? row.total_paisa / total * 100 : undefined;
    return <li key={`${row.category_id}:${row.category_name}`} data-kind={type}>
      <div><span>{row.category_name}</span><strong>{formatPaisa(row.total_paisa)}</strong></div>
      {share !== undefined && <div className="overview-category-share">
        <span className="overview-track" aria-hidden="true"><i style={{ width: `${share}%`, background: `var(--sp-chart-${(index + offset) % 6 + 1})` }} /></span>
        <small>{share > 0 && share < .1 ? "<0.1" : share.toFixed(1)}%</small>
      </div>}
    </li>;
  })}</ul>;
}

export function OverviewCashMovement({ totals }: { totals: OverviewMovementTotals | null }) {
  const movement = totals && overviewMovements(totals);
  return <section className="overview-panel" aria-labelledby="overview-movement-heading">
    <div className="overview-panel-head"><div><h2 id="overview-movement-heading">Cash Book movement</h2><p>Selected period</p></div></div>
    <div className="overview-movement-total"><OverviewValue amount={movement?.net} /><span>Net movement</span></div>
    {movement && <dl className="overview-movement-rows">{movement.rows.map(row => <div key={row.key}>
      <dt>{row.label}</dt><dd>{formatPaisa(row.amount)}</dd>
    </div>)}</dl>}
    <p className="overview-scope">Account balances include all recorded payments.</p>
  </section>;
}

/** The dashboard shows today's category read; a mismatch must not imply a complete distribution. */
export function OverviewExpenseDonut({ rows, total, loading, error, onRetry }: {
  rows: CategoryBreakdown[]; total?: number; loading: boolean; error: string | null; onRetry: () => void;
}) {
  const expenses = rows.filter(row => row.type === "expense")
    .sort((a, b) => b.total_paisa - a.total_paisa || a.category_name.localeCompare(b.category_name));
  const valid = expenses.every(row => Number.isSafeInteger(row.total_paisa) && row.total_paisa >= 0);
  const sum = valid ? expenses.reduce((value, row) => value + BigInt(row.total_paisa), 0n) : 0n;
  const complete = total === undefined || sum === BigInt(total);
  return <section className="overview-panel overview-expense-donut" aria-label="Expense categories">
    <div className="overview-panel-head"><div><h2>Expenses by category</h2><p>Today</p></div></div>
    {loading ? <p className="overview-state" role="status">Loading categories…</p>
      : error || !valid || sum > BigInt(Number.MAX_SAFE_INTEGER) ? <p className="overview-state" role="alert">Categories unavailable. <button className="overview-link" type="button" onClick={onRetry}>Retry categories</button></p>
      : !complete ? <p className="overview-state" role="status">Category totals are incomplete. <button className="overview-link" type="button" onClick={onRetry}>Retry categories</button></p>
      : <CategoryDonut listLabel="Expense totals by category" items={expenses.map(row => ({
        key: `${row.category_id}:${row.category_name}`, label: row.category_name, amountPaisa: row.total_paisa,
      }))} />}
  </section>;
}
