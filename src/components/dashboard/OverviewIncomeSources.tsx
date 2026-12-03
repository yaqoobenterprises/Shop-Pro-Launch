import { CategoryDonut } from "../charts/CategoryDonut";
import type { CategoryBreakdown } from "../../types/ledger";

export function OverviewIncomeSources({ breakdowns, loading, error, incomePaisa, range, onRetry }: {
  breakdowns: CategoryBreakdown[]; loading: boolean; error: string | null;
  incomePaisa?: number; range: string; onRetry: () => void;
}) {
  const source = breakdowns.filter(item => item.type === "income");
  const unsafe = source.some(item => !Number.isSafeInteger(item.total_paisa));
  const income = source.filter(item => item.total_paisa > 0);
  const total = income.every(item => Number.isSafeInteger(item.total_paisa))
    ? income.reduce((sum, item) => sum + BigInt(item.total_paisa), 0n) : null;
  return <section className="panel overview-income-sources">
    <div className="panel-heading"><div><h2>What brought income</h2><p className="overview-chart-range">{range}</p></div></div>
    {loading ? <p role="status" className="aq-overview__empty">Loading income sources…</p>
      : error ? <div className="aq-overview__error" role="alert"><span>{error}</span><button type="button" className="button button-secondary" onClick={onRetry}>Retry income sources</button></div>
        : unsafe ? <p role="status" className="aq-overview__empty">Income sources unavailable. Category amounts could not be verified.</p>
          : !income.length ? <p className={incomePaisa !== undefined && incomePaisa > 0 ? "aq-overview__coverage" : "aq-overview__empty"}>{incomePaisa !== undefined && incomePaisa > 0 ? "Income is recorded, but its category breakdown is missing. Review the source entries." : "No income for this period."}</p>
          : <><CategoryDonut compact items={income.map(item => ({ key: item.category_id || item.category_name, label: item.category_name, amountPaisa: item.total_paisa }))} label="Income" listLabel="Income totals by category" />
            {incomePaisa !== undefined && (total === null || !Number.isSafeInteger(incomePaisa) || total !== BigInt(incomePaisa)) && <p className="aq-overview__coverage">Income categories do not match the period income total. Review the source entries.</p>}
            <p className="overview-insight-note">{income.length === 1 ? "One income source for this period." : "Select a source to see its share."} Capital added is shown separately from income.</p></>}
  </section>;
}
