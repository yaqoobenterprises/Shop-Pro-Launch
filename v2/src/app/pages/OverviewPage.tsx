import { useEffect, useMemo, useState } from "react";
import { billsToRecord } from "../../engine/bills";
import { useBook } from "../../data/hooks";
import type { Person } from "../../engine/types";
import { overviewReport } from "../../engine/daily-reports";
import { PeriodPicker } from "../../ui/PeriodPicker";
import { MoneyFigure } from "../../ui/MoneyFigure";
import { Link } from "../navigation";
import { HeaderActions, periodQuery, queryPeriod, useQuery } from "../daily/shared";
import { CashCard } from "../overview/CashCard";
import { ChartCard } from "../overview/ChartCard";
import type { Due } from "../overview/common";
import { DuesCard } from "../overview/DuesCard";
import { FlowCard } from "../overview/FlowCard";
import { GettingStarted } from "../overview/GettingStarted";
import type { ChartMode } from "../overview/OverviewChart";
import { RecentCard } from "../overview/RecentCard";
import { SettleDialog } from "../overview/SettleDialog";
import { useRevealOnScroll } from "../overview/useRevealOnScroll";

type Settle = { kind: "receive" | "pay"; person: Person; owed: number };

export default function OverviewPage() {
  const book = useBook(b => b)!,
    { params, set } = useQuery();
  const p = queryPeriod(params, book.today),
    mode = (
      ["bars", "trend", "net"].includes(params.get("chart") ?? "") ? params.get("chart") : "bars"
    ) as ChartMode;
  const report = useMemo(() => overviewReport(book, { from: p.from, to: p.to }), [book, p.from, p.to]);
  const [flow, setFlow] = useState<"in" | "out">("in"),
    [settle, setSettle] = useState<Settle | null>(null),
    [stamp, setStamp] = useState<{ kind: "receive" | "pay"; due: Due } | null>(null);
  useEffect(() => {
    if (!stamp) return;
    const t = setTimeout(() => setStamp(null), 1100);
    return () => clearTimeout(t);
  }, [stamp]);
  const page = useRevealOnScroll();
  // Before the first real entry (openings do not count) the page is a short checklist, not a wall of zeros.
  const started = useMemo(
    () => [...book.entries.values()].some(e => !e.deleted_at && e.kind !== "opening" && e.kind !== "close"),
    [book],
  );
  const thisMonth = p.from === `${book.today.slice(0, 7)}-01` && p.to === book.today;
  const inPeriod = thisMonth ? "this month" : "in this period";
  const settled = (kind: "receive" | "pay", due: Due) => (full: boolean) => {
    if (full) setStamp({ kind, due });
  };
  const openSettle = (kind: "receive" | "pay", due: Due) =>
    setSettle({ kind, person: due.person, owed: due.amount });
  return (
    <div ref={page} className="daily-stack overview-page">
      <HeaderActions>
        <PeriodPicker
          value={p}
          fyStartMonth={book.organization.fy_start_month}
          onValueChange={p => set(periodQuery(p))}
        />
      </HeaderActions>
      {!started && (
        <div className="ov-row">
          <GettingStarted book={book} />
          <CashCard book={book} report={report} />
        </div>
      )}
      {started && (
        <>
          <section className="ov-kpis" aria-label="Key figures">
            <Kpi
              label={report.net < 0 ? "Net loss" : "Net profit"}
              paisa={report.net}
              hero
              delay={0}
              href="/profit"
            />
            <Kpi label="Income" paisa={report.income} delay={40} href="/profit" />
            <Kpi label="Expenses" paisa={report.expenses} delay={80} href="/profit" />
            <Kpi
              label={report.cash.length > 1 ? "Cash and bank" : "Cash in hand"}
              paisa={report.cashTotal}
              delay={120}
              href="/balance"
            />
          </section>
          <div className="ov-row">
            <ChartCard
              book={book}
              report={report}
              mode={mode}
              endsToday={p.to === book.today}
              onMode={chart => set({ chart: chart === "bars" ? null : chart })}
            />
            <DuesCard
              kind="receive"
              report={report}
              inPeriod={inPeriod}
              stamp={stamp?.kind === "receive" ? stamp.due : null}
              onSettle={due => openSettle("receive", due)}
            />
          </div>
          <div className="ov-row">
            <FlowCard report={report} flow={flow} onFlow={setFlow} />
            <DuesCard
              kind="pay"
              report={report}
              inPeriod={inPeriod}
              stamp={stamp?.kind === "pay" ? stamp.due : null}
              onSettle={due => openSettle("pay", due)}
              bills={billsToRecord(book).map(m => m.bill.name)}
            />
          </div>
          <div className="ov-row">
            <RecentCard book={book} onOpen={id => set({ view: id })} />
            <CashCard book={book} report={report} />
          </div>
        </>
      )}
      {settle && (
        <SettleDialog
          kind={settle.kind}
          person={settle.person}
          onClose={() => setSettle(null)}
          onSettled={settled(settle.kind, { person: settle.person, amount: settle.owed, days: 0 })}
        />
      )}
    </div>
  );
}

function Kpi({
  label,
  paisa,
  hero,
  delay,
  href,
}: {
  label: string;
  paisa: number;
  hero?: boolean;
  delay: number;
  href: string;
}) {
  return (
    <Link
      className={`card kpi reveal${hero ? " hero" : ""}`}
      style={{ animationDelay: `${delay}ms` }}
      href={href}
    >
      <h2 className="kpi-label">{label}</h2>
      <p className="kpi-fig number">
        <MoneyFigure paisa={paisa} />
      </p>
    </Link>
  );
}
