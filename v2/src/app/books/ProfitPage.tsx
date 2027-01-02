import { useBook } from "../../data/hooks";
import { profitReport } from "../../engine/books-reports";
import { formatMoney } from "../../lib/money";
import { Card } from "../../ui/Card";
import { Button } from "../../ui/Button";
import { Link } from "../navigation";
import { csv, decimalMoney, download } from "../daily/export";
import { HeaderActions, ReportPeriod, usePeriod, ReportNote, printReport, waitingRow } from "./common";
export default function ProfitPage() {
  const book = useBook(b => b)!,
    p = usePeriod(),
    r = profitReport(book, p.from, p.to);
  const headings = ["Account", "Share", "Amount (Rs)"],
    rows = r.rows.map(a => [a.name, `${a.share}%`, decimalMoney(a.amount)]);
  rows.push(
    ["Total income", "", decimalMoney(r.income)],
    ["Total expenses", "", decimalMoney(r.expense)],
    [r.net < 0 ? "Net loss" : "Net profit", "", decimalMoney(r.net)],
  );
  return (
    <div className="daily-stack">
      <HeaderActions>
        <ReportPeriod />
        <Button
          onClick={() => download("profit.csv", csv([headings, ...rows, ...waitingRow(book, p.to, p.from)]))}
        >
          CSV
        </Button>
        <Button
          onClick={() => printReport(book, { title: "Profit account", ...p, headings, numeric: 1, rows })}
        >
          Print
        </Button>
      </HeaderActions>
      <Card title="Profit account">
        <table aria-label="Profit account">
          <thead>
            <tr>
              <th>Account</th>
              <th className="numeric">Share</th>
              <th className="numeric">Amount (Rs)</th>
            </tr>
          </thead>
          <tbody>
            {(["income", "expense"] as const).map(type => (
              <ProfitGroup
                key={type}
                type={type}
                rows={r.rows.filter(a => a.type === type && a.amount !== 0)}
                total={type === "income" ? r.income : r.expense}
              />
            ))}
            <tr className={`final ${r.net < 0 ? "tone-neg" : ""}`}>
              <td colSpan={2}>
                <strong>{r.net < 0 ? "Net loss" : "Net profit"}</strong>
              </td>
              <td className="numeric">
                <strong>{formatMoney(r.net)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
        <ReportNote from={p.from} to={p.to} />
      </Card>
    </div>
  );
}
function ProfitGroup({
  type,
  rows,
  total,
}: {
  type: "income" | "expense";
  rows: ReturnType<typeof profitReport>["rows"];
  total: number;
}) {
  return (
    <>
      <tr className="subtotal">
        <td colSpan={3}>{type === "income" ? "Income" : "Expenses"}</td>
      </tr>
      {!rows.length && (
        <tr>
          <td colSpan={3} className="meta">
            {type === "income" ? "No income in this period" : "No expenses in this period"}
          </td>
        </tr>
      )}
      {rows.map(r => (
        <tr key={r.account_id}>
          <td>
            <Link href={`/ledger?account=${r.account_id}`}>{r.name}</Link>
          </td>
          <td className="numeric" data-label="Share">
            {r.share}%
          </td>
          <td className="numeric" data-label="Amount (Rs)">
            {formatMoney(r.amount)}
          </td>
        </tr>
      ))}
      <tr className="subtotal">
        <td colSpan={2}>Total {type === "income" ? "income" : "expenses"}</td>
        <td className="numeric">{formatMoney(total)}</td>
      </tr>
    </>
  );
}
