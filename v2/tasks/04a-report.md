# Task 04a report — client data layer

This task is split into two PRs. `v2/04a-data` contains the client, Docker
configuration and unit tests. `v2/04b-live` follows with real Docker tests,
restore timings and CI integration, and depends on this branch until it merges.

## Files changed

- `src/data/`: public Supabase client/error mapping, auth/TOTP, remembered
  business selection, IndexedDB adapter, FIFO outbox, sync/lifecycle/status,
  provisional Book projection, React selectors and mutation hooks.
- `supabase/config.toml`, `.env.example`, ignore files, `scripts/db.mjs` and
  package/lockfile: isolated Docker stack and pinned dependencies.
- `20261220064236_profile_replay.sql`: user-approved profile replay correction.
  Existing `save_profile` signature, MFA, user lock and grants are preserved.
- `tests/data.test.ts`, `data-hooks.test.tsx`, `profile-replay.test.ts`,
  data README and `tasks/04-design.md`: contracts, regression proofs and plan.

## What the tests prove

- Offline post survives reload; pending row and outbox commit atomically.
  Invalid EngineError input and a mid-transaction IDB failure save nothing.
- Lost reply retries the exact prepared arguments and creates one server
  entry. Caller retries stay idempotent even after acknowledgement. Chained
  edits/deletes/restores use acknowledged server versions, not local versions.
- Offline person precedes its sale; rejection holds dependents and preserves
  drafts. Locked writes retain their error and unrelated writes continue.
  Offline bank/item creation feeds a purchase in order, and drawings keeps
  its debit normal when a pending account rename is projected.
- Conflicts retain the user's draft while an explicit fetch shows the server
  row. Paged pulls save rows/cursor together and reject foreign-business pages.
- Status counts and offline/syncing/synced transitions are correct; one request
  is in flight. Retry delays are 1/2/5/10/30 seconds. Startup, online, focus and
  visible intervals trigger sync; disposal cancels requests and listeners.
- User switching clears the old workspace immediately, uses a separate local
  database, and ignores late responses. MFA blocks sync without discarding work.
  Current business date is independent of old organization metadata.
- React selectors preserve references and avoid unrelated re-renders. Auth
  initialization cannot overwrite a newer session event; TOTP APIs are wired.
- Profile replay returns the first result after a later edit without changing
  that newer row; changed payload is refused and keys are isolated by user.

## Dependencies and differences

Task-approved runtime packages: `@supabase/supabase-js` 2.120.1 and `idb` 8.0.4;
test package `fake-indexeddb` 6.2.9. Supabase CLI 3.7.0 is a pinned dev dependency
so Docker commands and CI use a reproducible CLI. No other packages were added.

The effective pull RPC's bigint sequence cursor supersedes the old plan's
timestamp cursor. Entry server/provisional copies and request identities stay
distinct. Held/underivable drafts remain in the outbox, excluded from valid
financial projections. Close/reopen initiation is online-only; uncertain
responses keep their original durable identity for recovery.

The user explicitly approved adding profile replay after the existing SQL's
ignored op_id was found. This is the only SQL behavior change. No hosted
project, real account, or production financial data was changed.

## Verification and remaining work

Focused data/auth/replay tests: 22 passed. Docker start/reset apply all eight
migrations; required database/auth/REST/gateway containers are running.
All six gates passed (234 tests, typecheck, tokens, build, size and 5 Playwright
checks). Final network-backoff hardening adds a failed-pull regression: pulls
also honor 1/2/5/10/30-second deadlines, including early focus/run requests.
It passes the focused suite and typecheck; the complete 235-test suite is
run again on the live branch and in CI. Formal Docker `test:live`, CI
integration and final recovery timings belong to the second PR.

Runtime dependency audit: 0 vulnerabilities. The full audit still reports
inherited Vitest 3 / tinypool development-tool advisories; upgrading that major
version is outside this task. The initial IndexedDB adapter uses atomic
snapshots; its small interface permits incremental or SQLite storage later.

Questions: none; the profile replay clarification is approved.
