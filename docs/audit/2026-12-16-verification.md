# Release audit verification — 16 December 2026

Audit baseline: `7497a33c9220348b30e9cb11664baa05bac2a18f`. Candidate branch: `codex/release-audit-20261216`, draft [PR #182](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/182). The [audit, priorities and acceptance plan](2026-12-16-release.md) were recorded before the corresponding edits. The earlier [laptop handoff](2026-12-16-handoff.md) is historical; work resumed and its remaining implementation and browser checks are complete below.

**Decision: ready for owner review; production release remains pending approval and explicit acceptance of the open gates.** No merge, production migration, deployment, hosted configuration change, production backup export or financial write was performed. The original dirty checkout was preserved; this work is committed separately in the dedicated Git worktree.

## Findings and regression evidence

| Finding | Result | Acceptance evidence |
|---|---|---|
| C16-01, P1 credit identity race | Fixed | 16 assertions failed before the fix. New deferred-session tests reject user/shop/role/logout/re-entry transitions before dispatch; a transition after dispatch remains uncertain and reuses the same operation ID. Credit UI retry tests retain interrupted postings across reload. |
| C16-02, P2 report/export inconsistency | Fixed | 13 assertions failed before the fix. Report arithmetic, trend/category sums, unique bucket keys and counts must reconcile; detailed exports recompute every financial total from the actual active rows. Fixtures cover negative result, empty days, credit sales versus collections, and legacy investment category preservation. No economic classification was changed. |
| C16-03, P2 statement keyboard scrolling | Fixed | Nonempty customer-history regression verifies named focusable region and table semantics. A visible focus outline accompanies the horizontal overflow target. Signed-in physical-device/screen-reader acceptance remains unverified. |
| C16-04, P2 semver advisory | Fixed | Only the locked 6.x entry changed from 6.3.1 to 6.3.2. Node 24 clean-install CI, advisory scan, source checks and production build pass; zero known advisories at verification. |
| C16-05, P2 newest local history | Fixed | Browser reproduced a new receipt hidden behind oldest-first pages. Local results now sort by actual descending device timestamp and stable descending ID before pagination. Regression checks tied timestamps with different offsets, all distinct IDs, unchanged amounts and unmodified persisted queue order. New Rs 12.34 receipt appears first in phone/desktop Transactions. |
| C16-06, P1 delayed local-read identity | Fixed | Deferred account/queue regressions reproduced previous-shop rows returned after an identity change. Generational checks now reject the delayed result and prevent subsequent dispatch; logout/re-entry is covered. No live identity/data exposure was attempted. |
| C16-07, P2 phone toolbar overlap | Fixed | Loaded screenshot and a failing 320px rectangle assertion proved the count overlaid Filters. Phone viewport placement now applies to the portaled toolbar. Count/filter nonintersection passes at all six viewport/theme combinations; corrected phone and desktop screenshots were inspected. |

The follow-up local-history/offline/ledger/export/Entries run passed **48 tests across five files**. Earlier focused current-chain financial/credit/UI run passed **46 tests across four files**. These scoped results supplement the full suite below.

## Engineering checks and CI

Application source checkpoint: `d92d9708b4ef026397e20b16c531880955b0b5c4`. Its [CI run 49772771105](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/49772771105) passed both required jobs; the completed steps and logs were inspected:

- `Verify application`, job `153335490502`: **905 tests / 128 files**, clean install, dependency audit, lint, TypeScript, strict subset, generated tokens, source-size limits, production build and bundle/worker budgets passed.
- `Verify isolated Auth and accounting`, job `153335491105`: real disposable Auth/MFA/PostgREST, tenant denial, Cash Book posting, inventory costing/settlements, paper-register retry, concurrent transfer/credit replay and report/account reconciliation passed.

The final evidence/harness-only checkpoint follows that application source. PR #182 records the final exact-head CI result after the evidence commit; require both jobs on any subsequent revision.

Local Windows verification used **Node 24.24.0**, rather than the system Node 26. `npm run lint`, `typecheck`, `check:strict`, `check:tokens`, `check:size`, `npm test -- --reporter=dot`, `npm run build`, `node scripts/check_build_budget.mjs`, `npm audit --audit-level=high` and `git diff --check` passed. The full local suite passed **905 tests / 128 files** in 346.18 seconds at `e26caaa` (all final TypeScript behavior); the later phone CSS was rebuilt and browser-verified, and the complete `d92d970` CI suite is green. The last harness-only console classification change passed targeted lint. Existing non-failing React `act` warnings remain in UI tests. The production build retains the existing workbook static/dynamic-import optimization warning.

Final local build: **203.2 KiB gzip public JavaScript** against 225 KiB, **39.0 KiB CSS** against 45 KiB. This measures bundle transfer size, not field latency or production capacity. No framework, hosted runtime or schema upgrade was introduced.

## Financial and access invariants

The full migrated disposable database and actual PostgREST tests prove that retrying the same transfer identity produces exactly two movements: **−1,205 paisa** from the source and **+1,205 paisa** into the destination. Concurrent inserts return one created transfer, balances reconcile with signed movements, combined funds remain unchanged and operating report totals are unchanged.

Credit fixtures prove the same operation ID cannot duplicate a sale, receipt or allocation, and changed details under an existing ID are rejected. Concurrent actual receipt retries return the original result. A sale contributes income once; later collection contributes cash once and no second income. SQL statement snapshots, revision-pinned activity, computed totals and workbook summary/detail amounts agree. New edits invalidate old export revisions. Existing openings, overdrafts, capital, drawings, FIFO allocation and void/correction history are retained. No accounting-rule change needs approval in this PR.

The read-only production catalog has 38 migrations ending `20261216100300`. The two historical unapplied proposals remain excluded. All 11 existing aggregate diagnostics returned zero, plus zero malformed transfer pairs, cross-shop movement/account references and party-document overallocations. Inspected RLS, invoker views, MFA policy mode, private-table grants and anonymous definer grants remained restrictive. These are selected invariants and catalog evidence, not proof of every economic classification or attack path.

## Browser acceptance

The final production build passed **60 isolated Chromium checks** using synthetic demo records, with all external requests blocked:

| Viewport | Themes | Pages and workflows |
|---|---|---|
| 320 × 844 | Light, dark | Overview, Cash Book, Transactions, Accounts, Reports, LedgerMate, Customer Credit availability; exact entry, transfer, workbook and offline retention |
| 390 × 844 | Light, dark | Same checks |
| 1440 × 1000 | Light, dark | Same checks |

Each context rejected `1.005`, posted `12.34`, found the new receipt first in Transactions, acknowledged a synthetic local transfer as pending, downloaded a workbook, returned focus to its export trigger, reopened the installed shell offline and retained the entry. No document horizontal overflow or count/filter overlap occurred. The harness waits for mounted content and loaded reports before capturing screenshots; initial hidden loading skeletons are not visual evidence. Customer Credit browser checks cover demo availability; database and UI tests cover its signed-in behavior.

The service worker deliberately does not claim an already open tab; the harness waits for installation and reopens online before testing an installed offline shell. **Zero page errors, unexpected console errors or external requests** occurred. Eighteen expected disconnected-resource messages concerned only the packaged demo avatar `/avatars/avatar-08.svg`, which is outside the current shell-cache allowlist. This is a **P3 cosmetic offline limitation**, not a failed posting or a complete offline asset certification. Follow-up acceptance would cache only explicitly reviewed packaged avatars and verify account-switch privacy; do not broaden caching to uploaded user images or APIs.

Reproduce with `scripts/verify_release_browser.mjs` against a local Vite production preview. It refuses a non-loopback target. Set `SHOP_PRO_PLAYWRIGHT_MODULE` to an installed Playwright module and optionally `SHOP_PRO_CHROMIUM_EXECUTABLE` to a compatible existing Chromium. Synthetic screenshots, six downloaded workbooks and `results.json` are retained in ignored `backups/release-audit-browser/`; no browser credentials, live records or recovery archives were uploaded to this public repository.

Not verified: signed-in visual acceptance for every role, physical devices, Safari, a screen reader, 200% text zoom, representative adverse networks, all offline destinations, provider retention/live inference and production-scale query/load performance. Earlier broad visual claims must not be inferred from these bounded checks.

## Production baseline and rollback

Read-only Vercel inspection resolved the production alias to team `Only me` (`only-me-5f44`), project `shop-pro-launch` (`prj_fq84w97pNqaU0ErXTHmYnLcsAdoN`), READY deployment **`dpl_Hhg8WB9DderRuMwCj9FN8HU9Pptr`**, Git `main` at **`7497a33c9220348b30e9cb11664baa05bac2a18f`**. Its retained deployment hostname is `shop-pro-launch-a8k6ftgad-only-me-5f44.vercel.app`. The production alias returned HTTP 200 with the configured base/object/frame CSP and `X-Frame-Options: DENY`. The audit branch's Vercel deployment list is empty; its Git deployment is explicitly disabled.

After a separately approved release, if application checks regress:

1. Pause the affected posting path operationally and retain the cutover window, receipt IDs and unresolved device intents; do not delete or re-key them.
2. Recheck the recorded READY deployment still belongs to the same project/team and remains available. With owner authorization, restore that application deployment, or use a reviewed ordinary Git revert. Reverify the alias/revision, sign-in/MFA, shop-scoped reads and report reconciliation. Rollback can change Vercel auto-assignment behavior; verify it before a later approved promotion.
3. There is **no migration to reverse in this PR**. Application rollback does not undo accepted financial writes. Reconcile any accepted receipts and use source-preserving corrections. Do not reset the database, rewrite transaction history, force-push shared branches or run a blanket migration push.
4. If database recovery is needed, use the independently tested recovery procedure and owner-approved recovery point. The current local snapshot evidence does not establish off-device disaster recovery.

## Remaining owner release gates

G16-01–05 remain open as documented in the audit: independent recoverable backup/key custody/private state/Auth/Storage/configuration and measured RPO/RTO; zero required approving reviews and final release approval; disabled paid leaked-password protection (previous budget deferral); representative workload/index performance and broader device/accessibility acceptance. The earlier aggregate PostgreSQL/Realtime error events were not attributed to causes; no error-free-production claim is made. The local DPAPI snapshot rehearsal improves recovery evidence but does not close those gaps.

Nothing in this record authorizes merging, production migrations or deployment. Review the final PR commit, its exact-head checks, this evidence and the open gates before the owner's release decision.
