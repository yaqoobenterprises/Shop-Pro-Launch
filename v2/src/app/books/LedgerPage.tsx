import { useBook } from "../../data/hooks";
import { ledgerReport } from "../../engine/books-reports";
import { formatMoney } from "../../lib/money";
import { Card } from "../../ui/Card";
import { Table } from "../../ui/Table";
import { Picker } from "../../ui/Picker";
import { Field } from "../../ui/Field";
import { Button } from "../../ui/Button";
import { describeEntry } from "../describe";
import { csv, decimalMoney, download, entryNo } from "../daily/export";
import {
  HeaderActions,
  ReportPeriod,
  usePeriod,
  useQuery,
  Figures,
  ReportNote,
  EntryNumber,
  dateLabel,
  balanceWords,
  printReport,
  waitingRow,
} from "./common";
export default function LedgerPage() {
  const book = useBook(b => b)!,
    { params, set } = useQuery(),
    p = usePeriod();
  const person = params.get("person"),
    requested = params.get("account"),
    account =
      requested && book.accounts.has(requested) ? requested : person ? null : book.roleAccount("cash").id;
  const a = account ? book.accounts.get(account)! : null,
    selectedPerson =
      person && book.people.has(person) && (!a || a.control === book.people.get(person)?.kind)
        ? person
        : null;
  const r = ledgerReport(book, account, selectedPerson, p.from, p.to),
    title = a?.name ?? book.people.get(selectedPerson!)?.name ?? "Person ledger";
  const headings = ["Date", "Particulars", "Entry", "Debit (Rs)", "Credit (Rs)", "Balance (Rs)"];
  const rows = r.rows.map(row => [
    dateLabel(row.date),
    row.entry_id ? describeEntry(book, book.entries.get(row.entry_id)!).title : row.memo,
    row.entry_id ? entryNo(book.entries.get(row.entry_id)!) : "",
    decimalMoney(row.debit),
    decimalMoney(row.credit),
    balanceWords(row.balance, r.normal),
  ]);
  return (
    <div className="daily-stack">
      <HeaderActions>
        <ReportPeriod />
        <Button onClick={() => download("ledger.csv", csv([headings, ...rows, ...waitingRow(book, p.to)]))}>
          CSV
        </Button>
        <Button
          onClick={() =>
            printReport(book, {
              title: `Ledger · ${title}`,
              ...p,
              headings,
              numeric: 3,
              rows,
              closing: `Closing balance: ${balanceWords(r.closing, r.normal)}`,
            })
          }
        >
          Print
        </Button>
      </HeaderActions>
      <div className="book-picker-row">
        <Field label="Account">
          <Picker
            label="Choose ledger account"
            value={account ?? "person"}
            onValueChange={account =>
              set({
                account: account === "person" ? null : account,
                person: account === "person" ? person : null,
              })
            }
            options={[
              ...(selectedPerson ? [{ value: "person", label: "All control accounts" }] : []),
              ...[...book.accounts.values()].map(a => ({
                value: a.id,
                label: a.name,
                meta: a.code ? String(a.code) : "Waiting to sync",
              })),
            ]}
          />
        </Field>
        {(a?.control || !account) && (
          <Field label="Person">
            <Picker
              label="Choose ledger person"
              value={selectedPerson ?? "all"}
              onValueChange={person => set({ person: person === "all" ? null : person })}
              options={[
                ...(account ? [{ value: "all", label: "All people" }] : []),
                ...[...book.people.values()]
                  .filter(person => !a || person.kind === a.control)
                  .map(person => ({ value: person.id, label: person.name })),
              ]}
            />
          </Field>
        )}
      </div>
      <h2 className="sr-only">{title}</h2>
      <Figures
        cells={[
          { label: "Opening balance", value: balanceWords(r.opening, r.normal) },
          { label: "Debits", value: formatMoney(r.debit, { rs: true }) },
          { label: "Credits", value: formatMoney(r.credit, { rs: true }) },
          { label: "Closing balance", value: balanceWords(r.closing, r.normal) },
        ]}
      />
      <ReportNote to={p.to} />
      <Card title="Ledger">
        <Table
          label="Ledger"
          data={r.rows}
          onRowClick={row => {
            if (row.entry_id) set({ edit: row.entry_id });
          }}
          columns={[
            { key: "date", label: "Date", mobile: "meta", render: row => dateLabel(row.date) },
            {
              key: "memo",
              label: "Particulars",
              mobile: "title",
              render: row =>
                row.entry_id ? describeEntry(book, book.entries.get(row.entry_id)!).title : row.memo,
            },
            {
              key: "entry_no",
              label: "Entry",
              render: row => (row.entry_id ? <EntryNumber entry={book.entries.get(row.entry_id)!} /> : null),
            },
            {
              key: "debit",
              label: "Debit (Rs)",
              numeric: true,
              render: row => (row.debit ? formatMoney(row.debit) : ""),
            },
            {
              key: "credit",
              label: "Credit (Rs)",
              numeric: true,
              render: row => (row.credit ? formatMoney(row.credit) : ""),
            },
            {
              key: "balance",
              label: "Balance (Rs)",
              numeric: true,
              render: row => balanceWords(row.balance, r.normal).replace("Rs ", ""),
            },
          ]}
        />
        <ReportNote to={p.to} />
      </Card>
    </div>
  );
}
