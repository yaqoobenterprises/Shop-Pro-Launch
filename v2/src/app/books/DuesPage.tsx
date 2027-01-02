import { useState } from "react";
import { PersonName } from "../PersonAvatar";
import { billMonths, monthName, type BillMonth } from "../../engine/bills";
import type { Bill } from "../../engine/types";
import { Button } from "../../ui/Button";
import { Badge } from "../../ui/Badge";
import { BillDrawer } from "./BillDrawer";
import { useBook } from "../../data/hooks";
import { duesReport, loansReport } from "../../engine/books-reports";
import { formatMoney } from "../../lib/money";
import { KpiStrip } from "../../ui/KpiStrip";
import { Card } from "../../ui/Card";
import { Table } from "../../ui/Table";
import { DateInput } from "../../ui/DateInput";
import { Link, useRoute, useRouter } from "../navigation";
import { HeaderActions, ReportNote, useQuery } from "./common";
import { dateLabel } from "../daily/shared";
export default function DuesPage() {
  const book = useBook(b => b)!,
    route = useRoute(),
    router = useRouter(),
    { params, set } = useQuery();
  const receivable = route.path === "/receivables",
    date = params.get("date") ?? book.today,
    r = duesReport(book, receivable, date);
  const loans = receivable ? null : loansReport(book, date);
  return (
    <div className="daily-stack">
      <HeaderActions>
        <DateInput label="As of" value={date} onValueChange={date => set({ date })} />
      </HeaderActions>
      <KpiStrip
        cells={[
          { label: "Total due", paisa: r.total, meta: receivable ? "Customers" : "Suppliers" },
          {
            label: "Over 30 days",
            paisa: r.overdue,
            meta: "Outstanding",
            tone: r.overdue > 0 ? "neg" : undefined,
          },
          {
            label: receivable ? "Advances received" : "Advances paid",
            paisa: r.advance,
            meta: "Applied to future credit",
          },
          ...(loans
            ? [
                {
                  label: "Loans",
                  paisa: loans.owed,
                  meta: `${loans.lenders} ${loans.lenders === 1 ? "lender" : "lenders"}`,
                },
              ]
            : []),
        ]}
      />
      <ReportNote to={date} />
      <Card title="Ageing">
        <Table
          label="Ageing"
          empty={receivable ? "Nobody owes you money" : "Nothing to pay"}
          data={r.rows}
          onRowClick={p => router.navigate(`/people?id=${p.id}`)}
          columns={[
            {
              key: "name",
              label: receivable ? "Customer" : "Supplier",
              render: p => <PersonName id={p.id} name={p.name} />,
            },
            { key: "d0_30", label: "0–30 (Rs)", numeric: true, render: p => cell(p.d0_30) },
            { key: "d31_60", label: "31–60 (Rs)", numeric: true, render: p => cell(p.d31_60) },
            { key: "d61_90", label: "61–90 (Rs)", numeric: true, render: p => cell(p.d61_90) },
            { key: "d90_plus", label: "90+ (Rs)", numeric: true, render: p => cell(p.d90_plus) },
            {
              key: "total",
              label: "Total (Rs)",
              numeric: true,
              mobile: "value",
              render: p => formatMoney(p.total),
            },
            {
              key: "days",
              label: "Oldest (days)",
              numeric: true,
              mobile: "meta",
              mobileLabel: "Oldest, days:",
            },
            {
              key: "id",
              label: "Action",
              mobile: "action",
              render: p => (
                <Link
                  className="button ghost sm"
                  onClick={e => e.stopPropagation()}
                  href={`/entry?kind=${receivable ? "receive" : "pay"}&person=${p.id}&due=1`}
                >
                  {receivable ? "Receive" : "Pay"}
                </Link>
              ),
            },
          ]}
        />
        <ReportNote to={date} />
      </Card>
      {!receivable && <BillsCard />}
      {loans && (
        <Card title="Loans">
          <Table
            label="Loans"
            empty="No money borrowed"
            data={loans.rows}
            onRowClick={p => router.navigate(`/people?id=${p.id}`)}
            columns={[
              { key: "name", label: "Lender", render: p => <PersonName id={p.id} name={p.name} /> },
              { key: "since", label: "Since", mobile: "meta", render: p => dateLabel(p.since) },
              {
                key: "borrowed",
                label: "Borrowed (Rs)",
                numeric: true,
                render: p => formatMoney(p.borrowed),
              },
              { key: "repaid", label: "Repaid (Rs)", numeric: true, render: p => cell(p.repaid) },
              {
                key: "owed",
                label: "Still owed (Rs)",
                numeric: true,
                mobile: "value",
                render: p => formatMoney(p.owed),
              },
              {
                key: "id",
                label: "Action",
                mobile: "action",
                render: p =>
                  p.owed > 0 ? (
                    <Link
                      className="button ghost sm"
                      onClick={e => e.stopPropagation()}
                      href={`/entry?kind=loan_out&person=${p.id}&due=1`}
                    >
                      Repay
                    </Link>
                  ) : null,
              },
            ]}
          />
          <ReportNote to={date} />
        </Card>
      )}
      <Card title={receivable ? "Advances received" : "Advances paid"}>
        <Table
          label="Advances"
          empty={receivable ? "No advances from customers" : "No advances to suppliers"}
          data={r.advances}
          onRowClick={p => router.navigate(`/people?id=${p.id}`)}
          columns={[
            { key: "name", label: "Person", render: p => <PersonName id={p.id} name={p.name} /> },
            { key: "balance", label: "Advance (Rs)", numeric: true, render: p => formatMoney(p.balance) },
          ]}
        />
        <ReportNote to={date} />
      </Card>
    </div>
  );
}
/** An empty ageing bucket reads as a dash, so the amounts that are due stand out. */
function cell(paisa: number) {
  return paisa ? (
    formatMoney(paisa)
  ) : (
    <span className="meta" aria-label="None">
      —
    </span>
  );
}

/** Monthly bills: each bill's months still to record (late first) and where this month stands. */
function BillsCard() {
  const book = useBook(b => b)!,
    [editing, setEditing] = useState<Bill | "new" | null>(null);
  const rows = billMonths(book).map(m => ({ ...m, id: `${m.bill.id}:${m.month}` }));
  const day = (d: string) =>
    new Intl.DateTimeFormat("en-PK", { day: "numeric", month: "short", timeZone: "UTC" }).format(
      new Date(`${d}T00:00:00Z`),
    );
  const when = (m: BillMonth) =>
    m.state === "recorded" ? (
      <Badge tone="pos">Recorded</Badge>
    ) : m.state === "late" ? (
      <Badge tone="neg">Late, {day(m.due)}</Badge>
    ) : m.daysLeft === 0 ? (
      <Badge tone="warn">Due today</Badge>
    ) : (
      <span className="meta">
        In {m.daysLeft} {m.daysLeft === 1 ? "day" : "days"}, {day(m.due)}
      </span>
    );
  const amount = (m: BillMonth) =>
    m.amount !== null ? (
      formatMoney(m.amount)
    ) : m.entry ? (
      formatMoney(m.entry.amount)
    ) : (
      <span className="meta">{m.suggested ? `Last ${formatMoney(m.suggested)}` : "Changes"}</span>
    );
  return (
    <Card
      title="Monthly bills"
      action={
        <Button size="sm" onClick={() => setEditing("new")}>
          Add bill
        </Button>
      }
    >
      {book.bills.size === 0 ? (
        <p className="meta bills-empty">
          Add rent, electricity or any bill you pay every month. Shop Pro reminds you when it is due, and
          records it in one click.
        </p>
      ) : (
        <Table
          label="Monthly bills"
          empty="No bills to record"
          data={rows}
          onRowClick={m => setEditing(m.bill)}
          columns={[
            {
              key: "id",
              label: "Bill",
              render: m => (
                <span className="bill-name">
                  <strong>{m.bill.name}</strong>
                  <span className="meta">
                    {monthName(m.month)}
                    {m.bill.person_id ? ` · ${book.people.get(m.bill.person_id)?.name ?? ""}` : ""}
                  </span>
                </span>
              ),
            },
            { key: "due", label: "When", mobile: "meta", render: when },
            { key: "amount", label: "Amount (Rs)", numeric: true, mobile: "value", render: amount },
            {
              key: "state",
              label: "Action",
              mobile: "action",
              render: m =>
                m.entry ? (
                  <Link
                    className="button ghost sm"
                    onClick={e => e.stopPropagation()}
                    href={`/payables?view=${m.entry.id}`}
                  >
                    {m.entry.no ? `#${m.entry.no}` : "View"}
                  </Link>
                ) : (
                  <Link
                    className="button ghost sm"
                    onClick={e => e.stopPropagation()}
                    href={`/entry?kind=expense&bill=${m.bill.id}&month=${m.month}`}
                  >
                    Record
                  </Link>
                ),
            },
          ]}
        />
      )}
      {editing && (
        <BillDrawer bill={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </Card>
  );
}
