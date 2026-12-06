# Hosted configuration review — 5 December 2026

## 6 December pre-release follow-up

Current read-only Auth settings still report public signup enabled, email login enabled and confirmation required. Existing active owners have verified MFA factors. The owner requested completion of pre-release work before release; this does not make the older hosted observations current or prove recovery delivery.

The application now shares a 12-character minimum for new/reset passwords across Settings, recovery and provider calls, preserves the exact entered password including spaces, and delegates existing-password sign-in to Auth without applying the new-password length rule. A confirmed cloud password change is acknowledged even if clearing a stale local verifier fails. UI labels are aligned in English and Urdu. Stage the server minimum at 12 with this application release; do not reset existing passwords.

The concrete hosted review remains: disable global public signup while retaining email login/confirmation; set the canonical Site URL to `https://shop-pro-launch.vercel.app/`; permit that origin and the existing explicit production alias; verify owner sign-in/MFA and recovery delivery. Current default previews target production, so branch auto-deployment is disabled in the reviewed source. Recheck the unrelated project's saved automatic-production-deploy switch before merge. These hosted changes require recorded UI/provider verification and are not established by code tests.

Separate Chrome dashboard verification on 6 December reconfirmed a hosted minimum of 6, secure email change enabled, secure password change/current-password enforcement disabled, email confirmation enabled and public signup enabled. The Site URL still uses the explicit production alias; its four redirects include two preview hostname wildcards. No Auth setting was changed. The unrelated `ienwbrrzsutbispaiymi` project's **Deploy to production** switch was visibly OFF with no unsaved changes.

Validation of the application policy: 696 tests in 102 files, main/strict TypeScript, lint, design tokens, build and bundle budget passed on Node 24. The initial JavaScript is 312,128 gzip bytes against a 350,000-byte budget.

Evidence: read-only Supabase/Vercel connectors, public production JavaScript/Auth settings and the signed-in **separate Chrome** dashboard. The owner explicitly prefers Chrome outside ChatGPT. Do not open an in-app browser for subsequent work unless requested. No credentials are recorded here.

## Database and platform identity

- Intended Supabase project: **Shop-Pro-Launch**, `xarbzazjzcaezcpstiga`, org `hcbxgxlcumayayenokqk`, Tokyo, PostgreSQL 17.11, Free plan / Nano. Dashboard reports Healthy and no hosted backups. No paid upgrade/branch was created.
- Production application remains commit `411b89e88fcbb5234376319af81eac1ad907b641` in Vercel project `prj_fq84w97pNqaU0ErXTHmYnLcsAdoN`, team `team_4hXmcf8Pp025mdnXFoF1pwa9`, Node 24. Its public JavaScript and readable server URL variables point to the intended Supabase project. Secret-key correctness remains a release verification item.
- The intended Supabase project's Vercel integration connects **Shop-Pro-Launch → shop-pro-launch**. It has no direct GitHub repository association; do not connect it casually or enable automatic migration deployment/paid branching.

## Approved wrong-project safeguard

The skipped PR check was traced to the other project, **Yaqoob Enterprises Web**, `ienwbrrzsutbispaiymi`. Its integration connected `yaqoobenterprises/Shop-Pro-Launch`, working directory `.`, production branch `main`, with **Deploy to production ON**. Automatic branching was disabled on the Free plan. This was a confirmed configuration issue, beyond the earlier inference from a skipped check.

The owner selected **“Turn off automatic production deploys (Recommended)”** in this chat. At approximately **22:18 Asia/Karachi**, only **Deploy to production** was switched OFF and saved. A reload confirmed `aria-checked=false` with the same repository selected. The integration was not disconnected, no branch/resource was created, and no schema/data migration was run against either project. Recheck the OFF state immediately before any release. The other project's business data remains outside this task.

## Current hosted Auth settings

| Control | Observed state | Release treatment |
| --- | --- | --- |
| Public signup | Enabled (`disable_signup=false`) | Disable global new-user signup; retain email sign-in. |
| Email provider / confirmation | Enabled / confirmation required | Retain both. Anonymous, phone and external OAuth providers are disabled. |
| Minimum password length | **6**, read from the visible provider dialog | Strengthen the server policy and align app guidance before release; recommend a 12-character minimum with password-manager/passphrase support. Existing passwords must not be reset by the agent. |
| Password character requirements | No selected requirement displayed | Prefer length and MFA; decide the final policy during the reviewed Auth change. |
| Secure email change | Enabled | Retain. |
| Secure password change / require current password | Both disabled | Review enabling reauthentication/current-password protection against the actual invitation and recovery flow first. Do not change blindly and break first-password setup. |
| Leaked-password protection | Disabled, dashboard indicates Pro-only | No paid upgrade authorized. Do not claim this protection exists. |
| Magic links / email OTP | Enabled; 3,600-second expiry; 8 digits | Review delivery and recovery behavior; do not disable an active recovery path without a tested replacement. |
| TOTP / factor limit | Enabled / 10 per user | New app/database enforce owner MFA and enrolled staff MFA. Provider enablement alone does not prove every user is enrolled. |
| AAL1 duration limit | Enabled; terminate unenforced-factor sessions after 15 minutes | Retain and verify enrollment/recovery/session behavior in the hosted acceptance run. |
| Custom SMTP | Disabled | Default Supabase delivery is in use; establish and test reliable staff password/recovery delivery before release. Do not claim SMTP credential custody is complete. |

See [Supabase general Auth configuration](https://supabase.com/docs/guides/auth/general-configuration) and [password security](https://supabase.com/docs/guides/auth/password-security). These settings were inspected, not changed.

## Current URL configuration

Site URL: `https://shop-pro-launch-only-me-5f44.vercel.app/`.

Four redirect entries are configured:

1. `https://shop-pro-launch-only-me-5f44.vercel.app/`
2. `https://shop-pro-launch-only-me-5f44.vercel.app/**`
3. `https://shop-*-pro-launch-only-me-5f44.vercel.app`
4. `https://shop-*-pro-launch-only-me-5f44.vercel.app/**`

The public production hostname `shop-pro-launch.vercel.app` is absent. The new staff API constructs `/signin` from the trusted configured site URL and verifies the returned invitation redirect; a mismatched allowlist will fail closed rather than return an unverified link. Password reset uses the current app origin/path. Review one canonical owned production hostname, explicit trusted redirect origins/routes and any necessary legacy alias; remove broad preview patterns from production once their use is resolved. Preview Auth must use the isolated project. Test invitation, first password, password recovery and existing-owner MFA sign-in on the actual approved hostname before changing production settings. See [redirect URL behavior](https://supabase.com/docs/guides/auth/redirect-urls).

## Backup readiness

The user-owned GitHub application repository currently has **no repository secrets, variables or environments**. `production-backups` is not yet configured. The encrypted snapshot and age-monitor workflows therefore remain unactivated; a synthetic successful recovery is not a production backup. Complete the [recovery runbook](SHOP_PRO_RECOVERY.md) prerequisites and independent key-copy test before enabling them. The owner clarified that D: is an internal drive synced to Google Drive and explicitly chose that destination. The initial D: key copy passed decryption, but must be retired because it may have synced unencrypted before that detail was known; it has never encrypted live backups. A fresh version-2 working identity stays in local AppData, with a passphrase-encrypted D:/Google Drive recovery file and a separately held phrase. On 6 December the owner deferred the manual setup as too complicated and asked to finish all other work. The encrypted copy remains unverified; Drive metadata searches did not locate its folder/file in the connected account, so offsite sync/private access are also unverified. No further custody prompts should be started unless the owner resumes that task. This supersedes the earlier “both copies saved” / offline-drive assumption. Do not activate backups on that earlier answer.

This review is evidence for the concrete release proposal. It does not authorize further hosted Auth/environment changes, migration execution, application deployment or live-book activation. See [release gates](SHOP_PRO_RELEASE.md) and [owner acceptance](SHOP_PRO_ACCEPTANCE.md).
