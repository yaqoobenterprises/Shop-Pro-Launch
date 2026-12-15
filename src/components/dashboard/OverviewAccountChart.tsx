import { LoadingShape } from "../common/LoadingShape";
import { accountColorIndex, accountColorSlots } from "../../lib/accountColors";
import { useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { ArrowUpRight, WalletCards } from "lucide-react";
import type { LedgerAccount } from "../../types/ledger";
import { formatPaisa } from "../../lib/money";
import { useAnimatedNumber, useOverviewEntrance } from "./overviewPresentation";
import "./account-balances-card.css";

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


const RADIUS = 84;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const OTHER_ID = "other-positive-balances";

function accountDistribution(accounts: LedgerAccount[], limit: number) {
  const slots = accountColorSlots(accounts.map(account => account.id));
  const color = (id: string) => `var(--s${slots.get(id) ?? accountColorIndex(id)})`;
  const active = accounts.filter(account => account.is_active && account.balance_source !== "pending");
  const valid = active.every(account => Number.isSafeInteger(account.balance_paisa));
  const ordered = [...active].sort((a, b) => b.balance_paisa - a.balance_paisa
    || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  // A single remaining account fits in the space otherwise used by the "more" link.
  const visible = ordered.slice(0, ordered.length === limit + 1 ? limit + 1 : limit).map(account => ({
    ...account, color: color(account.id), formatted: valid ? formatPaisa(account.balance_paisa) : "—",
  }));
  const remaining = ordered.slice(visible.length);
  // The centre shows signed balances. Only positive balances contribute arcs.
  const net = valid ? active.reduce((sum, a) => sum + BigInt(a.balance_paisa), 0n) : 0n;
  const positive = valid ? active.reduce((sum, a) => sum + BigInt(Math.max(a.balance_paisa, 0)), 0n) : 0n;
  const other = valid ? remaining.reduce((sum, a) => sum + BigInt(Math.max(a.balance_paisa, 0)), 0n) : 0n;
  const safe = valid && net <= BigInt(Number.MAX_SAFE_INTEGER) && net >= BigInt(Number.MIN_SAFE_INTEGER);
  const hasChart = safe && positive > 0n && positive <= BigInt(Number.MAX_SAFE_INTEGER);
  const hasNegative = active.some(a => a.balance_paisa < 0);
  const slices = visible.filter(a => a.balance_paisa > 0)
    .map(a => ({ id: a.id, name: a.name, value: a.balance_paisa, color: a.color, formatted: a.formatted }));
  if (hasChart && other > 0n) {
    slices.push({ id: OTHER_ID, name: "Other accounts", value: Number(other), color: "var(--muted)", formatted: formatPaisa(Number(other)) });
  }
  return { visible, remaining, net, positive, other, safe, hasChart, hasNegative, slices, count: active.length,
    hasCachedBalances: active.some(account => account.balance_source === "cached") };
}

export function OverviewAccountChart({ accounts, loading, error, onRetry, onOpen, onAccount }: {
  accounts: LedgerAccount[]; loading: boolean; error: string | null; onRetry: () => void; onOpen: () => void; onAccount?: (id: string) => void;
}) {
  const limit = useSyncExternalStore(subscribe, capacity, () => 3);
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const { visible, remaining, net, positive, other, safe, hasChart, hasNegative, slices, count, hasCachedBalances } =
    useMemo(() => accountDistribution(accounts, limit), [accounts, limit]);
  const chart = useRef<HTMLDivElement>(null);
  const { progress } = useOverviewEntrance(chart, !loading && !error && hasChart, 1300, true, 0, "account-chart");
  const animatedNet = useAnimatedNumber("account-chart:net", !loading && !error && safe ? Number(net) : undefined, progress);
  const selectedId = hovered ?? focused;
  const selected = visible.find(a => a.id === selectedId);
  const otherSelected = selectedId === OTHER_ID && other > 0n && hasChart;
  const highlighted = Boolean(selected || otherSelected);
  const amount = safe ? formatPaisa(Number(net)) : "—";
  const share = (value: number) => {
    if (value === 0) return "0%";
    return hasChart && value > 0 ? `${Math.round(value / Number(positive) * 100)}%` : "—";
  };
  const basis = hasNegative ? "positive balances" : "total";
  const selectedBalance = selected?.balance_paisa ?? (otherSelected ? Number(other) : undefined);
  const displayValue = selectedBalance === undefined ? amount : formatPaisa(selectedBalance);
  const sub = selectedBalance === undefined ? null
    : selectedBalance < 0 ? "Negative balance"
    : hasChart || selectedBalance === 0 ? `${share(selectedBalance)} of ${basis}`
    : "Balance distribution unavailable";
  const animatedValue = !highlighted && animatedNet !== undefined ? formatPaisa(animatedNet) : displayValue;
  const prefix = animatedValue.match(/^[^\d+−-]+\s/)?.[0] ?? "";
  const centerValue = animatedValue.slice(prefix.length);
  const open = (id: string) => {
    if (id === OTHER_ID) onOpen();
    else if (onAccount) onAccount(id);
    else setFocused(id);
  };
  const interactions = (id: string) => ({
    onMouseEnter: () => setHovered(id),
    onMouseLeave: () => setHovered(null),
    onFocus: () => { setHovered(null); setFocused(id); },
    onBlur: () => setFocused(null),
    onClick: () => open(id),
  });
  let cumulative = 0;
  return <section className="overview-panel overview-account-chart ab-card" aria-label="Account balances" aria-busy={loading} data-active={highlighted ? "" : undefined}>
    <header className="overview-panel-head">
      <h2>Account balances</h2>
      <button type="button" className="overview-link" onClick={onOpen} aria-label="View all accounts">
        Accounts <ArrowUpRight size={13} aria-hidden="true" />
      </button>
    </header>
    {!loading && !error && hasCachedBalances && <p role="status" className="ab-note">Last saved account balances</p>}
    {loading ? <LoadingShape kind="donut" label="Loading accounts…" />
      : error || !safe ? <p className="overview-state"><span aria-label="Account balances unavailable">—</span> <button type="button" aria-label="Retry accounts" className="overview-link" onClick={onRetry}>Retry</button></p>
      : !count ? <div className="clarity-chart-empty"><WalletCards size={28} aria-hidden="true" /><strong>No active accounts.</strong></div>
      : <>
        <div className="ab-chart" ref={chart}>
          <svg viewBox="0 0 200 200" role="group" aria-label={`Positive account balance distribution. Total balance: ${amount}.`}>
            <circle cx="100" cy="100" r={RADIUS} fill="none" stroke="var(--line)" strokeWidth="14" />
            {hasChart && slices.map(slice => {
              const slot = slice.value / Number(positive) * CIRCUMFERENCE;
              // Round caps require room. Very small balances use a butt cap so
              // their segments do not exaggerate or overlap a neighboring slice.
              const rounded = slot > 19;
              const gap = slices.length === 1 ? 0 : rounded ? 19 : Math.min(2, slot * .3);
              const start = cumulative + gap / 2;
              cumulative += slot;
              const length = Math.max(0,slot - gap);
              const shown = Math.min(length, Math.max(0, progress * CIRCUMFERENCE - start));
              return <circle key={slice.id} className={`ab-arc${selectedId === slice.id ? " is-active" : ""}`}
                cx="100" cy="100" r={RADIUS} transform={`rotate(${-90 + start / CIRCUMFERENCE * 360} 100 100)`}
                stroke={slice.color} strokeLinecap={rounded ? "round" : "butt"} strokeDasharray={`${shown} ${CIRCUMFERENCE}`}
                visibility={shown > 0 ? "visible" : "hidden"} tabIndex={0} role="button"
                aria-label={`${slice.name}, ${slice.formatted}, ${share(slice.value)} of ${basis}`}
                {...interactions(slice.id)}
                onKeyDown={event => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  open(slice.id);
                }} />;
            })}
          </svg>
          <div className="ab-center">
            <span className="ab-center-label">{selected?.name || (otherSelected ? "Other accounts" : "Total balance")}</span>
            <div className="ab-center-amount" style={{ "--digits": displayValue.length } as CSSProperties}>
              {prefix && <small aria-hidden="true">{prefix}</small>}
              <strong className="ab-center-value" aria-label={displayValue}>{centerValue}</strong>
            </div>
            {sub ? <span className="ab-center-sub">{sub}</span>
              : <span>{count} {count === 1 ? "account" : "accounts"}</span>}
          </div>
        </div>
        {hasNegative && hasChart && <p className="ab-note">Chart shows positive balances only.</p>}
        {positive > BigInt(Number.MAX_SAFE_INTEGER) && <p className="ab-note">Balance distribution unavailable; signed balances are listed below.</p>}
        <ul className="ab-list" aria-label="Current balances by account">
          {visible.map(account => {
            const empty = account.balance_paisa === 0;
            const negative = account.balance_paisa < 0;
            const percent = share(account.balance_paisa);
            return <li key={account.id} data-long={account.formatted.length > 16}>
              <button type="button" className={`ab-row${empty ? " is-empty" : ""}${selectedId === account.id ? " is-active" : ""}`}
                style={{ "--c": account.color } as CSSProperties} {...interactions(account.id)}>
                <i className="ab-dot" aria-hidden="true" />
                <span className="ab-name">{account.name}</span>
                <span className="ab-pct" aria-label={negative ? "Negative balance" : `${percent} of ${basis}`}>{percent}</span>
                <strong className="ab-amt" data-negative={negative}>{account.formatted}</strong>
              </button>
            </li>;
          })}
        </ul>
        {remaining.length > 0 && <button type="button" className={`overview-link ab-more${otherSelected ? " is-active" : ""}`} {...interactions(OTHER_ID)}>
          View {remaining.length} more accounts
        </button>}
      </>}
  </section>;
}
