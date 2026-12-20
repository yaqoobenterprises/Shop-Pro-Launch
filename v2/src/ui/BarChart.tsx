import { useEffect, useId, useRef, useState } from "react";
import { formatMoney } from "../lib/money";
import { Empty } from "./Empty";
export type ChartRow = { label: string; income: number; expense: number };
/** Round axis ticks (1, 2, 2.5 or 5 times a power of ten, in whole rupees) so the scale reads 0, 2,000, 4,000… */
export function niceScale(low: number, high: number, target = 4) {
  const raw = Math.max(high - low, 100) / target;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(100, [1, 2, 2.5, 5, 10].map(n => n * magnitude).find(n => n >= raw)!);
  const min = Math.floor(low / step) * step, max = Math.ceil(high / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Math.round(v));
  return { min, max, step, ticks };
}
function smooth(points: [number, number][]) {
  return points.map(([x, y], i) => {
    const previous = points[i - 1];
    return previous ? `C${(previous[0] + x) / 2} ${previous[1]},${(previous[0] + x) / 2} ${y},${x} ${y}` : `M${x} ${y}`;
  }).join(" ");
}
export function Chart({
  rows,
  label = "Income and expenses",
  mode = "bar",
}: {
  rows: ChartRow[];
  label?: string;
  mode?: "bar" | "line";
}) {
  const hasData = rows.some((r) => r.income || r.expense);
  const container = useRef<HTMLElement>(null),
    [width, setWidth] = useState(580);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const observer = new ResizeObserver(() =>
      setWidth(node.clientWidth || 580),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [rows.length, hasData]);
  const id = useId(),
    [hot, setHot] = useState<number | null>(null);
  if (!hasData) return <Empty title="No entries in this period" />;
  const { min, max, ticks } = niceScale(
    Math.min(...rows.flatMap((r) => [r.income, r.expense]), 0),
    Math.max(...rows.flatMap((r) => [r.income, r.expense]), 100),
  ),
    span = max - min || 1;
  const y = (value: number) => 180 - ((value - min) / span) * 152,
    x = (i: number) => 64 + ((i + 0.5) * (width - 100)) / rows.length;
  const active = hot === null ? undefined : rows[hot];
  const labelEvery = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor((width - 100) / 64))));
  const barWidth = Math.max(1, Math.min(16, (width - 100) / rows.length / 2 - 2));
  return (
    <figure ref={container} className="chart" style={{ margin: 0 }}>
      <svg
        viewBox={`0 0 ${width} 216`}
        role="group"
        aria-labelledby={`${id}-title ${id}-summary`}
      >
        <title id={`${id}-title`}>{label}</title>
        <desc id={`${id}-summary`}>
          {rows
            .map(
              (r) =>
                `${r.label}: income ${formatMoney(r.income, { rs: true })}, expenses ${formatMoney(r.expense, { rs: true })}`,
            )
            .join("; ")}
        </desc>
        {ticks.map((value, i) => {
          return (
            <g key={i}>
              <line
                className="chart-grid"
                x1="64"
                x2={width - 28}
                y1={y(value)}
                y2={y(value)}
              />
              <text
                className="chart-axis number"
                x="56"
                y={y(value) + 4}
                textAnchor="end"
              >
                {Math.round(value / 100).toLocaleString("en-US")}
              </text>
            </g>
          );
        })}
        {mode === "line" &&
          (["income", "expense"] as const).map((key, index) => (
            <path
              key={key}
              d={smooth(rows.map((r, i) => [x(i), y(r[key])]))}
              stroke={index ? "var(--chart-out)" : "var(--chart-in)"}
              strokeWidth="2"
              fill="none"
            />
          ))}
        {rows.map((r, i) => (
          <g key={r.label}>
            {mode === "bar" &&
              (["income", "expense"] as const).map((key, j) => (
                <rect
                  key={key}
                  className="chart-bar"
                  x={x(i) + (j ? 1 : -barWidth - 1)}
                  y={Math.min(y(0), y(r[key]))}
                  width={barWidth}
                  height={Math.max(1, Math.abs(y(0) - y(r[key])))}
                  rx="6"
                  fill={j ? "var(--chart-out)" : "var(--chart-in)"}
                />
              ))}
            {mode === "line" &&
              (["income", "expense"] as const).map((key, j) => (
                <circle
                  key={key}
                  cx={x(i)}
                  cy={y(r[key])}
                  r="3"
                  fill={j ? "var(--chart-out)" : "var(--chart-in)"}
                />
              ))}
            <text x={x(i)} y="206" textAnchor="middle" className="chart-axis">
              {i === rows.length - 1 || (i % labelEvery === 0 && rows.length - 1 - i >= Math.ceil(labelEvery / 2)) ? r.label : ""}
            </text>
            <rect
              className="chart-hit"
              x={x(i) - (width - 100) / 2 / rows.length}
              width={(width - 100) / rows.length}
              y="20"
              height="168"
              tabIndex={0}
              role="button"
              aria-label={`${r.label}: income ${formatMoney(r.income, { rs: true })}, expenses ${formatMoney(r.expense, { rs: true })}`}
              onPointerEnter={() => setHot(i)}
              onPointerLeave={() => setHot(null)}
              onFocus={() => setHot(i)}
              onBlur={() => setHot(null)}
            />
          </g>
        ))}
      </svg>
      {active && (
        <div className="chart-tooltip" role="tooltip">
          <strong>{active.label}</strong>
          <div>Income · {formatMoney(active.income, { rs: true })}</div>
          <div>Expenses · {formatMoney(active.expense, { rs: true })}</div>
          <div>
            Net · {formatMoney(active.income - active.expense, { rs: true })}
          </div>
        </div>
      )}
    </figure>
  );
}
export function BarChart(props: { rows: ChartRow[]; label?: string }) {
  return <Chart {...props} />;
}
