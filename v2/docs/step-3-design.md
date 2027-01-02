# Step 3 design: fast books for a busy shop

2 Jan 2027. Design only: no migration is written, nothing is live. It waits for Jamal's yes (last section).
Times: PostgreSQL 16, 4-core test machine, commit included. The live server may be slower.

## The problem, measured

`private.rebuild` works out every later entry again, and each one adds up the item's whole history, so twice the sales is four times the
work. `private.bal` (a customer's balance), `check_people` and the sums for returns have the same fault.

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
date"_. Tried with 20,000 sales: refused after 6.0 s. On this machine that is about 13,000 later one-item sales, or 4,500 of five items.
It is an ordinary refusal, so the rest of the queue goes on. Meanwhile the app shows "Working out later entries…".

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

## Proof that no figure changes

1. **Oracle:** today's functions are kept as a test file. The same random work goes into two copies of one database: sales, purchases, both
   returns, adjustments, credit, advances, journals, back-dated edits, deletes, restores. Every answer and refusal must be equal, and every 20
   steps every line, entry, sync row and report, and each position against the sum of its lines.
2. **Done with the prototype:** 12 runs, 6,400 steps, all equal. It first caught a real mistake of mine, so it does find errors.
3. **To do with the real work:** 200 runs in CI, `engine-parity.test.ts` unchanged and green, the three limits, and a speed test that fails
   when the time grows faster than the entries.

## The migration

One new file, one transaction, tried first on a copy of the live data.

1. Lock `entry_lines` against writing (reading goes on). Make the two private tables, indexes and trigger; replace the functions.
2. Fill one position per item and person after their last line. The rest is made when needed.
3. **Stop check:** compare every position with the sum of its lines, and check that no person's past is below zero (`check_people` will no longer
   read it). One difference raises an error, and the whole migration is undone by itself.

With 350,000 lines: make 0.04 s, fill 0.05 s, check 0.35 s. Saves wait about a second and then go on by themselves; `lock_timeout` is 5 s, so it
gives up rather than hold the shop. **Undo:** a second file, tested with it, puts today's functions back and removes the trigger, indexes and two
tables. Neither file changes a line.

## Jamal decides

1. **Build this design?** Advised: yes, in one pull request with its tests; live only after a second yes.
2. **Beyond the limit:** refuse with the message above (advised), or allow such a change outside shop hours with a longer limit?
3. **The limits 5 / 64 KB / 200:** keep these numbers?
