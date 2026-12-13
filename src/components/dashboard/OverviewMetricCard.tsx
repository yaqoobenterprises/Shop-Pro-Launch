import React from "react";
import type { LucideIcon } from "lucide-react";
import { MetricSparkline } from "./MetricSparkline";
import { FinancialMetric, type FinancialMetricState } from "../common/FinancialMetric";
import { formatPaisa } from "../../lib/money";

interface OverviewMetricCardProps {
  label: string;
  scope?: string;
  amountPaisa: number;
  icon: LucideIcon;
  state: FinancialMetricState;
  previous?: number;
  trend?: number[];
  tone?: "default" | "positive" | "negative";
}

/** A source-backed metric: never turn missing financial data into a fabricated zero. */
export const OverviewMetricCard: React.FC<OverviewMetricCardProps> = ({
  label,
  scope,
  amountPaisa,
  icon: Icon,
  state,
  tone = "default", previous, trend,
}) => (
  <FinancialMetric label={label} amountPaisa={amountPaisa} icon={Icon} state={state} detail={scope}
    tone={tone === "positive" ? "income" : tone === "negative" ? "expense" : "default"}>
    {previous !== undefined && Number.isSafeInteger(previous) && <>
      <small>Previous {formatPaisa(previous)}</small>
      <span className="sp-metric-trend">{previous === 0 ? (amountPaisa === 0 ? "No change" : "No prior activity") : <><b>{amountPaisa >= previous ? "+" : ""}{((amountPaisa - previous) / Math.abs(previous) * 100).toFixed(1)}%</b> vs previous period</>}</span>
    </>}
    {trend && trend.length > 1 && <MetricSparkline values={trend} label={label} tone={tone} />}
  </FinancialMetric>
);
