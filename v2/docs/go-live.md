# Go-live checklist

Status: **Part A only; Part B not started.** Project: `xarbzazjzcaezcpstiga`.
Part A's PR must have Claude's approval before any Part B action. The release
PR requires its own green CI and Claude approval. Never merge either early.

For **every STOP**, print the exact changes and wait for Jamal to type `yes`
in the current session. A yes applies to that step only. On any failure, stop
and report the result; do not improvise a production workaround. Never print or
commit passwords, keys, connection strings, dumps or customer rows. Commands
below run from the repository root unless a working directory is specified.

## 1. Export and proven pre-flight recovery

- [ ] Confirm Jamal exported transactions from v1 and retained device-only
  pending work. The database archive does not cover unsynced browser work.
- [ ] Inspect `docs/recovery.md` and `scripts/recovery/run-local-backup.mjs`.
  Confirm the approved private backup repository and separately stored age
  identity are available. Use existing secret inputs; do not echo environment.
- [ ] Select the **v1** audit explicitly in PowerShell:
  `$env:SHOP_PRO_AUDIT_SQL = 'scripts/audit_cashbook_readonly.sql'`.
  Run `node scripts/recovery/run-local-backup.mjs`. It reads one consistent
  source snapshot, encrypts and uploads to the configured private repository,
  downloads/decrypts it, performs a native isolated restore, and updates the
  verified-backup freshness variable only after success. It never restores
  over production. This helper's built-in restore uses native PostgreSQL,
  **not Docker**; the following independent Docker proof is also required.
- [ ] Use the existing `decryptSnapshot` export from
  `scripts/recovery/archive.mjs` to decrypt the downloaded ciphertext into a
  **new ignored** `backups/decrypt-<nonce>` directory, checking its recorded
  SHA-256. Supply identity/path through private environment inputs. Never print
  the manifest or attach plaintext. Successful helper runs clean up plaintext,
  so use the verified downloaded ciphertext for this second restore.
- [ ] Create a new disposable Docker PostgreSQL instance, loopback-only, with
  the checksum-pinned image already used by `daily-backup.yml`. Use a new
  container and an empty database named `shop_pro_restore_<8–32 hex digits>`.
  Check that the selected name/port are unused; do not reuse an existing DB.
  Install compatible native `pg_restore` for the verifier. Set private
  `LOCAL_RESTORE_DATABASE_URL` to this loopback database and
  `SHOP_PRO_RESTORE_DIRECTORY` to the decrypted directory. Keep the v1 audit.
  Invoke the existing verifier (it is an exported API, not a CLI):

  ```powershell
  node --input-type=module -e "import {verifyRestore} from './scripts/recovery/verify-restore.mjs'; const r = await verifyRestore({connection:process.env.LOCAL_RESTORE_DATABASE_URL,directory:process.env.SHOP_PRO_RESTORE_DIRECTORY}); console.log(r.result);"
  ```

- [ ] Record ciphertext filename, size in bytes, SHA-256, verified timestamp,
  and `VERIFIED_ISOLATED_DATABASE_RESTORE` from Docker. Fingerprints, sequence
  positions, financial invariants and authorization catalogs must match.
  Logical restore does not certify managed Auth/MFA roots or external SMTP.

**No successful Docker restore proof, no step 2.** Preserve ciphertext and the
separate identity; retain any failed-drill private diagnostics locally.

## 2. STOP — replace v1 application schemas

Before asking for `yes`, prepare and display the exact reviewed SQL and commands
using current catalog/history evidence. State that **all v1 application books
will be removed and v2 starts empty**. List objects by name, never row contents.

Plan boundaries:

- Remove v1 application tables, views, sequences, policies, functions, types,
  triggers and dependencies in `public` / `private`, and the old
  `supabase_migrations.schema_migrations` history. Inventory other migration
  metadata before deciding what to reset; do not assume schema-wide drops are
  safe. Account for extensions installed in `public` and managed dependencies.
- Preserve `auth` (especially `auth.users`, sessions and MFA factors), `storage`
  and all Storage bytes, managed schemas/extensions/roles and platform secrets.
  Inspect dependencies **before** any cascading drop. List v1 triggers on
  `auth.users` and functions on `auth.*` that call application code; the exact
  removal plan must address those hooks so preserved Auth still signs up.
- Link using the installed CLI from `v2/`:
  `npx supabase link --project-ref xarbzazjzcaezcpstiga`.
  Do not print the password or use it in shell arguments. Linking changes local
  project metadata; include it in the step plan.
- After a new `yes`, execute only the reviewed replacement SQL, inspect
  `npx supabase db push --linked --dry-run`, then
  `npx supabase db push --linked` from `v2/`. The dry-run must list exactly
  the reviewed files in `v2/supabase/migrations/`. Stop on any mismatch/failure.
- Reinspect all triggers and functions on `auth.*` for references to removed
  v1 code. Do not assume `CASCADE` cleaned up dynamic function references.

Do not write speculative drop SQL in Part A: the exact production catalog and
fresh recovery proof are prerequisites for that plan.

## 3. Verify the replaced database

Run authorized read-only catalog checks and paste only aggregate results and
nonsecret object/version names. A discrepancy is a failed gate.

- [ ] Every `public` table, including partitions if any, has RLS enabled:

  ```sql
  SELECT count(*) AS public_tables_without_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity;
  ```

- [ ] Check **effective** execute privileges (including inherited `PUBLIC`
  grants), not just explicit ACL entries, on application functions in `public`
  and `private`:

  ```sql
  SELECT n.nspname, p.oid::regprocedure::text AS function,
    has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
    has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname IN ('public','private') ORDER BY 1,2;
  ```

  `anon` must execute no application function; `authenticated` must execute
  only intended public RPCs per task 08. **Known review gate:** current v2
  migrations grant authenticated execute on private RLS predicates
  `private.my_orgs()` / `private.mfa_ok()`. This does not satisfy the literal
  only-public-RPC condition. Have Claude resolve the requirement before Part B;
  blindly revoking them breaks RLS reads. Do not report this mismatch as passed.
  Inspect policies, RPC membership/MFA guards, search paths and direct table
  write grants as part of the same verification.
- [ ] Compare `SELECT version FROM supabase_migrations.schema_migrations ORDER
  BY version` with the sorted filename prefixes in `v2/supabase/migrations/`.
  Record both sets and require equality (currently ten migrations, from
  `20261220000001` through `20261220120000`).
- [ ] Run `v2/scripts/audit_v2_readonly.sql` as owner. It uses
  `BEGIN READ ONLY … ROLLBACK` and returns a single `audit_counts` row.
  Require zero `unbalanced_entries`, `unequal_total_debits_credits`,
  `orphan_lines`, `cross_org_entry_rows`, `public_tables_without_rls`.
  `row_counts` is informational and may be positive. Snapshot/restore reject
  nonzero failure counters; independently compare all table fingerprints.
- [ ] Record that no `auth.*` trigger/function still calls dropped v1 code.

## 4. Supabase Auth dashboard

First observe the existing production domain in Vercel. Record its exact HTTPS
origin as `PRODUCTION_ORIGIN` in the evidence ledger below; do not guess a URL.

| Dashboard setting | Required value |
| --- | --- |
| Authentication → URL Configuration → Site URL | `PRODUCTION_ORIGIN` (no path) |
| Redirect URLs | `PRODUCTION_ORIGIN/reset`, `PRODUCTION_ORIGIN/verify` |
| Email provider → Confirm email | ON |
| Email templates → Confirm signup | Contains `{{ .Token }}` as the six-digit code used by `/verify` |
| Multi-factor authentication → TOTP | Enrollment and verification ON |
| Password security → Minimum length | `8` |
| Password security → Leaked password protection | ON if available on the plan; record plan limitation if unavailable |

Replace `PRODUCTION_ORIGIN` with the recorded origin when entering dashboard
values. Check existing redirects before removing any; never paste a secret
Management API token into documentation or logs.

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
| `VITE_SUPABASE_URL`, Production and Preview | `https://xarbzazjzcaezcpstiga.supabase.co` |
| `VITE_SUPABASE_ANON_KEY`, Production and Preview | Approved project's public anon/publishable key; enter privately |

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

Print that the next step opens `v2-foundation → main` and, only after green CI
and Claude's approval of that release PR, merges to trigger production Vercel
deployment. Wait for a separate `yes`. Open one draft release PR, monitor CI,
obtain Claude review, then merge within the authorized release step. Record
the PR, merge SHA, deployment and production origin. Do not bypass protection
or merge an unreviewed release.

## 7. Production smoke test (separate test email)

Record each result. Use a new test owner/business, never Jamal's account.
These are real production test postings authorized only during Part B.

| Check | Required observation | Result |
| --- | --- | --- |
| Sign up and confirm | Delivered six-digit email code accepted at `/verify` | Pending |
| Business setup | Rs 100 cash = 10000 paisa opening | Pending |
| Sale | Rs 1 = 100 paisa; status becomes Synced | Pending |
| Undo | Sale is undone and synced; opening remains Rs 100 | Pending |
| Offline reload | Disable network and reload; books open | Pending |
| MFA | Enroll TOTP, sign out, sign in and verify second step | Pending |
| CSP | No violation events or CSP console errors | Pending |
| Headers | All task 08 headers on root, deep link, assets, HTML and SW | Pending |
| Returning v1 tab | Allow `/sw.js` update, then old tab shows v2 without cached v1 shell or reload loop | Pending |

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
  isolated local Docker database** using the step 1 verifier. Set
  `$env:SHOP_PRO_AUDIT_SQL = 'v2/scripts/audit_v2_readonly.sql'` for this restore.
  Do not use v1 audit SQL on v2 or vice versa; a missing override file fails
  closed. Snapshot and restore use the same env selector; local default is v1.
- [ ] Record ciphertext filename, bytes, SHA-256 and verified restore result.
  Retain recovery material privately; no plaintext artifacts in GitHub.

`operations-health.yml` is manual-only because it checks v1. Do not dispatch
it against the replaced v2 schema. `ci.yml` and v1 app code remain until later
cleanup. A workflow upload or checksum alone is not restore proof.

## Execution evidence (append only when performed)

| Item | Evidence |
| --- | --- |
| Part A PR and Claude approval | Pending |
| Production origin | Pending observation in Part B |
| v1 export / backup file, bytes, SHA-256 / Docker restore | Not run |
| Database STOP yes / exact reviewed plan / migration evidence | Not run |
| RLS, privileges, auth hooks, history, v2 audit | Not run |
| Auth settings | Not changed |
| Vercel STOP yes / values and removed variable names | Not changed |
| Release STOP yes / release PR approval / deployed SHA | Not run |
| Each smoke result | Pending |
| First v2 encrypted backup / Docker restore | Not run |
