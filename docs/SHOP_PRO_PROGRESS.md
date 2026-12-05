# Shop Pro implementation progress

Approved plan: [SHOP_PRO_PLAN.md](SHOP_PRO_PLAN.md). Decisions: [SHOP_PRO_DECISIONS.md](SHOP_PRO_DECISIONS.md).

Started 5 December 2026, branch `codex/yaqoob-enterprises-foundation`, base `414f631` (application baseline `411b89e`). User approved implementation after switching out of Plan mode.

## Status

| Milestone | State | Evidence / remaining gate |
| --- | --- | --- |
| 1. Secure foundation | In progress | Canonical membership/session changes, protected legacy fields, Node 24 CI/configuration and security headers implemented. Owner-managed private invitations, access versions and last-owner guards are implemented and verified in isolated Auth CI. Main branch protection now enforces both checks, including administrators. Hosted configuration/release gates remain. |
| 2. Accounting core | Implemented, isolated SQL tested | Atomic balanced writers, durable receipts/cancellation, verified openings, immutable history, month locks and reconciliation. Real Auth/PostgREST concurrency, receipt, membership and reconciliation verification passed; no production migrations applied. |
| 3. Everyday trading | Implemented, verification in progress | Sales, purchases, credit/collections, advances, weighted costs, returns and paper use implemented with lazy UI. Browser/hosted acceptance pending. |
| 4. Operations | Implemented in part | Jobs/deposits, agency settlements/refunds, equipment/loans, daily checks and reports implemented. Printable receipts/credit notes, complete customer/supplier/account statements, verified CSV exports and master-data/draft correction are implemented and locally tested. Bank CSV comparison, stale-statement guards, owner opening-debt corrections/debt waivers and dated item/service performance are now implemented and locally SQL tested. Browser and owner acceptance remain. |
| 5. Production readiness | In progress | Real isolated Auth integration and encrypted Auth/Storage recovery passed. Server-scoped AI and budgets verified. Production backup activation, live-derived recovery, browser/accessibility/performance and monitoring acceptance remain. |
| 6. Cutover | Pending | Concrete migration/release approval and verified openings. |

## Continuation contract

Read the plan and decisions before making product choices. Work locally/on isolated fixtures. Never silently change agreed accounting behavior or treat test/demo evidence as hosted proof. Keep this table current with exact checks and outstanding work. Preserve all legacy data and pending device work. Do not run production DDL/DML, activate new books, merge/release, change paid resources, or reassign historical data without the stated release gates.

## Environment and external prerequisites

- Docker absent from PATH during planning; real Supabase Auth/PostgREST testing needs an isolated Docker environment locally or in CI.
- Branch protection/enforced checks, isolated preview configuration, backup credentials/destination, MFA/password settings and production migrations must be prepared and verified as concrete changes before any final release approval request.
- No production mutation, external message, paid resource or deployment has been performed in this implementation.

## Verification recorded 5 December 2026

- Full regression run: **661 tests / 100 files passed** on the original local Node 26 runtime. Subsequent focused SQL/draft/UI tests passed after further changes; rerun the full final head on Node 24 before release.
- Focused real isolated PostgreSQL (PGlite): mixed goods/services, FIFO advances, moving-average costs, refunds, supplier price variance, agency payable/settlement/recovery, dependent reversals, jobs, tenant/role/MFA/session checks, month close/reopen and cancellation.
- IndexedDB tests: per-user/shop drafts, persistence across sign-out, immutable intent after a lost response, exact retries and no automatic posting on reconnect. A retry's authorization error does not resolve an earlier unknown outcome.
- React sale tests: mixed paid walk-in sale, named customer required for credit, confirmed receipt prevents duplicate submission, lost response locks amounts and retries the original operation.
- TypeScript, strict configured checks, lint and production build passed at the recorded intermediate head. File-size check passed. Dependency audit: zero known vulnerabilities after the minimatch patch.
- Build: initial JS ~801 kB / 242 kB gzip; accounting screens load separately (~1–8 kB each). Existing chart chunk remains ~581 kB / 200 kB gzip and needs further performance review.
- Docker/psql are unavailable locally. The isolated Supabase CI job **passed** on `ea06903`: all migrations, real Auth/email signup denial, MFA, PostgREST, concurrent stock, idempotent receipts, allocations, reconciliation, membership removal and revoked-session checks. [Run](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47501289336). It exposed and resolved a deferred-trigger permission problem that the embedded fixture did not reproduce.
- The implementation branch explicitly disables Vercel automatic deployment in `vercel.json`. Default preview configuration still shares production browser Supabase settings; do not enable previews until isolated settings are established.

## Outstanding implementation and release work

1. Keep isolated integration CI green as work continues. Review SQL permissions/grants against hosted catalog without applying DDL.
2. Draft/master correction, printable customer documents/statements, bank CSV comparison and owner unpaid/opening-debt corrections are implemented. Complete browser acceptance and resolve any issues it exposes. Corrections of settled openings deliberately require related collections to be reviewed/reversed first.
3. Owner-managed invitations/access, last-owner protection and legacy read-only client messaging are implemented. Stable cloud legacy snapshots and explicit export metadata are implemented, with no cache fallback or unsafe numeric conversion. A narrow chat migration now reconciles the verified live uniqueness constraint and restores response-content updates, with private role/session policies; isolated CI verification remains.
4. AI active membership/MFA, server-scoped context, exact display amounts and durable usage limits are implemented and locally tested. Isolated Auth CI verifies these RPCs, and new books skip legacy action preparation. The reviewed chat compatibility migration is prepared; verify it in isolated CI.
5. Encrypted consistent snapshots, 90-day private retention/age checks, signed provenance and the recovery runbook are implemented. Synthetic recovery passed. Establish independent production key custody/configuration, enable a verified initial backup and rehearse production-derived isolated recovery before claiming RPO/RTO.
6. Verify end-to-end UI on desktop/phone/keyboard, CSP/bootstrap/PWA, role changes and accessibility; complete appropriate final checks on Node 24.
7. Prepare exact release package, protected checks, isolated preview and production configuration changes. Obtain concrete migration/cutover/release approval only after recoverability and owner acceptance.

## Latest completed verification

- Both full application CI and isolated Supabase/Auth/recovery passed on `98ff279`: [application](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47519929184), [Auth and recovery](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47519929086).
- Synthetic encrypted full recovery completed in 5 seconds with exact table counts, journal/stock/account checks, Storage file hashes, separate restored services, password/MFA sign-in and preserved ACLs. This does not demonstrate production RTO. See [recovery runbook](SHOP_PRO_RECOVERY.md).
- Subsequent work: actionlint validates the backup/monitor workflows. Sixteen focused Node 24 tests pass for backup guards, versioned accounts/parties, customer/supplier/account statements, returns/printing data and safe draft correction. TypeScript, lint and file-size checks passed at the intermediate head. The next pushed head must pass full CI and real isolated integration again.
- Production metadata read-only check: PostgreSQL 17.11; no Storage buckets or objects at inspection. No production dump, migration, data mutation or deployment has been performed.

- Local full regression run on Node 24: **691 tests / 108 files passed**. The latest receipts/statements build passed; initial JS is ~802 kB / 243 kB gzip, with the new screens loaded separately. New SQL/role changes after that run require the next exact-head CI checks.
- Read-only live chat catalog confirms the one-conversation constraint and absence of a message UPDATE policy. The new migration checks the exact constraint definition before removing it, preserves all message rows, restricts updates to intended columns and verifies canonical membership/session/MFA for private chat access. It is not applied live.

## Accounting and UI verification continuation

- Exact-head application CI and isolated Auth/accounting/encrypted recovery passed on `f99dd27`: [application](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47523122088), [isolated integration](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47523121914).
- Added cash/wallet availability checks across business dates and reversals. Bank credit balances remain visible and are presented as overdrafts in liabilities. Stale balance/sequence checks prevent saving a bank review against changed entries.
- Bank CSV comparison handles quoted/multiline UTF-8 CSV, explicit date/column mapping, exact signed amounts and unique-only automatic matching. Matching stays on the device; a saved count records the source fingerprint, review totals and explanation without changing book money.
- Owner debt waivers reduce source AR/AP through allocations and explicit expense/other-income accounts. Opening debt corrections use opening equity; increases create collectible opening documents. Settled reductions require reviewing/reversing collections first. Immutable history, locks, MFA, durable receipts and dependent-reversal checks are retained.
- Performance follows sales, returns and reversals by their posting dates. Shared paper/toner costs are not presented as exact job margins. Every bounded report detail list exposes completeness.
- Full Node 24 run after these changes: 706 of 707 passed; the sole failure was an old CSV-column assertion after appending snapshot metadata. Existing column positions are unchanged; that assertion is updated and must pass the next exact-head CI. Strict TypeScript, lint, size checks and production build passed at intermediate heads.
- Browser verification is now scripted for real isolated owner sign-in/MFA, one posted sale with a matching server document, receipt print/PDF and phone/keyboard draft correction. No browser pass is claimed until the new CI step succeeds. Test credentials and sessions are not uploaded; only synthetic print/screenshots may be retained.
- Owner chose a password manager plus a separate offline recovery-key copy. Custody/decryption verification and the initial production backup remain pending; no production key has been generated or snapshot taken.

- Exact-head application CI on `0968504` passed all **707 tests** and checks: [run](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47526055262). Its isolated job applied every migration and passed Auth/accounting/recovery; the new browser test stopped on an ambiguous sign-in locator before login. The selector is corrected; no browser pass is claimed.
- Main protection is applied and verified from `config/branch-protection.json`. The Supabase GitHub preview check points at **Yaqoob Enterprises Web** (`ienwbrrzsutbispaiymi`), while the approved database is **Shop-Pro-Launch** (`xarbzazjzcaezcpstiga`). That association must be checked/corrected before merge; the other project is untouched. See [release gates](SHOP_PRO_RELEASE.md).
- The isolated job now also rehearses the actual recorded live migration history without the two unapplied historical proposals. Inline customer/supplier creation preserves an in-progress bill; the new credit-customer UI regression passes.

- Browser run on `9e0ff51` verified invited-owner sign-in/MFA, a paid sale, its stored document and print/PDF output against real isolated Supabase. It then exposed a mobile select-label association problem; labels now have explicit control IDs and separate hint descriptions. Mobile navigation opens the new books' Sale/Jobs/Payments directly after cutover. Focused UI/navigation checks pass; the next exact-head browser run remains required.
- Owner recovery identity created outside Git/OneDrive under local AppData. Its Windows ACL is verified for owner/SYSTEM only. Portable official `age` was checked against the publisher's release SHA-256; encryption/decryption of a harmless file passed without displaying private contents. Owner confirms password-manager and offline copies are saved. A retained-copy path/decryption check remains pending; production backup activation remains disabled.
- PowerShell's original Set-Acl operation required an unavailable SACL privilege; the identity was immediately restricted with native icacls and verified. The creation script now uses that tested DACL-only approach.
