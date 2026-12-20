# Task 08 design

Base: `f79a83e` on `v2-foundation` (PR #201 merged). Branch: `v2/08-go-live`.
This change implements Part A only. Part B remains blocked on Claude's approval
of Part A; each production STOP also requires a separate literal `yes` from
Jamal in that session. No production reads, writes, deployment, or backup runs
are part of this PR.

## Audit and scope

- `index.html` has a blocking inline theme script; production currently has no
  v2 Vercel headers, rewrites, or worker retirement. Move the theme initializer
  to a same-origin public file, preserving its pre-paint position.
- v1 may still control returning tabs through `/sw.js`. Publish a worker that
  skips waiting, clears Cache Storage, unregisters itself, and navigates each
  window once. Independently unregister existing workers at production startup.
  Do not touch IndexedDB, local storage, pending work, or add a replacement PWA.
- Snapshot and restore both hard-code the v1 audit. The shared invariant runner
  expects zero-valued numeric counters. Add a shared audit-file loader honoring
  `SHOP_PRO_AUDIT_SQL`, with the existing v1 file as default. Use it in both
  paths. v2 `audit_counts` includes nested `row_counts`; validate these as
  nonnegative safe counts separately from zero-required failure counters.
  Existing table fingerprints remain the authority for restore row comparison.
- Effective v2 migrations contain `entries`, `entry_lines`, and `closings` as
  entry-linked tables; there is no `entry_items` table from the old database
  plan. Check line/closing tenant references and all public/private table counts.
  Use numeric SQL sums; no financial values or identities in audit output.
- Task 08 overrides the older database plan's new-project assumption: Part B
  targets existing project `xarbzazjzcaezcpstiga` with empty v2 books. This PR
  changes no migrations and does not inspect or change the live schema.

## Planned files and behavior (Part A)

1. `v2/vercel.json`, `v2/index.html`, `v2/public/theme.js`: exact task security
   headers/CSP, extensionless SPA rewrite excluding `/assets/*`, immutable
   assets, revalidated HTML (including rewritten routes) and worker. No inline
   script allowance. `v2/src/main.tsx` and a small startup helper retire workers.
2. `v2/public/sw.js`: install/activate kill switch with no fetch handler.
3. `v2/scripts/audit_v2_readonly.sql`: `BEGIN READ ONLY` / `ROLLBACK`, one
   `audit_counts` row for per-entry/global balance, orphan lines, tenant
   mismatches, public-table RLS and nested per-table row counts. Snapshot
   validation rejects nonzero violation counters before publishing.
4. `scripts/recovery/{audit,snapshot,verify-restore,database}.mjs`: shared file
   selection and compatible count validation. These root files, plus
   `.github/workflows/{daily-backup,operations-health}.yml`, are explicitly in
   task scope. Configure daily backup's v2 audit; health becomes manual-only
   with a v1 comment. Encryption/upload/recovery restrictions remain intact.
5. `v2/docs/go-live.md`: repeatable Part B checklist and evidence ledger. Exact
   dashboard values; production origin must be observed rather than invented.
6. Focused tests: parse headers/rewrite/cache/CSP; build and serve via Vite
   preview under those headers; real Chromium CSP/startup/theme and worker
   retirement; PGlite audit success/corruption and read-only boundaries; audit
   selection/default and failure validation; workflow regression assertions.

## Acceptance and checks

- Extensionless deep links render the app; files/assets do not rewrite. Every
  response has the required security headers. Only built assets cache for a
  year; HTML and the worker revalidate. Production startup/theme works with
  the exact CSP and no console CSP errors or violation events.
- A controlled page with a fake v1 worker/cache ends without registrations or
  caches. The kill worker reloads existing clients once, with no loop. Cover
  unsupported worker APIs and unregistration failure without blocking app open.
- Balanced/nonempty and empty audit fixtures pass with exact counts; unbalanced
  entries fail even if their global imbalance cancels. Orphans and cross-org
  lines/closings fail in deliberately corrupt isolated fixtures. Never disable
  the real `entry_lines_balanced` trigger: corruption fixtures use separate,
  minimal tables; the full migration fixture uses ordinary posting RPCs.
- Run all v2 gates: typecheck, tests, token check, build/size, Playwright shots,
  and isolated local Supabase live suite when Docker is available. Run focused
  root recovery tests because shared recovery code changes. No root lint/strict
  script is added to v2. Inspect the diff and final PR CI; report exact results.

## Part B plan (documentation only)

1. Verify old-app transaction export, then run the existing encrypted local v1
   backup and restore through `verify-restore.mjs` into isolated local Docker.
   Record ciphertext name, bytes, SHA-256 and successful restore. No proof means
   no database replacement. The local backup helper also publishes encrypted
   recovery and updates verified-backup freshness; document this before use.
2. **STOP: database replacement.** Inventory live public/private objects,
   external dependencies, auth triggers and migration history; show exact
   reviewed drop plan and preservation of `auth.users`, MFA, storage and managed
   objects. After a new `yes`, link the v2 project, replace only approved v1
   objects/history and push v2 migrations. Any failure stops the procedure.
3. Verify RLS, effective anon/authenticated grants, exact migration versions,
   auth trigger/function dependencies and v2 audit. Existing private RLS helper
   grants need explicit review against task 08's only-public-RPC requirement;
   do not revoke policy dependencies blindly or call a mismatch a pass.
4. Auth dashboard: observed production origin and `/reset`, `/verify`
   redirects, confirmation ON, six-digit `{{ .Token }}` template, TOTP ON,
   minimum password 8, leaked-password protection ON if supported.
5. **STOP: Vercel settings.** Show old/new values and names of removed v1-only
   variables (never values). After a separate `yes`: branch `main`, root `v2`,
   Vite, `npm run build`, `dist`, Node 22; production/preview public Supabase
   URL and anon/publishable key only.
6. **STOP: release.** After a separate `yes`, open `v2-foundation` to `main`;
   require green CI and Claude approval before merging/deploying.
7. Use a separate test account: email code, Rs 100 opening (10000 paisa), Rs 1
   sale (100 paisa), Synced and Undo, offline reload, TOTP/sign-in, exact
   headers/no CSP errors, returning v1 browser reaches v2. No production test
   postings in Part A. Offline reload is a gate, not assumed from IndexedDB:
   retiring v1's worker does not provide an offline application shell.
8. Select v2 audit in the backup workflow, dispatch confirmed encrypted backup,
   download/decrypt locally and restore with the v2 audit. Record proof. Keep
   all steps pending until actually performed; stop on the first failure.

Delivery: one draft PR into `v2-foundation`, with `tasks/08-report.md` listing
files, test evidence, precedence differences, limitations and questions. Do
not merge or begin Part B in this session.

## Implementation finding

The production CSP browser check detected Zod's caught `new Function` probe
as a real `script-src` violation. Configure Zod's existing `jitless` option in
`src/engine/types.ts` before constructing schemas. This preserves validation
with the interpreter, avoids code generation, and keeps the requested CSP.
