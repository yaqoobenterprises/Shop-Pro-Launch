import { useEffect, useId, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { ReportTrendBucket } from "../../lib/reportAnalytics";
import { getModuleRegion } from "../../regional";
import { EChart } from "../charts/EChart";
import { cashFlowOptions, exactMoney } from "../charts/echartsOptions";
import { useChartTheme } from "../charts/useChartTheme";
import { loadPeriodAnalytics } from "../../services/periodAnalyticsService";
import { formatDisplayDate } from "../../lib/dates";

export function useDailyOverviewTrend(date: string | null, version: number) {
  const [request, setRequest] = useState(0);
  const [state, setState] = useState<{ key: string; rows?: ReportTrendBucket[]; error?: boolean; costsComplete?: boolean }>();
  const key = `${date}:${version}:${request}`;
  useEffect(() => {
    if (!date || version === 0) return;
    const from = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(from.getTime())) return;
    from.setUTCDate(from.getUTCDate() - 6);
    let active = true;
    void loadPeriodAnalytics({ startDate: from.toISOString().slice(0, 10), endDate: date })
      .then(result => { if (active) setState({ key, rows: result.trend, costsComplete:result.totals.costs_complete }); })
      .catch(() => { if (active) setState({ key, error: true }); });
    return () => { active = false; };
  }, [date, key, version]);
  return { ...(state?.key === key ? state : {}), retry: () => setRequest(value => value + 1) };
}

export function OverviewTrend({ rows, loading, unavailable, onRetry, range, costsIncomplete = false }: {
  rows: ReportTrendBucket[]; loading: boolean; unavailable: boolean;
  onRetry: () => void; range: string; costsIncomplete?: boolean;
}) {
  const theme = useChartTheme();
  const id = useId();
  const [selection, setSelection] = useState<string>();
  const picked = rows.findIndex(row => row.key === selection);
  const latest = rows.reduce((last, row, index) => row.income_paisa || row.expense_paisa ? index : last, -1);
  const selectedIndex = picked >= 0 ? picked : latest;
  const selected = rows[selectedIndex];
  const valid = rows.every(row => [row.income_paisa, row.expense_paisa, row.net_profit_paisa].every(Number.isSafeInteger));
  const option = useMemo(() => {
    const bars = cashFlowOptions(rows, "bars", theme);
    const net = cashFlowOptions(rows, "result", theme);
    return {
      ...bars,
      series: [
        ...(Array.isArray(bars.series) ? bars.series : []),
        ...(!costsIncomplete && Array.isArray(net.series) ? net.series.map(series => ({
          ...series, color: theme.text, areaStyle: undefined, lineStyle: { width: 2, type: "dashed" },
        })) : []),
      ],
    };
  }, [rows, theme, costsIncomplete]);
  const pick = (index: number) => setSelection(rows[Math.max(0, Math.min(rows.length - 1, index))]?.key);
  return <section className="overview-panel overview-trend" aria-labelledby={`${id}-title`}>
    <div className="overview-panel-head">
      <div><h2 id={`${id}-title`}>Revenue & costs</h2><p>{range}</p></div>
      <span className="overview-currency">{getModuleRegion().currency}</span>
    </div>
    {costsIncomplete&&<p role="status">Historical costs missing · Profit unavailable</p>}
    {loading ? <div className="overview-chart-placeholder" role="status">Loading trend…</div>
      : unavailable || !valid ? <div className="overview-chart-placeholder" role="status">
        <span>Trend unavailable.</span><button className="overview-link" type="button" onClick={onRetry}>Retry trend</button>
      </div> : latest < 0 ? <div className="overview-chart-placeholder">No income or expenses in this range.</div>
      : <>
        <div className="overview-chart-key"><span><i />Revenue</span><span><i />Expenses</span>{!costsIncomplete&&<span><i />Profit</span>}</div>
        <EChart option={option} height={242} label="Income, expenses and net result by date. Use arrow keys to explore values."
          descriptionId={`${id}-reading`} onSelect={pick} onKeyDown={event => {
            const positions = { ArrowLeft: selectedIndex - 1, ArrowRight: selectedIndex + 1, Home: 0, End: rows.length - 1 };
            if (event.key in positions) {
              event.preventDefault();
              pick(positions[event.key as keyof typeof positions]);
            }
          }} />
        <div className="overview-chart-reading" id={`${id}-reading`}>
          <div aria-live="polite"><strong>{selected?.title}</strong>
            {selected && <span>{exactMoney(selected.income_paisa)} in · {exactMoney(selected.expense_paisa)} out</span>}
          </div>
          <div className="overview-chart-arrows">
            <button type="button" aria-label="Previous chart date" disabled={selectedIndex <= 0} onClick={() => pick(selectedIndex - 1)}><ArrowLeft size={16} /></button>
            <button type="button" aria-label="Next chart date" disabled={selectedIndex >= rows.length - 1} onClick={() => pick(selectedIndex + 1)}><ArrowRight size={16} /></button>
          </div>
        </div>
        <details className="overview-data-table">
          <summary>Chart data</summary>
          <div tabIndex={0} role="region" aria-label="Exact chart values"><table>
            <thead><tr><th scope="col">Date</th><th scope="col">Revenue</th><th scope="col">Expenses</th><th scope="col">Profit</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.key}><th scope="row">{row.title}</th>
              <td title={`Income: ${exactMoney(row.income_paisa)}`}>{exactMoney(row.income_paisa)}</td>
              <td title={`Expenses: ${exactMoney(row.expense_paisa)}`}>{exactMoney(row.expense_paisa)}</td>
              <td>{costsIncomplete?"—":exactMoney(row.net_profit_paisa)}</td>
            </tr>)}</tbody>
          </table></div>
        </details>
      </>}
  </section>;
}

export function overviewTrendRange(rows: ReportTrendBucket[], fallback: string) {
  if (!rows.length) return fallback;
  return `${formatDisplayDate(rows[0].key)} – ${formatDisplayDate(rows[rows.length - 1].key)}`;
}
