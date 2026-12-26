# Task 53: batch 2 database guards and purchase totals (review 26 Dec 2026)

One database function changes, `private.derive`, mirrored in `src/engine/derive.ts` (engine parity).
Migration: `20261227090000_return_bill_guards.sql`. No table or row changes.

| Rule | Error |
| --- | --- |
| A return of a known sale counts the earlier rows of the same entry, so one item on two rows cannot come back twice | `qty`: "Only N left to return from sale #X" |
| It also counts counter returns of that item, so goods brought back without the sale cannot come back again with it | `qty`: "Only N item sold and not yet returned" |
| A counter return by item pays back at most the highest price the item was sold for before that date | `amount`: "The return price cannot be more than Rs X, the highest price item was sold for" |
| A monthly bill (`bill_id`, `bill_month`) is recorded once per month: on posting, editing and restoring | `bill`: "This bill is already recorded for that month, in entry #X" |
| A bill needs a real month (`YYYY-MM`) | `month`: "Choose a month" |

**Purchase by row total.** A `purchase` or `purchase_return` row may carry `amount`, the price of the whole row
(12 for Rs 1,000). The amount is what posts; `unit_cost`, when present, is the rounded cost of one and is only shown.
Rows without `amount` work as before.

**Refund by amount.** There is no sale to check against, so it is never blocked. The form says when the amount is
bigger than any sale in that income account in the last 30 days.

Production on 26 Dec has no returns, purchases or recorded bills, so no existing entry is derived differently.
To undo: run the `private.derive` from `20261223190000_money_guards.sql` again. Purchases saved with a row total
must be checked first, because the old function reads only `unit_cost`.

Tests: `tests/return-bill-guards.test.ts` sends every request to the database and to the engine; the parity scenario
now includes linked returns, bills and row totals; `tests/books-sync.test.ts` records one bill from two offline devices.

## Weekly restore test

`.github/workflows/restore-test.yml` runs `scripts/recovery/weekly-restore.mjs` every Sunday at 07:43 PKT on `main`:
a fresh read-only snapshot of the live database is encrypted, decrypted, restored into a new empty database on the
runner and compared table by table. Nothing is uploaded. Pull requests that touch the backup code or the database run
the same test on made-up data. The owner's private key never goes to a runner, so the test uses a key made for that
run; opening a published backup with the owner's own key is still a separate check on his computer.
