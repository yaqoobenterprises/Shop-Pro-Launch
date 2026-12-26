/** The date to suggest for closing the books: the end of last month, or the current closing date if that is later.
 *  Never today, so one careless Confirm cannot lock the day the shop is still working in. */
export function defaultCloseDate(today: string, closed: string | null): string {
  const [year, month] = today.split("-").map(Number);
  const end = new Date(Date.UTC(year!, month! - 1, 0)).toISOString().slice(0, 10);
  return closed && closed > end ? closed : end;
}
