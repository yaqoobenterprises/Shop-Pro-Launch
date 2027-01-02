import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { formatMoney } from "../../lib/money";

export type ChartRow = {
  label: string;
  title: string;
  sub: string;
  income: number;
  expense: number;
  net: number;
  now: boolean;
};
export type ChartMode = "bars" | "trend" | "net";
const MINUS = "−";

/** A round step for the y axis: 1, 2, 2.5 or 5 times a power of ten. Values are rupees. */
export function niceStep(range: number, count: number) {
  const raw = range / count || 1,
    p = 10 ** Math.floor(Math.log10(raw)),
    f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}
const rTop = (x: number, y: number, w: number, h: number, r: number) => {
  if (h <= 0.5) return "";
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};
const rBot = (x: number, y: number, w: number, h: number, r: number) => {
  if (h <= 0.5) return "";
  r = Math.min(r, w / 2, h);
  return `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w - r}Q${x + w},${y + h} ${x + w},${y + h - r}V${y}Z`;
};
/** Fritsch–Carlson monotone curve: smooth, and never dips below a point it passes (so never below zero). */
function monotone(pts: [number, number][]) {
  const n = pts.length;
  if (n < 2) return n ? `M${pts[0]![0]},${pts[0]![1]}` : "";
  const dx: number[] = [],
    m: number[] = [],
    t: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1]![0] - pts[i]![0];
    m[i] = (pts[i + 1]![1] - pts[i]![1]) / dx[i]!;
  }
  t[0] = m[0]!;
  t[n - 1] = m[n - 2]!;
  for (let i = 1; i < n - 1; i++)
    t[i] =
      m[i - 1]! * m[i]! <= 0
        ? 0
        : (3 * (dx[i - 1]! + dx[i]!)) /
          ((2 * dx[i]! + dx[i - 1]!) / m[i - 1]! + (dx[i]! + 2 * dx[i - 1]!) / m[i]!);
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i]! / 3;
    d += `C${pts[i]![0] + h},${pts[i]![1] + h * t[i]!} ${pts[i + 1]![0] - h},${pts[i + 1]![1] - h * t[i + 1]!} ${pts[i + 1]![0]},${pts[i + 1]![1]}`;
  }
  return d;
}
const rupees = (paisa: number) => paisa / 100;
const axis = (v: number) => `${v < 0 ? MINUS : ""}${Math.abs(v).toLocaleString("en-US")}`;

export function OverviewChart({
  rows,
  mode,
  unit,
  label,
}: {
  rows: ChartRow[];
  mode: ChartMode;
  unit: "day" | "week" | "month";
  label: string;
}) {
  const wrap = useRef<HTMLDivElement>(null),
    [size, setSize] = useState({ w: 0, h: 0 }),
    [idx, setIdx] = useState(-1),
    [said, setSaid] = useState("");
  useEffect(() => {
    const node = wrap.current;
    if (!node) return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e!.contentRect.width),
        h = Math.round(e!.contentRect.height);
      setSize(s => (s.w === w && s.h === h ? s : { w, h }));
    });
    ro.observe(node);
    return () => ro.disconnect();
  }, []);
  const W = Math.max(280, size.w),
    H = size.h || 252,
    pad = { l: 50, r: 8, t: 12, b: 28 },
    iw = W - pad.l - pad.r,
    ih = H - pad.t - pad.b;
  const n = rows.length,
    band = iw / Math.max(1, n);
  const inc = rows.map(r => rupees(r.income)),
    exp = rows.map(r => rupees(r.expense)),
    nets = rows.map(r => rupees(r.net));
  let yMin = 0,
    yMax: number,
    step: number;
  if (mode === "net") {
    const lo = Math.min(0, ...nets),
      hi = Math.max(0, ...nets);
    step = niceStep(hi - lo, 4);
    yMin = Math.floor(lo / step) * step;
    yMax = Math.ceil(hi / step) * step || step;
  } else {
    const hi = Math.max(0, ...inc, ...exp);
    step = niceStep(hi, 4);
    yMax = Math.ceil(hi / step) * step || step;
  }
  const y = (v: number) => pad.t + ih - ((v - yMin) / (yMax - yMin)) * ih,
    cx = (i: number) => pad.l + band * i + band / 2;
  // Labels need about 52px each; on a narrow card show every second, third or fourth one, always ending on the latest.
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 52))));
  const grid: number[] = [];
  for (let v = yMin; v <= yMax + step / 1000; v += step) grid.push(v);
  const show = (i: number) => {
    setIdx(i);
  };
  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = Math.max(0, Math.min(n - 1, idx < 0 ? n - 1 : idx + (e.key === "ArrowRight" ? 1 : -1))),
      r = rows[next]!;
    setIdx(next);
    setSaid(
      `${r.title}: income ${formatMoney(r.income, { rs: true })}, expenses ${formatMoney(r.expense, { rs: true })}, ${r.net < 0 ? "loss" : "profit"} ${formatMoney(r.net, { rs: true })}.`,
    );
  };
  const totalIn = rows.reduce((s, r) => s + r.income, 0),
    totalOut = rows.reduce((s, r) => s + r.expense, 0);
  const summary = `${label}. Income ${formatMoney(totalIn, { rs: true })}, expenses ${formatMoney(totalOut, { rs: true })}, net ${formatMoney(totalIn - totalOut, { rs: true })}. Use the left and right arrow keys to read each ${unit}.`;
  // The marks are keyed by what they show, so they grow in again only when the data or style changes, never on hover.
  const sig = `${mode}:${rows.map(r => `${r.income}/${r.expense}`).join(",")}`;
  let marks: ReactNode = null;
  if (mode === "bars") {
    const gw = Math.min(band * 0.66, 30),
      bw = (gw - 3) / 2;
    marks = rows.map((_, i) => {
      const x0 = cx(i) - gw / 2;
      return (
        <g key={i} className={`bar-pair${idx === i ? " on" : ""}`}>
          <path
            className="bar"
            style={{ animationDelay: `${i * 28}ms` }}
            fill="var(--chart-in)"
            d={rTop(x0, y(inc[i]!), bw, y(0) - y(inc[i]!), 3)}
          />
          <path
            className="bar"
            style={{ animationDelay: `${80 + i * 28}ms` }}
            fill="var(--chart-out)"
            d={rTop(x0 + bw + 3, y(exp[i]!), bw, y(0) - y(exp[i]!), 3)}
          />
        </g>
      );
    });
  } else if (mode === "net") {
    const bw = Math.min(band * 0.52, 22);
    marks = nets.map((v, i) => {
      const x0 = cx(i) - bw / 2;
      return (
        <g key={i} className={`bar-pair${idx === i ? " on" : ""}`}>
          {v >= 0 ? (
            <path
              className="bar"
              style={{ animationDelay: `${i * 28}ms` }}
              fill="var(--accent)"
              d={rTop(x0, y(v), bw, y(0) - y(v), 3)}
            />
          ) : (
            <path
              className="bar down"
              style={{ animationDelay: `${i * 28}ms` }}
              fill="var(--neg)"
              d={rBot(x0, y(0), bw, y(v) - y(0), 3)}
            />
          )}
        </g>
      );
    });
  } else if (n) {
    const pi = inc.map((v, i) => [cx(i), y(v)] as [number, number]),
      pe = exp.map((v, i) => [cx(i), y(v)] as [number, number]),
      li = monotone(pi);
    marks = (
      <>
        <path
          className="trend-area"
          d={`${li}L${pi[n - 1]![0]},${y(0)}L${pi[0]![0]},${y(0)}Z`}
          fill="var(--accent)"
          fillOpacity=".08"
        />
        <path
          className="trend-line"
          pathLength={1}
          d={monotone(pe)}
          stroke="var(--chart-out)"
          strokeWidth={2}
        />
        <path className="trend-line" pathLength={1} d={li} stroke="var(--accent)" strokeWidth={2.25} />
        {idx >= 0 && (
          <>
            <circle
              cx={cx(idx)}
              cy={y(inc[idx]!)}
              r={4.5}
              fill="var(--surface)"
              stroke="var(--accent)"
              strokeWidth={2.5}
            />
            <circle
              cx={cx(idx)}
              cy={y(exp[idx]!)}
              r={4}
              fill="var(--surface)"
              stroke="var(--chart-out)"
              strokeWidth={2.5}
            />
          </>
        )}
      </>
    );
  }
  const r = idx >= 0 ? rows[idx] : undefined,
    avg = n ? totalIn / n : 0;
  const tipLeft =
    idx >= 0 ? (cx(idx) + 16 + 214 + 6 <= W ? cx(idx) + 16 : Math.max(0, cx(idx) - 214 - 16)) : 0;
  return (
    <div className="chart-wrap" ref={wrap}>
      {size.w > 0 && (
        <svg
          key={sig}
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          tabIndex={0}
          role="img"
          aria-label={summary}
          className={idx >= 0 && mode !== "trend" ? "hovering" : ""}
          onPointerLeave={() => show(-1)}
          onBlur={() => show(-1)}
          onKeyDown={key}
        >
          {idx >= 0 && mode !== "trend" && (
            <rect
              className="hover-band"
              x={cx(idx) - band / 2 + 1}
              y={pad.t - 4}
              width={band - 2}
              height={ih + 8}
              rx={6}
            />
          )}
          {idx >= 0 && mode === "trend" && (
            <line className="cross" x1={cx(idx)} x2={cx(idx)} y1={pad.t} y2={pad.t + ih} />
          )}
          {grid.map(v => (
            <g key={v}>
              <line className={v === 0 ? "zero-l" : "grid-l"} x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} />
              <text className="ax" x={pad.l - 10} y={y(v) + 4} textAnchor="end">
                {axis(v)}
              </text>
            </g>
          ))}
          {rows.map(
            (row, i) =>
              (n - 1 - i) % every === 0 && (
                <text
                  key={i}
                  className={`ax${row.now ? " today" : ""}`}
                  x={cx(i)}
                  y={H - 8}
                  textAnchor="middle"
                >
                  {row.now
                    ? unit === "week"
                      ? "This week"
                      : unit === "month"
                        ? "This month"
                        : "Today"
                    : row.label}
                </text>
              ),
          )}
          {marks}
          {rows.map((_, i) => (
            <rect
              key={`hit${i}`}
              className="hit"
              x={pad.l + band * i}
              y={0}
              width={band}
              height={H}
              onPointerEnter={() => show(i)}
            />
          ))}
        </svg>
      )}
      {r && (
        <div className="chart-tip" style={{ left: tipLeft }} aria-hidden="true">
          <div className="tip-date">
            <strong>{r.title}</strong>
            <span>{r.sub}</span>
          </div>
          <div className="tip-row">
            <span>
              <i style={{ background: "var(--chart-in)" }} />
              Income
            </span>
            <b>{formatMoney(r.income, { rs: true })}</b>
          </div>
          <div className="tip-row">
            <span>
              <i style={{ background: "var(--chart-out)" }} />
              Expenses
            </span>
            <b>{formatMoney(r.expense, { rs: true })}</b>
          </div>
          <div className={`tip-net${r.net < 0 ? " loss" : ""}`}>
            <span>{r.net < 0 ? "Loss" : "Profit"}</span>
            <b>{formatMoney(r.net, { rs: true })}</b>
          </div>
          <p className="tip-note">
            {r.income > 0 && (
              <>
                Kept <b>{Math.round((r.net / r.income) * 100)}%</b> of income.{" "}
              </>
            )}
            {avg
              ? (() => {
                  const vs = Math.round((rupees(r.income) / rupees(avg) - 1) * 100);
                  return vs === 0 ? (
                    `An average ${unit}.`
                  ) : (
                    <>
                      <b>
                        {vs > 0 ? "+" : MINUS}
                        {Math.abs(vs)}%
                      </b>{" "}
                      vs your average {unit}.
                    </>
                  );
                })()
              : null}
          </p>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  );
}
