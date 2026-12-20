# Task 05 report — shell, sign-in and business setup

## Files changed

- `src/app/`, `main.tsx`, `styles/app.css`, `index.html`: History router and
  guards, lazy auth/setup/placeholders, responsive shell, menus, palette,
  shortcuts, status/rejections and the two separate sign-out/removal dialogs.
- `src/data/`: lazy SDK construction, cached-session recovery, user-scoped
  refresh lifetimes, local-first activation, full-pull marker, shell hooks and
  guarded user-specific IndexedDB removal. Posting/conflict ordering is unchanged.
- UI primitive extensions preserve existing callers: optional empty AmountInput,
  controlled palette/groups, and navigation-aware overlay focus restoration.
- `tests/`, `shots/shell.spec.ts`, dev-only engine-derived fixture/runtime,
  `review/05/`, size script and CI: regression proofs, 24 captures and gallery,
  static-import initial budget, production browser flow and Chromium in live CI.
- `tasks/05-design.md` was written before implementation. Both updated task
  clarifications were pulled: separate removal action, and ink-2 metadata on bg.

## What the tests prove

- Real supabase-js: expired identity survives rejected fetch; revoked/invalid
  refresh ends the session. Production factory opens cached local books with
  zero network calls before paint. Late results cannot end/block a newer user.
- Shell: guards reject external next paths, preserve destinations/query/scroll,
  and enforce MFA/setup. First-sync skeletons use synced_at, and first offline
  opening recovers on online. Local business names, status precedence, exact
  auth errors, retained input, locked submissions, verification cooldown,
  forgot/reset, signup session/no-session, MFA and shortcut/modal safety pass.
- Setup/IndexedDB: double submission and lost create replies (including reload)
  create one business; opening retries retain request IDs. Rs 15,000 posts exactly
  1,500,000 paisa to cash and capital. Empty amounts create no entries; bank
  rename and bank-only amounts are exact. Invalid/offline setup creates nothing.
  Removal refuses unsent/rejected work and deletes only the intended user's DBs.
- Sync: readiness retains the queue with 1/2/5/10/30-second backoff; only the last
  complete pull page sets synced_at. Existing parity/replay/security tests pass.
- Real production browser against local Docker: signup → setup → synced shell →
  sign out → sign in → reload retains the business and exact opening balances.
  Five route first paints took 15.0–71.5 ms with 4x CPU throttling (100 ms gate).

## Verification

- `npm run typecheck`, `npm run check:tokens`, `npm run build`,
  `npm run check:size`: passed. **Initial JS 214.0 KB gzip / 250 KB;
  all JS chunks 224.9 KB gzip.** Production manifest/bundle excludes dev UI/fixtures.
- `npm test -- --reporter=dot`: **291 passed / 25 files**, 402.42 s. All three
  400-operation parity seeds passed. Final focused setup rerun: 4 passed.
- `npm run shots`: **31 passed**, including all 24 requested screen/size/theme
  captures with zero serious/critical axe issues, mobile navigation and 40 px
  phone targets, and five UI-kit checks.
- `npm run test:live`: **7 passed / 2 files**, 95.57 s, with real JWT/MFA/RLS,
  concurrency and recovery. Dump 1,878 ms / restore 11,148 ms; all reports equal.
- `npm audit --omit=dev --json`: zero production vulnerabilities. No dependency
  or schema changes. `git diff --check` clean. CI is linked on the draft PR.

## Limits and questions

Evidence is local PGlite/Docker plus browser verification; hosted auth/email
and production recovery were not exercised. Confirmation-on signup is covered
with SDK mocks; local Docker uses auto-confirm. The configured Playwright MCP
was not exposed, so the repository Playwright runner supplied browser evidence.
Inherited development dependency advisories and Rollup package-comment/large
chunk notices remain; the required initial gzip budget passes. Only the
explicitly authorized CI workflow edit sits outside v2. No merge is performed.

Questions: none; both task clarifications are incorporated.
