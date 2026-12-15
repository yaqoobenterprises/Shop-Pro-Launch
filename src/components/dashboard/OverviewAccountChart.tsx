import { LoadingShape } from "../common/LoadingShape";
import { accountColorIndex, accountColorSlots } from "../../lib/accountColors";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { ArrowUpRight, WalletCards } from "lucide-react";
import type { LedgerAccount } from "../../types/ledger";
import { formatPaisa } from "../../lib/money";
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

function useSweep(enabled: boolean) {
  const chart = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(1);
  const entered = useRef(false);
  useEffect(() => {
    const target = chart.current;
    if (!enabled || !target || typeof IntersectionObserver === "undefined" || typeof requestAnimationFrame === "undefined") {
      setProgress(1); return;
    }
    if (entered.current) { setProgress(1); return; }
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (media?.matches) { setProgress(1); return; }
    let frame = 0;
    setProgress(0);
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer?.disconnect();
      let start: number | undefined;
      const tick = (now: number) => {
        start ??= now;
        const t = Math.min(1, (now - start) / 1300);
        setProgress(1 - Math.pow(1 - t, 3));
        if (t < 1) frame = requestAnimationFrame(tick);
        else entered.current = true;
      };
      frame = requestAnimationFrame(tick);
    }, { threshold: .4 });
    const finish = () => { cancelAnimationFrame(frame); observer.disconnect(); entered.current = true; setProgress(1); };
    observer.observe(target);
    const preferenceChanged = () => { if (media?.matches) finish(); };
    media?.addEventListener?.("change", preferenceChanged);
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); media?.removeEventListener?.("change", preferenceChanged); };
  }, [enabled]);
  return { chart, progress };
}

export function OverviewAccountChart({ accounts, loading, error, onRetry, onOpen, onAccount }: {
  accounts: LedgerAccount[]; loading: boolean; error: string | null; onRetry: () => void; onOpen: () => void; onAccount?: (id: string) => void;
}) {
  const limit = useSyncExternalStore(subscribe, capacity, () => 3);
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const slots = accountColorSlots(accounts.map(account => account.id));
  const color = (id: string) => `var(--ab-seg-${slots.get(id) ?? accountColorIndex(id)})`;
  const active = accounts.filter(account => account.is_active && account.balance_source !== "pending");
  const valid = active.every(account => Number.isSafeInteger(account.balance_paisa));
  const ordered = [...active].sort((a,b) => b.balance_paisa - a.balance_paisa || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const visible = ordered.slice(0, limit);
  const remaining = ordered.slice(limit);
  const net = valid ? active.reduce((sum,a) => sum + BigInt(a.balance_paisa), 0n) : 0n;
  const positive = valid ? active.reduce((sum,a) => sum + BigInt(Math.max(a.balance_paisa,0)), 0n) : 0n;
  const other = valid ? remaining.reduce((sum,a) => sum + BigInt(Math.max(a.balance_paisa,0)), 0n) : 0n;
  const safe = valid && net <= BigInt(Number.MAX_SAFE_INTEGER) && net >= BigInt(Number.MIN_SAFE_INTEGER);
  const hasChart = safe && positive > 0n && positive <= BigInt(Number.MAX_SAFE_INTEGER);
  const hasNegative = active.some(a => a.balance_paisa < 0);
  const slices = visible.filter(a => a.balance_paisa > 0).map(a => ({ id:a.id, name:a.name, value:a.balance_paisa, color:color(a.id) }));
  if (hasChart && other > 0n) slices.push({id:OTHER_ID,name:"Other accounts",value:Number(other),color:"var(--ab-seg-other)"});
  const { chart, progress } = useSweep( !loading && !error && hasChart);
  const selectedId = hovered ?? focused;
  const selected = visible.find(a => a.id === selectedId);
  const otherSelected = selectedId === OTHER_ID && other > 0n && hasChart;
  const highlighted = Boolean(selected || otherSelected);
  const amount = safe ? formatPaisa(Number(net)) : "—";
  const share = (value:number) => hasChart && value >= 0 ? `${Math.round(value / Number(positive) * 100)}%` : "—";
  const displayValue = selected ? formatPaisa(selected.balance_paisa) : otherSelected ? formatPaisa(Number(other)) : amount;
  const sub = selected ? selected.balance_paisa < 0 ? "Negative balance" : hasChart ? `${share(selected.balance_paisa)} of ${hasNegative ? "positive balances" : "total"}` : "No positive balances"
    : otherSelected ? `${share(Number(other))} of ${hasNegative ? "positive balances" : "total"}`
    : null;
  // Intermediate count-up frames are whole currency units; the settled balance stays exact.
  const animatedValue = !highlighted && hasChart && progress < 1
    ? formatPaisa(Math.trunc(Math.round(Number(net) * progress) / 100) * 100)
    : displayValue;
  const centerValue = animatedValue.replace(/^Rs\s+/, "");
  let cumulative = 0;
  return <section className="overview-panel overview-account-chart ab-card" aria-label="Account balances" aria-busy={loading} data-active={highlighted ? "" : undefined}>
    <header className="ab-head"><h2 className="ab-title">Account balances</h2><button type="button" className="ab-link" onClick={onOpen} aria-label="View all accounts">Accounts <ArrowUpRight size={13} aria-hidden="true" /></button></header>
    {!loading && !error && active.some(account => account.balance_source === "cached") && <p role="status" className="ab-note">Last saved account balances</p>}
    {loading ? <LoadingShape kind="donut" label="Loading accounts…" />
      : error || !safe ? <p className="overview-state" role="alert">{error || "Account balances unavailable."} <button type="button" className="overview-link" onClick={onRetry}>Retry accounts</button></p>
      : !active.length ? <div className="clarity-chart-empty"><WalletCards size={28} aria-hidden="true" /><strong>No active accounts.</strong></div>
      : <>
        <div className="ab-chart" ref={chart}>
          <svg viewBox="0 0 200 200" role="img" aria-label={`Positive account balance distribution. Total balance: ${amount}.`}>
            {hasChart && slices.map(slice => {
              const slot = slice.value / Number(positive) * CIRCUMFERENCE;
              // Round caps require room. Very small balances use a butt cap so
              // their segments do not exaggerate or overlap a neighboring slice.
              const rounded = slot > 33 || slices.length === 1;
              const gap = slices.length === 1 ? 0 : rounded ? 19 : Math.min(2, slot * .3);
              const start = cumulative + gap / 2;
              cumulative += slot;
              const length = Math.max(0,slot - gap);
              const shown = Math.min(length,Math.max(0,progress * CIRCUMFERENCE - start));
              return <circle key={slice.id} className={`ab-arc${selectedId === slice.id ? " is-active" : ""}`}
                cx="100" cy="100" r={RADIUS} transform={`rotate(${-90 + start / CIRCUMFERENCE * 360} 100 100)`}
                stroke={slice.color} strokeLinecap={rounded ? "round" : "butt"} strokeDasharray={`${shown} ${CIRCUMFERENCE}`}
                visibility={shown > 0 ? "visible" : "hidden"} onMouseEnter={() => setHovered(slice.id)} onMouseLeave={() => setHovered(null)}
                onClick={() => { if(slice.id === OTHER_ID) onOpen(); else if(onAccount) onAccount(slice.id); else setHovered(slice.id); }} />;
            })}
          </svg>
          <div className="ab-center">
            <span className="ab-center-label">{selected?.name || (otherSelected ? "Other accounts" : "Total balance")}</span>
            <strong className="ab-center-value" data-long={displayValue.replace(/^Rs\s+/, "").length > 11 ? "" : undefined} aria-label={displayValue}>{centerValue}</strong>
            {sub && <span className="ab-center-sub">{sub}</span>}
          </div>
        </div>
        {hasNegative && hasChart && <p className="ab-note">Chart shows positive balances only.</p>}
        {positive > BigInt(Number.MAX_SAFE_INTEGER) && <p className="ab-note">Balance distribution unavailable; signed balances are listed below.</p>}
        <ul className="ab-list" aria-label="Current balances by account">{visible.map(account => <li key={account.id}>
          <button type="button" className={`ab-row${account.balance_paisa === 0 ? " is-empty" : ""}${selectedId === account.id ? " is-active" : ""}`}
            style={{"--c":color(account.id)} as CSSProperties} title={account.name}
            onMouseEnter={() => setHovered(account.id)} onMouseLeave={() => setHovered(null)}
            onFocus={() => setFocused(account.id)} onBlur={() => setFocused(null)}
            onClick={() => { if(onAccount) onAccount(account.id); else setFocused(account.id); }}>
            <i className="ab-dot" aria-hidden="true"/><span className="ab-name">{account.name}</span>
            <span className="ab-pct" aria-label={account.balance_paisa < 0 ? "Negative balance" : `${share(account.balance_paisa)} share of positive balances`}>{account.balance_paisa === 0 ? "0%" : share(account.balance_paisa)}</span>
            <strong className="ab-amt" data-negative={account.balance_paisa < 0}>{formatPaisa(account.balance_paisa)}</strong>
          </button>
        </li>)}</ul>
        {remaining.length > 0 && <button type="button" className="ab-link ab-more" onClick={onOpen}
          onMouseEnter={() => setHovered(OTHER_ID)} onMouseLeave={() => setHovered(null)} onFocus={() => setFocused(OTHER_ID)} onBlur={() => setFocused(null)}>
          View {remaining.length} more {remaining.length === 1 ? "account" : "accounts"}
        </button>}
      </>}
  </section>;
}
