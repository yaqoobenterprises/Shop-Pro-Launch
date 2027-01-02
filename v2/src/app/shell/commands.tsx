import type { Book } from "../../engine/book";
import { peopleSummary } from "../../engine/daily-reports";
import { compare } from "../../engine/indexes";
import { formatMoney } from "../../lib/money";
import type { CommandItem } from "../../ui/CommandPalette";
import { openNewEntry } from "../daily/new-entry";
import { describeEntry } from "../describe";
import { PersonAvatar } from "../PersonAvatar";
import { pages } from "../router";

/** Everything the search window can find: pages, actions, people, entries and accounts. */
export function commandsFor({
  book,
  path,
  go,
  onTheme,
  onSignOut,
}: {
  book: Book | null | undefined;
  /** The page that is open: an entry opens on top of it. */
  path: string;
  go: (path: string) => void;
  onTheme: () => void;
  onSignOut: () => void;
}): CommandItem[] {
  return [
    ...pages.map(([path, label]) => ({
      id: path,
      label,
      group: "Go to" as const,
      onSelect: () => go(`/${path}`),
    })),
    { id: "new-entry", label: "New entry", group: "Actions", onSelect: () => openNewEntry() },
    {
      id: "new-expense",
      label: "New expense",
      group: "Actions",
      onSelect: () => openNewEntry({ kind: "expense" }),
    },
    {
      id: "transfer",
      label: "Move money between accounts",
      group: "Actions",
      onSelect: () => openNewEntry({ kind: "transfer" }),
    },
    { id: "theme", label: "Switch theme", group: "Actions", onSelect: onTheme },
    {
      id: "sign-out",
      label: "Sign out",
      group: "Actions",
      onSelect: onSignOut,
    },
    ...(book ? peopleSummary(book, book.today).rows : [])
      .filter(r => !r.person.archived_at)
      .map(r => ({
        id: `person:${r.person.id}`,
        label: r.person.name,
        group: "People" as const,
        icon: <PersonAvatar person={r.person} size={24} />,
        meta:
          r.balance > 0
            ? `Owes you ${formatMoney(r.balance, { rs: true })}`
            : r.balance < 0
              ? `You owe ${formatMoney(-r.balance, { rs: true })}`
              : undefined,
        onSelect: () => go(`/people?id=${encodeURIComponent(r.person.id)}`),
      })),
    // The latest 300 entries: search by what it was, its number, its note or its amount.
    ...(book
      ? [...book.entries.values()]
          .filter(e => !e.deleted_at && e.kind !== "close")
          .sort(compare)
          .slice(-300)
          .reverse()
      : []
    ).map(e => {
      const d = describeEntry(book!, e);
      return {
        id: `entry:${e.id}`,
        label: `${d.title}${e.memo && e.memo !== d.title ? `, ${e.memo}` : ""}${d.who ? ` · ${d.who}` : ""}`,
        group: "Entries" as const,
        meta: `${e.no ? `#${e.no}` : "Pending"} · ${formatMoney(d.flow === "out" ? -d.amount : d.amount, { sign: d.flow !== "none" })}`,
        onSelect: () => go(`${path}?view=${encodeURIComponent(e.id)}`),
      };
    }),
    ...[...(book?.accounts.values() ?? [])]
      .filter(a => !a.archived_at)
      .map(a => ({
        id: `account:${a.id}`,
        label: `${a.code} · ${a.name}`,
        group: "Accounts" as const,
        onSelect: () => go(`/ledger?account=${encodeURIComponent(a.id)}`),
      })),
  ];
}
