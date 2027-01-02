import { useMemo } from "react";
import type { Book } from "../../engine/book";
import { peopleSummary } from "../../engine/daily-reports";
import type { Entry } from "../../engine/types";
import { parseAmount } from "../../lib/money";
import { Picker } from "../../ui/Picker";
import { PersonAvatar } from "../PersonAvatar";
import { needsPerson, personKinds, type FormDraft } from "./draft";
import { FormField } from "./FormField";
import { personLabels } from "./PersonDrawer";
import { money } from "./shared";

/** The customer, supplier or lender, and what the entry does to their balance. */
export function PersonField({
  q,
  book,
  sale,
  soldTo,
  due,
  error,
  patch,
  onNew,
}: {
  q: FormDraft;
  book: Book;
  /** The sale being returned, when it is known, and the customer it was sold to. */
  sale?: Entry;
  soldTo: unknown;
  /** What this payment can clear. */
  due: number;
  error?: string;
  patch: (values: Partial<FormDraft>) => void;
  onNew: () => void;
}) {
  const people = useMemo(() => peopleSummary(book, q.date), [book, q.date]);
  const person = people.rows.find(p => p.person.id === q.person);
  const kind = personKinds[q.kind];
  const returning = q.kind === "sale_return" || q.kind === "purchase_return";
  const paying = ["receive", "pay", "loan_out"].includes(q.kind),
    typed = paying ? parseAmount(q.amount) : null,
    extra = typed?.ok && person ? Math.max(0, typed.paisa - due) : 0;
  const advance =
    q.kind === "sale"
      ? person?.customerAdvance
      : q.kind === "purchase" || q.kind === "expense"
        ? person?.supplierAdvance
        : 0;
  const first = person?.person.name.split(" ")[0] ?? "";
  const personSide = !person
    ? undefined
    : paying && !due
      ? q.kind === "loan_out"
        ? "Nothing owed on this loan"
        : "No dues, saved as advance"
      : extra
        ? `${money(extra)} ${q.kind === "loan_out" ? "more than the loan" : "extra, kept as advance"}`
        : q.method === "credit" && advance
          ? `Advance ${money(advance)} used first`
          : returning && q.method === "credit"
            ? q.kind === "sale_return"
              ? `Reduces what ${first} owes`
              : `Reduces what you owe ${first}`
            : q.method === "credit" && q.kind === "sale"
              ? `Adds to what ${first} owes`
              : q.method === "credit" && (q.kind === "expense" || q.kind === "purchase")
                ? "Adds to what you owe"
                : undefined;
  return sale && soldTo ? (
    <FormField
      label={personLabels.customer}
      error={error}
      side={personSide ?? `From sale ${sale.no ? `#${sale.no}` : "waiting to sync"}`}
    >
      <input className="ctl" readOnly value={book.people.get(String(soldTo))?.name ?? ""} />
    </FormField>
  ) : needsPerson(q) && kind ? (
    <FormField
      label={personLabels[kind]}
      error={error}
      side={personSide && <span title={personSide}>{personSide}</span>}
    >
      <Picker
        label={`Choose ${kind}`}
        value={q.person}
        onValueChange={person => patch({ person })}
        addLabel={`New ${kind}`}
        onAdd={onNew}
        showMeta
        options={people.rows
          .filter(r => r.person.kind === kind && (!r.person.archived_at || r.person.id === q.person))
          .map(r => ({
            value: r.person.id,
            label: r.person.name,
            icon: <PersonAvatar person={r.person} size={24} />,
            meta: r.balance
              ? `${money(Math.abs(r.balance))} ${r.balance > 0 ? "due" : "owed"}`
              : (r.person.phone ?? ""),
          }))}
      />
    </FormField>
  ) : null;
}
