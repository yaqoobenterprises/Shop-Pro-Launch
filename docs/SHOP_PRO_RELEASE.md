> Superseded scope: the owner requested original Shop Pro plus Inventory only, including the original colours, animations and theme. See [current specification](SHOP_PRO_INVENTORY.md). Earlier full-accounting decisions below are historical.

# Yaqoob Enterprises release gates

## Current pre-release security work — 6 December 2026

The owner requested completion of pre-release verification before going live. Current scope remains the original cashbook plus manual Inventory. Historical new-books, opening/cutover and customer/supplier release steps below are superseded by that reduced scope.

Read-only verification of `xarbzazjzcaezcpstiga` on 6 December found zero account/movement, transaction/movement, transfer-net, cross-shop-account and role-mirror mismatches; zero unsafe stored amounts or daily totals; and RLS on every public table. Inventory is absent live, and the legacy one-conversation constraint is still present. The live migration ledger remains the 11 versions recorded below. No production rows or settings were changed by these checks.

The pending package now contains these four exact migrations, following those 11 applied versions:

1. `20261205073523_secure_internal_workspace.sql`
2. `20261206092159_standard_inventory.sql`
3. `20261206155015_ledger_mate_server_access.sql`
4. `20261206155111_ledger_mate_server_snapshot.sql`

The last two add caller-scoped AI requests and read-only cashbook snapshots, and preserve chat history while removing the obsolete one-chat limit. Chat limits are 8 requests/minute, 120 over a rolling 24 hours and two active requests per user; health checks have separate 20/minute and 1,000/24-hour limits. Leases expire after 90 seconds. Counts survive function restarts and are not refunded when inference fails. Owner access requires AAL2; canonical membership, current Auth session and enrolled-user MFA are checked again before reading data. Money is returned as exact minor-unit strings, with complete totals and explicit detail/category caps.

The inference endpoint resolves dates on the server and ignores legacy browser financial context. The client uploads conversation messages only. The same date resolver is shared between browser and server. Isolated verification exercises the actual Auth/RPC/HTTP-handler flow with a stubbed inference provider, including quota concurrency, redaction, session revocation and multiple conversations; it makes no external inference call.

Automatic Git deployments are limited to `main` using the documented [branch glob configuration](https://vercel.com/docs/project-configuration/git-configuration). Other branches need an explicitly isolated deployment environment; existing default Preview Supabase settings point at production. Synthetic CI previews remain isolated.

Production-derived encrypted backup/recovery, independent custody, hosted Auth/email/redirect review, the wrong-project integration safeguard recheck and final owner release acceptance remain open. Leaked-password protection is a Pro-plan feature; no paid upgrade is authorized. These items cannot be replaced with synthetic test results. Generate the exact-commit package only after both required GitHub checks pass, then review its hashes and the current live history before any production migration.

The implementation remains a draft in [PR 131](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/131). No production SQL, opening activation, merge or deployment is authorized by this document. Read the [plan](SHOP_PRO_PLAN.md), [decisions](SHOP_PRO_DECISIONS.md), [progress](SHOP_PRO_PROGRESS.md) and [recovery procedure](SHOP_PRO_RECOVERY.md).

The [final implementation review](SHOP_PRO_FINAL_REVIEW.md) records the 6 December scope and the owner's instruction to defer the complicated manual recovery-key setup while completing independent work. That instruction does not establish a verified live backup or actual opening balances. The release gates below remain explicit.

## Current deployment boundary

- Production application head remains `411b89e88fcbb5234376319af81eac1ad907b641` at the last verified read. The intended Supabase project is **Shop-Pro-Launch**, `xarbzazjzcaezcpstiga`.
- The public production JavaScript and readable server URL variables identify the intended project. Service-key correctness and actual hosted Auth/environment settings still require verification; URL consistency alone does not establish that gate.
- Implementation-branch Vercel automatic deployment is explicitly disabled. Default preview settings still point at production; do not enable them without an isolated database and environment.
- GitHub's **Supabase Preview** check links to `ienwbrrzsutbispaiymi`, **Yaqoob Enterprises Web**. Read-only dashboard inspection confirmed this repository was linked there with **Deploy to production ON** for `main`. The owner explicitly approved turning only that production-deployment switch OFF. It was saved and verified OFF after reload at 22:18 Asia/Karachi on 5 December 2026. The repository association is intentionally retained; automatic branching is disabled. Recheck the saved OFF state before merge. Do not run migrations against this other project. The intended project has no direct GitHub repository association and has the correct Vercel app connection.
- Main now requires up-to-date `Verify application` and `Verify isolated Auth and accounting` checks from the GitHub Actions app. Administrators are included. PRs are required, force pushes/deletion are disabled, and history must remain linear. No second-person approval is required because the owner is a sole maintainer; owner business acceptance and concrete release approval are still separate gates.

## Hosted Auth change to review

A read-only request to the intended project's public Auth settings on 5 December 2026 reports `disable_signup: false`, email enabled, email auto-confirm disabled, and anonymous/phone/OAuth providers disabled. Public registration therefore remains enabled in the hosted configuration; removing the app's signup screen alone does not establish invite-only Auth.

For release, disable **Allow new users to sign up** (`disable_signup: true`) while retaining the email sign-in provider and email confirmation. Supabase distinguishes the global signup control from provider settings; see [general configuration](https://supabase.com/docs/guides/auth/general-configuration). Do not disable email login. This proposed configuration change has not been applied. Verify existing-owner password/MFA sign-in and the private invitation/password setup flow in isolation before applying it to the intended hosted project. The public settings endpoint alone does not expose password/MFA/SMTP/redirect configuration. Subsequent signed-in Chrome inspection verified the settings in [the hosted configuration review](SHOP_PRO_HOSTED_CONFIGURATION.md): server password minimum 6, TOTP enabled, default email delivery and a redirect allowlist missing the public canonical hostname. These proposed Auth/email/URL corrections remain unapplied; only the separately approved wrong-project deployment switch was changed.

## Migration drift

Read-only live migration history contains 11 versions: `20261016094952`, `20261016122204`, `20261020055612`, `20261020060229`, `20261116195744`, `20261116195839`, `20261128073445`, `20261128073506`, `20261128073648`, `20261128073704`, `20261128074259`.

Two older local proposals are absent live:

- `20261017062800_launch_authorization_hardening.sql`: do not replay this historical authorization proposal blindly. The reviewed new security/accounting migrations establish the intended current boundary.
- `20261117054753_ledgermate_multi_conversation_history.sql`: its intended chat uniqueness change is covered by the new `finance_chat_compatibility` migration, which checks the actual constraint definition and preserves existing chats.

Do not use an unfiltered `supabase db push` from this checkout. Prepare a staging migration directory containing the 11 verified applied versions and the exact approved new `20261205…` files, excluding those two older proposals. Verify it against fresh live history, review the dry run, and record every approved filename, SHA-256 and the exact source commit before applying anything. Do not repair migration history by pretending unapplied SQL ran.

Fresh-stack CI intentionally tests the entire local history. The release rehearsal must also test the actual live-shaped history without the two unapplied proposals, followed by the new migrations. A green fresh-stack job alone does not prove live migration compatibility.

Both histories passed in the isolated job on `de5f60f`: [evidence](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47528620471). Check the final exact-commit manifest for subsequent verification. Run `node scripts/prepare_release_package.mjs` only from a clean, committed tree after both required exact-head checks pass. It creates a new ignored `backups/release-<commit>/` directory with the 11 recorded applied migrations, 24 new files and byte-exact SHA-256 hashes; it never links or applies a database migration. Re-read live history before approval because the recorded baseline can become stale.

## Required sequence

1. Finish exact-head application, live-shaped migration, Auth/accounting/recovery and browser checks. Review synthetic desktop/phone/print evidence and representative role workflows.
2. Recheck the approved wrong-project automatic production-deployment disablement and establish isolated preview configuration. Review the concrete hosted Auth/email/URL changes. Any paid resource requires the owner's approval of actual cost.
3. Establish the selected password-manager and offline recovery-key copies. Verify decryption with the retained copy. Configure the reviewed private backup destination, credentials and recovery manifest without placing secrets in chat/Git.
4. Take an approved, signed encrypted production snapshot and rehearse restoration in an isolated target. Record actual snapshot time, table/file checks, reconciliation, Auth/MFA/API checks and elapsed recovery time. Synthetic timing does not establish production RPO/RTO.
5. Obtain owner acceptance of the [representative trading day](SHOP_PRO_ACCEPTANCE.md) and the actual release package: exact commit, migration hashes/order, Auth/environment changes, deployment target and rollback procedure. Keep the PR in draft until these are reviewable and accepted.
6. Apply only that approved migration package, verify security/catalog invariants and deploy the approved application. Keep new books in SETUP until opening balances are verified. Preserve the historical cashbook and pending device work.
7. Review cash, bank/wallet, stock at cost, equipment/loans and customer/supplier balances. Resolve each device's old pending work. The owner chooses cutover and posts the verified opening entry once.
8. Reconcile the first trading day and monitor auth/API failures, stock/AR/AP/control differences, unresolved drafts, backup age and daily checks. A rollback must preserve posted documents; do not redeploy an old financial writer or drop new tables after activation.

The 1,001 unrelated historical rows with missing Auth creators/active membership remain untouched and must not be assigned to this business automatically.
