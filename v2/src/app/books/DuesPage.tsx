import { PersonName } from "../PersonAvatar";
import { useBook } from "../../data/hooks";
import { duesReport } from "../../engine/books-reports";
import { formatMoney } from "../../lib/money";
import { KpiStrip } from "../../ui/KpiStrip";
import { Card } from "../../ui/Card";
import { Table } from "../../ui/Table";
import { DateInput } from "../../ui/DateInput";
import { Link, useRoute, useRouter } from "../navigation";
import { HeaderActions, ReportNote, useQuery } from "./common";
import { decimalMoney } from "../daily/export";
export default function DuesPage() {
  const book = useBook(b => b)!, route = useRoute(), router = useRouter(), { params, set } = useQuery();
  const receivable = route.path === "/receivables", date = params.get("date") ?? book.today, r = duesReport(book, receivable, date);
  return <div className="daily-stack"><HeaderActions><DateInput label="As of" value={date} onValueChange={date => set({ date })} /></HeaderActions>
    <KpiStrip cells={[{ label: "Total due", paisa: r.total, meta: receivable ? "Customers" : "Suppliers" }, { label: "Over 30 days", paisa: r.overdue, meta: "Outstanding", tone: r.overdue > 0 ? "neg" : undefined }, { label: receivable ? "Advances received" : "Advances paid", paisa: r.advance, meta: "Applied to future credit" }]} /><ReportNote to={date} />
    <Card title="Ageing"><Table label="Ageing" empty={receivable ? "Nobody owes you money" : "Nothing to pay"} data={r.rows} onRowClick={p => router.navigate(`/people?id=${p.id}`)} columns={[
      { key: "name", label: receivable ? "Customer" : "Supplier", render: p => <PersonName id={p.id} name={p.name} /> }, { key: "d0_30", label: "0–30 (Rs)", numeric: true, render: p => cell(p.d0_30) },
      { key: "d31_60", label: "31–60 (Rs)", numeric: true, render: p => cell(p.d31_60) }, { key: "d61_90", label: "61–90 (Rs)", numeric: true, render: p => cell(p.d61_90) },
      { key: "d90_plus", label: "90+ (Rs)", numeric: true, render: p => cell(p.d90_plus) }, { key: "total", label: "Total (Rs)", numeric: true, mobile: "value", render: p => formatMoney(p.total) }, { key: "days", label: "Oldest (days)", numeric: true, mobile: "meta", mobileLabel: "Oldest, days:" },
      { key: "id", label: "Action", mobile: "action", render: p => <Link className="button ghost sm" onClick={e => e.stopPropagation()} href={`/entry?kind=${receivable ? "receive" : "pay"}&person=${p.id}&amount=${decimalMoney(p.total)}`}>{receivable ? "Receive" : "Pay"}</Link> },
    ]} /><ReportNote to={date} /></Card>
    <Card title={receivable ? "Advances received" : "Advances paid"}><Table label="Advances" empty={receivable ? "No advances from customers" : "No advances to suppliers"} data={r.advances} onRowClick={p => router.navigate(`/people?id=${p.id}`)} columns={[{ key: "name", label: "Person", render: p => <PersonName id={p.id} name={p.name} /> }, { key: "balance", label: "Advance (Rs)", numeric: true, render: p => formatMoney(p.balance) }]} /><ReportNote to={date} /></Card>
  </div>;
}
/** An empty ageing bucket reads as a dash, so the amounts that are due stand out. */
function cell(paisa: number) { return paisa ? formatMoney(paisa) : <span className="meta" aria-label="None">—</span>; }
