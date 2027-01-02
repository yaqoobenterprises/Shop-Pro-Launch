import { useBook } from "../../data/hooks";
import { balanceSheetReport } from "../../engine/books-reports";
import { formatMoney } from "../../lib/money";
import { Card } from "../../ui/Card";
import { Button } from "../../ui/Button";
import { DateInput } from "../../ui/DateInput";
import { Link } from "../navigation";
import { csv, decimalMoney, download } from "../daily/export";
import { HeaderActions, ReportNote, useQuery, money, dateLabel, printReport, waitingRow } from "./common";
export default function BalancePage() {
  const book = useBook(b => b)!,
    { params, set } = useQuery(),
    to = params.get("date") ?? book.today,
    r = balanceSheetReport(book, to);
  const headings = ["Section", "Account", "Amount (Rs)"],
    rows = [
      ...r.assets.map(a => ["Assets", a.name, decimalMoney(a.balance)]),
      ...r.liabilities.map(a => ["Liabilities", a.name, decimalMoney(a.balance)]),
      ...r.equity.map(a => ["Equity", a.name, decimalMoney(a.balance)]),
      ["Equity", "Profit to date", decimalMoney(r.profit)],
      ["Assets", "Total", decimalMoney(r.assetTotal)],
      ["Liabilities & equity", "Total", decimalMoney(r.otherTotal)],
    ];
  const table = (accounts: typeof r.assets) => (
    <table>
      <thead>
        <tr>
          <th>Account</th>
          <th className="numeric">Balance (Rs)</th>
        </tr>
      </thead>
      <tbody>
        {accounts.map(a => (
          <tr key={a.account_id}>
            <td>
              <Link href={`/ledger?account=${a.account_id}`}>{a.name}</Link>
            </td>
            <td className="numeric" data-label="Balance (Rs)">
              {formatMoney(a.balance)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <div className="daily-stack">
      <HeaderActions>
        <DateInput label="As of" value={to} onValueChange={date => set({ date })} />
        <Button
          onClick={() => download("balance-sheet.csv", csv([headings, ...rows, ...waitingRow(book, to)]))}
        >
          CSV
        </Button>
        <Button
          onClick={() =>
            printReport(book, {
              title: "Balance sheet",
              to,
              period: `As of ${dateLabel(to)}`,
              headings,
              numeric: 2,
              rows,
            })
          }
        >
          Print
        </Button>
      </HeaderActions>
      {r.difference !== 0 && (
        <p className="error" role="alert">
          The books don't balance by {money(Math.abs(r.difference))}. Contact support
        </p>
      )}
      <div className="balance-sides">
        <Card title="Assets">
          {table(r.assets)}
          <div className="transaction-footer">
            <strong>Total assets</strong>
            <strong className="number">{money(r.assetTotal)}</strong>
          </div>
          <ReportNote to={to} />
        </Card>
        <Card title="Liabilities & equity">
          <h3>Liabilities</h3>
          {table(r.liabilities)}
          <h3 className="book-subheading">Equity</h3>
          {table(r.equity)}
          <div className="spread book-profit">
            <Link href="/profit">Profit to date</Link>
            <strong className={`number ${r.profit < 0 ? "tone-neg" : ""}`}>{money(r.profit)}</strong>
          </div>
          <div className="transaction-footer">
            <strong>Total liabilities & equity</strong>
            <strong className="number">{money(r.otherTotal)}</strong>
          </div>
          <ReportNote to={to} />
        </Card>
      </div>
    </div>
  );
}
