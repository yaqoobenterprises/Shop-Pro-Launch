# Task 04: sign-in, local store, outbox and sync (real Supabase in Docker)

Read first: `v2/AGENTS.md`, `docs/v2/DATABASE_PLAN.md` §5 (offline), `v2/src/engine/README.md`, `v2/DESIGN.md` §4 (pending entries).

This task may ship as **two PRs**:
- `v2/04a-data`: the client data layer, with unit tests;
- `v2/04b-live`: Docker live tests.

Say so in the first report if you split it.

## 1. Local Supabase (Docker)
- Run `npx supabase init` in `v2/` if needed. Use the existing `v2/supabase/migrations/`, and keep `config.toml` minimal: auth by email and password, MFA TOTP enabled.
- Add scripts:
  - `db:start` runs `supabase start`;
  - `db:reset` resets the local database and applies all migrations;
  - `db:stop` runs `supabase stop`.
- **Secrets:**
  - Keys come from `supabase status -o env` at runtime, never committed.
  - Add `v2/.env.example` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` only.
  - The service role key may be used in live tests only, never in `src/`.

## 2. Client data layer (`v2/src/data/`)
New dependencies: `@supabase/supabase-js` and `idb`; dev dependency `fake-indexeddb`.

| Module | Does |
| --- | --- |
| `supabase.ts` | One client from the env vars. Maps PostgREST errors to `AppError { code, message, retryable }`: `P0001` uses the `hint` as `code`; network errors and 5xx are `retryable`. |
| `auth.ts` | `signUp`, `signIn`, `signOut`, `session$`. TOTP MFA: `enrollTotp` (QR plus secret), `verifyTotp`, `needsMfa` (enrolled but at aal1). |
| `org.ts` | Lists my businesses (`members` with `organizations`). `createOrganization(name, ownerName)`. Remembers the selected business. |
| `store.ts` | `LocalStore` interface plus an IndexedDB implementation. Stores `meta` (cursor, org, device id), `organizations`, `accounts`, `people`, `items`, `entries` (with lines) and `outbox`. One database per user and business. Keep the interface small, because Tauri SQLite implements it in task 07. |
| `outbox.ts` | Ordered queue. Item: `{ op_id, fn, args, created_at, status: 'queued' \| 'sending' \| 'rejected', error? }`. `fn` is one of the write RPCs (entries **and** master data, so a person created offline can be used by an entry created offline). |
| `sync.ts` | **Push:** send queued items in order; one in flight at a time. **Pull:** page `pull_changes` until `more` is false. **When:** after sign-in, on `online`, on window focus, every 30 s while visible, and after each successful push. **Retry:** backoff of 1, 2, 5, 10, 30 s on retryable errors. **Rejection:** non-retryable error → item `rejected` with code and message, sync continues with the next item unless it depends on the rejected one (same entry or person id); dependent items are held. **Conflict:** `conflict` → server row wins; the user's version is kept in the rejected item for the UI to reopen. |
| `book-store.ts` | Builds the engine `Book` from synced rows plus non-rejected outbox items. **Writes:** `Book.post/update/remove/restore` validates first (an `EngineError` goes straight back to the caller, nothing is queued), then writes the pending row and the outbox item in one IndexedDB transaction, then kicks off a push. **Server data:** applies pulled rows and drops provisional rows that the server has confirmed. |
| `status.ts` | `{ state: 'synced' \| 'syncing' \| 'offline', pending: number, rejected: number }`. |
| `hooks.ts` | React: `useSession`, `useOrg`, `useBook` (selectors and stable references; no re-render of the whole tree per change), `useSync`, and mutation hooks for each write. `close_books` and `reopen_books` are online-only and return `offline` when not connected. |

## 3. Unit tests (fake-indexeddb, no Docker)
1. A post while offline is queued, kept across a fresh `LocalStore` open (reload), and pushed once online.
2. **Lost response:** the server applies the post but the network drops before the reply. The retry with the same `op_id` gives exactly one entry.
3. **Order:** a person created offline, then a sale for them, are pushed in that order. If the person is rejected, the sale is held, not sent.
4. A rejection (`date_locked`) is marked with its message, other items continue, and the pending row is gone from the book.
5. A conflict keeps the user's draft, and the book shows the server row.
6. Pull pages through `more: true`, and the cursor only moves after rows are saved.
7. Status moves through offline, syncing and synced with correct counts.

## 4. Live tests (`npm run test:live`, needs `db:start`)
Real GoTrue users (created with the service role in the test only) and real JWTs.
1. **Security on real Postgres:**
   - RLS isolation between two businesses.
   - A user with a verified TOTP factor at aal1 is refused.
   - Direct table writes fail.
   - `anon` cannot execute any RPC.
2. **Concurrency** (two clients, real connections):
   - 50 parallel `post_entry` calls give 50 unique, gap-free numbers, balanced books and no deadlock.
   - 10 parallel retries of the same `id` give one entry.
   - Two parallel `update_entry` calls on the same version: one wins, one gets `conflict`.
   - A parallel `close_books` and a backdated post: the post fails `date_locked` or lands before the close, never inside the closed period.
3. **Two devices converge:**
   - Client A goes offline and posts 20 entries, including a backdated receipt and a new customer.
   - Client B, online, posts 5 for the same customer.
   - A reconnects.
   - Both local books, and the server, have identical lines and `accountBalances`, `personBalances` and `ageing`.
4. **Restore rehearsal (first pass):**
   - Run `pg_dump` of the local database after scenario 3, restore it into a fresh local database, and run all reports again: identical.
   - Record the dump and restore times in the report.

Add `test:live` to CI using `supabase/setup-cli` with Docker services. If that isn't possible on GitHub's runners, say so, and keep it as a required local step in the report.

## Not in this task
Screens (a bare `/dev/sync` page showing status, the outbox and a "post test entry" button is fine for manual checks), Tauri.

## Done when
All gates pass, `test:live` passes locally against Docker, CI is green, and the AGENTS.md report is filled in, with the restore timings.
