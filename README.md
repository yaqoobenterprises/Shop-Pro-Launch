# Shop Pro

Bookkeeping for small shops in Pakistan. The shop owner records a sale, an expense or a payment in everyday words, and the app
posts a balanced double-entry journal behind it. It keeps working without internet and sends the work when the connection is back.

Live: <https://shop-pro-launch.vercel.app>

The app is in [`v2/`](v2/). The rest of this repository is mostly the old app, which is frozen: see [The old app](#the-old-app).

## What it does

- **Daily work:** sales, expenses, money received and paid, purchases, returns, transfers, owner's money in and out, loans, monthly bills.
- **People and items:** customers, suppliers and lenders with statements; items with stock, average cost and a stock card.
- **Books:** receivables and payables by age, journal, ledger, chart of accounts, profit account, balance sheet, closing and reopening
  the books.
- **Offline:** every entry is saved on the device first. Changes that the server refuses, or that clash with another device, wait for a
  person to review them.
- **Out of the app:** CSV exports, printed reports and receipts, and a JSON copy of the synced books.

One person can have several businesses. There is no screen to add staff yet.

## How it is built

React 19, TypeScript, Vite and Tailwind 4 in the browser. Supabase (Postgres, Auth, Storage) on the server. There is no other backend:
the accounting rules on the server are SQL functions.

```text
 screens (src/app)          what a person sees and types
      |
 accounting engine          works out journal lines and reports in the browser
 (src/engine)
      |
 local store + outbox       IndexedDB: a copy of the books, and the work still to send
 (src/data)
      |  sync
 Postgres functions         check, number and post every entry; the final word on every figure
 (supabase/migrations)
```

- **The database decides.** What the browser shows before sync is provisional. The server works out every line again.
- **Two engines, one set of rules.** `v2/src/engine/derive.ts` mirrors the SQL function `private.derive`.
  `v2/tests/engine-parity.test.ts` runs the same random work through both and compares every line and report.
- **Money is whole paisa** (1 rupee = 100 paisa), never a decimal fraction. The code checks that every amount is a safe integer.
- **Every entry balances.** A database trigger refuses a transaction that leaves debits and credits unequal.
- **Sending twice is safe.** Each write in the outbox carries an id, and the server answers a repeat with its first result.

[`v2/docs/architecture.md`](v2/docs/architecture.md) follows one sale through all of this, file by file.

## Run it

You need Node.js 22.

```bash
cd v2
npm ci
npm run dev
```

Open <http://localhost:5173/dev/shell?books=1&screen=overview>. This is the real app on a sample shop, with no account and no server.
It exists only in development, and its server is a stand-in, so entries you add there are not kept. `/dev/ui` shows the interface parts.

To run with real sign-in and a database, start Docker, then run these in `v2/`:

```bash
npm run db:start
npm run db:reset
npx supabase status
```

Copy `.env.example` to `.env`, put the publishable (or anon) key from the last command in `VITE_SUPABASE_ANON_KEY`, and run
`npm run dev`. Everything that starts with `VITE_` ends up in the browser, so never put a secret there.

## Test it

Run these in `v2/`. CI runs all of them on every pull request ([`v2.yml`](.github/workflows/v2.yml)).

| Command | What it checks |
| --- | --- |
| `npm run format:check`, `npm run typecheck`, `npm run lint` | format, types, lint with no warnings allowed |
| `npm test` | engine, sync, screens, and the SQL migrations on PGlite (Postgres inside the test process) |
| `npm run check:tokens` | the source uses only the design system's colours, sizes and weights |
| `npm run check:cycles` | no two source files import each other at run time |
| `npm run check:size` | the first load stays under 250 KB of JavaScript (gzip) |
| `npm run shots` | the app in a real browser with Playwright: phone and desktop, accessibility, the production build |
| `npm run test:live` | sign-in, row security, photos and sync against a local Supabase (needs Docker) |

For `npm run shots`, install the browser once with `npx playwright install chromium`. It rewrites the pictures in `v2/review/`.

## Where things are

| Path | What is there |
| --- | --- |
| `v2/src/app` | screens: `daily` and `pages` for everyday work, `books` for accounting, `overview` for the first page, `shell` for the frame around them |
| `v2/src/engine` | accounting rules and reports, without storage, network or React ([notes](v2/src/engine/README.md)) |
| `v2/src/data` | sign-in, local store, outbox, sync ([notes](v2/src/data/README.md)) |
| `v2/src/ui`, `v2/src/styles` | interface parts and design tokens ([design system](v2/DESIGN.md)) |
| `v2/src/sw` | the service worker that lets the app open offline |
| `v2/src/dev` | sample shop and interface gallery, for development only |
| `v2/supabase/migrations` | the database: tables, security rules, functions. Files that are on `main` never change |
| `v2/tests`, `v2/shots` | unit, screen and database tests; browser tests |
| `v2/tasks`, `v2/review`, `v2/prototype` | history: the brief and report of each task, pictures, the first prototype |
| `scripts/recovery`, `scripts/operations` | backup, restore test and health check of the live app |
| [`v2/HANDOFF.md`](v2/HANDOFF.md) | where the project stands and what comes next |

## Security

- **Each business is separate.** Row-level security lets a signed-in person read only the businesses they are an active member of
  (`20261220000001_core.sql`).
- **The browser cannot write to tables.** It has no insert, update or delete right on the accounting tables. It calls SQL functions that
  check membership first. Only the owner can delete or restore an entry, close or reopen the books, or change the business details.
- **Two-step verification** is checked by the database, not only by the screen: once a person turns it on, a session without the code
  reads and writes nothing.
- **Photos** are in a private bucket with the same kind of rules (`20261220180000_avatars.sql`).
- **Only the public Supabase key is in the browser.** The app refuses to start with a secret key (`v2/src/data/supabase.ts`).
- **The site** runs scripts only from its own address and cannot be put inside another site's frame (`v2/vercel.json`).
- **On the device** the books are in the browser's own storage, not encrypted by the app. Signing out leaves them there; "Remove books from
  this computer" in the account menu deletes them.

`v2/tests/security.test.ts`, `v2/tests/live/` and `v2/shots/go-live.spec.ts` test most of these rules. The refusal of a secret key has no test yet.

Known gaps, from [the review of 2 January 2027](v2/docs/review-2027-01-02.md): a member with the role staff could do almost everything the
owner can (no screen adds staff yet), and there is no limit on the number of businesses or the size of an entry.

## How a release goes out

1. Work goes by pull request into `v2-foundation`, with CI green.
2. A new migration is tried on a copy first. It goes to the live database before the app that needs it, and only after the owner's yes to
   that migration.
3. A `release/v2-…` branch goes by pull request into `main`. It is merged after the owner's yes to that release.
4. Vercel builds `v2/` from `main` and puts it live. Open apps show that a new version is ready; nothing reloads by itself.

After that, scheduled workflows check the live site every six hours ([`v2-health.yml`](.github/workflows/v2-health.yml)), take an encrypted
backup every night ([`daily-backup.yml`](.github/workflows/daily-backup.yml)) and restore a fresh snapshot into an empty database every
Sunday ([`restore-test.yml`](.github/workflows/restore-test.yml)). The last two run only while the repository variable
`SHOP_PRO_BACKUPS_ENABLED` is `true`. Recovery steps are in [`docs/recovery.md`](docs/recovery.md).

## The old app

Everything else at the root (`src/`, `api/`, `supabase/`, `tests/`, `local-ai/` and the other documents) is version 1. It is frozen, and its
documents do not describe v2. Its README is now [`docs/v1/README.md`](docs/v1/README.md). Some root files still serve the live app:
`scripts/recovery/`, `scripts/audit_cashbook_readonly.sql`, `scripts/operations/v2-health.mjs`, `docs/recovery.md`, and the
`package.json` and lockfile those scripts install from.

## Licence

Copyright, all rights reserved. The fonts and icons keep their own licences.
