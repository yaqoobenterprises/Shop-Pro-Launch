import { useMemo, type CSSProperties } from "react";
import { useBook } from "../../data/hooks";
import { overviewReport, percentageChange } from "../../engine/daily-reports";
import { compare } from "../../engine/indexes";
import { BarChart } from "../../ui/BarChart";
import { LineChart } from "../../ui/LineChart";
import { Card } from "../../ui/Card";
import { Empty } from "../../ui/Empty";
import { PeriodPicker } from "../../ui/PeriodPicker";
import { Segmented } from "../../ui/Segmented";
import { Check } from "lucide-react";
import { Link } from "../navigation";
import { EntryList, HeaderActions, PendingNote, dateLabel, money, periodQuery, queryPeriod, useQuery } from "../daily/shared";
export default function OverviewPage() {
  const book = useBook(b => b)!, { params, set } = useQuery();
  const p = queryPeriod(params, book.today), mode = params.get("chart") ?? "bars";
  const report = useMemo(() => overviewReport(book, p), [book, p.from, p.to]);
  const recent = useMemo(() => [...book.entries.values()].filter(e => !e.deleted_at && e.kind !== "close").sort(compare).reverse().slice(0, 8), [book]);
  const range = `${Number(report.previous.from.slice(8))}${report.previous.from.slice(0, 7) !== report.previous.to.slice(0, 7) ? ` ${dateLabel(report.previous.from).split(" ")[1]}` : ""} – ${Number(report.previous.to.slice(8))} ${dateLabel(report.previous.to).split(" ")[1]}`;
  // "+12% vs 1 – 20 Nov". A tiny or empty base gives silly figures like +4352%, so those say "Up from Rs 250 in 1 – 20 Nov".
  const meta = (now: number, before: number) => {
    if (!now && !before) return `No change from ${range}`;
    const change = percentageChange(now, before);
    if (change === null || Math.abs(change) >= 1000) return `${now >= before ? "Up" : "Down"} from ${money(before)} in ${range}`;
    return `${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change)}% vs ${range}`;
  };
  const chartRows = report.series.map(r => ({ label: r.date.length === 7 ? dateLabel(`${r.date}-01`).split(" ").slice(1).join(" ") : dateLabel(r.date).split(" ").slice(0, 2).join(" "), income: mode === "net" ? r.net : r.income, expense: mode === "net" ? 0 : r.expense, net: r.net }));
  const share = (part: number, total: number) => ({ "--share": String(total > 0 ? Math.max(0, Math.min(1, part / total)) : 0) }) as CSSProperties;
  const top = (type: "income" | "expense", total: number) => report.rows.filter(r => r.type === type && r.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 4)
    .map(r => <Link key={r.account_id} className="share-row" href={`/ledger?account=${r.account_id}`}><span className="spread"><span>{r.name}</span><strong className="number">{money(r.amount)}</strong></span><span className={`share-bar ${type}`} style={share(r.amount, total)} /></Link>);
  const span = (from: string, to: string) => {
    const [fd, td] = [Number(from.slice(8)), Number(to.slice(8))], fm = dateLabel(from).split(" ")[1], tm = dateLabel(to).split(" ")[1];
    if (from === to) return dateLabel(from);
    return from.slice(0, 7) === to.slice(0, 7) ? `${fd} – ${td} ${tm}` : `${fd} ${fm} – ${td} ${tm}`;
  };
  const late = new Map(report.late.map(r => [r.person.id, r.days]));
  const owed = report.people.rows.filter(r => r.balance > 0).sort((a, b) => (late.get(b.person.id) ?? 0) - (late.get(a.person.id) ?? 0) || b.balance - a.balance).slice(0, 5);
  // Before the first real entry (openings do not count) the page is a short checklist, not a wall of zeros.
  const started = [...book.entries.values()].some(e => !e.deleted_at && e.kind !== "opening" && e.kind !== "close");
  const cashPositive = report.cash.reduce((n, r) => n + Math.max(0, r.balance), 0);
  const expenseRows = top("expense", report.expenses), incomeRows = top("income", report.income);
  return <div className="daily-stack">
    <HeaderActions><PeriodPicker value={p} fyStartMonth={book.organization.fy_start_month} onValueChange={p => set(periodQuery(p))} /></HeaderActions>
    <div className="overview">
      <div className="overview-main">
        {!started && <section className="card getting-started reveal" aria-labelledby="start-title">
          <h2 id="start-title">Your books are ready</h2>
          <p className="meta">Three steps and Shop Pro shows your daily numbers here.</p>
          <ol className="start-steps">
            {[{ done: book.people.size > 0, title: "Add customers and suppliers", text: "With what they owe you or you owe them today.", href: "/people", cta: "Add people" },
              { done: book.items.size > 0, title: "Add your items", text: "With the stock you have now. Skip this if you do not track stock.", href: "/items", cta: "Add items" },
              { done: false, title: "Record today's first sale", text: "Cash, bank or on credit. It takes a few seconds.", href: "/entry", cta: "Record a sale" }].map((step, n) =>
              <li key={step.title} className={step.done ? "done" : ""}><span className="step-mark" aria-hidden="true">{step.done ? <Check /> : n + 1}</span>
                <span className="step-text"><strong>{step.title}</strong><span className="meta">{step.done ? "Done" : step.text}</span></span>
                {!step.done && <Link className={`button ${n === 2 ? "primary" : "secondary"} md`} href={step.href}>{step.cta}</Link>}</li>)}
          </ol>
        </section>}
        {/* One focal figure: what the shop made in this period. Income, expenses and the chart explain it. */}
        {started && <section className="card overview-hero reveal" aria-labelledby="hero-label">
          <div className="hero-head">
            <div className="hero-figure-block">
              <span className="meta" id="hero-label">{report.net < 0 ? "Net loss" : "Net profit"} · {span(p.from, p.to)}</span>
              <strong className={`hero-figure number${report.net < 0 ? " tone-neg" : ""}`}>{money(report.net)}</strong>
              <span className="meta">{meta(report.net, report.was.net)}</span>
            </div>
            <Segmented label="Chart style" value={mode} onValueChange={chart => set({ chart })} options={[{ value: "bars", label: "Bars" }, { value: "trend", label: "Trend" }, { value: "net", label: "Net" }]} />
          </div>
          <div className="hero-split">
            <Link className="hero-stat" href="/profit"><span className="meta"><span className="chart-key income" />Income</span><strong className="number">{money(report.income)}</strong><span className="meta">{meta(report.income, report.was.income)}</span></Link>
            <Link className="hero-stat" href="/profit"><span className="meta"><span className="chart-key expense" />Expenses</span><strong className="number">{money(report.expenses)}</strong><span className="meta">{meta(report.expenses, report.was.expenses)}</span></Link>
          </div>
          {mode === "trend" ? <LineChart rows={chartRows} /> : <BarChart rows={chartRows} label={mode === "net" ? "Net profit and loss" : "Income and expenses"} />}
          <PendingNote count={report.pending} />
        </section>}
        {started && <Card title="Recent entries" action={<Link href="/transactions">All entries</Link>} className="reveal ov-recent">{recent.length ? <EntryList book={book} entries={recent} onEdit={edit => set({ edit })} /> : <Empty title="No entries yet" action={<Link href="/entry">Record a sale</Link>} />}<PendingNote count={recent.filter(e => e.pending).length} /></Card>}
      </div>
      <aside className="overview-side" aria-label="Money and dues">
        <Card title="Money you have" action={<Link href="/balance">Balance sheet</Link>} className="reveal ov-money">
          <div className="side-total"><strong className="figure number">{money(report.cashTotal)}</strong><span className="meta">{meta(report.cashTotal, report.cashWas)}</span></div>
          {report.cash.map(r => <Link key={r.account_id} className="share-row" href={`/ledger?account=${r.account_id}`}><span className="spread"><span>{r.name}</span><strong className={`number${r.balance < 0 ? " tone-neg" : ""}`}>{money(r.balance)}</strong></span><span className="share-bar cash" style={share(r.balance, cashPositive)} /></Link>)}
          <PendingNote count={report.balancePending} />
        </Card>
        {started && <Card title="To collect" action={<Link href="/receivables">Receivables</Link>} className="reveal ov-collect">
          <div className="side-total"><strong className="figure number">{money(report.people.receivable)}</strong><span className="meta">{report.late.length ? `${report.late.length} ${report.late.length === 1 ? "person is" : "people are"} over 30 days late` : "Nobody is over 30 days late"}</span></div>
          {owed.length ? owed.map(r => { const days = late.get(r.person.id); return <Link className="summary-row" href={`/people?id=${r.person.id}`} key={r.person.id}><span>{r.person.name}{days ? <small className="tone-neg">{days} days late</small> : null}</span><strong className="number">{money(r.balance)}</strong></Link>; }) : <Empty title="Nobody owes you money" />}
          {report.people.payable > 0 && <Link className="summary-row payable-line" href="/payables"><span>You owe suppliers</span><strong className="number">{money(report.people.payable)}</strong></Link>}
          <PendingNote count={report.balancePending} />
        </Card>}
        {started && (expenseRows.length > 0 || incomeRows.length > 1) && <Card title="Where money went" action={<Link href="/profit">Profit account</Link>} className="reveal ov-spend">
          {expenseRows.length ? expenseRows : <p className="meta">No expenses in this period.</p>}
          {incomeRows.length > 1 && <><h3 className="side-subhead">Where it came from</h3>{incomeRows}</>}
          <PendingNote count={report.pending} />
        </Card>}
      </aside>
    </div>
  </div>;
}
