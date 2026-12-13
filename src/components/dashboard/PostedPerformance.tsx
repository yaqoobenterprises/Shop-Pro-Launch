import { useEffect, useState } from 'react';
import { loadAccountingPerformance } from '../accounts/accountingRead';
import { formatDisplayDate } from '../../lib/dates';
import { formatMoney } from '../../regional/format';
import { OverviewAreaChart } from './OverviewAreaChart';

export function PostedPerformance({ shop, from, to, refreshVersion, range }: {
  shop: string; from: string; to: string; refreshVersion: number; range: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    key: string; result?: Awaited<ReturnType<typeof loadAccountingPerformance>>; error?: boolean;
  }>();
  const key = [shop, from, to, refreshVersion, attempt].join(':');
  useEffect(() => {
    let current = true;
    void loadAccountingPerformance(shop, { from, to }).then(result => {
      if (current) setState({ key, result });
    }).catch(() => { if (current) setState({ key, error: true }); });
    return () => { current = false; };
  }, [from, to, key, shop]);

  const loaded = state?.key === key ? state : undefined;
  const result = loaded?.result;
  const totals = [
    { label: 'Income', value: result?.incomeMinor },
    { label: 'Expenses', value: result?.expenseMinor },
    { label: 'Net profit', value: result?.netMinor },
  ];
  const chartSafe = result?.buckets.every(row => {
    const income = Number(row.incomeMinor), expense = Number(row.expenseMinor);
    return Number.isSafeInteger(income) && Number.isSafeInteger(expense) && Number.isSafeInteger(income - expense);
  });
  const chart = chartSafe && result ? result.buckets.map(row => {
    const date = new Date(row.date + 'T00:00:00Z');
    const title = result.grain === 'day' ? formatDisplayDate(row.date)
      : new Intl.DateTimeFormat('en', { timeZone: 'UTC', year: 'numeric', ...(result.grain === 'month' && { month: 'short' }) }).format(date);
    return { key: row.date, label: title, title, income_paisa: Number(row.incomeMinor), expense_paisa: Number(row.expenseMinor),
      net_profit_paisa: Number(row.incomeMinor) - Number(row.expenseMinor), transaction_count: row.count };
  }) : [];

  const populated = chart.filter(row => row.transaction_count > 0);
  const trend = populated.length === 1 ? populated : chart;

  return <>
    <section className="sp-financial-summary" aria-label="Profit and loss for the selected period">
      <h2 className="sp-financial-summary__heading">Profit &amp; loss</h2>
      <div className="sp-financial-grid">
        {totals.map(({ label, value }) => <div key={label} className="sp-financial-metric">
          <span className="sp-financial-metric__label">{label}</span>
          <strong className="sp-financial-metric__amount num">{value === undefined ? '—' : formatMoney(BigInt(value))}</strong>
        </div>)}
      </div>
      {!loaded && <span className="sr-only" role="status">Loading profit and loss</span>}
      {loaded?.error && <p role="alert">Profit and loss unavailable. <button type="button" className="sp-chart-link" onClick={() => setAttempt(value => value + 1)}>Retry</button></p>}
    </section>
    {populated.length > 0 && <section className="panel cash-panel" aria-label="Income and expense trend">
      <h2>Income &amp; expenses</h2>
      <OverviewAreaChart rows={trend} range={range} />
    </section>}
  </>;
}

