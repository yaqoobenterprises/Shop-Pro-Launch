import type { ReactNode } from "react";
import "../../styles/books.css";
import { useBook } from "../../data/hooks";
import { pendingCount } from "../../engine/daily-reports";
import { formatMoney } from "../../lib/money";
import { PendingNote, dateLabel, useQuery, queryPeriod, periodQuery } from "../daily/shared";
import { PeriodPicker } from "../../ui/PeriodPicker";
export { money, dateLabel, HeaderActions, EntryNumber, PendingNote, useQuery, useFollowToday } from "../daily/shared";
export function ReportPeriod() {
  const book = useBook(b => b)!, { params, set } = useQuery();
  return <PeriodPicker value={queryPeriod(params, book.today)} fyStartMonth={book.organization.fy_start_month} onValueChange={p => set(periodQuery(p))} />;
}
export function usePeriod() { const book = useBook(b => b)!, { params } = useQuery(); return queryPeriod(params, book.today); }
export function ReportNote({ from = "2000-01-01", to }: { from?: string; to?: string }) {
  const count = useBook(b => b ? pendingCount(b, { from, to: to ?? b.today }) : 0); return <PendingNote count={count} />;
}
export function Figures({ cells }: { cells: { label: string; value: ReactNode; meta?: string; negative?: boolean }[] }) {
  return <div className="card book-figures" role="group" aria-label="Report figures">{cells.map(c => <div key={c.label}><span className="meta">{c.label}</span><strong className={`figure number ${c.negative ? "tone-neg" : ""}`}>{c.value}</strong>{c.meta && <span className="meta">{c.meta}</span>}</div>)}</div>;
}
export const balanceWords = (amount: number, normal: "dr" | "cr" = "dr") => `${formatMoney(Math.abs(amount), { rs: true })} ${amount === 0 ? "" : (amount > 0) === (normal === "dr") ? "Debit" : "Credit"}`.trim();
export const escapeHtml = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function printReport(business: string, title: string, date: string, headings: string[], rows: unknown[][], footer = "") {
  const page = window.open("", "_blank"); if (!page) return false;
  page.opener = null;
  page.document.write(`<!doctype html><html lang="en"><meta charset="utf-8"><title>${escapeHtml(title)}</title><body><h1>${escapeHtml(business)}</h1><h2>${escapeHtml(title)}</h2><p>Printed ${escapeHtml(dateLabel(date))}</p><table><thead><tr>${headings.map(h => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody></table><p>${escapeHtml(footer)}</p></body></html>`);
  page.document.close(); page.focus(); page.print(); return true;
}
