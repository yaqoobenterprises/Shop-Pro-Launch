import { useState } from "react";
import { formatMoney } from "../../lib/money";
import { MoneyFigure } from "../../ui/MoneyFigure";
import { Link } from "../navigation";

export type FlowRow = { id: string; name: string; amount: number; href: string };
const IN = ["var(--in-1)", "var(--in-2)", "var(--in-3)", "var(--in-4)", "var(--in-5)"],
  OUT = ["var(--out-1)", "var(--out-2)", "var(--out-3)", "var(--out-4)"];
const R = 84,
  C = 2 * Math.PI * R;
const percent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

/** The one donut: where income came from, or where expenses went. Tones of one hue, never a rainbow.
 *  Five slices at most for income and four for expenses; anything smaller is folded into "Other". */
export function FlowDonut({ rows, direction }: { rows: FlowRow[]; direction: "in" | "out" }) {
  const [hot, setHot] = useState<number | null>(null);
  const tones = direction === "in" ? IN : OUT,
    max = tones.length;
  const sorted = rows.filter(r => r.amount > 0).sort((a, b) => b.amount - a.amount);
  const shown =
    sorted.length > max
      ? [
          ...sorted.slice(0, max - 1),
          {
            id: "other",
            name: "Other",
            amount: sorted.slice(max - 1).reduce((s, r) => s + r.amount, 0),
            href: "/profit",
          },
        ]
      : sorted;
  const total = shown.reduce((s, r) => s + r.amount, 0),
    gap = shown.length > 1 ? 3 : 0;
  if (!total)
    return (
      <p className="meta flow-empty">
        {direction === "in" ? "No income in this period yet." : "No expenses in this period."}
      </p>
    );
  let at = 0;
  const active = hot === null ? null : shown[hot]!;
  return (
    <div className={`money-body${hot !== null ? " hl" : ""}`}>
      <div
        className="donut"
        role="img"
        aria-label={`${direction === "in" ? "Income" : "Expenses"} by account: ${shown.map(r => `${r.name} ${formatMoney(r.amount, { rs: true })}`).join(", ")}`}
        onPointerLeave={() => setHot(null)}
      >
        <svg viewBox="0 0 220 220" aria-hidden="true">
          <circle className="track" cx="110" cy="110" r={R} strokeWidth="20" />
          {shown.map((r, i) => {
            const len = Math.max(0.5, (r.amount / total) * C - gap),
              offset = -at;
            at += (r.amount / total) * C;
            return (
              <circle
                key={`${direction}${r.id}`}
                className={`seg${hot === i ? " on" : ""}`}
                cx="110"
                cy="110"
                r={R}
                stroke={tones[i]}
                strokeWidth="20"
                strokeDasharray={`${len} ${C}`}
                strokeDashoffset={offset}
                style={{ animationDelay: `${i * 110}ms` }}
                onPointerEnter={() => setHot(i)}
              />
            );
          })}
        </svg>
        <div className="donut-mid">
          {active ? (
            <>
              <span className="k">{active.name}</span>
              <span className="v number">{formatMoney(active.amount, { rs: true })}</span>
              <span className="s">
                {percent(active.amount, total)}% of {direction === "in" ? "income" : "expenses"}
              </span>
            </>
          ) : (
            <>
              <span className="k">{direction === "in" ? "Came in" : "Went out"}</span>
              <span className="v number">
                <MoneyFigure paisa={total} />
              </span>
              <span className="s">
                {shown.length}{" "}
                {direction === "in"
                  ? shown.length === 1
                    ? "source"
                    : "sources"
                  : shown.length === 1
                    ? "kind of expense"
                    : "kinds of expense"}
              </span>
            </>
          )}
        </div>
      </div>
      <div className="legend" onPointerLeave={() => setHot(null)}>
        {shown.map((r, i) => (
          <Link
            key={r.id}
            className={`lrow${hot === i ? " on" : ""}`}
            href={r.href}
            onPointerEnter={() => setHot(i)}
            onFocus={() => setHot(i)}
            onBlur={() => setHot(null)}
          >
            <i className="key" style={{ background: tones[i] }} aria-hidden="true" />
            <span className="lrow-main">
              <span className="lrow-name">{r.name}</span>
              <span className="lrow-bar" aria-hidden="true">
                <i style={{ width: `${(r.amount / shown[0]!.amount) * 100}%`, background: tones[i] }} />
              </span>
            </span>
            <span className="lrow-amt number">{formatMoney(r.amount, { rs: true })}</span>
            <span className="lrow-pct number">{percent(r.amount, total)}%</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
