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

Both required checks passed on **`7eeda67f4081723cdcba1c7651625f984acf62ef`** before the final 6 December improvements:

- [Application CI](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47547343106): **713 tests / 115 files**, Node 24, dependency audit, TypeScript, strict checks, lint, design tokens, size limits and production build. Zero known dependency vulnerabilities were reported.
- [Isolated Supabase CI](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47547343094): all migrations, actual password/MFA Auth, public-signup denial, PostgREST, role/session removal, cross-tenant denial, concurrent stock/cash checks, idempotent receipts, allocations/reconciliation, private staff access and chat policies, AI scope/budgets and encrypted recovery.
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

**Latest owner instruction supersedes the earlier “both copies saved” answer and offline-drive assumption.** The owner wants **D: (Jimmy's Drive 01) plus its Google Drive sync**. D: and E: are partitions of the same secondary internal SATA disk; C: is a different disk. A D: copy is not offline custody.

The initial private identity was created outside Git/OneDrive in local AppData with owner/SYSTEM-only Windows ACLs. Official `age` was checked against its published SHA-256. A copy on the owner-selected D: was ACL-restricted, hash-checked and used to decrypt a harmless file successfully. Only afterwards the owner clarified that this whole drive is cloud-synced. That initial key has never encrypted a production backup and must remain retired from future production configuration.

A new **version 2** identity is prepared in local AppData (`shop-pro-backup-v2.key`), never copied unencrypted to D:. A separate local console was prepared: the owner generates/records a strong phrase privately, types SAVED after independent storage, and unlocks the encrypted copy for an exact-key comparison. It writes only non-sensitive status metadata. The target is `D:\Yaqoob-Enterprises-Recovery\shop-pro-backup-v2.key.age`. No passphrase is accepted in chat or command arguments.

**On 6 December the owner explicitly deferred this manual task because it was too complicated and requested completion of all other work.** The helper is preserved in the ignored `backups/deferred-protect-backup-identity.ps1`; it is excluded from the application changes. Owner interaction, encrypted-copy verification and Google Drive sync/private-access verification remain uncompleted. Do not reopen prompts or ask more custody questions unless the owner returns to this task. The public production encryption recipient must be version 2 only after this check. Preserve the working identity; do not overwrite keys or activate schedules based on the earlier confirmation. The original key creation script uses the tested native DACL-only approach after its initial SACL-privilege error.

## Remaining work in order

1. Finish the 6 December application/Supabase checks, inspect final synthetic mobile/print evidence, update PR 131 and generate a clean exact-commit release package. See [final review](SHOP_PRO_FINAL_REVIEW.md).
2. **Deferred by owner:** manual key custody and production-derived recovery. Before a live release, complete version-2 key verification, cloud copy/private access and independent phrase custody, reviewed configuration, credentials and a private backup destination. GitHub inspection found no repository secrets, variables or environments; `production-backups` still needs configuring. No secret belongs in chat/Git.
3. Recheck the approved wrong-project production-deployment disablement and establish an isolated hosted preview. Review/apply the proposed Auth/password/redirect/email changes, verify matching server/browser credentials, CSP and domains, and complete recovery configuration. Quote any nonzero resource cost before obtaining approval.
4. After concrete approval, take the first signed encrypted live snapshot and restore it in an isolated target. Measure actual RPO/RTO, reconcile data and demonstrate backup-failure/age notification delivery. Production backup schedules remain disabled until then.
5. Complete the [owner walkthrough](SHOP_PRO_ACCEPTANCE.md), representative staff/access workflows and device/print acceptance. The final local build loads approximately 264 kB gzip of startup JavaScript across the bootstrap, entry and three shared vendor files, down about 16% from the previous build. A 300,000-byte startup gzip budget is now enforced after builds. Sidebar collapse uses CSS and respects reduced motion. Charts remain lazy; hosted performance is not yet measured.
6. Obtain approval of the exact release package, Auth/environment changes, deployment target and rollback procedure. Keep PR 131 in draft until then. Apply only the approved package, keep new books in SETUP, verify openings/pending legacy work, and let the owner select cutover.

Source history retains earlier intermediate test results. This document's current state supersedes their outdated “pending” labels; it does not waive any hosted or owner release gate.

## Final implementation pass — 6 December 2026

The owner asked to finish everything independent of the complicated manual recovery setup. A shared representative-day scenario now checks the exact [acceptance](SHOP_PRO_ACCEPTANCE.md) totals through actual financial commands: cash 9,735, inventory 6,381, AR 1,200, AP 2,500 and profit 516 PKR, with balanced journals and zero reconciliation differences. It passed locally on isolated PostgreSQL and is included in real Auth/PostgREST CI for both fresh and live-shaped histories. This supplements owner acceptance; it does not impersonate it.

The startup animation dependency was removed from the sidebar, preserving CSS collapse/reduced-motion behavior; React's client runtime is in the shared framework chunk. Browser CI now verifies desktop collapse/expansion as well as mobile drafts and printing. Exact quantity displays remove padding without floating-point conversion. Initial report reload is disabled during the first request. Both full checks and the final release manifest must identify the current pushed commit; the PR is the authoritative check view for this pass.

## Interactive preview and sidebar follow-up — 6 December 2026

The owner could not open a preview because only code/review artifacts existed. A separate browser-based sample preview is now implemented under `preview/`, using the actual finance UI/SQL with a synthetic in-memory PGlite database. It has no live Supabase endpoint, environment variables or server API. Reload creates a new test shop. Staff invitations/real cloud sign-in are unavailable. Same-origin CSP, disabled environment loading and live-reference build checks keep it separate from production. Local browser tests passed for sales, printing with a sample watermark, mobile reports/reset, and zero external requests.

The owner requested separate sidebar access. Inventory, Customers and Suppliers now have direct desktop sidebar and mobile More-menu shortcuts. Manager/owner roles see Inventory/Suppliers; cashiers see Customers. Legacy views are grouped under History on the desktop after activation. The sample preview reuses the same record shortcuts.

A dedicated Vercel project `shop-pro-preview` (`prj_sR8e1rViSTK5GhMnUzvf3qXtaopZ`) was created in the existing team with no Git connection, environment variables, database or server functions. The [sample preview](https://shop-pro-preview-i0fjopr3w-only-me-5f44.vercel.app) is now published from `bb19f57aaaf1621e0be778044573446fa16a6772`, with anonymous HTTP 200 and a passing remote Chrome workflow (15.3 seconds, zero uncaught page errors/external-origin requests). Both exact-source required CI checks passed: 717 tests / 117 files plus real isolated Auth/accounting/recovery/browser verification. Vercel required its first deployment to carry the sample project's production label; it was deployed with domain assignment skipped and explicit project/source guards. The real application project and production data remain unchanged. See [preview instructions](SHOP_PRO_PREVIEW.md).

The owner's latest quality requirement is an overall premium, attractive and professional interface with reliable business logic. Preserve consistent typography/spacing, readable financial totals, direct record navigation, responsive forms, visible error/loading/empty states, keyboard access and fewer counter steps. The published sample is available for owner review; its verification does not constitute owner design acceptance or a production release.

## Owner correction: native Shop Pro integration — 6 December 2026

The owner rejected the standalone-looking sample and asked for the options inside the existing Shop Pro, following familiar business-app navigation. The old preview is superseded. The live app and sample now reuse one `WorkspaceFrame` with the original sidebar, header, wordmark, theme/profile controls and mobile bottom navigation. The separate Business books page heading, button collection and mobile selector were removed. Financial routes are first-class sidebar pages, grouped into workspace, stock/contacts, accounting, insights and management. Historical cashbook views remain accessible in a collapsed history section; no old financial data is silently merged.

An overview uses current-book monthly revenue/profit, exact customer/supplier balances, payment account balances, pending jobs and low-supply reminders. It uses the authoritative report and clearly labels provisional profit/partially loaded work lists. Failed reads show retry/error feedback, not zero totals. The sale form uses the same surfaces as the original app, with details beside the payment summary on wide screens and a single column on phones. Financial posting rules are unchanged.

Navigation tests now check original-shell integration, direct routing/selected state, history access, cashier restrictions, setup access and phone More-menu close-on-selection. The overview regression checks exact large amounts, API-shaped payment accounts without a nonexistent active flag, exclusion of provider liabilities from revenue and failed-report handling. Browser coverage exercises the actual shared sidebar/header/mobile shell. Record the final exact-source CI and verified published URL in PR 131 before presenting this revision as ready.
