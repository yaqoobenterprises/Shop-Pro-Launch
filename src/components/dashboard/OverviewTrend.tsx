import { LoadingShape } from "../common/LoadingShape";
import { useEffect, useState } from "react";
import type { ReportTrendBucket } from "../../lib/reportAnalytics";
import { CashFlowChart } from "../charts/CashFlowChart";
import { loadPeriodAnalytics } from "../../services/periodAnalyticsService";
import { formatDisplayDate } from "../../lib/dates";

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
        <span>Trend unavailable.</span><button className="overview-link" type="button" onClick={onRetry}>Retry trend</button>
      </div> : <CashFlowChart rows={rows} range={range} minimal animateEntrance={animateEntrance} />}
  </section>;
}

export function overviewTrendRange(rows: ReportTrendBucket[], fallback: string) {
  if (!rows.length) return fallback;
  return `${formatDisplayDate(rows[0].key)} – ${formatDisplayDate(rows[rows.length - 1].key)}`;
}
