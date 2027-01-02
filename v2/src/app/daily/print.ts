import type { Book } from "../../engine/book";
import { dateLabel } from "./shared";
export const escapeHtml = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
/** The dates a printed page covers, in words. */
export function periodText(from: string, to: string): string {
  if (to >= "9999") return from <= "2000-01-01" ? "All dates" : `From ${dateLabel(from)}`;
  return from <= "2000-01-01"
    ? `Up to ${dateLabel(to)}`
    : from === to
      ? dateLabel(from)
      : `${dateLabel(from)} to ${dateLabel(to)}`;
}
const printedAt = (timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date());
/** One printed page: which shop, what it is, the dates it covers, when it was printed and what is still waiting,
 *  so a paper copy can never pass for more than it is. Columns from `numeric` on hold figures. */
export function pageHtml(
  book: Book,
  page: {
    title: string;
    about?: string;
    period: string;
    headings: string[];
    numeric: number;
    rows: unknown[][];
    closing?: string;
    waiting?: string;
  },
) {
  const o = book.organization,
    cell = (tag: "td" | "th") => (v: unknown, i: number) =>
      `<${tag}${i >= page.numeric ? ' class="n"' : ""}>${escapeHtml(v)}</${tag}>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${escapeHtml(page.title)}</title>
<style>body{font:13px/20px system-ui,sans-serif;color:black;margin:24px}h1{font-size:20px;line-height:28px;margin:0}h2{font-size:15px;line-height:24px;margin:16px 0 0}p{margin:0}.m{color:dimgray}.w{margin:12px 0 0;padding:8px 12px;border:1px solid black}
table{width:100%;border-collapse:collapse;margin:16px 0}thead{display:table-header-group}tr{break-inside:avoid}th,td{padding:4px 8px 4px 0;text-align:left;vertical-align:top;border-bottom:1px solid lightgray}.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.c{font-weight:600;font-size:15px}</style>
<body><h1>${escapeHtml(o.name)}</h1>${[o.address, o.phone]
    .filter(Boolean)
    .map(v => `<p class="m">${escapeHtml(v)}</p>`)
    .join(
      "",
    )}<h2>${escapeHtml(page.title)}</h2>${page.about ? `<p>${escapeHtml(page.about)}</p>` : ""}<p class="m">${escapeHtml(page.period)} · Printed ${escapeHtml(printedAt(o.timezone))}</p>
<table><thead><tr>${page.headings.map(cell("th")).join("")}</tr></thead><tbody>${page.rows.map(r => `<tr>${r.map(cell("td")).join("")}</tr>`).join("")}</tbody></table>${page.closing ? `<p class="c">${escapeHtml(page.closing)}</p>` : ""}${page.waiting ? `<p class="w">${escapeHtml(page.waiting)}</p>` : ""}</body></html>`;
}
export function openPrint(html: string) {
  const page = window.open("", "_blank");
  if (!page) return false;
  page.opener = null;
  page.document.write(html);
  page.document.close();
  page.focus();
  page.print();
  return true;
}
export const includesWaiting = (count: number) =>
  count ? `Includes ${count} ${count === 1 ? "entry" : "entries"} waiting to sync. Not confirmed yet.` : "";
