import type { Fixture } from "./fixture";
import type { BookRows } from "../src/engine/book";
import type { Entry, Line } from "../src/engine/types";
import { inputFromSql } from "../src/engine/validation";
import { parseQty } from "../src/lib/qty";
export async function engineRows(
  f: Fixture,
  entries = false,
  lines = false,
): Promise<BookRows> {
  const rows = async <T>(table: string): Promise<T[]> =>
    (
      await f.db.query<{ row: T }>(
        `select to_jsonb(t) row from public.${table} t where ${table === "organizations" ? "id" : "org_id"} = $1`,
        [f.org],
      )
    ).rows.map((r) => r.row);
  const organization = (
    await rows<BookRows["organization"]>("organizations")
  )[0]!;
  const result: BookRows = {
    organization,
    accounts: await rows("accounts"),
    people: await rows("people"),
    items: await rows("items"),
  };
  if (entries)
    result.entries = (await rows<Entry>("entries")).map((e) => ({
      ...e,
      input: inputFromSql(e.input),
      pending: false,
    }));
  if (lines)
    result.lines = (
      await rows<Line & { qty: string | number | null }>("entry_lines")
    ).map(({ qty, ...l }) => ({
      ...l,
      qtyMilli: qty === null ? null : parseQty(String(qty)),
    }));
  return result;
}
