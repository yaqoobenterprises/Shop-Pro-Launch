import { useMemo, type CSSProperties } from "react";
import { useBook } from "../../data/hooks";
import { overviewReport, percentageChange } from "../../engine/daily-reports";
import { compare } from "../../engine/indexes";
import { BarChart } from "../../ui/BarChart";
import { LineChart } from "../../ui/LineChart";
import { Card } from "../../ui/Card";
import { PeriodPicker } from "../../ui/PeriodPicker";
import { Segmented } from "../../ui/Segmented";
import { Check } from "lucide-react";
import { Link } from "../navigation";
import { EntryNumber, HeaderActions, PendingNote, dateLabel, money, periodQuery, queryPeriod, useQuery } from "../daily/shared";
import { KpiStrip } from "../../ui/KpiStrip";
import { Table } from "../../ui/Table";
import { describeEntry } from "../describe";
import { formatMoney } from "../../lib/money";
export default function OverviewPage() {
  const book = useBook(b => b)!, { params, set } = useQuery();
  const p = queryPeriod(params, book.today), mode = params.get("chart") ?? "bars";
  const report = useMemo(() => overviewReport(book, p), [book, p.from, p.to]);
  const recent = useMemo(() => [...book.entries.values()].filter(e => !e.deleted_at && e.kind !== "close").sort(compare).reverse().slice(0, 10), [book]);
  const range = `${Number(report.previous.from.slice(8))}${report.previous.from.slice(0, 7) !== report.previous.to.slice(0, 7) ? ` ${dateLabel(report.previous.from).split(" ")[1]}` : ""} – ${Number(report.previous.to.slice(8))} ${dateLabel(report.previous.to).split(" ")[1]}`;
  // "+12% vs 1 – 20 Nov". A tiny or empty base gives silly figures like +4352%, so those say "Up from Rs 250 in 1 – 20 Nov".
  const meta = (now: number, before: number) => {
    if (!now && !before) return `Same as ${range}`;
    const change = percentageChange(now, before);
    if (change === null || Math.abs(change) >= 1000) return `${money(before)} in ${range}`;
    return `${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change)}% vs ${range}`;
  };
  const chartRows = report.series.map(r => ({ label: r.date.length === 7 ? dateLabel(`${r.date}-01`).split(" ").slice(1).join(" ") : dateLabel(r.date).split(" ").slice(0, 2).join(" "), income: mode === "net" ? r.net : r.income, expense: mode === "net" ? 0 : r.expense, net: r.net }));
  const share = (part: number, total: number) => ({ "--share": String(total > 0 ? Math.max(0, Math.min(1, part / total)) : 0) }) as CSSProperties;
  const top = (type: "income" | "expense", total: number) => report.rows.filter(r => r.type === type && r.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 3)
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
  const recentRows = recent.map(e => { const d = describeEntry(book, e); return { id: e.id, date: dateLabel(e.date), no: "", details: d.title, person: d.who, amount: formatMoney(d.flow === "out" ? -d.amount : d.amount, { sign: d.flow !== "none" }), entry: e, sub: d.sub }; });
  const banks = report.cash.length;
  return <div className="daily-stack overview-page">
    <HeaderActions><PeriodPicker value={p} fyStartMonth={book.organization.fy_start_month} onValueChange={p => set(periodQuery(p))} /></HeaderActions>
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
    {/* Row 1: the four numbers a shopkeeper checks first, in one strip so they always line up. */}
    {started && <div className="reveal"><KpiStrip cells={[
      { label: `${report.net < 0 ? "Net loss" : "Net profit"} · ${span(p.from, p.to)}`, paisa: report.net, tone: report.net < 0 ? "neg" : undefined, meta: meta(report.net, report.was.net), href: "/profit" },
      { label: "Income", paisa: report.income, meta: meta(report.income, report.was.income), href: "/profit" },
      { label: "Expenses", paisa: report.expenses, meta: meta(report.expenses, report.was.expenses), href: "/profit" },
      { label: banks > 1 ? "Cash and bank" : "Cash in hand", paisa: report.cashTotal, tone: report.cashTotal < 0 ? "neg" : undefined, meta: meta(report.cashTotal, report.cashWas), href: "/balance" },
    ]} /></div>}
    {/* Row 2: the trend, with who owes you beside it. Both cards are the row's height. */}
    {started && <div className="page-grid main-side">
      <Card title={mode === "net" ? "Net profit by day" : "Income and expenses"} action={<Segmented label="Chart style" value={mode} onValueChange={chart => set({ chart })} options={[{ value: "bars", label: "Bars" }, { value: "trend", label: "Trend" }, { value: "net", label: "Net" }]} />} className="reveal ov-chart">
        {mode !== "net" && <div className="chart-legend start"><span className="row"><span className="chart-key income" />Income</span><span className="row"><span className="chart-key expense" />Expenses</span></div>}
        {mode === "trend" ? <LineChart rows={chartRows} /> : <BarChart rows={chartRows} label={mode === "net" ? "Net profit and loss" : "Income and expenses"} />}
        <PendingNote count={report.pending} />
      </Card>
      <Card title="To collect" action={<Link href="/receivables">Receivables</Link>} className="reveal ov-collect">
        <div className="side-total"><strong className="figure number">{money(report.people.receivable)}</strong><span className="meta">{report.late.length ? `${report.late.length} over 30 days` : "None over 30 days"}</span></div>
        {report.people.receivable > 0 && <div className="age-bars" role="list" aria-label="What customers owe, by days since the sale">{([["0–30", report.buckets.d0_30, "a0"], ["31–60", report.buckets.d31_60, "a1"], ["61–90", report.buckets.d61_90, "a2"], ["90+", report.buckets.d90_plus, "a3"]] as const).map(([label, value, tone]) =>
          <div role="listitem" key={label} className="age-bar"><span className={`age-fill ${tone}`} style={share(value, report.people.receivable)} /><span className="meta">{label}</span><strong className="number">{value ? money(value) : "—"}</strong></div>)}</div>}
        {owed.length ? <div className="side-list">{owed.map(r => { const days = late.get(r.person.id); return <Link className="summary-row" href={`/people?id=${r.person.id}`} key={r.person.id}><span>{r.person.name}{days ? <small className="tone-neg">{days} days</small> : null}</span><strong className="number">{money(r.balance)}</strong></Link>; })}</div> : <p className="meta side-list">Nobody owes you.</p>}
        <Link className="summary-row card-foot" href="/payables"><span>You owe suppliers</span><strong className="number">{money(report.people.payable)}</strong></Link>
        <PendingNote count={report.balancePending} />
      </Card>
    </div>}
    {/* Row 3: recent entries as a table, with balances and spending in the side column. */}
    <div className="page-grid main-side">
      {started && <Card title="Recent entries" action={<Link href="/transactions">All entries</Link>} className="reveal ov-recent">
        <Table label="Recent entries" data={recentRows} onRowClick={r => set({ view: r.id })} empty="No entries yet" columns={[
          { key: "date", label: "Date", mobile: "meta" },
          { key: "no", label: "No", mobile: "hide", render: r => <EntryNumber entry={r.entry} /> },
          { key: "details", label: "Details", mobile: "title", render: r => <span><strong>{r.details}</strong><small className="meta">{r.sub}</small></span> },
          { key: "person", label: "Person", mobile: "hide" },
          { key: "amount", label: "Amount (Rs)", numeric: true },
        ]} />
        <PendingNote count={recent.filter(e => e.pending).length} />
      </Card>}
      <div className="side-stack">
        <Card title={banks > 1 ? "Cash and bank" : "Money you have"} action={<Link href="/balance">Balance sheet</Link>} className="reveal ov-money">
          {report.cash.map(r => <Link key={r.account_id} className="share-row" href={`/ledger?account=${r.account_id}`}><span className="spread"><span>{r.name}</span><strong className={`number${r.balance < 0 ? " tone-neg" : ""}`}>{money(r.balance)}</strong></span><span className="share-bar cash" style={share(r.balance, cashPositive)} /></Link>)}
          <div className="summary-row card-foot total"><span>Total</span><strong className="number">{money(report.cashTotal)}</strong></div>
          <PendingNote count={report.balancePending} />
        </Card>
        {started && <Card title="Where money went" action={<Link href="/profit">Profit account</Link>} className="reveal ov-spend">
          {expenseRows.length ? expenseRows : <p className="meta">No expenses</p>}
          {incomeRows.length > 1 && <><h3 className="side-subhead">Where it came from</h3>{incomeRows}</>}
          <PendingNote count={report.pending} />
        </Card>}
      </div>
    </div>
  </div>;
}
