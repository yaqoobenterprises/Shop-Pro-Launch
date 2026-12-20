# Shop Pro v2 — rules for coding agents

Everything for v2 lives in `v2/`. Do not change files outside `v2/` unless the task says so. The old app at the repo root is frozen.

Source of truth, in order: the task file you were given (`v2/tasks/NN-*.md`), then this file, then `v2/DESIGN.md` (all UI work), then `docs/v2/DATABASE_PLAN.md`. When they differ, the higher one wins: follow it and list the difference in your report. Stop and ask only if the task contradicts itself or breaks a non-negotiable below.

## Non-negotiables

- **Money** is integer paisa (`bigint` in SQL, `number` checked with `Number.isSafeInteger` in TS). Never floats for money. Rounding happens only where the task says, with `round()` half away from zero.
- **The database is the authority.** Clients never insert or update `entries`, `entry_lines` or master tables directly. Only `security definer` RPCs write. Every RPC: `set search_path = ''`, fully qualified names, calls `private.begin_write(org)` (membership + MFA + per-org lock) first.
- **Every entry balances.** Never disable or work around `entry_lines_balanced`.
- **Idempotency.** Retrying any write with the same key returns the first result and changes nothing.
- **Errors** are raised with `private.fail(code, message)`: `code` is a stable snake_case string (the client maps it), `message` is short plain English the shop owner understands (e.g. `Books are closed through 30 Sep 2026`). No stack-trace words, no jargon.
- **Grants.** New functions: revoke from `public, anon`; grant execute to `authenticated` only for public RPCs. Private helpers get no grants.
- **No new features** beyond the task. No new dependencies without a line in your report saying why.

## Tests

- `cd v2 && npm test` must pass before you finish. Database tests use PGlite via `tests/setup.ts` (`freshDb()`, `signIn()`).
- Every rule in the task gets at least one test, including the failure case. Use exact paisa amounts in assertions, never approximate.

## Report

End with: files changed, what each test proves, anything you could not do, and any question. Keep it short.

## Team workflow

- One task = one branch `v2/NN-short-name` off `v2-foundation`, one pull request into `v2-foundation`. Never push to `main`.
- CI (`.github/workflows/v2.yml`) must be green. Claude reviews every PR; merge only after Claude approves.
- Small PRs: one task file each. If a task is too big, say so in the report instead of cutting corners.
