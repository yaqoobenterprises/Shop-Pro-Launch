import type { ReactNode } from "react";
import "../../styles/books.css";
import { useBook } from "../../data/hooks";
import type { Book } from "../../engine/book";
import { includesWaiting, openPrint, pageHtml, periodText } from "../daily/print";
import { pendingCount } from "../../engine/daily-reports";
import { formatMoney } from "../../lib/money";
import { PendingNote, useQuery, queryPeriod, periodQuery } from "../daily/shared";
import { PeriodPicker } from "../../ui/PeriodPicker";
export {
  money,
  dateLabel,
  HeaderActions,
  EntryNumber,
  PendingNote,
  useQuery,
  useFollowToday,
} from "../daily/shared";
export function ReportPeriod() {
  const book = useBook(b => b)!,
    { params, set } = useQuery();
  return (
    <PeriodPicker
      value={queryPeriod(params, book.today)}
      fyStartMonth={book.organization.fy_start_month}
      onValueChange={p => set(periodQuery(p))}
    />
  );
}
export function usePeriod() {
  const book = useBook(b => b)!,
    { params } = useQuery();
  return queryPeriod(params, book.today);
}
export function ReportNote({ from = "2000-01-01", to }: { from?: string; to?: string }) {
  const count = useBook(b => (b ? pendingCount(b, { from, to: to ?? b.today }) : 0));
  return <PendingNote count={count} />;
}
export function Figures({
  cells,
}: {
  cells: { label: string; value: ReactNode; meta?: string; negative?: boolean }[];
}) {
  return (
    <div className="card book-figures" role="group" aria-label="Report figures">
      {cells.map(c => (
        <div key={c.label}>
          <span className="meta">{c.label}</span>
          <strong className={`figure number ${c.negative ? "tone-neg" : ""}`}>{c.value}</strong>
          {c.meta && <span className="meta">{c.meta}</span>}
        </div>
      ))}
    </div>
  );
}
export const balanceWords = (amount: number, normal: "dr" | "cr" = "dr") =>
  `${formatMoney(Math.abs(amount), { rs: true })} ${amount === 0 ? "" : amount > 0 === (normal === "dr") ? "Debit" : "Credit"}`.trim();
/** Prints a report that includes everything on this device, saying so when some of it is still waiting. */
export function printReport(
  book: Book,
  page: {
    title: string;
    from?: string;
    to: string;
    period?: string;
    headings: string[];
    numeric: number;
    rows: unknown[][];
    closing?: string;
  },
) {
  const from = page.from ?? "2000-01-01";
  return openPrint(
    pageHtml(book, {
      ...page,
      period: page.period ?? periodText(from, page.to),
      waiting: includesWaiting(pendingCount(book, { from, to: page.to })),
    }),
  );
}
/** The bottom row of an exported report while some of it is still waiting. */
export function waitingRow(book: Book, to: string, from = "2000-01-01"): string[][] {
  const text = includesWaiting(pendingCount(book, { from, to }));
  return text ? [[text]] : [];
}
