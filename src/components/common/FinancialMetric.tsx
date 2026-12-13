import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AnimatedAmount } from "./AnimatedAmount";

export type FinancialMetricState = "loading" | "ready" | "unavailable";
export type FinancialMetricTone = "default" | "income" | "expense";

export function FinancialMetric({ label, amountPaisa, icon: Icon, state, tone = "default", detail, children }: {
  label: string;
  amountPaisa: number;
  icon: LucideIcon;
  state: FinancialMetricState;
  tone?: FinancialMetricTone;
  detail?: string;
  children?: ReactNode;
}) {
  return <article className="sp-financial-metric" data-tone={tone}>
    <div className="sp-financial-metric__label"><span>{label}</span><Icon size={16} aria-hidden="true" /></div>
    <strong className="sp-financial-metric__amount num">
      <AnimatedAmount amountPaisa={amountPaisa} loading={state === "loading"} error={state === "unavailable"} />
    </strong>
    {detail && <small>{detail}</small>}
    {state === "ready" && children}
  </article>;
}
