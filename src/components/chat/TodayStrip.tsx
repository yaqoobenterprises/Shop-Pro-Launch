import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import React from "react";
import { ArrowDownLeft, ArrowUpRight, TrendingUp } from "lucide-react";
import type { DailySummary } from "../../types/ledger";
import { AnimatedAmount } from "../common/AnimatedAmount";
import { formatDisplayDate, getKarachiBusinessDate } from "../../lib/dates";
import { inventoryEnabled } from "../../config/inventory";
import { useI18n } from "../../i18n";
interface Props { summary: DailySummary | null; loading?: boolean; unavailable?: boolean; onOpenInstallHelp?: () => void; headingRef?: React.RefObject<HTMLHeadingElement | null> }
export const TodayStrip: React.FC<Props> = ({ summary, loading = false, unavailable, headingRef }) => {
  const { t } = useI18n();
  const metrics = [
    { label: t("dashboard.income"), value: summary?.income_paisa ?? 0, Icon: ArrowDownLeft, tone: "income" },
    { label: t("dashboard.expenses"), value: summary?.expense_paisa ?? 0, Icon: ArrowUpRight, tone: "expense" },
    { label: t("dashboard.netProfit"), value: summary?.net_profit_paisa ?? 0, Icon: TrendingUp, tone: "result" },
  ];
  return <section className="cashbook-summary">
    <WorkspacePageHeader view="chat" headingRef={headingRef} description={`Today · ${formatDisplayDate(getKarachiBusinessDate())}`} actions={
      <span className="cashbook-entry-count">{loading ? "Loading entries…" : unavailable || !summary ? "Count unavailable" : `${summary.transaction_count} ${summary.transaction_count === 1 ? "entry" : "entries"}`}</span>
    } />
    {!loading && !unavailable && summary?.is_partial && <p role="status" className="sp-comparison-note">Device totals · Cloud history is unavailable.</p>}
    {inventoryEnabled && <p className="sp-comparison-note">Figures below cover Cash Book entries. Inventory payments appear in activity.</p>}
    <div className="cashbook-summary__metrics">{metrics.map(({ label, value, Icon, tone }) => <article key={tone} className={`summary-metric summary-metric--${tone}`}><span className="summary-metric__label">{label}<Icon size={18} aria-hidden="true" /></span><strong className="summary-metric__value num"><AnimatedAmount amountPaisa={value} loading={loading} error={Boolean(unavailable) || !summary} /></strong></article>)}</div>
  </section>;
};
