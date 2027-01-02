import { useMemo } from "react";
import { duesList } from "../../engine/daily-reports";
import type { Book } from "../../engine/book";

/** Open balances for the Receivables and Payables links: a count of people, not money.
 *  A business still loading its books has no accounts yet, so it shows no counts. */
export function useOpenCounts(book: Book | null | undefined) {
  return useMemo(() => {
    const has = (role: "receivable" | "payable") =>
      !!book && [...book.accounts.values()].some(x => x.role === role);
    return {
      receivables: has("receivable") ? duesList(book!, "receivable", book!.today).length : 0,
      payables: has("payable") ? duesList(book!, "payable", book!.today).length : 0,
    } as Record<string, number>;
  }, [book]);
}
