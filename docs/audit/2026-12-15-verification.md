# Shop Pro audit verification record

Baseline production commit: `6ea7085f1e56e6106a3289cf6a57ae81bec6c79d`. Audit branch: `codex/audit-20261215`. Initial Windows checks used Node **24.24.0**; Cloud continuation used Node **24.22.3**, matching the production major. Test configuration points to an invalid CI Supabase hostname; browser checks use an isolated localhost demo. No production data, schema or Auth configuration has been changed.

## Financial and data integrity

- New regressions cover voided records, invalid/fractional/unsafe amounts, overflow, capital/drawing separation, exact offsetting account totals and existing inventory half-up rounding.
- Live aggregate-only read checks returned zero account-balance, stock quantity/value, cross-shop account-reference, unsafe-amount, journal-balance and membership-role mismatches. This does not prove accrual profit, bank reconciliation or every business invariant.
- Archive schema parity is tested against the actual migrated PGlite catalog: **52 public tables**, including complete composite primary keys. Versions 2, 3 and 4 remain readable. Cross-book references, duplicate composite identities, numeric audit keys and checksums are covered.
- Inventory history and catalog reads paginate, require valid exact counts on every page and reject duplicate/capped/changing histories. The document payment/reversal revision is rechecked before publishing detail. Real PostgREST embedded-query and cross-shop denial assertions are added to the isolated CI workflow.
- Legacy cloud monthly summaries validate shape, period, safe integer money, duplicate months and income minus expenses. Invalid authoritative values fail visibly instead of becoming a device fallback. Monthly/yearly device summaries share checked Cash Book totals.
- Signed-out monthly reads return no retained queue totals. Identity changes before inventory submission prevent the request; changes after submission retain uncertain-write semantics.

## Authentication and authorization

- Tests verify exact password input, current-password rejection, changed-user rejection and acknowledged Auth success despite failed device cache cleanup.
- Provider-level tests verify immediate removal of user/workspace state while remote sign-out is pending, even when browser storage throws. Recovery uses exact password input and clears the previous local verifier on a best-effort basis.
- Live inspected authorization helpers use active canonical memberships/profiles. MFA policies are restrictive, exposed views are security invokers, and no public security-definer function grants anonymous execution.
- Hosted leaked-password protection remains disabled. The owner explicitly deferred its paid plan upgrade for this release. Review [Supabase password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) and plan availability before enabling it. Password minimums were not silently changed by this branch.

## Browser and experience

Cloud continuation exercised the **production build** in isolated headless Chromium at **320 × 740**, **390 × 844**, and **1440 × 1000**, in both light/dark themes with reduced motion. Overview, Cash Book, Transactions, Accounts, Reports and LedgerMate passed all 36 page/viewport/theme combinations without document horizontal overflow. Landing/demo startup and 320px Settings were also exercised. The Settings opener moved focus to Back to workspace; receipt dismissal returned focus to its opener. No browser console/page errors or external network requests were recorded.

A fresh 320px dark screenshot verifies the last navigation spacing fix. All five labels fit within their buttons without overlap; button heights are 48 CSS pixels, and the narrowest button is 47.55 pixels wide. The built public shell served successfully on the Cloud machine’s non-loopback address. This is an isolated local preview, not a Vercel deployment.

The demo rejected `1.005`. Posting **Rs 12.34** produced an exact receipt and changed today's income from **Rs 26,000** to **Rs 26,012.34**, and today's net result from **Rs 22,350** to **Rs 22,362.34**. The original Windows run additionally observed the monthly report change from **Rs 31,000** to **Rs 31,012.34** with **19 entries**. Cloud demo LedgerMate displayed “Sign in to your cloud shop to use LedgerMate.” without an impossible Retry action.

The local production-build harness applied the headers read from `vercel.json`, including `base-uri 'self'; object-src 'none'; frame-ancestors 'none'`. This verifies built-app compatibility with those configured headers, not actual hosted delivery. The policy does not restrict scripts/connections. Full CSP/reporting needs separate design and approved monitoring.

These are Chromium/demo observations. No real-device/Safari/screen-reader, every-role, text-zoom, poor-network or full WCAG acceptance is claimed. No production sign-in or financial write was attempted.

## Local engineering checks

The reproducible baseline passed **734 tests / 110 files** on Node 24 after the CRLF-sensitive generated type comparison was fixed. The initial original-workspace results included old backup code; scoped test discovery and lint exclusions now prevent those archive copies from contaminating application verification.

Final Cloud source run, committed locally as `c8a591782c36721cab1c0dd63585f23e51565511`: **801 tests / 116 files passed**, 146.25 seconds. The four directly affected boundary files passed **58 tests** before the full run. This source run followed all application/test changes; later changes are audit documentation and local verification artifacts only. Existing non-failing React `act` warnings remain in UI tests.

`npm ci`, `npm run typecheck`, `npm run check:strict`, `npm run lint`, `npm run check:tokens`, `npm run check:size`, `npm test -- --reporter=dot`, `npm run build`, `node scripts/check_build_budget.mjs`, `npm audit --audit-level=high`, and `git diff --check` passed. Strict coverage includes the new legacy-summary runtime boundary. Final production public shell: **201.0 KiB gzip JavaScript / 225 KiB budget**, **36.7 KiB gzip CSS / 45 KiB budget**. Dependency audit: **zero known vulnerabilities**. Vite retains the existing workbook static/dynamic-import optimization warning; no budget failure.

## Disposable Auth/API continuation attempt

Cloud has a working local Docker socket, but `bash scripts/verify_isolated_inventory.sh` could not start its disposable stack. Registry rate limits were followed by repeated PostgreSQL **17.11.0.004** image layer registration failures: **`no space left on device`** in the rootless Docker VFS store. Stopped only this test's startup retries; its cleanup trap ran and no containers remained. No new API assertion ran locally. The published continuation subsequently passed these additional catalog shape/count/other-shop assertions on GitHub; see the next section. This does not invalidate the already successful resumed-head CI, and it is not evidence of a source-code assertion failure. No production service was contacted.

## Repository and deployment checks

Read through the connected GitHub plugin, with installed CLI fallback for the administrative endpoint: required up-to-date `Verify application` and `Verify isolated Auth and accounting` checks; admin enforcement; linear history; force pushes/deletions blocked; zero required approving reviewers. Production-backups has a branch restriction and no reviewer protection rule. Its workflow now names that existing environment; no workflow was manually activated.

The resumed head `6ab1d84894c0566d08e807aaeac1c0f5cc680e7a` passed both `Verify application` (job `152784984661`) and `Verify isolated Auth and accounting` (job `152784987525`) in [run 49612337128](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/49612337128). Inspected completed steps and the isolated API log, including real sign-in/MFA, shop isolation, embedded inventory joins/counts, posting/costing, settlement replay, revision mismatch, paper-register idempotency and account statement reconciliation. This is retained as resumed-head evidence; continuation evidence follows below.

The published continuation checkpoint `ed67bc39d3b845c15532a0229332323572bc2970` passed both required jobs in [run 49618427969](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/49618427969): `Verify application` (job `152806711995`) and `Verify isolated Auth and accounting` (job `152806712690`). Inspected completed job steps and logs. CI passed **801 tests / 116 files**, types/strict/lint/tokens/size/audit, production build and bundle budgets. Real isolated PostgREST checks passed the new catalog shapes/exact counts/other-shop denial as well as the existing embedded detail joins, sign-in/MFA, posting/costing, replay, revision and statement checks. The local Docker disk limitation is therefore resolved for source acceptance by successful GitHub API execution; it remains a limitation of this local Cloud machine.

Cloud administrative recheck: main protection reads returned HTTP 403 using the environment credential and owner connector; the earlier main settings remain dated evidence. The production-backups environment still lists branch policy only, with no reviewer rule. No hosted policy was changed.

The owner explicitly approved publishing the continuation after the initial public-source publication hold. Source is published as `c23b499b068b6e5308cf7600d40fcbf94f718330`; the documentation checkpoint is `ed67bc39d3b845c15532a0229332323572bc2970`. Their trees exactly match local approval commits `c8a5917` and `15e2442`; GitHub-created commit metadata accounts for the different commit IDs. At the publication checkpoint PR #175 remained draft; the owner subsequently approved merge/deployment using existing services. Publication used the connected owner account after verifying write access; the environment terminal credential's HTTP 403 was not retried. The audit branch explicitly disables Vercel Git deployment. At that checkpoint no merge, backup activation, hosted setting change or deployment had occurred. The later release authorization is recorded below.

## Final release scope and follow-up

1. Require both GitHub jobs on the exact final head after every subsequent change. Publication is approved and complete; retain final-head CI links in the PR.
2. Deferred by owner: production-derived encrypted consistent database backup, private operational state, Auth and Storage coverage, independent key custody, isolated restore and measured recovery objectives. Public REST archives do not satisfy this gate. [PostgreSQL consistent backup](https://www.postgresql.org/docs/17/app-pgdump.html).
3. Paid leaked-password protection is deferred because the owner has zero budget. Preserve existing Auth/hosting settings. Verify hosted headers and the deployed revision after release; retain the existing READY production deployment as rollback target.
4. Follow-up, not claimed complete: representative staging query/load measurements, triaged FK indexes, physical-device/screen-reader acceptance and new monitoring. Current automated authorization, financial, browser and bundle checks remain the release evidence.
5. The owner explicitly approved merge and deployment on 15 December 2026, directed that recovery be left out here, and prohibited spending. No new SQL migrations are included. Production deployment/headers/demo/error checks must be recorded in PR #175 after rollout.

Recovery drafts #134/#136 and #152 were inspected without merging; schema/API mismatches prevent wholesale reuse. Concrete evidence requirements and blockers are in [remaining release gates](2026-12-15-release-gates.md).
