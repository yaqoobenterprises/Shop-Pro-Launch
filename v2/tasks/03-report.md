# Task 03 report

## Files changed

- `src/engine/{types,validation,math,derive,indexes,book,reports}.ts` and
  README: pure provisional accounting, input schemas, exact costing,
  transactional mutations, dependency rebuilds, indexed balances and all
  seven SQL-compatible reports.
- `src/lib/qty.ts`: integer-thousandth quantity parsing and formatting.
- `supabase/migrations/20261220000007_exact_cost.sql`: exact valuation
  overload, compatible unit-cost wrapper, issue costing and the approved
  positive-adjustment derivation correction. Previous migrations untouched.
- `tests/engine-fixture.ts`, `engine-parity.test.ts`, `engine-errors.test.ts`,
  `engine.test.ts`, `qty.test.ts`: engine verification described below.
- `tasks/03-design.md` and this report: audit, plan, clarifications and evidence.

## What the tests prove

- Three fixed seeds replay 400 real posting/update/delete/restore/close/reopen
  RPC operations each, including rejected operations, backdating, person/item
  changes, negative stock and journals with people. Each final entry's line
  multiset and amount match. Independently rebuilding final synced inputs
  without SQL lines also matches.
- Every report matches SQL exactly on 15 Feb, 31 Mar (closed-period end) and
  30 Jun, including each account ledger, every person ledger and each stock
  card. Driver Date objects normalize to ISO dates at the test boundary.
- 67 invalid drafts match both code and message, including validation,
  archival, arithmetic, date locking, idempotency and below-zero rules.
  Failed operations restore entries, lines and indexes. Existing SQL tests
  retain authorization, membership, MFA, cross-tenant and private-grant checks.
- Quantity/math tests cover strict decimals, safe integers, signed half-away
  rounding, weighted cost, exact liquidation, excess and negative stock,
  zero-cost movement, numeric report precision and schema constraints.
- Mutation tests cover pending order, advances, dependency rebuilds, journal
  grouping, delete/restore, locks, conflicts, archived-reference reuse and
  rollback after dependent entries have been rebuilt. Direct derivation on
  an existing entry excludes its prior lines. Loading synced lines alongside
  pending entries supports further offline mutations; line-change detection
  compares multisets, like SQL, independently of row arrival order.
- The 20,000-entry benchmark edits an early stock acquisition and rebuilds
  200 dependent entries across a 100-item book; all five measured edits must
  finish within 50 ms after JIT warmup. This measures that workload, not a
  single 20,000-entry dependency chain.
- SQL regression proves the old two-step average rounds to 0 where exact
  valuation rounds to 1 paisa, and checks both positive adjustments and
  issues, including fractional latest-acquisition fallback.

## SQL surprises and approved differences

- Average-cost multiplication must precede division; even the last
  acquisition's cost must remain a value/quantity rational until valuation.
  The task's Answers section authorizes the derive correction as well as
  both cost helpers. A private six-argument unit-cost overload preserves
  the original five-argument signature while valuing a quantity exactly.
- With positive stock, excess issues use the current average cost, not
  the latest acquisition cost. With non-positive stock, latest positive
  inventory debit/quantity applies; zero-cost acquisitions do not replace it.
- Negative-stock recovery can leave positive quantity with negative value;
  positive stock gains then fail the existing nonnegative line-amount check.
  The random suite preserves and compares those failures.
- Purchases may total zero, retaining item movements and omitting zero money
  lines. Sales must total more than zero. Journal totals may exceed the
  per-line maximum; closing balances are split into limited-size lines.
- Control checks aggregate all lines of one entry before checking the running
  balance. Journal people participate through cached reference arrays.
- Ledger opening debit/credit is debit-positive even for credit-normal
  accounts; its displayed balance follows the account normal. Person-wide
  ledgers use debit-positive balances. Ageing keeps the newest unpaid charges.
- Numeric quantities and unit costs retain SQL decimal strings and scale;
  money is a checked integer. Report unit-cost decimals are display values,
  never inputs to engine valuation.
- The clarified task allows repeated error codes and requires identical
  messages, overriding the earlier "one per error code" wording. Schemas
  express quantities as `qtyMilli`; explicit edge converters map RPC `qty`.

## Verification and limitations

All six local gates passed: typecheck, test, check:tokens, build, check:size
and shots.
The final test run passed 213 Vitest tests in 17 files, including the
direct-derive, synced/pending loading and fractional-fallback additions.
All five Playwright checks passed and the four screenshots were regenerated.
The JavaScript bundle is 160.3 KB gzip against the 250 KB limit.
The final sequential benchmark measured 27.91–48.15 ms for each of five
backdated edits. An earlier benchmark exceeded 50 ms while Chromium was
running concurrently; verification now runs those gates sequentially.

An optional root ESLint invocation could not load the root configuration's
missing `@eslint/js` dependency; root ESLint excludes `v2/` in any event.
No root dependency files were changed.

No new dependencies. All changed files are inside `v2/`. No live Supabase
migration was applied; database evidence is isolated PGlite. The server
remains authoritative for authentication, idempotency persistence, committed
numbers and financial writes. No UI, storage or sync transport was added.

Questions: none; both requested clarifications are recorded in the task.
