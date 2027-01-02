# Shop Pro

All work happens in `v2/`. Read `v2/HANDOFF.md` first: what is live, what Jamal decided, and what comes next.

@v2/AGENTS.md

## The root app (v1) is frozen

Outside `v2/`, `.github/`, `.claude/`, `docs/v2/` and this file is the old app. Do not change it, and do not follow the root
`AGENTS.md`, `DESIGN.md` or other root documents for v2: they describe v1. Only the root `README.md` is about v2.

Some root files still run for the live v2 shop, so removing v1 must not take them: `scripts/recovery/` (nightly backup, weekly
restore test), `scripts/audit_cashbook_readonly.sql` (the recovery audit), `scripts/operations/v2-health.mjs`, `docs/recovery.md`, and the root `package.json` and lockfile those scripts install from.

## Checks (run inside `v2/`, all must pass before a pull request)

```
npm run format:check     # npm run format puts it right
npm run typecheck
npm run lint
npm test                 # unit, screen and PGlite database tests
npm run check:tokens
npm run check:cycles     # no two files in src import each other when the app runs
npm run check:size       # builds first; initial JS stays under 250 KB gzip
npm run shots            # Playwright
```

- One test file: `npx vitest run tests/daily-ui.test.tsx`. One browser test: `npx playwright test shots/phone.spec.ts -g "name"`.
- Screen tests run on the sample shop's day, 20 Dec 2026 (`tests/clock.ts`), not on today's date. Do not set a date file by file.
- `npm run shots` rewrites tracked pictures in `v2/review/`. Commit them only when the task is about how a screen looks.

## Never without Jamal's own yes in chat

- Merging to `main`, or anything that changes the live database, Supabase or Vercel.
- Changing a migration that is already on `main`. A hook blocks it (`.claude/hooks/protect-migrations.mjs`): add a new file instead.
  A new migration is tried on a copy before it touches the live database.

Known problems that are recorded but not fixed: `v2/docs/review-2027-01-02.md`.
