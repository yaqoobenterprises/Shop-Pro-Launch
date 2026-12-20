# Task 08: go live (Vercel + the existing Supabase project)

Two parts.
- **Part A** is code: branch `v2/08-go-live`, one PR into `v2-foundation`.
- **Part B** is production operations on Jamal's machine, done after Claude approves Part A.

Write `tasks/08-design.md` first, covering both parts. Production project ref: `xarbzazjzcaezcpstiga` (from `scripts/recovery/snapshot.mjs`).

**Hard rules for Part B:**
- Before every step marked **STOP**, print exactly what will change and wait for Jamal to type `yes` in this session. A yes for one step never covers the next.
- Never print or commit secrets, passwords or keys.
- If anything fails, stop and report. Don't improvise a workaround on production.

## Part A: code (PR into `v2-foundation`)

1. **`v2/vercel.json`:**
   - **SPA rewrite:** everything except `/assets/*` and files with an extension goes to `/index.html`.
   - **Headers on all routes:**
     - `Strict-Transport-Security: max-age=63072000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
     - A CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://xarbzazjzcaezcpstiga.supabase.co wss://xarbzazjzcaezcpstiga.supabase.co; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`.
     - The `index.html` inline theme script needs a `sha256-…` hash in `script-src`. Compute it at build time or move the script to a file. Never use `'unsafe-inline'` for scripts.
   - **Cache:** `/assets/*` immutable for 1 year; `index.html` and `sw.js` `no-cache`.
   - Verify with a Playwright check against `vite preview` that serves `vercel.json`'s headers, or a unit test that parses `vercel.json`, and that the app has no CSP violations in the console.
2. **Retire the old service worker:**
   - v1 registered `/sw.js` and cached the old app, so returning browsers would keep showing v1. Add `v2/public/sw.js` as a kill switch: on `install` call `skipWaiting`; on `activate` delete all caches, `unregister()`, and reload open clients once.
   - In `main.tsx`, on startup, unregister any existing service worker registration (production only).
   - Test: a page with a registered fake SW ends with none and no caches.
3. **Daily backup for v2:**
   - Keep `.github/workflows/daily-backup.yml` and `scripts/recovery/*` (encrypted, already reviewed), and add `v2/scripts/audit_v2_readonly.sql`. This file is read-only, run in `BEGIN READ ONLY … ROLLBACK`, and returns one row with `audit_counts` jsonb:
     - every entry's lines balance (debits = credits);
     - total debits = total credits;
     - no line without an entry;
     - no row whose `org_id` differs from its entry's;
     - row counts per table.
   - Point `snapshot.mjs` at the v2 file through an env var `SHOP_PRO_AUDIT_SQL` (defaulting to the v1 file until the switch), and set it in the workflow.
   - Test the audit SQL with PGlite on a balanced and an unbalanced fixture. The unbalanced one must fail.
4. **Old workflows:** change `operations-health.yml` to `workflow_dispatch` only, with a comment that it checks v1. Leave `ci.yml` and the v1 code as they are; they're deleted in a later cleanup, not today.
5. **`v2/docs/go-live.md`:** the Part B checklist below, with the exact dashboard values, so it can be repeated.

Gates: all v2 gates, plus the new tests. Report as usual and stop. Claude reviews Part A before Part B starts.

## Part B: production (after Claude approves Part A)

1. **Pre-flight backup**
   - Confirm Jamal has exported his transactions from the old app.
   - Run the existing encrypted local backup (`scripts/recovery/run-local-backup.mjs`, with the v1 audit, before anything changes).
   - Then restore it into local Docker with `verify-restore.mjs`.
   - Report the backup file name, size, checksum and restore result. **No restore proof, no step 2.**
2. **STOP, then replace the database.**
   - Link `v2/supabase` to the project.
   - Show the plan: what is dropped (v1 `public`/`private` objects and the migration history) and what is kept. `auth.users` is kept, so Jamal's login and authenticator still work, and so is `storage`.
   - After `yes`: remove the v1 schema objects, then `supabase db push` the v2 migrations.
   - Check that no trigger or function on `auth.*` still points at dropped v1 code. A v1 `auth.users` trigger would break sign-up.
3. **Verify the database:**
   - Every `public` table has RLS on.
   - `anon` can execute nothing.
   - `authenticated` can execute only public RPCs.
   - Migration history equals `v2/supabase/migrations`.
   - The v2 audit SQL passes.
   - Paste the results.
4. **Auth settings** (dashboard; Jamal or Codex with the Management API):
   - Site URL = the production URL. Redirect URLs = production `/reset` and `/verify`.
   - Confirm email ON.
   - The "Confirm signup" template contains `{{ .Token }}` (6-digit code, matching `/verify`).
   - TOTP MFA enabled. Leaked password protection ON if the plan allows it. Minimum password length 8.
5. **STOP, then Vercel.**
   - Production branch `main`. Root Directory `v2`. Framework Vite, build `npm run build`, output `dist`, Node 22.
   - Env vars for Production and Preview: `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` (publishable key only).
   - Remove v1-only env vars, such as the AI chat keys, after listing them for Jamal.
6. **STOP, then release.**
   - Open a PR `v2-foundation → main`. CI must be green and Claude must approve it.
   - Merge after approval. Vercel deploys.
7. **Smoke test on production** with a separate test email, not Jamal's account:
   1. Sign up, and the email code works.
   2. Set up a business with Rs 100 cash.
   3. Post a Rs 1 sale; status shows Synced; Undo works.
   4. Reload offline, and the books open.
   5. Two-step enrol and sign-in works.
   6. No CSP errors in the console.
   7. Response headers are as in Part A.
   8. A browser that had v1 open now shows v2.

   Report each result.
8. **Backup:**
   - Set `SHOP_PRO_AUDIT_SQL` for the workflow.
   - Run `daily-backup.yml` once manually (`confirm_live_backup`), then do a local decrypt-and-restore check of that snapshot.
   - Report the result.

## Done when
Part A is merged. Production serves v2 with the checks in step 7 passing. The first v2 backup has been restored successfully. `v2/docs/go-live.md` records what was done.
