import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import React from "react";
import { ArrowDownLeft, ArrowUpRight, TrendingUp } from "lucide-react";
import type { DailySummary } from "../../types/ledger";
import { FinancialMetric, type FinancialMetricTone } from "../common/FinancialMetric";
import { formatDisplayDate, getKarachiBusinessDate } from "../../lib/dates";
import { inventoryEnabled } from "../../config/inventory";
import { useI18n } from "../../i18n";
interface Props { summary: DailySummary | null; loading?: boolean; unavailable?: boolean; onOpenInstallHelp?: () => void; headingRef?: React.RefObject<HTMLHeadingElement | null> }
export const TodayStrip: React.FC<Props> = ({ summary, loading = false, unavailable, headingRef }) => {
  const { t } = useI18n();
  const state = loading ? "loading" : unavailable || !summary ? "unavailable" : "ready";
  const metrics = [
    { label: t("dashboard.income"), value: summary?.income_paisa ?? 0, Icon: ArrowDownLeft, tone: "income" },
    { label: t("dashboard.expenses"), value: summary?.expense_paisa ?? 0, Icon: ArrowUpRight, tone: "expense" },
    { label: t("dashboard.netProfit"), value: summary?.net_profit_paisa ?? 0, Icon: TrendingUp, tone: (summary?.net_profit_paisa ?? 0) < 0 ? "expense" : "default" },
  ] satisfies { label: string; value: number; Icon: typeof TrendingUp; tone: FinancialMetricTone }[];
  return <section className="cashbook-summary">
    <WorkspacePageHeader view="chat" headingRef={headingRef} description={`Today · ${formatDisplayDate(getKarachiBusinessDate())}`} />
    {!loading && !unavailable && summary?.is_partial && <p role="status" className="sp-comparison-note">Device totals · Cloud history is unavailable.</p>}
    <section className="sp-financial-summary" aria-busy={loading || undefined} aria-label="Today's Cashbook totals">{loading && <span role="status" className="sr-only">Loading entries…</span>}<div className="sp-financial-grid">{metrics.map(({ label, value, Icon, tone }) =>
      <FinancialMetric key={label} label={label} amountPaisa={value} icon={Icon} tone={tone} state={state} />)}</div></section>
    {inventoryEnabled && <p className="sp-comparison-note">Inventory payments appear separately in activity.</p>}
  </section>;
};
