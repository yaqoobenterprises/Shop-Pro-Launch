# Yaqoob Enterprises release gates

The implementation remains a draft in [PR 131](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/131). No production SQL, opening activation, merge or deployment is authorized by this document. Read the [plan](SHOP_PRO_PLAN.md), [decisions](SHOP_PRO_DECISIONS.md), [progress](SHOP_PRO_PROGRESS.md) and [recovery procedure](SHOP_PRO_RECOVERY.md).

## Current deployment boundary

- Production application head remains `411b89e88fcbb5234376319af81eac1ad907b641` at the last verified read. The intended Supabase project is **Shop-Pro-Launch**, `xarbzazjzcaezcpstiga`.
- The public production JavaScript and readable server URL variables identify the intended project. Service-key correctness and actual hosted Auth/environment settings still require verification; URL consistency alone does not establish that gate.
- Implementation-branch Vercel automatic deployment is explicitly disabled. Default preview settings still point at production; do not enable them without an isolated database and environment.
- GitHub's **Supabase Preview** check links to `ienwbrrzsutbispaiymi`, **Yaqoob Enterprises Web**. This is the other project and is outside this change's data scope. The check is skipped for this branch. Its presence does not establish which database a merge would migrate. Inspect and correct/disconnect that repository association before any merge; do not run migrations against it.
- Main now requires up-to-date `Verify application` and `Verify isolated Auth and accounting` checks from the GitHub Actions app. Administrators are included. PRs are required, force pushes/deletion are disabled, and history must remain linear. No second-person approval is required because the owner is a sole maintainer; owner business acceptance and concrete release approval are still separate gates.

## Hosted Auth change to review

A read-only request to the intended project's public Auth settings on 5 December 2026 reports `disable_signup: false`, email enabled, email auto-confirm disabled, and anonymous/phone/OAuth providers disabled. Public registration therefore remains enabled in the hosted configuration; removing the app's signup screen alone does not establish invite-only Auth.

For release, disable **Allow new users to sign up** (`disable_signup: true`) while retaining the email sign-in provider and email confirmation. Supabase distinguishes the global signup control from provider settings; see [general configuration](https://supabase.com/docs/guides/auth/general-configuration). Do not disable email login. This proposed configuration change has not been applied. Verify existing-owner password/MFA sign-in and the private invitation/password setup flow in isolation before applying it to the intended hosted project. The public settings endpoint does not expose enough information to verify password policy, MFA enforcement, SMTP credentials or the redirect allowlist; those require separate review.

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
2. Resolve the wrong-project GitHub association and establish isolated preview configuration. Any paid resource requires the owner's approval of actual cost.
3. Establish the selected password-manager and offline recovery-key copies. Verify decryption with the retained copy. Configure the reviewed private backup destination, credentials and recovery manifest without placing secrets in chat/Git.
4. Take an approved, signed encrypted production snapshot and rehearse restoration in an isolated target. Record actual snapshot time, table/file checks, reconciliation, Auth/MFA/API checks and elapsed recovery time. Synthetic timing does not establish production RPO/RTO.
5. Obtain owner acceptance of the [representative trading day](SHOP_PRO_ACCEPTANCE.md) and the actual release package: exact commit, migration hashes/order, Auth/environment changes, deployment target and rollback procedure. Keep the PR in draft until these are reviewable and accepted.
6. Apply only that approved migration package, verify security/catalog invariants and deploy the approved application. Keep new books in SETUP until opening balances are verified. Preserve the historical cashbook and pending device work.
7. Review cash, bank/wallet, stock at cost, equipment/loans and customer/supplier balances. Resolve each device's old pending work. The owner chooses cutover and posts the verified opening entry once.
8. Reconcile the first trading day and monitor auth/API failures, stock/AR/AP/control differences, unresolved drafts, backup age and daily checks. A rollback must preserve posted documents; do not redeploy an old financial writer or drop new tables after activation.

The 1,001 unrelated historical rows with missing Auth creators/active membership remain untouched and must not be assigned to this business automatically.
