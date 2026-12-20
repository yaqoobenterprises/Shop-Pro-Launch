# Task 08 Part A report

Branch `v2/08-go-live`, base `f79a83e` including merged PR #201. Design was
committed first in `3fad5f6`. Part A only; Part B has not started. No new
dependencies, migrations, production operations or changes to v1 app / `ci.yml`.

## Files changed

- `vercel.json`, `index.html`, `public/theme.js`: exact security/CSP headers,
  extensionless SPA rewrite, immutable assets and revalidated HTML/worker;
  same-origin blocking theme initializer.
- `public/sw.js`, `src/{main.tsx,retire-service-workers.ts}`: replace v1 worker,
  clear Cache Storage, unregister, navigate open clients once; independently
  retire registrations at production startup, preserving device book storage.
- `src/engine/types.ts`: Zod interpreter mode avoids its caught code-generation
  probe, which still generated browser CSP violations.
- `scripts/audit_v2_readonly.sql`: one aggregate-only read-only audit row for
  per-entry/global balance, orphan lines, line/closing tenant mismatches, RLS
  and all 13 current public/private table counts.
- Root `scripts/recovery/{audit,database,snapshot,verify-restore}.mjs`: shared
  `SHOP_PRO_AUDIT_SQL` selection for snapshot **and restore**, v1 default;
  validate inventory separately from zero-required failures. Keep encryption,
  snapshot consistency, fingerprints and restore restrictions intact.
- Root `.github/workflows/{daily-backup,operations-health}.yml`: select v2 audit
  for daily snapshots; make v1 health manual-only. These root changes are
  explicitly authorized by task 08.
- `tests/go-live-{audit,worker}.test.ts`, `shots/go-live.spec.ts`: regressions
  below. Browser checks use the existing Playwright gate, after CI installs
  Chromium; v2 unit tests need no root dependencies or browser installation.
- `tasks/08-design.md`, `docs/go-live.md`, this report: design, gated repeatable
  production runbook and verification evidence. Production ledger stays pending.

## What the tests prove

- Audit: real RPC-posted 10000-paisa balanced fixture, exact table inventory,
  empty book, retained read-only snapshot; reject unbalanced entries including
  cancelling global totals, orphans, cross-org lines/closings, disabled RLS and
  malformed/unsafe row counts. Separate minimal corruption fixtures never
  disable the real financial balancing trigger. v1 default, explicit v2 and
  missing audit-file failure are covered.
- Worker: real Chromium fake old worker/cache is retired at app startup;
  replacement kill worker clears caches, unregisters and reloads two existing
  tabs once. Local storage survives. Unit tests cover unsupported APIs, normal
  worker-free visits and denied unregistration without blocking startup.
- Hosting: parse rewrite exclusions, exact CSP/security/cache/workflow values;
  build production with synthetic configuration and serve through Vite preview
  applying `vercel.json` headers. Chromium opens sign-in and saved dark theme
  with no CSP console errors/events; assets/HTML/worker response headers and
  missing-file failures checked. External requests are blocked, including the
  production Supabase host. Vite's own cache headers are overridden in the
  test adapter, so the browser receives the actual configured policy.
- Existing root recovery suite preserves v1 source/TLS/restore/publication,
  invariant and row-fingerprint boundaries.

## Gates

- `npm run typecheck` (v2 and root): passed.
- v2 `npm run check:tokens`, `npm run check:size` (includes `npm run build`):
  passed. Initial JS **217.4 KB gzip / 250 KB**; all chunks **319.3 KB gzip**.
- `npm run shots`: **123 existing checks passed**; final
  `npx playwright test shots/go-live.spec.ts`: **4 passed**. Generated existing
  screenshots/performance artifacts were discarded to keep the diff scoped.
- `npm run db:start`, `npm run db:reset`, `npm run test:live`: **7 passed** on
  isolated local Docker, including tenant/MFA/direct-write/concurrency cases,
  production browser sync/Undo/settings/MFA and consistent dump/restore.
  Final route paints at 4× CPU: **33.6–69.3 ms / 100 ms**. An earlier concurrent
  run measured 111 ms; the isolated rerun passed without changing any limit.
- Root `npx vitest run tests/operations_recovery.test.ts --reporter=dot`:
  **19 passed**. `node --check` on changed recovery/public scripts and
  `git diff --check`: passed. Focused ESLint on all four changed root recovery
  modules also passed.
- Final v2 `npm test -- --reporter=dot`: **389 passed, 34 files**. Focused
  audit/worker/existing-shell rerun: **47 passed**. An earlier concurrent full
  run hit an existing offline-recovery wait; the unchanged focused test and
  final isolated full suite passed. The earlier preview cache assertion was
  corrected by enforcing the configured headers in the preview adapter.
- Final-head CI evidence is recorded in the PR checks; the PR remains draft
  and unmerged for Claude's review.

## Limits and review questions

- PGlite/local Docker evidence does not prove live schema, Vercel behavior,
  production Auth settings or production backup recovery. Part B is blocked
  on Claude's approval, followed by separate literal `yes` at each STOP.
- Task 08 overrides the older database plan's new-project assumption: Part B
  replaces the existing project's v1 books after export and restore proof.
- Claude review before Part B: current private RLS predicate execute grants
  differ from the literal only-public-RPC requirement; revoking them blindly
  breaks reads. Also, retiring v1's worker supplies no offline application shell:
  the offline document-reload smoke gate remains unproven. Neither is expanded
  into a feature/schema change in Part A.
- Existing local backup helper restores into native PostgreSQL, not Docker.
  The runbook explicitly requires an additional isolated Docker restore through
  `verifyRestore` before database replacement and for the first v2 backup.
- The configured Playwright MCP surface was unavailable; repository Playwright
  and Chromium were used. No production smoke/backup test was attempted.

Keep the PR draft and unmerged for Claude. No Part B work follows this report.
