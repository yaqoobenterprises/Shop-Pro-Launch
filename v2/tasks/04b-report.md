# Task 04b report — real Docker verification

This is the second Task 04 PR and depends on PR #197 (`v2/04a-data`). Both
target `v2-foundation`; this branch includes the data commits until #197 merges.
No merge is performed without Claude approval.

## Files changed in this PR

- `tests/live/local.ts`, `data-sync.live.ts`, `vitest.live.config.ts` and package
  script: separate real-Docker suite, outside the ordinary unit-test matcher.
- `.github/workflows/v2.yml`: task-authorized exception to the v2-only rule;
  adds a Docker job using pinned `supabase/setup-cli`, startup/reset, test:live,
  non-secret timing artifact and stack cleanup. Dumps are never uploaded.
- `tsconfig.json` checks the test configurations; this report records evidence.

## What the six live tests prove

1. Approved profile replay works through real JWTs from two clients: the old
   request returns its first result while the newer profile remains unchanged.
2. GoTrue users and real JWTs enforce tenant RLS, direct financial/master-write
   denial and anonymous execution denial for all 20 RPCs. A real TOTP factor is
   enrolled and verified, then a fresh aal1 session is refused and sees no rows.
3. Two authenticated clients issue 50 parallel posts: numbers are exactly 1–50,
   every entry balances and no call deadlocks. Ten parallel same-id retries
   return one entry, number 51, without consuming more numbers.
4. Two updates with the same server version give one success and one conflict.
5. Parallel close/backdated-post calls serialize: the post either precedes the
   close's number or fails date_locked; closed income/expense balances are zero.
6. Device A queues 20 entries and a new customer offline, including a backdated
   receipt. Device B posts 5 for the existing customer online. After reconnect,
   both local books match all server lines, account balances, person balances
   and receivable/payable ageing.

The sixth test then makes a full custom-format pg_dump, restores it into a
fresh database with the local database administrator, and compares exact SQL
JSON for all seven reports (both ageing roles included). Owners, grants and
RLS are preserved; no no-owner/no-acl flags are used. A cleanup pass is omitted
for a fresh database because DROP POLICY on a missing table fails even with
IF EXISTS. Source data is never dropped or restored over.

## Verification and recovery evidence

All six local gates passed: typecheck, 235 tests across 20 files, tokens,
build, size (160.3 KB initial JS gzip / 250 KB limit) and 5 Playwright checks
with screenshots regenerated. The accounting suite exercised all three seeds
(17, 413, 20261220), 400 operations each, with 6/7/8 expected rejections.
After a clean Docker reset/start, all 6 live tests passed in 25.38 seconds
against 127.0.0.1:55321. Runtime keys come from `supabase status -o env` and stay in
memory in the live-test process. The restore archive stays in ignored
`.artifacts/local-live.dump`; only non-secret timing JSON is uploaded in CI.

Final local dump: **961 ms**. Restore into the fresh database: **2,211 ms**.
All seven reports were identical (including both ageing roles). The ignored
timing artifact records `shop_pro_v2_restore_1797752310732` and the 20 offline /
5 online entry counts. These are observed local timings, not a recovery SLA.

The complete client design and unit proofs are in `04a-report.md`. Runtime
dependencies have no audit findings; inherited development-tool advisories
remain documented there. This is a first local logical-restore rehearsal,
not proof of hosted recovery, external storage or provider configuration.

Questions: none.


## Task 04c re-verification

Rebased on the fixed `v2/04a-data`. The live RPC fixtures now send
`edit_version` in the unchanged `version` / `p_version` request fields.
The convergence test keeps its 20 offline entries and new customer, queues
an edit of the existing credit sale immediately after A's backdated receipt,
and makes B's first of five online entries another backdated receipt.
It proves re-derivation changes sync version only, A's edit succeeds at the
original edit version, neither queue rejects anything, and both books match
server lines, account/person balances and both ageing reports. The sale's
final amount is exactly 55,000 paisa and its edit counter increments once.

Final `npm run test:live`: all 6 tests passed in 21.84 seconds, including real
JWT/MFA/RLS/grant checks, concurrency, close serialization and restore.
Dump: **692 ms**. Restore: **1,997 ms** into
`shop_pro_v2_restore_1797753807330`; all seven reports (both ageing roles)
were identical. The ignored timing artifact also records one successful
offline edit. This remains a local Docker rehearsal, not hosted evidence.

The v2 gates and 239 unit tests are recorded in `04c-report.md`.
No new dependencies or further database changes. Questions: none.
