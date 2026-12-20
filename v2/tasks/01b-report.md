# Task 01b report

Files changed: new migration `20261220000006_review_fixes.sql`; `tests/review-fixes.test.ts`; numeric-money expectations in `posting.test.ts`, `reports.test.ts`, `boundaries.test.ts`; upgrade-test support in `tests/setup.ts` and `tests/fixture.ts`; `package.json`, lockfile and new `tsconfig.json`; `.github/workflows/v2.yml`; design and this report. Migrations 0001–0005 are unchanged. The workflow is the only changed file outside `v2/`, explicitly authorized by Task 01b.

Added dependency: development-only `@types/node` 22 (and its `undici-types` dependency) supplies the Node API definitions required by strict test typechecking. No runtime dependency changes.

Checks: `cd v2; npm run typecheck; npm test` passed. **100 tests in 8 files**, including the original 94 regression tests with bigint money expectations. `git diff --check` passed. The timed backdated update took **670 ms**, below 2,000 ms; fixture creation is excluded from timing.

The six review tests prove:

1. A cash sale caches its customer and blocks changing that customer's kind even without person-tagged lines. Deleted references no longer block the change; restore retains the cache.
2. Journal edits replace cached references and rebuild both old/new customer chains; delete/restore use the cached people correctly.
3. Cross-business duplicate IDs return `duplicate_id` / `Try again`, preserve the original entry and consume no target-business entry number.
4. Money from all seven reports is returned as safe integer numbers in the fixture; quantities and fractional unit costs retain their numeric contract.
5. Applying 0006 over 0005 backfills live/deleted cash sales and multi-person journals without changing financial lines; the partial GIN index exists.
6. A balanced 5,000-entry fixture spans 50 customers and 20 items. Moving the oldest credit sale earlier and changing its amount bumps only its own row and its customer's 99 later rows; the other 4,900 rows keep their versions. Trial balance remains exactly zero, and the edit completes in under two seconds.

Limitations: tests use isolated PGlite, not live Supabase or independent-session concurrency. No production migration was applied. The prior Task 01 report's missing-typecheck limitation is resolved. Existing dependency audit advisories are outside this task. GitHub CI is checked after pushing; Claude approval is still required before merging.

Task precedence differences: none beyond the workflow exception explicitly granted by this task. Questions: none.
