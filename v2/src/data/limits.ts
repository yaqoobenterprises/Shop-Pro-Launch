import { object } from "../engine/validation";
import { AppError } from "./supabase";
/** The same limits as private.check_size on the server, which has the last word. */
export const MAX_BYTES = 65536;
export const MAX_ITEMS = 200;
/** The server counts the details the way it writes them: with a space after every colon and comma. */
function spaces(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  const inside = Object.values(value);
  return (
    (Array.isArray(value) ? 0 : inside.length) +
    Math.max(0, inside.length - 1) +
    inside.reduce<number>((n, v) => n + spaces(v), 0)
  );
}
const bytes = (input: unknown) =>
  input === undefined ? 0 : new TextEncoder().encode(JSON.stringify(input)).length + spaces(input);
const rows = (input: unknown) => {
  const { items } = object(input);
  return Array.isArray(items) ? items.length : 0;
};
/** Stops details that the server would refuse. What was saved before there were limits can be edited if it does not
 *  grow. Both are in the form the server gets and gives. */
export function checkSize(input: unknown, old?: unknown): void {
  const size = bytes(input),
    items = rows(input);
  if (items > MAX_ITEMS && items > rows(old))
    throw new AppError("too_many_items", "One entry can have up to 200 items. Split it into two");
  if (size > MAX_BYTES && size > bytes(old))
    throw new AppError("too_large", "This entry is too large to save. Split it into smaller entries");
}
