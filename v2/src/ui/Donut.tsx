import { useId, useState } from "react";
import { formatMoney } from "../lib/money";
import { Empty } from "./Empty";
export function Donut({
  items,
  label = "Total",
}: {
  items: { label: string; paisa: number; onSelect?: () => void }[];
  label?: string;
}) {
  const id = useId(),
    [hot, setHot] = useState<number | null>(null),
    positive = items.filter((i) => i.paisa > 0),
    total = positive.reduce((sum, i) => sum + i.paisa, 0);
  if (!positive.length) return <Empty title="No balance yet" />;
  formatMoney(total); // Reject an unsafe total before rendering financial figures.
  const circumference = 2 * Math.PI * 52;
  let offset = 0;
  const active = hot === null ? undefined : positive[hot];
  return (
    <figure className="donut-layout" style={{ margin: 0 }}>
      <div className="donut-figure">
        <svg
          viewBox="0 0 120 120"
          role="img"
          aria-labelledby={`${id}-title ${id}-summary`}
        >
          <title id={`${id}-title`}>{label}</title>
          <desc id={`${id}-summary`}>
            {positive
              .map((i) => `${i.label}: ${formatMoney(i.paisa, { rs: true })}`)
              .join("; ")}
          </desc>
          <circle
            cx="60"
            cy="60"
            r="52"
            stroke="var(--surface-3)"
            strokeWidth="7"
            fill="none"
          />
          {positive.map((item, i) => {
            const length = (item.paisa / total) * circumference,
              rotation = -90 + (offset / circumference) * 360;
            offset += length;
            return (
              <circle
                key={item.label}
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke={i % 2 ? "var(--chart-out)" : "var(--chart-in)"}
                strokeWidth="7"
                strokeDasharray={`${Math.max(0.5, length - (positive.length > 1 ? 3 : 0))} ${circumference}`}
                transform={`rotate(${rotation} 60 60)`}
                opacity={hot !== null && hot !== i ? 0.35 : 1}
                onClick={item.onSelect}
              />
            );
          })}
        </svg>
        <div className="donut-center">
          <span className="meta">{active?.label ?? label}</span>
          <strong className="number">
            {formatMoney(active?.paisa ?? total, { rs: true })}
          </strong>
        </div>
      </div>
      <figcaption className="donut-legend">
        {positive.map((item, i) => (
          <button
            key={item.label}
            className="button ghost spread"
            type="button"
            onClick={item.onSelect}
            onPointerEnter={() => setHot(i)}
            onPointerLeave={() => setHot(null)}
            onFocus={() => setHot(i)}
            onBlur={() => setHot(null)}
          >
            <span className="row">
              <i
                className="donut-key"
                style={{
                  background: i % 2 ? "var(--chart-out)" : "var(--chart-in)",
                }}
              />
              {item.label}
            </span>
            <span className="number">{formatMoney(item.paisa)}</span>
          </button>
        ))}
      </figcaption>
      {active && (
        <span role="tooltip" className="sr-only">
          {active.label} {formatMoney(active.paisa, { rs: true })}
        </span>
      )}
    </figure>
  );
}
