import { useMemo } from "react";
import type { Book } from "../../engine/book";
import { biggestSale, popularAccounts } from "../../engine/daily-reports";
import { parseAmount } from "../../lib/money";
import { Picker } from "../../ui/Picker";
import { itemsMode, type FormDraft } from "./draft";
import { FormField } from "./FormField";

/** The income or expense account: the three used most as buttons, the rest in a list. */
export function CategoryField({
  q,
  book,
  error,
  patch,
}: {
  q: FormDraft;
  book: Book;
  error?: string;
  patch: (values: Partial<FormDraft>) => void;
}) {
  const selling = q.kind === "sale" || q.kind === "sale_return",
    itemMode = itemsMode(q);
  const accounts = popularAccounts(book, q.kind === "expense" ? "expense" : "income");
  // A refund by amount has no sale to check against, so an unusually big one is pointed out, never blocked.
  const refund = q.kind === "sale_return" && !itemMode ? parseAmount(q.amount) : null;
  const biggest = useMemo(
    () => (q.kind === "sale_return" && q.category ? biggestSale(book, q.category, q.date) : 0),
    [book, q.kind, q.category, q.date],
  );
  const bigRefund = !!refund?.ok && refund.paisa > biggest;
  const current = accounts.find(a => a.id === q.category),
    top = accounts.slice(0, 3);
  const shown = !current || top.some(a => a.id === current.id) ? top : [...top.slice(0, 2), current];
  return (
    <FormField
      full
      group
      label={selling ? "Income account" : "Expense account"}
      error={error}
      side={
        bigRefund ? (
          <span className="tone-warn" role="status">
            Bigger than any sale in 30 days
          </span>
        ) : undefined
      }
    >
      <div className="chips">
        {shown.map(a => (
          <button
            type="button"
            className="chip"
            key={a.id}
            aria-pressed={q.category === a.id}
            onClick={() => patch({ category: a.id })}
          >
            {a.name}
          </button>
        ))}
        <Picker
          className="chip-pick"
          display="All accounts"
          label={selling ? "Choose income account" : "Choose expense account"}
          value={q.category}
          onValueChange={category => patch({ category })}
          options={accounts.map(a => ({ value: a.id, label: a.name, meta: String(a.code) }))}
        />
      </div>
    </FormField>
  );
}
