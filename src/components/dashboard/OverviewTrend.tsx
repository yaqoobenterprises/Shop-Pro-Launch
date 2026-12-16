import { LoadingShape } from "../common/LoadingShape";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { ReportTrendBucket } from "../../lib/reportAnalytics";
import { ChartNoAxesColumn, ChartNoAxesCombined, ChartLine, TrendingUp } from "lucide-react";
import { exactMoney as exact } from "../charts/echartsOptions";
import { smoothPath } from "./overviewPresentation";
import { loadPeriodAnalytics } from "../../services/periodAnalyticsService";
import { formatDisplayDate } from "../../lib/dates";
import { useWorkspaceReadCache } from "../../context/WorkspaceReadCache";

export function useDailyOverviewTrend(date: string | null, version: number) {
  const [request, setRequest] = useState(0);
  const [state, setState] = useState<{ key: string; rows?: ReportTrendBucket[]; error?: boolean }>();
  const key = `${date}:${version}:${request}`;
  useEffect(() => {
    if (!date || version === 0) return;
    const from = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(from.getTime())) return;
    from.setUTCDate(from.getUTCDate() - 6);
    let active = true;
    void loadPeriodAnalytics({ startDate: from.toISOString().slice(0, 10), endDate: date })
      .then(result => { if (active) setState({ key, rows: result.trend }); })
      .catch(() => { if (active) setState({ key, error: true }); });
    return () => { active = false; };
  }, [date, key, version]);
  return { ...(state?.key === key ? state : {}), retry: () => setRequest(value => value + 1) };
}

export function OverviewTrend({ rows, loading, unavailable, onRetry, range, animateEntrance = true }: {
  rows: ReportTrendBucket[]; loading: boolean; unavailable: boolean;
  onRetry: () => void; range: string; animateEntrance?: boolean;
}) {
  return <section className="overview-panel overview-trend" aria-label="Income & expenses">
    <div className="overview-panel-head"><h2>Income &amp; expenses</h2></div>
    {loading ? <LoadingShape kind="chart" label="Loading trend…" />
      : unavailable ? <div className="overview-chart-placeholder" role="status">
        <span aria-label="Trend unavailable">—</span><button className="overview-link" type="button" aria-label="Retry trend" onClick={onRetry}>Retry</button>
      </div> : <DailyChart rows={rows} range={range} animate={animateEntrance} />}
  </section>;
}

export function overviewTrendRange(rows: ReportTrendBucket[], fallback: string) {
  if (!rows.length) return fallback;
  return `${formatDisplayDate(rows[0].key)} – ${formatDisplayDate(rows[rows.length - 1].key)}`;
}

const modes = [
  { id: "bars", label: "Bars", Icon: ChartNoAxesColumn },
  { id: "lines", label: "Lines", Icon: ChartLine },
  { id: "net", label: "Net result", Icon: TrendingUp },
] as const;
type Mode = typeof modes[number]["id"];
const income = "var(--inc)", expense = "var(--exp)";
const netColor = (v: number) => v < 0 ? expense : income;

function ChartSwitch({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const group = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = group.current!;
    const active = el.querySelector<HTMLButtonElement>('[aria-pressed="true"]')!;
    const measure = () => {
      el.style.setProperty("--left", `${active.offsetLeft}px`);
      el.style.setProperty("--width", `${active.offsetWidth}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    observer?.observe(active);
    return () => observer?.disconnect();
  }, [mode]);
  return <div className="overview-chart-switch" ref={group} role="group" aria-label="Chart style">
    {modes.map(({ id, label, Icon }) => <button type="button" key={id} aria-pressed={mode === id} onClick={() => onChange(id)}>
      <Icon size={14} strokeWidth={1.7} aria-hidden="true" />{label}
    </button>)}
  </div>;
}

// Keep K ticks bounded even when a daily amount is near the safe integer limit.
function chartScale(rows: ReportTrendBucket[], net: boolean, width: number, height: number) {
  const values = net ? rows.map(r => r.net_profit_paisa) : rows.flatMap(r => [r.income_paisa, r.expense_paisa]);
  const k = 100_000; // 1,000 major units, in paisa
  const low = Math.min(0, ...values), high = Math.max(0, ...values);
  const interval = Math.max(1, (high - low) / k / 7);
  const power = 10 ** Math.floor(Math.log10(interval));
  const step = ([1, 2, 5, 10].find(n => n * power >= interval) ?? 10) * power;
  const first = Math.floor(low / k / step), last = Math.max(1, Math.ceil(high / k / step));
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
  const left = Math.max(40, 20 + 8 * Math.max(...ticks.map(v => String(v).length)));
  const top = 10, bottom = height - 28, right = width - 8;
  const slot = (right - left) / rows.length;
  const x = (i: number) => left + slot * (i + .5);
  const y = (v: number) => bottom - (v / k / step - first) / (last - first) * (bottom - top);
  return { ticks, k, left, right, top, bottom, slot, x, y };
}

type Selection = { index: number; top: number };
function DailyPlot({ rows, range, mode, animate }: {
  rows: ReportTrendBucket[]; range: string; mode: Mode; animate: boolean;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const description = useId();
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const [selection, select] = useState<Selection | null>(null);
  useLayoutEffect(() => {
    const el = plot.current!;
    const measure = () => setSize(current => current.width === el.clientWidth && current.height === el.clientHeight
      ? current : { width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    if (!observer) window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); if (!observer) window.removeEventListener("resize", measure); };
  }, []);
  useEffect(() => {
    const outside = (event: globalThis.PointerEvent) => {
      if (!plot.current?.contains(event.target as Node)) select(null);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, []);
  const net = mode === "net", lines = mode === "lines";
  const { ticks, k, left, right, top, bottom, slot, x, y } = useMemo(() => chartScale(rows, net, width, height), [rows, net, width, height]);
  const index = selection?.index ?? -1;
  const row = rows[index];
  const stride = Math.max(1, Math.ceil(40 / Math.max(slot, 1)));
  useLayoutEffect(() => {
    const el = tip.current;
    if (!el || !selection) return;
    const cx = left + (selection.index + .5) * slot;
    const px = cx > width / 2 ? cx - el.offsetWidth - 14 : cx + 14;
    el.style.left = `${Math.max(0, Math.min(width - el.offsetWidth, px))}px`;
    el.style.top = `${Math.max(4, Math.min(height - el.offsetHeight - 4, selection.top - el.offsetHeight / 2))}px`;
  }, [selection, width, height, left, slot, row]);

  function point(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const i = Math.floor((event.clientX - bounds.left - left) / slot);
    select({ index: Math.max(0, Math.min(rows.length - 1, i)), top: event.clientY - bounds.top });
  }
  function navigate(event: KeyboardEvent) {
    const last = rows.length - 1;
    switch (event.key) {
      case "ArrowLeft": select({ index: index < 0 ? last : Math.max(0, index - 1), top: height / 2 }); break;
      case "ArrowRight": select({ index: Math.min(last, index + 1), top: height / 2 }); break;
      case "Home": select({ index: 0, top: height / 2 }); break;
      case "End": select({ index: last, top: height / 2 }); break;
      case "Escape": select(null); break;
      default: return;
    }
    event.preventDefault();
  }

  function bar(i: number, value: number, color: string, side: number) {
    if (!value) return null;
    const w = net ? Math.min(22, slot * .5) : Math.min(18, slot * .3);
    const offset = side * (w / 2 + Math.min(slot * .1, 1.5));
    return <rect key={side} className="overview-bar" fill={color} x={x(i) + offset - w / 2}
      y={Math.min(y(value), y(0))} width={w} height={Math.abs(y(0) - y(value))} rx="4"
      style={{ transformOrigin: value < 0 ? "top" : "bottom", animationDelay: `${i * 28}ms` }} />;
  }
  function curve(key: "income_paisa" | "expense_paisa", color: string) {
    if (rows.length === 1) return <circle cx={x(0)} cy={y(rows[0][key])} r="4" fill={color} />;
    return <path className="overview-line" pathLength="1" stroke={color}
      d={smoothPath(rows.map((r, i) => [x(i), y(r[key])]))} />;
  }
  const amounts = row && [
    { label: "Income", color: income, value: row.income_paisa },
    { label: "Expenses", color: expense, value: row.expense_paisa },
    { label: "Net", color: netColor(row.net_profit_paisa), value: row.net_profit_paisa },
  ];
  return <div className="overview-plot" ref={plot} tabIndex={0} role="img" aria-describedby={description}
    aria-label={`Cash flow · ${range}. Use arrow keys to explore exact values.`} data-animate={animate}
    onKeyDown={navigate} onBlur={() => select(null)}
    onPointerDown={point} onPointerMove={event => { if (event.pointerType !== "touch") point(event); }}
    onPointerLeave={event => { if (event.pointerType !== "touch") select(null); }} onPointerCancel={() => select(null)}>
    {slot > 0 && height > 38 && <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {ticks.map(v => <g key={v}>
        <line className={v ? "overview-grid" : "overview-zero"} x1={left} x2={right} y1={y(v * k)} y2={y(v * k)} />
        <text x={left - 10} y={y(v * k) + 4} textAnchor="end">{v ? `${v}K` : 0}</text>
      </g>)}
      {rows.map((r, i) => i % stride === 0 && <text key={r.key} x={x(i)} y={height - 6} textAnchor="middle">{r.label}</text>)}
      <g>{lines ? <>{curve("income_paisa", income)}{curve("expense_paisa", expense)}</>
        : rows.map((r, i) => <g key={r.key}>{net ? bar(i, r.net_profit_paisa, netColor(r.net_profit_paisa), 0)
          : [bar(i, r.income_paisa, income, -1), bar(i, r.expense_paisa, expense, 1)]}</g>)}</g>
      {row && <g>
        <line className="overview-guide" x1={x(index)} x2={x(index)} y1={top} y2={bottom} />
        {(lines || net) && (net ? amounts.slice(2) : amounts.slice(0, 2)).map(({ label, value, color }) =>
          <circle key={label} cx={x(index)} cy={y(value)} r="5" fill={color} stroke="var(--card)" strokeWidth="3" />)}
      </g>}
    </svg>}
    {row && <div ref={tip} role="tooltip" className="overview-tip">
      <b>{row.label}<span>{modes.find(m => m.id === mode)?.label}</span></b>
      {amounts.map(({ label, value, color }) => <div key={label}>
        <span><i style={{ background: color }} />{label}</span><strong>{exact(value)}</strong>
      </div>)}
    </div>}
    <span id={description} className="sr-only" aria-live="polite">{row
      ? `${row.title} · ${amounts.map(a => `${a.label} ${exact(a.value)}`).join(" · ")}` : "Select a date"}</span>
  </div>;
}

function DailyChart({ rows, range, animate }: { rows: ReportTrendBucket[]; range: string; animate: boolean }) {
  const cache = useWorkspaceReadCache();
  const [mode, setMode] = useState<Mode>("bars");
  const [entrance, setEntrance] = useState(() => animate && !cache?.presentation.has(`trend:${range}`));
  const activity = rows.some(r => r.income_paisa || r.expense_paisa || r.net_profit_paisa);
  useEffect(() => { if (activity) cache?.presentation.set(`trend:${range}`, true); }, [cache, range, activity]);
  if (rows.some(r => ![r.income_paisa, r.expense_paisa, r.net_profit_paisa].every(Number.isSafeInteger))) {
    return <p role="status">Chart amounts unavailable.</p>;
  }
  return <>
    {!activity ? <div className="clarity-chart-empty"><ChartNoAxesCombined size={28} aria-hidden="true" />
      <strong>No income or expenses for this period.</strong></div> : <>
      <div className="overview-tools">
        <div className="overview-legend">
          <span><i style={{ background: income }} />{mode === "net" ? "Positive" : "Income"}</span>
          <span><i style={{ background: expense }} />{mode === "net" ? "Negative" : "Expenses"}</span>
        </div>
        <ChartSwitch mode={mode} onChange={next => { setMode(next); setEntrance(true); }} />
      </div>
      <DailyPlot key={mode} rows={rows} range={range} mode={mode} animate={entrance} />
    </>}
    {rows.length > 0 && <div className="sr-only" role="region" aria-label={`Exact cash flow data for ${range}`}>
      <table><caption>Exact chart amounts for {range}</caption>
        <thead><tr><th scope="col">Date</th><th scope="col">Income</th><th scope="col">Expenses</th><th scope="col">Net result</th></tr></thead>
        <tbody>{rows.map(r => {
          const inc = exact(r.income_paisa), exp = exact(r.expense_paisa), net = exact(r.net_profit_paisa);
          return <tr key={r.key}><th scope="row">{r.title}</th>
            <td>{inc}</td>
            <td>{exp}</td>
            <td>{net}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
  </>;
}
