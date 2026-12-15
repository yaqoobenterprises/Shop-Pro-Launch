# Shop Pro audit verification record

Baseline production commit: `6ea7085f1e56e6106a3289cf6a57ae81bec6c79d`. Audit branch: `codex/audit-20261215`. Node used for release checks: **24.24.0**. Test configuration points to an invalid CI Supabase hostname; browser checks use an isolated localhost demo. No production data, schema or Auth configuration has been changed.

## Financial and data integrity

- New regressions cover voided records, invalid/fractional/unsafe amounts, overflow, capital/drawing separation, exact offsetting account totals and existing inventory half-up rounding.
- Live aggregate-only read checks returned zero account-balance, stock quantity/value, cross-shop account-reference, unsafe-amount, journal-balance and membership-role mismatches. This does not prove accrual profit, bank reconciliation or every business invariant.
- Archive schema parity is tested against the actual migrated PGlite catalog: **52 public tables**, including complete composite primary keys. Versions 2, 3 and 4 remain readable. Cross-book references, duplicate composite identities, numeric audit keys and checksums are covered.
- Inventory history reads paginate, verify exact counts and reject duplicate/capped histories. The document payment/reversal revision is rechecked before publishing detail. Real PostgREST embedded-query and cross-shop denial assertions are added to the isolated CI workflow.
- Signed-out monthly reads return no retained queue totals. Identity changes before inventory submission prevent the request; changes after submission retain uncertain-write semantics.

## Authentication and authorization

- Tests verify exact password input, current-password rejection, changed-user rejection and acknowledged Auth success despite failed device cache cleanup.
- Provider-level tests verify immediate removal of user/workspace state while remote sign-out is pending, even when browser storage throws. Recovery uses exact password input and clears the previous local verifier on a best-effort basis.
- Live inspected authorization helpers use active canonical memberships/profiles. MFA policies are restrictive, exposed views are security invokers, and no public security-definer function grants anonymous execution.
- Hosted leaked-password protection remains disabled and is a release gate. Review [Supabase password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) and plan availability before enabling it. Password minimums were not silently changed by this branch.

## Browser and experience

Observed in Chromium at desktop and 390 × 844 phone size: landing, Overview, Cash Book, Transactions, Accounts, Reports, LedgerMate and Settings. Additional 320 × 740 dark-mode inspection found crowded bottom labels; the smallest breakpoint now assigns space according to label width without shortening labels.

An isolated demo rejected `1.005`. Posting **Rs 12.34** produced an exact receipt; today's income changed from **Rs 26,000** to **Rs 26,012.34**, today's net result from **Rs 22,350** to **Rs 22,362.34**, and the monthly report from **Rs 31,000** to **Rs 31,012.34** net result with **19 entries**. Receipt closing returned focus to its opener. Demo LedgerMate displayed “Sign in to your cloud shop to use LedgerMate” without an impossible reconnect action. The inspected browser error log was empty.

These are local demo observations. No real-device/Safari/screen-reader certification or production write test is claimed. Vite development does not serve Vercel headers; the conservative base/object/frame CSP is configuration-reviewed, and hosted header acceptance is still required. It does not restrict scripts or connections; full CSP requires further policy design and monitoring. [CSP reporting behavior](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy-Report-Only).

## Local engineering checks

The reproducible baseline passed **734 tests / 110 files** on Node 24 after the CRLF-sensitive generated type comparison was fixed. The initial original-workspace results included old backup code; scoped test discovery and lint exclusions now prevent those archive copies from contaminating application verification.

Latest local full run: **776 tests / 115 files passed**, 281.97 seconds. The final inventory delta overlapped that run, so exact-pushed-head Cloud/CI verification is still required. Affected boundary regressions after the last inventory change passed **13 tests / 3 files**. TypeScript/strict, lint, tokens, file-size checks and production build passed during implementation. Required exact-head commands: `npm run typecheck`, `npm run check:strict`, `npm run lint`, `npm run check:tokens`, `npm run check:size`, `npm test -- --reporter=dot`, `npm run build`, `node scripts/check_build_budget.mjs`, `npm audit --audit-level=high`, and `git diff --check`.

Dependency audit observed **zero known vulnerabilities**. The first complete production bundle after fixes measured **200.5 KiB gzip JavaScript / 225 KiB budget** and **36.7 KiB gzip CSS / 45 KiB budget**. Final build measurement supersedes these if source changes.

## Repository and deployment checks

Read through the connected GitHub plugin, with installed CLI fallback for the administrative endpoint: required up-to-date `Verify application` and `Verify isolated Auth and accounting` checks; admin enforcement; linear history; force pushes/deletions blocked; zero required approving reviewers. Production-backups has a branch restriction and no reviewer protection rule. Its workflow now names that existing environment; no workflow was manually activated.

The production baseline CI run [49605773417](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/49605773417) passed. This is baseline evidence, not validation of new commits. The audit branch explicitly disables Vercel Git deployment. Neither merge nor production deployment is part of this delivery.

## Remaining release gates

1. Successful isolated Auth/PostgREST CI for the exact proposed commit; this Windows machine has no Docker/PostgreSQL tooling for that run.
2. Production-derived encrypted consistent database backup, private operational state, Auth and Storage coverage, independent key custody, isolated restore and measured recovery objectives. Public REST archives do not satisfy this gate. [PostgreSQL consistent backup](https://www.postgresql.org/docs/17/app-pgdump.html).
3. Owner review of leaked-password protection, required approval policy, hosted headers, production environment settings and rollback procedure.
4. Representative staging query/load measurements, triaged FK indexes, real-device/accessibility acceptance and privacy-safe monitoring.
5. Final owner approval before production release. No new SQL migrations are included in this branch.
