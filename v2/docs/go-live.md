# Go-live checklist

Status: **Part A merged; revised Part B through Vercel configuration complete.
The release PR is next and requires Claude review.**
Production Supabase project: `iqbkrcgntlaphsjxwtnn` (eu-west-2). The old
project `xarbzazjzcaezcpstiga` is an archive and must never be changed.
The 20 Dec addendum in `v2/tasks/08-go-live.md` defines the revised Part B.
The release PR requires its own green CI and Claude approval. Never merge it early.

For **every STOP**, print the exact changes and wait for Jamal to type `yes`
in the current session. A yes applies to that step only. On any failure, stop
and report the result; do not improvise a production workaround. Never print or
commit passwords, keys, connection strings, dumps or customer rows. Commands
below run from the repository root unless a working directory is specified.

## 1. New-project preflight (complete)

- [x] Confirm the new project iqbkrcgntlaphsjxwtnn is healthy in eu-west-2.
- [x] Read-only catalog check: zero tables in public; the migration history
  table did not yet exist, so there were zero applied migrations.
- [x] No old-project backup or cleanup is needed for this empty project.
  The old project xarbzazjzcaezcpstiga remains an untouched archive.

## 2. STOP — apply v2 migrations (complete)

- [x] Link v2/supabase to iqbkrcgntlaphsjxwtnn.
- [x] From v2/, run the CLI 3.7.0 dry run against the explicit new-project ref.
  It listed exactly these ten files:

  ~~~text
  20261220000001_core.sql
  20261220000002_helpers.sql
  20261220000003_posting.sql
  20261220000004_master.sql
  20261220000005_reports_sync.sql
  20261220000006_review_fixes.sql
  20261220000007_exact_cost.sql
  20261220064236_profile_replay.sql
  20261220070000_edit_version.sql
  20261220120000_item_notes.sql
  ~~~

- [x] After Jamal's separate yes, run the push against only
  iqbkrcgntlaphsjxwtnn with --skip-vault. All ten migrations applied
  successfully. There was no schema cleanup or change to the old project.

## 3. Verify the new database

Run authorized read-only catalog checks and paste only aggregate results and
nonsecret object/version names. A discrepancy is a failed gate.

- [x] Every `public` table, including partitions if any, has RLS enabled:

  ```sql
  SELECT count(*) AS public_tables_without_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity;
  ```

- [x] Check **effective** execute privileges (including inherited `PUBLIC`
  grants), not just explicit ACL entries, on application functions in `public`
  and `private`:

  ```sql
  SELECT n.nspname, p.oid::regprocedure::text AS function,
    has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
    has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname IN ('public','private') ORDER BY 1,2;
  ```

  `anon` must execute no application function. The Supabase-managed
  `public.rls_auto_enable()` exception is approved: it is owned by `postgres`
  and used by the `ensure_rls` event trigger; do not revoke or change it.
  `authenticated` may execute intended public RPCs and exactly two private
  RLS predicates, `private.my_orgs()` and `private.mfa_ok()`. Any other
  executable private function or anon-executable application function fails.
  Inspect policies, RPC membership/MFA guards, search paths and direct table
  write grants as part of the same verification.
- [x] Compare `SELECT version FROM supabase_migrations.schema_migrations ORDER
  BY version` with the sorted filename prefixes in `v2/supabase/migrations/`.
  Record both sets and require equality (currently ten migrations, from
  `20261220000001` through `20261220120000`).
- [x] Run `v2/scripts/audit_v2_readonly.sql` as owner. Claude verified this
  independently through the Supabase connector. The file uses
  `BEGIN READ ONLY … ROLLBACK` and returns a single `audit_counts` row.
  Require zero `unbalanced_entries`, `unequal_total_debits_credits`,
  `orphan_lines`, `cross_org_entry_rows`, `public_tables_without_rls`.
  `row_counts` is informational and may be positive. Snapshot/restore reject
  nonzero failure counters; independently compare all table fingerprints.
- [x] Record that no `auth.*` trigger/function calls old application code.

## 4. Supabase Auth (Management API; initial settings complete)

First observe the existing production domain in Vercel. Record its exact HTTPS
origin as `PRODUCTION_ORIGIN` in the evidence ledger below; do not guess a URL.

| Dashboard setting | Required value |
| --- | --- |
| Authentication → URL Configuration → Site URL | `https://shop-pro-launch.vercel.app` |
| Redirect URLs | `https://shop-pro-launch.vercel.app/reset`, `https://shop-pro-launch.vercel.app/verify` |
| Email provider | ON; signups remain enabled until Jamal has created his own account |
| Confirm email | OFF (`mailer_autoconfirm = true`); signup proceeds directly to `/setup` |
| Email templates → Confirm signup | Unchanged; Free tier with the default email provider cannot edit it |
| Email OTP length | Unchanged at `8`; no signup confirmation code is used |
| Multi-factor authentication → TOTP | Enrollment and verification ON |
| Password security → Minimum length | `8` |
| Password security → Leaked password protection | OFF; unavailable on the Free plan |

The revised four-field Management API update was read back successfully. Never paste a
secret Management API token into documentation or logs.

## 5. STOP — Vercel configuration

Show the current and proposed settings and **names only** of v1-only variables
to remove, including any AI chat credentials. Wait for a separate `yes`.

| Setting | Required value |
| --- | --- |
| Git → Production Branch | `main` |
| Build → Root Directory | `v2` |
| Framework preset | Vite |
| Build command | `npm run build` |
| Output directory | `dist` |
| Install command | `npm ci` (committed `v2/package-lock.json`) |
| Node.js version | `22.x` |
| `VITE_SUPABASE_URL`, Production and Preview | `https://iqbkrcgntlaphsjxwtnn.supabase.co` |
| `VITE_SUPABASE_ANON_KEY`, Production and Preview | Approved project's public anon/publishable key; enter privately |

Claude approved deferring 22 non-secret variables scoped to old Preview
branches. They are later cleanup, not a go-live gate; do not retry them during
this release. The 20 unscoped v1-only variables and the first two branch-scoped
variables were removed individually. The shared `VITE_SUPABASE_*` values now
target `iqbkrcgntlaphsjxwtnn` for Production and Preview.

No service-role, database password, backup credential or AI server key belongs
in a `VITE_` variable. Preview points at the same production project: do not
perform preview test postings. Inspect deployment toolbar injection if it
conflicts with the strict CSP; do not weaken script policy to allow a toolbar.

The checked-in `v2/vercel.json` supplies security/CSP, SPA routing and cache
rules. Same-origin `theme.js` replaces the inline initializer. `/sw.js` retires
v1; production startup independently unregisters workers. The Vercel
[configuration reference](https://vercel.com/docs/project-configuration/vercel-json)
and [cache header reference](https://vercel.com/docs/caching/cache-control-headers)
describe these settings; hosted behavior still needs smoke verification.

## 6. STOP — release

Print that the next step opens `v2-foundation → main`. Wait for a separate
`yes`, then open one draft release PR and stop for Claude's review. Require
green CI and Claude's approval before any merge or production deployment.
Record the PR, merge SHA, deployment and production origin after each occurs.
Do not bypass protection or merge an unreviewed release.

## 6a. STOP — Standard Protection after the release deploy

Keep Vercel Authentication enabled through the release deploy. Immediately
after v2 is deployed, show the current protection scope and the proposed
Standard Protection scope, then wait for a new `yes`. Standard Protection must
leave the production domain public while previews and generated deployment
URLs remain protected. Read back the setting and verify both access paths.
Do not expose the current v1 production deployment by changing protection early.

## 7. Production smoke test (separate test email)

Record each result. Use a new test owner/business, never Jamal's account.
These are real production test postings authorized only during Part B.

| Check | Required observation | Result |
| --- | --- | --- |
| Sign up | Separate test email creates an account and proceeds directly to `/setup`, without email confirmation | Pending |
| Forgot password | Email arrives; link opens `/reset`; set a new password and confirm the user is signed in. This flow has not been tested on hosted Supabase. If the built-in email is rate limited, wait and retry without changing SMTP settings. | Pending |
| Business setup | Rs 100 cash = 10000 paisa opening | Pending |
| Sale | Rs 1 = 100 paisa; status becomes Synced | Pending |
| Undo | Sale is undone and synced; opening remains Rs 100 | Pending |
| Offline reload | Disable network and reload; books open | Pending |
| MFA | Enroll TOTP, sign out, sign in and verify second step | Pending |
| CSP | No violation events or CSP console errors | Pending |
| Headers | All task 08 headers on root, deep link, assets, HTML and SW | Pending |
| Returning v1 tab | Allow `/sw.js` update, then old tab shows v2 without cached v1 shell or reload loop | Pending |
| Test-user cleanup | After the smoke test, delete the separate test user and verify that it is gone | Pending |

**Known gate:** IndexedDB stores books, but v2 currently has no offline shell
worker. Retiring v1 does not guarantee an offline document reload. Verify this
explicitly; if it fails, stop and report for separately reviewed follow-up.
Do not add a PWA or mark this gate passed in Part A.

Header checks: hashed `/assets/*` has `public, max-age=31536000, immutable`;
HTML (including deep links) and `/sw.js` have `no-cache`. HSTS is
`max-age=63072000; includeSubDomains`; nosniff, strict-origin-when-cross-origin,
DENY, empty camera/microphone/geolocation permissions, and CSP must equal
`v2/vercel.json`. Scripts allow `'self'` only, never `'unsafe-inline'`.

## 8. First v2 encrypted backup and restore

- [ ] Confirm the released workflow sets
  `SHOP_PRO_AUDIT_SQL: v2/scripts/audit_v2_readonly.sql`. Keep the existing
  encryption, private repository and `production-backups` protections.
- [ ] With the existing backup enablement/configuration verified, manually run
  `daily-backup.yml` on `main` with `confirm_live_backup=true`.
- [ ] Download the published ciphertext and checksum, verify SHA-256, decrypt
  locally through the existing archive helper, and restore into a **new empty
  isolated local Docker database** using `scripts/recovery/verify-restore.mjs`. Set
  `$env:SHOP_PRO_AUDIT_SQL = 'v2/scripts/audit_v2_readonly.sql'` for this restore.
  Do not use v1 audit SQL on v2 or vice versa; a missing override file fails
  closed. Snapshot and restore use the same env selector; local default is v1.
- [ ] Record ciphertext filename, bytes, SHA-256 and verified restore result.
  Retain recovery material privately; no plaintext artifacts in GitHub.

`operations-health.yml` is manual-only because it checks v1. Do not dispatch
it against the replaced v2 schema. `ci.yml` and v1 app code remain until later
cleanup. A workflow upload or checksum alone is not restore proof.

## 9. STOP — disable public signups after Jamal creates his account

Keep `disable_signup = false` through the production smoke test and Jamal's own
account creation. After Jamal confirms his account is created, print the
current and proposed value of `disable_signup` and wait for a new `yes`.
Only then set `disable_signup = true` on `iqbkrcgntlaphsjxwtnn` through the
Management API, read it back, and record the result here. Do not change any
other Auth field or SMTP setting in that step.

## Execution evidence (append only when performed)

| Item | Evidence |
| --- | --- |
| Part A PR and Claude approval | PR #202 merged into `v2-foundation` at `53f9368` after Claude review. |
| Production origin | Vercel project `shop-pro-launch` lists `shop-pro-launch.vercel.app` as its verified production domain; planned Auth origin is `https://shop-pro-launch.vercel.app`. |
| Old-project backup and cleanup | Superseded by the 20 Dec new-project addendum; old project untouched. |
| Database STOP yes / exact reviewed plan / migration evidence | Jamal approved the new-project push in this session. The CLI dry run listed exactly the ten files `20261220000001` through `20261220120000`; `db push --remote=iqbkrcgntlaphsjxwtnn --skip-vault` applied all ten successfully. |
| RLS, privileges, auth hooks, history, v2 audit | Live read-only checks: 10 public tables, all with RLS; migration history exactly matches the ten v2 files; 0 Auth triggers/functions referencing application code. `authenticated` can execute exactly `private.my_orgs()` and `private.mfa_ok()` in `private`. Claude independently verified through the Supabase connector that the v2 audit has all violation counters 0 and all table row counts 0, and that the only anon-executable function is Supabase-managed `public.rls_auto_enable()` (owner `postgres`, used by `ensure_rls`). Jamal approved both exceptions; step 3 passes. |
| Auth settings | The first five-field PATCH was rejected with `entitlement_required` for `auth.email_templates`; immediate read-back confirmed no change. Jamal then approved a revised four-field PATCH to `iqbkrcgntlaphsjxwtnn`. Management API read-back: Site URL `https://shop-pro-launch.vercel.app`; redirect URLs `/reset` and `/verify` under that origin; minimum password length `8`; `mailer_autoconfirm = true`. `disable_signup = false`, email OTP length `8`, and confirmation template unchanged. SMTP settings untouched. |
| Vercel STOP yes / values and removed variable names | Jamal approved the listed Vercel changes. All 20 unscoped v1-only variables were removed individually, including 16 integration-managed variables; the integration was not disconnected. Two branch-scoped variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) were removed from `feat/aqvora-reference-finish-20261120`. A subsequent branch-scoped CLI removal stalled; Claude approved deferring the remaining 22 non-secret entries to later cleanup, without retrying them now. Project read-back: production branch `main`, root `v2`, framework Vite, build `npm run build`, output `dist`, install `npm ci`, Node `22.x`. The only two unscoped env names are `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, both scoped to Production and Preview and updated to the new project (Vercel masks values). Vercel Authentication remains enabled. |
| Release STOP yes / release PR approval / deployed SHA | Not run |
| Standard Protection STOP yes / production and preview access | Pending release deploy and a separate `yes`. |
| Each smoke result | Pending |
| First v2 encrypted backup / Docker restore | Not run |
| Signup-disable STOP yes / read-back | Pending Jamal's own account and a separate `yes`; `disable_signup` remains `false`. |
