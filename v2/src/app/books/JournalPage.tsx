import { useBook } from "../../data/hooks";
import { journalReport } from "../../engine/books-reports";
import { formatMoney } from "../../lib/money";
import { Card } from "../../ui/Card";
import { Button } from "../../ui/Button";
import { SearchInput } from "../../ui/Input";
import { Empty } from "../../ui/Empty";
import { describeEntry } from "../describe";
import { download, transactionsCsv } from "../daily/export";
import {
  EntryNumber,
  HeaderActions,
  ReportNote,
  ReportPeriod,
  usePeriod,
  useQuery,
  dateLabel,
} from "./common";
import { JournalDrawer } from "./JournalDrawer";
export default function JournalPage() {
  const book = useBook(b => b)!,
    { params, set } = useQuery(),
    p = usePeriod(),
    q = params.get("q") ?? "";
  const rows = journalReport(book, p.from, p.to, q);
  return (
    <div className="daily-stack">
      <HeaderActions>
        <ReportPeriod />
        <Button
          onClick={() =>
            download(
              "journal.csv",
              transactionsCsv(
                book,
                rows.map(r => r.entry),
              ),
            )
          }
        >
          CSV
        </Button>
        <Button variant="primary" onClick={() => set({ new: "1" })}>
          New journal entry
        </Button>
      </HeaderActions>
      <SearchInput
        aria-label="Search journal"
        placeholder="Search note, account or #"
        value={q}
        onChange={e => set({ q: e.target.value || null }, true)}
      />
      <Card title="Entries">
        {rows.length ? (
          <div className="table-scroll">
            <table aria-label="Journal" className="journal-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Particulars</th>
                  <th>L.F.</th>
                  <th className="numeric">Debit (Rs)</th>
                  <th className="numeric">Credit (Rs)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ entry, lines }) => (
                  <JournalRows
                    key={entry.id}
                    id={entry.id}
                    lines={lines}
                    onOpen={() => set({ edit: entry.id })}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No entries in this period" />
        )}
        <ReportNote from={p.from} to={p.to} />
      </Card>
      {params.get("new") === "1" && <JournalDrawer onClose={() => set({ new: null }, true)} />}
    </div>
  );
}
function JournalRows({
  id,
  lines,
  onOpen,
}: {
  id: string;
  lines: ReturnType<typeof journalReport>[number]["lines"];
  onOpen: () => void;
}) {
  const book = useBook(b => b)!,
    e = book.entries.get(id)!;
  return (
    <>
      <tr
        className="subtotal"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={event => {
          if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          onOpen();
        }}
      >
        <td data-label="Date">{dateLabel(e.date)}</td>
        <td colSpan={4}>
          <button className="book-link" type="button" onClick={onOpen}>
            {journalHeading(describeEntry(book, e).title, e.memo)} · <EntryNumber entry={e} />
          </button>
        </td>
      </tr>
      {lines.map(l => (
        <tr key={l.id} onClick={onOpen}>
          <td />
          <td className={l.credit ? "journal-credit" : ""}>
            {l.credit ? "To " : ""}
            {book.accounts.get(l.account_id)?.name}
            {l.person_id && <small className="meta">{book.people.get(l.person_id)?.name}</small>}
          </td>
          <td className="meta number journal-code">{book.accounts.get(l.account_id)?.code}</td>
          <td className="numeric" data-side="Dr">
            {l.debit ? formatMoney(l.debit) : ""}
          </td>
          <td className="numeric" data-side="Cr">
            {l.credit ? formatMoney(l.credit) : ""}
          </td>
        </tr>
      ))}
    </>
  );
}
/** "Sales · Weekly groceries", without repeating a note that only says the title again. */
function journalHeading(title: string, memo: string) {
  return memo && memo !== title ? `${title} · ${memo}` : title;
}
