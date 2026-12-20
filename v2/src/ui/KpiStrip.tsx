import type { CSSProperties, ReactNode } from "react";
import { formatMoney } from "../lib/money";
export function KpiStrip({
  cells,
}: {
  cells: ({ label: string; meta: string; tone?: "pos" | "neg"; href?: string } & ({ paisa: number; value?: never } | { value: ReactNode; paisa?: never }))[];
}) {
  if (cells.length < 2 || cells.length > 4)
    throw new RangeError("Choose 2–4 KPI cells");
  return (
    <div
      className="card kpi-strip"
      style={{ "--cells": cells.length } as CSSProperties}
    >
      {cells.map((c) => (
        <div key={c.label} className="kpi-cell">
          {c.href && <a href={c.href} className="kpi-link" aria-label={`View ${c.label.toLowerCase()}`} />}
          <span className="meta">{c.label}</span>
          <strong className={`figure number ${c.tone ? `tone-${c.tone}` : ""}`}>
            {c.value ?? formatMoney(c.paisa!, { rs: true })}
          </strong>
          <span className="meta">{c.meta}</span>
        </div>
      ))}
    </div>
  );
}
