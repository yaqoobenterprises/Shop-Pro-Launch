# Task 01 report

Files changed: migrations `20261220000002_helpers.sql` through `20261220000005_reports_sync.sql`; six new test files and `tests/fixture.ts`; `vitest.config.ts` (serial WASM startup and explicit hook timeout); this report and `01-posting-design.md`. All changes are inside `v2/`; the core migration is unchanged. No dependencies were added or changed.

Verification: `cd v2; npm install; npm test` passed **94 tests across 7 files** on Node 24.19.0. Both staged and working-tree `git diff --check` passed.

| Test file | Tests | What they prove |
| --- | ---: | --- |
| `posting.test.ts` | 21 | Exact paisa lines for every kind; customer/supplier dues and advances; average and negative stock; backdated date/cost edits; delete/restore and downstream sync versions. |
| `validation.test.ts` | 36 | Invalid amounts, prices, quantities, dates, IDs, kinds, categories, memo/device lengths, openings and journals fail atomically; all five control roles remain nonnegative; retries, conflicting keys and versions behave correctly. |
| `master.test.ts` | 11 | Exact seeded chart; name/SKU uniqueness and validation; every code range and exhaustion; protected identities; zero-balance/stock archive rules; existing archived references; owner settings and profile saves. |
| `reports.test.ts` | 7 | Exact balances, ledger openings, FIFO ageing and stock cards; profit/loss closes and successive reopen; locks on old/new dates and restore; P&L excludes closes; paginated sync and tombstones; trial balance nets to zero after each of 300 seeded mixed entries. |
| `security.test.ts` | 7 | Two-tenant table/RPC isolation, cross-tenant references, MFA on tables/RPCs, sign-in and active membership, staff settings restrictions, own profiles, denied direct writes, helper/anon grants, definer/search-path/stability settings. |
| `boundaries.test.ts` | 11 | Fractional cost residuals and null/default costs; individual repeated-item movements; old/new person/item chains and journal dependencies; same-day ordering and unchanged versions; queued replay and numbering rollback; helper contracts; deferred balance enforcement at commit; 1,000-change cap and latest-state deduplication; large journals and closings respect each line's limit. |
| Existing `schema.test.ts` | 1 | Every migration applies to a fresh database and financial tables cannot be truncated. |

Task precedence: use the task's APIs and existing core tables, not older plan examples for `entry_items`, line numbers, idempotency columns or timestamp cursors. Reports use `require_member`; organization creation/profile saves authenticate directly where an existing organization lock is inapplicable. Master saves accept optional `op_id`; identical keyless saves avoid needless updates. Journal people participate in dependency checks. The helpers migration additively repairs the core sync trigger's missing-record-field error and applies the MFA restriction to profile reads. Large closing balances are split into valid lines without changing the core constraints.

Limitations: evidence is local PGlite, not live Supabase or independent-session concurrency. Queued retries and the counter row-lock definition are covered, but PGlite has one connection. No production migrations were applied. An additional standalone TypeScript check was blocked by the existing absence of `@types/node` (the package defines only the test script). `npm audit --json` reports 3 existing development dependency advisories (1 moderate, 2 critical, through Vitest/mocker/tinypool); fixing them requires a separate dependency upgrade. CI and Claude review are GitHub-side checks; do not merge before approval.

Questions: none.
