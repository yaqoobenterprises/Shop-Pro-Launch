import type { Book } from "../../engine/book";
import { Segmented } from "../../ui/Segmented";
import { PendingNote, money } from "../daily/shared";
import { dayMonth, type Report } from "./common";
import { OverviewChart, type ChartMode, type ChartRow } from "./OverviewChart";

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** Income, expenses and net profit over the period, with the best and the average day, week or month. */
export function ChartCard({
  book,
  report,
  mode,
  endsToday,
  onMode,
}: {
  book: Book;
  report: Report;
  mode: ChartMode;
  endsToday: boolean;
  onMode: (m: ChartMode) => void;
}) {
  const unit = report.unit,
    last = report.series.length - 1;
  const rows: ChartRow[] = report.series.map((r, i) => {
    const now = i === last && endsToday;
    if (unit === "month")
      return {
        ...r,
        label: MONTH.format(Date.parse(`${r.date}-01T00:00:00Z`))
          .split(" ")[0]!
          .slice(0, 3),
        title: MONTH.format(Date.parse(`${r.date}-01T00:00:00Z`)),
        sub: "",
        now,
      };
    if (unit === "week")
      return { ...r, label: dayMonth(r.date), title: `Week of ${dayMonth(r.date)}`, sub: "", now };
    return {
      ...r,
      label: dayMonth(r.date),
      title: r.date === book.today ? "Today" : WEEKDAY.format(Date.parse(`${r.date}T00:00:00Z`)),
      sub: dayMonth(r.date),
      now,
    };
  });
  const best = rows.reduce((b, r, i) => (r.income > (rows[b]?.income ?? -1) ? i : b), 0),
    profitable = rows.filter(r => r.net > 0).length;
  const word = unit === "day" ? "Days" : unit === "week" ? "Weeks" : "Months";
  return (
    <section
      className="card ov-card ov-chart reveal"
      style={{ animationDelay: "60ms" }}
      aria-labelledby="chart-title"
    >
      <div className="card-head">
        <h2 className="card-title" id="chart-title">
          {mode === "net" ? `Net profit by ${unit}` : "Income and expenses"}
        </h2>
        <Segmented
          label="Chart style"
          value={mode}
          onValueChange={onMode}
          options={[
            { value: "bars", label: "Bars" },
            { value: "trend", label: "Trend" },
            { value: "net", label: "Net" },
          ]}
        />
      </div>
      <div className="chart-legend">
        {mode === "net" ? (
          <>
            <span>
              <i className="sw" style={{ background: "var(--accent)" }} />
              Profit
            </span>
            <span>
              <i className="sw" style={{ background: "var(--neg)" }} />
              Loss
            </span>
          </>
        ) : (
          <>
            <span>
              <i
                className={`sw${mode === "trend" ? " line" : ""}`}
                style={{ background: "var(--chart-in)" }}
              />
              Income
            </span>
            <span>
              <i
                className={`sw${mode === "trend" ? " line" : ""}`}
                style={{ background: "var(--chart-out)" }}
              />
              Expenses
            </span>
          </>
        )}
      </div>
      <OverviewChart
        rows={rows}
        mode={mode}
        unit={unit}
        label={mode === "net" ? "Net profit" : "Income and expenses"}
      />
      {rows.length > 0 && (
        <div className="facts">
          <div>
            <div className="fact-k">Best {unit}</div>
            <div className="fact-v number">
              {money(rows[best]!.income)}
              <small>
                {unit === "week" ? "w/c " : ""}
                {rows[best]!.label}
              </small>
            </div>
          </div>
          <div>
            <div className="fact-k">Average {unit}</div>
            <div className="fact-v number">
              {money(Math.round(report.income / rows.length / 100) * 100)}
              <small>income</small>
            </div>
          </div>
          <div>
            <div className="fact-k">{word} in profit</div>
            <div className="fact-v number">
              {profitable}
              <small>of {rows.length}</small>
            </div>
            <div className="days-dots" aria-hidden="true">
              {rows.map((r, i) => (
                <i key={i} className={r.net > 0 ? "" : r.net < 0 ? "lo" : "flat"} />
              ))}
            </div>
          </div>
        </div>
      )}
      <PendingNote count={report.pending} />
    </section>
  );
}
