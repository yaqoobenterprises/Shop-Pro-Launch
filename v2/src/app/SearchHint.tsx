import { useEffect, useMemo, useState } from "react";
import type { Book } from "../engine/book";
import { compare } from "../engine/indexes";

/** The header search shows what it can find, one example at a time, taken from the shop's own books. */
export function searchHints(book: Book | null | undefined): string[] {
  const hints = ["people, entries and actions"];
  if (!book) return hints;
  const person = [...book.people.values()].find(p => !p.archived_at);
  const entry = [...book.entries.values()]
    .filter(e => !e.deleted_at && e.no)
    .sort(compare)
    .at(-1);
  const income = [...book.accounts.values()].find(a => a.type === "income" && !a.role && !a.archived_at);
  if (person) hints.push(`“${person.name}”`);
  if (entry) hints.push(`“#${entry.no}”`);
  if (income) hints.push(`“${income.name.toLowerCase()}”`);
  return hints;
}

export function SearchHint({ book }: { book: Book | null | undefined }) {
  const hints = useMemo(() => searchHints(book), [book]);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (hints.length < 2 || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => {
      if (!document.hidden) setIndex(i => (i + 1) % hints.length);
    }, 2800);
    return () => clearInterval(timer);
  }, [hints.length]);
  const text = hints[index % hints.length];
  // The key restarts the CSS slide each time the example changes; nothing is measured.
  return (
    <span className="hint-rot">
      <span key={text}>{text}</span>
    </span>
  );
}
