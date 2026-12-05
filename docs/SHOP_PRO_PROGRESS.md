# Shop Pro implementation progress

Approved plan: [SHOP_PRO_PLAN.md](SHOP_PRO_PLAN.md). Decisions: [SHOP_PRO_DECISIONS.md](SHOP_PRO_DECISIONS.md). Release gates: [SHOP_PRO_RELEASE.md](SHOP_PRO_RELEASE.md). Owner walkthrough: [SHOP_PRO_ACCEPTANCE.md](SHOP_PRO_ACCEPTANCE.md).

Started 5 December 2026 on `codex/yaqoob-enterprises-foundation`, application baseline `411b89e88fcbb5234376319af81eac1ad907b641`. The owner approved implementation. Production application/schema/data/Auth/environment changes remain subject to the concrete release gates.

## Current state

| Milestone | State | Evidence / remaining gate |
| --- | --- | --- |
| 1. Secure foundation | Implemented; isolated verification passed | Canonical membership/current sessions, private owner invitations, access versions, last-owner guards, MFA and protected legacy fields. Main protection enforces both required checks, including administrators. Hosted Auth/environment verification remains. |
| 2. Accounting core | Implemented; real isolated SQL/API verification passed | Atomic balanced journals, exact money, durable receipts/cancellation, verified openings, immutable corrections, locks and control-account reconciliation. No live migration applied. |
| 3. Everyday trading | Implemented; representative browser flow passed | Mixed bills, optional paid customers, AR/AP/partials/advances, weighted stock costs, returns and daily paper usage. Actual owner login/MFA, sale, stored receipt, printing and phone draft editing passed against isolated Supabase. Owner acceptance remains. |
| 4. Operations | Implemented; isolated verification passed | Jobs/deposits, agency provider money, equipment/loans, daily/monthly checks, statements, bank CSV comparison, owner debt corrections, reports, safe exports and master/draft editing. Full representative-day owner walkthrough remains. |
| 5. Production readiness | Partially verified | Complete synthetic encrypted Auth/Storage recovery passed. Server-scoped AI/usage limits passed. Production-derived recovery, isolated hosted preview, hosted configuration, notifications and owner acceptance remain. |
| 6. Cutover | Pending | Exact release approval, verified openings, legacy pending-work resolution and first-day reconciliation. |

## Continuation contract

Read the plan and decisions before making product choices. Use isolated synthetic fixtures. Distinguish implemented, isolated verified, hosted verified and released. Preserve all legacy data, chats and pending device work. Do not apply production DDL/DML, activate books, merge/deploy, change paid resources or reassign historical rows without the release gates. Do not treat “continue” as an answer to an outstanding custody/configuration question.

## Latest complete verification

Both required checks passed on **`9f05328bd6c6aec8fd79e10476646c0a6a87f6cd`**:

- [Application CI](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47545805916): **713 tests / 115 files**, Node 24, dependency audit, TypeScript, strict checks, lint, design tokens, size limits and production build. Zero known dependency vulnerabilities were reported.
- [Isolated Supabase CI](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47545805901): all migrations, actual password/MFA Auth, public-signup denial, PostgREST, role/session removal, cross-tenant denial, concurrent stock/cash checks, idempotent receipts, allocations/reconciliation, private staff access and chat policies, AI scope/budgets and encrypted recovery.
- The same isolated job passed a real Chromium flow: owner password/MFA sign-in, one posted sale matched to its stored server document, print/PDF output, then 375 px phone navigation and keyboard draft save/edit. No uncaught browser errors or horizontal overflow were observed. This is a representative flow, not a claim of complete accessibility conformance or every business workflow's browser coverage.
- The job also rebuilt and tested the **recorded live-shaped migration history**, excluding the two unapplied historical proposals. The unrelated hosted project was untouched.
- Synthetic encrypted recovery took **5 seconds**: exact table counts, journal/stock/account checks, separate restored database and Auth/PostgREST/Storage services, file hashes, password/MFA, authorized report and retained ACLs. This does **not** establish production RPO/RTO.
- The final one-page A4 receipt was rendered and visually inspected: white page, readable totals, zero due and no clipping. The 375 px phone draft screenshot was inspected. Selected bill items survive catalog refreshes. Both full checks passed with this polish; check the PR and generated manifest for verification of subsequent documentation-only commits.

Meaningful earlier CI failures were fixed: deferred trigger privileges, local email-login configuration, supplier-filter ambiguity, production HTTPS isolation, mobile form labels and browser selectors. Failed runs are not presented as successful evidence.

## External state and approved safeguards

- Production app/main remains **`411b89e88fcbb5234376319af81eac1ad907b641`**. The intended database is **Shop-Pro-Launch**, `xarbzazjzcaezcpstiga`, PostgreSQL 17.11.
- The public production JavaScript and readable server `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL` all identify `xarbzazjzcaezcpstiga.supabase.co`. Sensitive browser variables were not decrypted. Matching URL evidence alone does not verify service-key correctness. The signed-in Chrome dashboard now supplies the hosted Auth evidence recorded in [the configuration review](SHOP_PRO_HOSTED_CONFIGURATION.md).
- Public Auth settings still report `disable_signup: false`, with email sign-in enabled and email auto-confirm disabled. The concrete release configuration must disable global public signup while preserving email login. No hosted Auth change was applied. The dashboard confirms a 6-character server minimum, enabled TOTP, default email delivery and the four existing redirect patterns; proposed corrections are recorded in the configuration review.
- The dashboard confirmed that **Yaqoob Enterprises Web**, `ienwbrrzsutbispaiymi`, had this repo linked with production deployment enabled for `main`. The owner explicitly approved switching only that automatic production deployment OFF. It was saved and verified OFF after reload at 22:18 Asia/Karachi. The association remains, as chosen; no schema/data changed. Recheck OFF before release. The intended project has no direct GitHub association and does have the correct Vercel app connection.
- The implementation branch disables automatic Vercel deployment. Default previews share production browser settings and are unsuitable for testing financial writes.
- Live history has 11 applied migrations. The release package excludes two older unapplied proposals and records hashes for the 24 new migrations. Never run an unfiltered `supabase db push` from this checkout.
- The audit found 1,556 legacy transactions / 1,525 active, with reconciled movements/transfers. The 1,001 unrelated historical rows lacking active membership/Auth creators remain untouched. Storage had no buckets/objects at inspection.
- Main protection is applied from `config/branch-protection.json`; both Actions checks are required, PRs/linear history are enforced, force pushes/deletion are disabled. No application merge/deployment or live schema/data/Auth/Vercel-environment mutation has occurred. The approved wrong-project GitHub deployment switch is the sole Supabase configuration change.

## Recovery custody

The owner selected a password manager plus an offline copy and confirmed **both copies saved**. A dedicated private identity exists outside Git/OneDrive in local AppData, with owner/SYSTEM-only Windows ACLs. Official portable `age` was verified against its published SHA-256. Encrypting/decrypting a harmless check file with the working identity passed without exposing private contents.

The **owner-retained copy still needs its own decryption check**. A popup requests the connected offline copy's full path; no path has been supplied yet. Do not regenerate the identity, confuse the working key with the retained copy, or enable backups based only on the confirmation that copies exist. The identity creation script uses the tested native DACL-only method after the original SACL-privilege error.

## Remaining work in order

1. Finish final polished exact-head checks, inspect its synthetic mobile/print evidence, and generate a clean exact-commit release package with migration hashes and check links.
2. Verify the retained key copy; complete reviewed recovery configuration, credential custody and a private backup destination. GitHub inspection found no repository secrets, variables or environments; `production-backups` still needs configuring. No secret belongs in chat/Git.
3. Recheck the approved wrong-project production-deployment disablement and establish an isolated hosted preview. Review/apply the proposed Auth/password/redirect/email changes, verify matching server/browser credentials, CSP and domains, and complete recovery configuration. Quote any nonzero resource cost before obtaining approval.
4. After concrete approval, take the first signed encrypted live snapshot and restore it in an isolated target. Measure actual RPO/RTO, reconcile data and demonstrate backup-failure/age notification delivery. Production backup schedules remain disabled until then.
5. Complete the [owner walkthrough](SHOP_PRO_ACCEPTANCE.md), representative staff/access workflows and device/print acceptance. Initial bundle remains approximately 805 kB / 244 kB gzip, with a separate chart chunk around 581 kB / 200 kB gzip; measure hosted performance before setting a performance claim.
6. Obtain approval of the exact release package, Auth/environment changes, deployment target and rollback procedure. Keep PR 131 in draft until then. Apply only the approved package, keep new books in SETUP, verify openings/pending legacy work, and let the owner select cutover.

Source history retains earlier intermediate test results. This document's current state supersedes their outdated “pending” labels; it does not waive any hosted or owner release gate.
