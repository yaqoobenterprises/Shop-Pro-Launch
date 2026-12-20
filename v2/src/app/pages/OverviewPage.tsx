import { useMemo } from "react";
import { useBook } from "../../data/hooks";
import { overviewReport, percentageChange } from "../../engine/daily-reports";
import { compare } from "../../engine/indexes";
import { BarChart } from "../../ui/BarChart";
import { LineChart } from "../../ui/LineChart";
import { Donut } from "../../ui/Donut";
import { Card } from "../../ui/Card";
import { KpiStrip } from "../../ui/KpiStrip";
import { Empty } from "../../ui/Empty";
import { PeriodPicker } from "../../ui/PeriodPicker";
import { Segmented } from "../../ui/Segmented";
import { Link, useRouter } from "../navigation";
import { EntryList, HeaderActions, PendingNote, dateLabel, money, periodQuery, queryPeriod, useQuery } from "../daily/shared";
export default function OverviewPage() {
  const book = useBook(b => b)!, router = useRouter(), { params, set } = useQuery();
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
  const top = (type: "income" | "expense", total: number) => {
    const rows = report.rows.filter(r => r.type === type && r.amount !== 0).sort((a, b) => b.amount - a.amount).slice(0, 6);
    return rows.length ? <div className="top-accounts">{rows.map(r => <Link key={r.account_id} href={`/ledger?account=${r.account_id}`}><span className="spread"><span>{r.name}</span><strong className="number">{money(r.amount)}</strong></span><span className={`account-bar ${type}`}><i style={{ width: `${Math.max(0, Math.min(100, total ? r.amount / total * 100 : 0))}%` }} /></span></Link>)}</div> : <Empty title="No activity" />;
  };
  return <div className="daily-stack">
    <HeaderActions><PeriodPicker value={p} fyStartMonth={book.organization.fy_start_month} onValueChange={p => set(periodQuery(p))} /></HeaderActions>
    {!book.entries.size && <Card className="first-run"><div><h2>Your books are ready</h2><p className="meta">Record a sale or an expense and your daily numbers will show here.</p></div><Link className="button secondary md" href="/entry">Record your first sale</Link></Card>}
    <div><KpiStrip cells={[
      { label: "Income", paisa: report.income, meta: meta(report.income, report.was.income), href: "/profit" },
      { label: "Expenses", paisa: report.expenses, meta: meta(report.expenses, report.was.expenses), href: "/profit" },
      { label: report.net < 0 ? "Net loss" : "Net profit", paisa: report.net, meta: meta(report.net, report.was.net), tone: report.net < 0 ? "neg" : undefined, href: "/profit" },
      { label: "Cash & bank", paisa: report.cashTotal, meta: meta(report.cashTotal, report.cashWas), href: "/balance" },
    ]} /><PendingNote count={report.balancePending} /></div>
    <div className="daily-grid two-one"><Card title="Income & expenses" action={<Segmented label="Chart style" value={mode} onValueChange={chart => set({ chart })} options={[{ value: "bars", label: "Bars" }, { value: "trend", label: "Trend" }, { value: "net", label: "Net" }]} />}>
      {report.series.some(r => r.income || r.expense) && <div className="chart-legend">{mode === "net" ? "Net profit / loss" : <><span className="chart-key income" />Income <span className="chart-key expense" />Expenses</>}</div>}
      {mode === "trend" ? <LineChart rows={chartRows} /> : <BarChart rows={chartRows} label={mode === "net" ? "Net profit and loss" : "Income and expenses"} />}<PendingNote count={report.pending} />
    </Card><Card title="Cash & bank" action={<Link href="/balance">Balance sheet</Link>}>
      {report.cash.some(r => r.balance > 0) ? <>
        <Donut items={report.cash.map(r => ({ label: r.name, paisa: r.balance, onSelect: () => router.navigate(`/ledger?account=${r.account_id}`) }))} />
        {report.cash.filter(r => r.balance <= 0).map(r => <Link className="spread meta" key={r.account_id} href={`/ledger?account=${r.account_id}`}><span>{r.name}</span><span>{money(r.balance)}</span></Link>)}
      </> : report.cash.map(r => <Link className="summary-row" key={r.account_id} href={`/ledger?account=${r.account_id}`}><span>{r.name}</span><strong className="number">{money(r.balance)}</strong></Link>)}<PendingNote count={report.balancePending} />
    </Card></div>
    <div className="daily-grid three"><Card title="Dues" action={<Link href="/people">People</Link>}>
      <div className="dues-totals"><Link href="/receivables"><span className="meta">Receivable</span><strong className="number">{money(report.people.receivable)}</strong></Link><Link href="/payables"><span className="meta">Payable</span><strong className="number">{money(report.people.payable)}</strong></Link></div>
      {report.people.rows.some(r => r.balance) ? report.people.rows.filter(r => r.balance).slice(0, 5).map(r => <Link className="summary-row" href={`/people?id=${r.person.id}`} key={r.person.id}><span>{r.person.name}</span><span className="number">{money(Math.abs(r.balance))}<small className="meta"> {r.balance > 0 ? "due" : "owed"}</small></span></Link>) : <Empty title="All settled" />}<PendingNote count={report.balancePending} />
    </Card><Card title="Top income" action={<Link href="/profit">Profit account</Link>}>{top("income", report.income)}<PendingNote count={report.pending} /></Card><Card title="Top expenses" action={<Link href="/profit">Profit account</Link>}>{top("expense", report.expenses)}<PendingNote count={report.pending} /></Card></div>
    <div className="daily-grid two-one"><Card title="Recent entries" action={<Link href="/transactions">All entries</Link>}>{recent.length ? <EntryList book={book} entries={recent} onEdit={edit => set({ edit })} /> : <Empty title="No entries yet" />}<PendingNote count={recent.filter(e => e.pending).length} /></Card><Card title="Overdue" action={<span className="meta">Over 30 days</span>}>{report.late.length ? report.late.map(r => <Link className="summary-row" href={`/people?id=${r.person.id}`} key={r.person.id}><span>{r.person.name}<small className="meta tone-neg">{r.days} days</small></span><strong className="number tone-neg">{money(r.amount)}</strong></Link>) : <Empty title="Nothing overdue" />}<PendingNote count={report.balancePending} /></Card></div>
  </div>;
}
