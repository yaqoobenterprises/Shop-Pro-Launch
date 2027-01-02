# Shop Pro

All work happens in `v2/`. Read `v2/HANDOFF.md` first: what is live, what Jamal decided, and what comes next.

@v2/AGENTS.md

## The root app (v1) is frozen

Everything outside `v2/`, apart from `.github/`, `.claude/`, `docs/v2/` and this file, is the old app. Do not change it, and do not
follow the root `AGENTS.md`, `README.md`, `DESIGN.md` or other root documents for v2: they describe v1. Where they differ from
`v2/AGENTS.md`, `v2/AGENTS.md` is right.

## Checks (run inside `v2/`, all must pass before a pull request)

```
npm run typecheck
npm run lint
npm test                 # unit, screen and PGlite database tests
npm run check:tokens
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
