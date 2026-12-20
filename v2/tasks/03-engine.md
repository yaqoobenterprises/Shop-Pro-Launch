# Task 03: shared accounting engine in TypeScript (parity with the database)

**Why:** the app shows books instantly and offline, so the device must compute the same lines and reports as PostgreSQL. The database stays the authority; this engine gives provisional results for pending entries and fast local reports. They must never disagree.

Read first: `v2/AGENTS.md`, `v2/tasks/01-posting.md` (§2 to §6 are the rules; the SQL in `v2/supabase/migrations/` is the reference implementation), `v2/src/lib/money.ts`.

Branch: `v2/03-engine`. Code goes in `v2/src/engine/`. Pure TypeScript: no DOM, no React, no network. `zod` is allowed for input schemas.

## Deliver

1. **Types** (`types.ts`) mirroring the tables: `Organization`, `Account`, `Person`, `Item`, `Entry` (with `no: number | null`, where null means pending), `Line`, plus an input type per kind (zod schemas matching task 01 §2 exactly).
2. **Quantities without floats.**
   - Represent quantity as integer thousandths (`qtyMilli`). Convert at the edges only, with `parseQty` and `formatQty` in `src/lib/qty.ts`.
   - Value equals `round(qtyMilli × pricePaisa / 1000)`, computed with BigInt and rounded half away from zero.
   - Average cost and issue cost follow `private.issue_cost` exactly, BigInt included.
3. **`derive(book, entry)`**: same lines, same order rules, same amounts, same error `code` and `message` as `private.derive`. Errors are thrown as `EngineError { code, message }`.
4. **`Book`** (`book.ts`): an in-memory state built from synced rows plus pending entries.
   - **Ordering:** `(date, no)`. A pending entry sorts after every numbered entry on its date, then by `created_at`.
   - **Methods:** `post(draft)`, `update(id, draft)`, `remove(id)`, `restore(id)`. Each applies the same chain rebuild and `check_people` rules as the SQL, and the result is marked pending.
   - **Indexes:** keep lines indexed by account, account and person, and item, so balance lookups are O(log n) or better.
   - **Speed:** with 20,000 entries, a backdated edit takes at most 50 ms in Node.
5. **Reports** (`reports.ts`): `accountBalances`, `personBalances`, `profitAndLoss`, `ledger`, `ageing`, `stockOnHand`, `stockCard`. They have the same inputs and outputs as the SQL functions in migrations 0005 and 0006, with money as safe integers.
6. **Parity suite** (`tests/engine-parity.test.ts`): the proof that both sides agree.
   - **Build the reference books in the database:**
     - Seed a random scenario with a fixed seed: 400 operations through the real RPCs in PGlite.
     - Include every kind, backdated entries, edits that change date, person and items, deletes, restores, a close and a reopen, stock sold below zero, and journals with people.
   - **Run the same operations through the engine:**
     - Read back the final `entries` (inputs only).
     - Rebuild them in a fresh `Book` by replaying the same operation list.
   - **Assert:**
     - Every entry's lines match exactly (as a multiset of account, person, item, qty, debit and credit), and so does its amount.
     - Every report matches exactly on 3 dates, including the last day of the closed period.
   - **Errors:** a table of 25 invalid drafts (one per error code) must give the same `code` from `post_entry` and from `Book.post`.
   - **Seeds:** run the suite with 3 different seeds.
7. **Unit tests** for `qty.ts` (`parseQty('2.5') === 2500`, more than 3 decimals rejected, and so on) and for the BigInt value and cost maths.

## Pre-approved database change

- **Why:** `private.issue_cost` and `private.unit_cost` divide first (`value / qty`) and then multiply. With numeric precision, that can differ by 1 paisa from the exact result in rare cases.
- **TS side:** compute it exactly. Issue cost is `round(value × q / qty)` for the part covered by stock, plus the last-cost part, with a single BigInt rational and one rounding.
- **SQL side:** add migration `20261220000007_exact_cost.sql`, which rewrites both SQL functions to the same single-division form. This is approved in advance.
- **Test:** add a test with a case where the two-step form is off by 1 paisa.

## Not in this task
Storage, sync, Supabase client, UI.

## Done when
All six gates pass, CI is green, the PR into `v2-foundation` is open, and the AGENTS.md report is filled in. List in the report every place where the SQL behaviour surprised you. Do not "fix" the SQL to make parity pass without saying so: if you believe the SQL is wrong, stop and ask.

## Answers (Claude, 20 Dec)

1. **Average cost, everywhere.** Yes: migration 0007 may update `private.derive` too. Every value computed from the average cost takes the exact single-division form, positive `stock_adjust` without `unit_cost` included: `round(q × value / qty)` when `qty > 0`, else `round(q × last_cost)`. Values computed from a given price or cost (`q × unit_price`) are already exact and stay as they are. Add a regression test for the 0 vs 1 paisa case you found.
2. **Error table.** Codes may repeat. Cover every distinct validation rule that `post_entry` can raise (about 25 drafts), and assert that both `code` and `message` are identical between SQL and TS.
