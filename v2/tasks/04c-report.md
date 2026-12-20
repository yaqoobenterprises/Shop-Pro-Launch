# Task 04c report — edit conflict versions

## Files changed

- `supabase/migrations/20261220070000_edit_version.sql`: additive entry counter
  and replacements of the effective update/delete/restore RPCs. Request names,
  signatures, authorization, locking, replay and grants are preserved.
- `src/engine/{types,book}.ts`, `src/data/{book-store,sync,types}.ts` and their
  READMEs: mutations and acknowledgements use edit versions; sync ordering keeps
  the existing version. No new dependencies.
- On `v2/04b-live`, `tests/live/data-sync.live.ts` and `tasks/04b-report.md`:
  real JWT two-device receipt/edit regression and updated restore evidence.
- `tests/edit-version.test.ts`, `data.test.ts`, engine parity/scenario coverage
  and existing SQL RPC callers; `tasks/04c-design.md`: design and regressions.

## What the tests prove

- PGlite: backdated receipts change sale lines and sync version without an edit
  conflict. True edits reject stale updates/deletes. Delete/restore increment
  once, replay changes nothing, and failed validation preserves the edit counter.
  Upgrading existing active/deleted entries preserves their sync versions/lines.
- IndexedDB: an offline receipt followed by an edit or delete survives server
  re-derivation with no rejection and converges on server lines, balances and
  ageing. Chained writes use exact acknowledged edit counters 1/2/3/4.
- Engine: dependent rebuilds preserve edit versions; real edits invalidate stale
  writers. Three 400-operation parity seeds also compare edit counters for all
  ordinary entries alongside existing exact line/report and rollback checks.

## Verification

On `v2/04a-data`: all six v2 gates passed: `npm run typecheck`,
`npm test -- --reporter=dot` (239 tests / 21 files, 313.82 s),
`npm run check:tokens`, `npm run build` (also invoked by `check:size`),
`npm run check:size` (160.3 KB gzip / 250 KB), and `npm run shots`
(5 Playwright checks). All three parity seeds passed (400 operations each;
6/7/8 expected rejections). `git diff --check` is clean.

These complete runs followed a successful `npm ci`; earlier build/browser
runs interrupted by a concurrent dependency refresh were discarded and rerun.
The local Docker migration history now contains all nine checked-in migrations;
`npm run db:start` and `npm exec supabase -- migration up --local` succeeded.
Catalog checks confirm all three replaced RPCs remain definer functions with
empty search paths. No hosted database was accessed.

The same code is rebased into `v2/04b-live`, where the task's real two-device
regression and Docker dump/restore timings are recorded in `04b-report.md`.
Keep both PRs: [#197](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/197)
and [#198](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/198).
PR #197 is green: v2 tests, root application gates/browser verification,
isolated Auth/accounting and Vercel checks succeeded. Supabase Preview is
skipped by the integration. PR #198 is checked after its rebased push.

On the rebased live branch, typecheck, tokens, build, size and all 5 Playwright
checks passed again. Final `npm run test:live`: 6 passed in 21.84 s. A queued
sale edit succeeds after both devices backdate receipts; all lines, balances
and ageing converge. Dump 692 ms / restore 1,997 ms, with all reports identical.
The final full unit rerun also passed: 239 tests / 21 files in 280.47 s,
including all three 400-operation parity seeds.

## Limitations and questions

Only the isolated local Docker project is migrated. PGlite and local Docker
results do not establish hosted migration or recovery readiness. The old root
app remains frozen; v2 has strict typecheck but no separate lint/check:strict
scripts. Existing development dependency advisories remain outside this task;
`npm audit --omit=dev --json` reports zero production vulnerabilities.

Questions: none. No database changes beyond the migration authorized by 04c.
