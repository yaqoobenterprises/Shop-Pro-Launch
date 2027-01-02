# Step 3 design: fast books for a busy shop

2 Jan 2027. **Built on Jamal's yes, not live.** The live database needs his second yes. The code:

- `supabase/migrations/20270102090000_fast_books.sql`, and the way back in `supabase/undo/` with the same name.
- `src/data/limits.ts` (the same limits in the app) and `src/app/SyncIndicator.tsx` ("Working out later entries…" after 3 seconds).
- Tests: `tests/fast-books.test.ts`, `tests/limits.test.ts`, and on a real server `tests/pg/` (`npm run test:pg`).

## The problem, measured

`private.rebuild` works out every later entry again, and each one adds up the item's whole history, so twice the sales is four times the
work. `private.bal` (a customer's balance), `check_people` and the sums for returns have the same fault.

Before, and the prototype, on PostgreSQL 16, 4-core test machine, commit included. What was built is measured on 17 below.

| Change one old entry, n later entries worked out again | today              | this design       |
| ------------------------------------------------------ | ------------------ | ----------------- |
| Purchase cost; 1,000 / 2,000 / 3,000 one-item sales    | 2.0 / 5.5 / 10.4 s | 0.5 / 1.0 / 1.4 s |
| The same, 5,000 / 10,000                               | over the 8 s limit | **2.5 s** / 5.1 s |
| Sales of 5 items each, 1,000 / 2,000 / 3,000           | 10.6 / 31.9 s / –  | 1.6 / 3.2 / 4.9 s |
| One in 20 is a return, 1,000 / 2,000 / 5,000           | 2.2 / 6.3 s / –    | 0.6 / – / 3.0 s   |
| A customer's first credit sale, 1,000 / 3,000 / 5,000  | 2.0 / 10.5 s / –   | 0.5 / – / 2.5 s   |

| One new entry                           | today, after 1,000 / 3,000 | this design, after 1,000 / 5,000       |
| --------------------------------------- | -------------------------- | -------------------------------------- |
| Cash sale                               | 4.3 / 7.2 ms               | 2.3 / 2.9 ms (**2.6 ms after 10,000**) |
| Money received / credit sale            | 4.1, 6.5 / 8.2, 12.5 ms    | 2.4, 3.0 / 2.3, 3.0 ms                 |
| Return at the counter / of a known sale | 8.4, 12.6 / 18.6, 30.8 ms  | 3.5, 4.8 / 3.8, 4.7 ms                 |

### What was built, on PostgreSQL 17.12 (the live version)

| Change one old entry          | later entries         | time                     |
| ----------------------------- | --------------------- | ------------------------ |
| Purchase cost, one-item sales | 1,000 / 2,500 / 5,000 | 0.57 / 1.44 / **2.95 s** |
| The same, sales of 5 items    | 500 / 1,000 / 2,000   | 0.99 / 2.01 / 4.16 s     |
| One in 20 is a return         | 1,000 / 2,500 / 5,000 | 0.63 / 1.68 / 3.63 s     |
| A customer's credit sales     | 1,000 / 2,500 / 5,000 | 0.76 / 1.96 / 3.97 s     |

A new sale takes 2.5 ms after 1,000 sales of the item and 2.8 ms after 10,000 (5 items: 4.5 ms; 200 items: 0.13 s). The time grows in line
with the number of entries. **The goal of 5,000 later sales under 3 s is met for plain one-item sales, only just; with returns or credit it takes
up to 4 s.** This PostgreSQL 17 is an older build, slower in plain loops than the 16 above, where the same 5,000 took 2.35 s.

## The design: a noted position about every 50 lines

Like "balance carried forward" in a paper ledger. A private table `positions` notes, for one item or person in one account, the quantity and
value of all lines **before** a date and entry number. The server takes the nearest earlier position and adds the few lines after it. After
more than 50 lines it notes a new one.

- **The lines stay the truth.** With every position gone the answers are the same, only slower, and the positions come back by themselves.
- **It cannot go stale.** A trigger on `entry_lines` removes the later positions of an item or person whenever one of its lines is added or
  removed, whoever does it. Saves of one business already wait for each other (`begin_write`).
- **Returns** use a second such table, made only when a return needs it: sold and not yet returned, its cost, and how much per price. A new
  index finds the returns of one sale.
- **`check_people`** starts at the changed entry, from the balance before it, instead of reading the person's whole past.
- The steps, order, rounding and messages of `derive` stay as they are. Only its look-ups change.

**Beyond the limit.** After 6 s (the server's limit is 8 s) the save stops, nothing is changed, and the person reads: _"This change would work
out 20,010 later entries again, too many for one save. Nothing was changed. Leave this entry as it is and add a correction with today's
date"_. Here that is about 10,000 later one-item sales, or 2,900 of five items.
It is an ordinary refusal, so the rest of the queue goes on. Meanwhile the app shows "Working out later entries…".

The refusal is our own check, not the server's time limit: it looks at the clock before each later entry. A save that had already waited more
than 1 s for its turn when this work began gets "busy" instead of this refusal, and the app sends it again by itself.

| Refused or saved after (the server stops at 8 s)     | normal | one core at 25 % |
| ---------------------------------------------------- | ------ | ---------------- |
| Too many later sales, of one item or of five         | 6.00 s | 6.00–6.10 s      |
| Too many sales of 200 items (one step takes longest) | 6.08 s | 6.10 s           |
| A change that just fits, saved whole                 | 5.37 s | 5.29 s           |

So about 1.9 s is left, on a slow core too, for the last checks and the commit. CI repeats this on every pull request.

## Rejected

- **A position on every line** (a column, or the prototype's table): as fast, but each must be right for ever, all old rows must be filled, and
  a column would leak into sync and history.
- **Totals per day or month:** a busy day is added up again for each of its own sales. **Totals in memory during a rebuild:** new sales,
  returns and `bal` stay slow.
- **Rebuilding in the background:** the books are wrong in between. **One big SQL statement:** a second copy of the accounting rules.
  **A longer time limit:** the time still grows with the square, and the whole shop waits.

## The engine in the browser

Real Chromium, `BookStore` and IndexedDB. Saving one sale of the same item took **5 / 8 / 20 ms** at 2,000 / 4,000 / 10,000 entries, and 108 ms
at 10,000 with a four times slower processor. So the real path grows too, but little: of the 20 ms the engine is 5, and the rest is the store
comparing and sorting all entries. A plain loop on one `Book` averaged 0.7 ms at 2,000 and 1.3 ms at 4,000. It doubles like the reported
22 and 48 ms, but I could not reproduce those times. Advice: leave it in this step; later read only the entries after the changed one.

## Limits

Checked on new work only, by the server and the app. Saved entries stay valid: they can be worked out again, deleted, restored, and
edited as long as they do not grow.

| Limit                                                  | Message                                                        |
| ------------------------------------------------------ | -------------------------------------------------------------- |
| 5 businesses per owner (counted under a lock)          | You can have up to 5 businesses                                |
| 64 KB of details per entry (200 items are about 15 KB) | This entry is too large to save. Split it into smaller entries |
| 200 item rows per entry (0.1 s to save, 0.4 s today)   | One entry can have up to 200 items. Split it into two          |

The size is `octet_length` of the JSON text, checked before any costly work, for new entries and for edits. 1 MB is refused in 11 ms, 10 MB
in about 0.1 s. Entries saved before there was a limit can still be larger.

## Who can read the two new tables

`private.positions` and `private.sold_positions`: no rights for `public`, `anon` or `authenticated`, and row security on with no policy, so
only the server's own functions read or write them. A test proves both. **Found on the way:** the older private tables
(`counters`, `requests`, `profile_requests`) have no rights for those roles either, but row security is **not** on for them in this repo. That
is not changed here.

## Proof that no figure changes

1. **Oracle** (`tests/pg/oracle.pg.ts`): the functions before and after the migration get the same random work in two copies of one database:
   sales, purchases, both returns, adjustments, credit, advances, journals, back-dated edits, deletes, restores, closing the books. Every
   answer and refusal must be equal, and regularly every line, entry, sync row and report, and each position against the sum of its
   lines. The migration runs on books that already have entries.
2. **200 runs in CI** on PostgreSQL 17.12: about 22,600 saved changes and 8,000 refusals. A failing run prints its seed.
3. **It does find errors:** four small mistakes put into the migration on purpose were each caught within 8 runs.
4. `engine-parity.test.ts` is unchanged and green, and the speed test fails when the time grows faster than the entries.

One thing is compared without its order: `close_books` never gave the lines of a closing entry an order, so the server may write the same lines
in another order, before and now.

## The migration

One new file, one transaction.

1. Lock the books against saving (reading goes on). Make the two private tables, indexes and triggers; replace the functions.
2. Fill one position per item and person after their last line. The rest is made when needed.
3. **Stop check:** compare every position with the sum of its lines, and check that no person's past is below zero (`check_people` no longer
   reads it). One difference raises an error, and the whole migration is undone by itself.

With 350,000 lines: make 0.04 s, fill 0.05 s, check 0.35 s (prototype, PostgreSQL 16). Saves wait and then go on by themselves; `lock_timeout`
is 5 s, so it gives up rather than hold the shop. Both are tested with saves going on.

**Undo:** the second file puts the earlier functions back and removes the triggers, indexes and two tables. Reading waits too while it runs. Two
small unused functions stay, for a save that was waiting meanwhile. Neither file changes a line of the books.

## Backup, restore and audit

- The nightly backup and the weekly restore already take every table of `private`, so the new ones come along and are compared row by row.
- `scripts/audit_v2_readonly.sql` counts `wrong_noted_positions`: the stop check again, on every backup and every restored copy. It also
  works on a database without the two tables, so it can go to `main` before or after the migration.
- **Rehearsed on a restored copy of made-up books:** backup, encryption, restore, then undo and migration on that copy. After each, every public
  table was the same row by row, and the audit passed. CI does it on every pull request that touches these files.
- **Not done: a rehearsal on a copy of the live books.** That needs the live database or Jamal's private backup key, and this work uses neither.

## Going live (after the second yes)

1. Make a fresh backup and see that it is verified.
2. Run the migration at a quiet time. If the stop check or the lock stops it, nothing has changed.
3. Run the audit: every counter is 0.
4. Put the app online. The old app works with the new database, and the new app with the old one.
