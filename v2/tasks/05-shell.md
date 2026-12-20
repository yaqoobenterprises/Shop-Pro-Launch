# Task 05: app shell, sign-in and business setup

Read first: `v2/AGENTS.md`, `v2/DESIGN.md` (all of it), `v2/src/data/README.md`, and `v2/prototype/src/js/50-shell.js` (what the shell and the auth pages contain; DESIGN.md decides how they look).

Branch: `v2/05-shell`, one PR into `v2-foundation`. Write `tasks/05-design.md` (your plan) before you code, as in task 04.

This is the first real screen task. Only the shell, sign-in and setup are real; every nav page is a placeholder. Overview and Quick entry come in task 06.

## 1. Routing (`src/app/router.ts`, no new dependency)
- Use path routes with the History API: `/sign-in`, `/sign-up`, `/verify`, `/mfa`, `/forgot`, `/reset`, `/setup`, `/overview`, `/entry`, `/transactions`, `/people`, `/items`, `/receivables`, `/payables`, `/journal`, `/ledger`, `/accounts`, `/profit`, `/balance`, `/settings`. `/` goes to `/overview`. An unknown path shows a plain "Page not found" inside the shell.
- **Filters and search live in the query string**, so Back restores them. Scroll position is saved per history entry and restored on Back/Forward; a new navigation scrolls to the top.
- Pages are lazy chunks. Keep `/dev/ui` in development only (`import.meta.env.DEV`), never in the production bundle.
- Each route has an error boundary: a plain message with a "Reload" button, never a blank page.
- **Guards:**
  - Signed out → `/sign-in?next=<path>`. `next` is accepted only if it is a same-origin path starting with `/` and not `//`. No open redirects.
  - Signed in on a public auth page → `next` or `/overview`.
  - Needs MFA → `/mfa`.
  - Signed in with no business → `/setup`.

## 2. Startup and offline (the most important part)
Behaviour guide: opening or reloading shows the last data from the device instantly. There is no blank page and no full-screen spinner, and a quiet status sits by the business name.

1. **Before JS loads:** `index.html` has a tiny inline script that sets `data-theme` from `localStorage` (`shop-pro-theme`, system by default), plus an inline background colour, so dark mode never flashes white. Title: `Shop Pro`.
2. **Bug to fix in `src/data/auth.ts` / `runtime.ts`:** `jwt_expiry` is 3600. After an hour offline, `getSession()` tries a refresh, fails on the network, and `Auth.ready` throws. The app would then send a signed-in user to sign-in while offline. Required behaviour:
   - If a session is stored and the refresh fails with a **retryable or network** error, the user stays signed in. The workspace opens from the stored user id and remembered business. Writes queue as usual. Sync waits (`ready()` false) and retries the refresh with the existing backoff.
   - Only a **definitive** auth failure (refresh token revoked or invalid, user deleted) or an explicit sign-out ends the session. Then go to `/sign-in` with the message "Your session ended. Sign in again." Queued work stays on the device for that user.
   - Prove it with the real `@supabase/supabase-js` client: an expired stored session plus a `fetch` that rejects stays signed in, and a 400 `invalid_grant`/`refresh_token_not_found` signs out.
3. **Offline with a remembered business:** the shell opens from local data, and the business name comes from the local `organizations` row, not from `orgs.list()`.
4. **Offline with no business ever opened on this device:** show one calm message in the content area: "Connect to the internet to open your books on this device for the first time". It retries by itself when `online` fires.
5. **First sign-in on a new device:** show skeletons (DESIGN.md `Skeleton`, after 150 ms) in the content area until the first complete pull. Add a `meta.synced_at` (set when a full pull finishes) to decide this. Don't use `cursor > 0`. Later opens never show skeletons.
6. The sidebar and top bar never wait for data.

## 3. Auth pages
One centred panel on `--bg`: the wordmark and a theme toggle. This is the only centred layout allowed, as it is not a page layout. Use the UI kit `Field`, `Input` and `Button`. Labels sit above the fields, and errors go on the line under the field. Typed input is never lost on error. Each submit button shows a spinner and is locked while busy.

| Page | Contents and behaviour |
| --- | --- |
| Sign in | Email, password (show/hide toggle), "Forgot password?" link, "Sign in" button, "Create account" link. `autocomplete="email"` / `current-password`. |
| Create account | Name, email, password (8+). Store the name in `user_metadata.name`. If `signUp` returns a session, go to `/setup`. If it returns none (email confirmation on, which is how production will run), go to `/verify`. |
| Verify email | 6-digit code (`verifyOtp` type `signup`), "Resend" (60 s cooldown shown as "Resend in 42 s"), "Change email". It submits itself at 6 digits. |
| MFA | "Enter the 6-digit code from your authenticator app". Challenge and verify the user's verified TOTP factor. "Sign out" link. Enrolment is **not** in this task; it comes with Settings. |
| Forgot password | Email → `resetPasswordForEmail` with `redirectTo` `/reset`. It always says "If an account exists, we sent a reset link to <email>", whether or not the account exists. |
| Reset | New password (8+) → `updateUser`, then `/overview`. |
| Setup | Business name, your name (prefilled from metadata), cash in hand, bank balance, bank name (optional; renames account 1010 through `save_account`). "Start" button. |

**Setup rules:**
- `create_organization` is online-only and not idempotent. List businesses before calling it. After a retryable error, list again: if a new business with that name appeared, continue with it instead of creating a second one.
- Opening amounts use `AmountInput`. An empty field means no entry; there are never zero entries.
- Each amount is posted with `book.post` as `kind: "opening"` on the cash (1000) or bank (1010) account, dated today in Asia/Karachi. Opening entries queue like any entry.
- A test checks the exact paisa on each account after sync: `Rs 15,000` cash → `1500000` paisa on 1000 and capital 3000.

**Error messages** go in one map, `src/app/auth-errors.ts`. Keep these exact strings:

| Error | Message |
| --- | --- |
| `invalid_credentials` | "Email or password is wrong" |
| `user_already_exists` | "An account with this email already exists" (with a "Sign in" link) |
| `weak_password` | "Use at least 8 characters" |
| `over_request_rate_limit` / `over_email_send_rate_limit` | "Too many tries. Wait a minute and try again" |
| Wrong MFA or email code | "That code didn't work. Try the newest code" |
| Network | "No internet. Check the connection and try again" |
| Email not confirmed | Go to `/verify` |
| Anything else | The server message if it is short plain English; otherwise "Something went wrong. Try again" |

Never log passwords, codes or tokens.

## 4. Shell (laptop first, DESIGN.md §2 layout)
- **Sidebar (224 px, `--bg`):**
  1. Wordmark.
  2. **Business name** with the sync status under it (xs, ink-3):
     - "Synced";
     - "Syncing…";
     - "Offline · 3 pending" (warn);
     - "2 not saved" (neg) when there are rejected items, which wins over the others.

     With more than one business, clicking the name opens a `Menu` to switch, plus "New business" (→ `/setup`). Switching keeps the route.
  3. "New entry" (the one primary button, → `/entry`, shortcut N).
  4. Nav groups as in the prototype: **Daily** (Overview, Quick entry, Transactions, People, Items), **Books** (Receivables, Payables, Journal, Ledger, Chart of accounts), **Results** (Profit account, Balance sheet), then Settings. lucide icons at 16 px. The active item uses `accent-soft` with accent text and `aria-current="page"`.
  5. Bottom: an account button (Avatar initials, name from metadata, email) opening a `Menu`: Settings, the theme ("Dark theme"/"Light theme"), Keyboard shortcuts, Sign out.
- **Rejected items:** clicking "2 not saved" opens a popover listing each one with type, date, amount and the server message (e.g. "Books are closed through 30 Sep 2026"). Reopening the entry for editing comes in task 06. Leave a `onReview(op_id)` hook.
- **Content:** max 1680, page padding 32/24. On route change, content fades in once (200 ms, CSS) and focus moves to the page `h1`. `document.title` is "<Page> · Shop Pro". Each placeholder page shows its title (text-lg) and an `Empty` with "This page comes in a later update".
- **Below 1024 px:**
  - Top bar: menu button (opens the nav in a `Drawer`), business name and status, search button, account button.
  - A fixed bottom "New entry" button.
  - Touch targets 40 px.
- **Command palette (Ctrl K):**
  - "Go to" for every page.
  - Actions: New entry, Switch theme, Sign out.
  - People and accounts from the local Book (selecting one goes to `/people?id=` or `/ledger?account=`; those pages are placeholders for now).
- **Shortcuts:**
  - N, Ctrl K, `?` (shortcuts dialog), Esc.
  - G then O/T/P/L/J/R/A/B.
  - None fire while typing in a field or while a dialog is open.
- **Sign out:**
  - With no pending items, sign out at once.
  - With pending items, show a `Dialog`: "3 entries haven't been sent yet. They stay on this computer and send when you sign in again." with Cancel and "Sign out".
  - **Removing books from a shared computer** is a separate account-menu item, "Remove books from this computer…", placed just above Sign out. It opens a `Dialog`: "Remove your books from this computer? They stay safe online. You'll need internet to open them here again." with Cancel and a danger "Remove and sign out" button. While anything is pending, that button is disabled and the dialog says "3 entries haven't been sent yet. Connect to the internet first." On confirm, sign out and delete that user's IndexedDB databases (add `deleteLocalStores(userId)` in `store.ts`, with a test). The pending sign-out dialog has no checkbox.
- Reduce motion turns off every animation, including the content fade.

## 5. Data layer additions (keep them small)
Allowed: `meta.synced_at`, `deleteLocalStores`, the offline-session fix in §2, and hooks the shell needs:
- `useAppPhase()` → `'starting' | 'signed-out' | 'mfa' | 'no-business' | 'first-sync' | 'offline-first-open' | 'ready'`.
- `useBusiness()` → the local organization row.
- `useRejected()` → rejected outbox items.

No change to sync ordering, conflict or rejection semantics. Each addition gets a test.

## 6. Tests
**Unit (jsdom, fake transport and auth, plus the real supabase-js client for §2.2):**
1. Guards: signed out → `/sign-in?next=/journal`, and after sign-in it lands on `/journal`. `next=//evil.com` and `next=https://evil.com` land on `/overview`.
2. The offline session cases in §2.2 (stays signed in, and definitive failure signs out with the message).
3. Offline reload with a remembered business renders the shell and business name with **zero** network calls before first paint. No skeleton.
4. First sign-in on a new device shows skeletons until `synced_at` is set. Offline-first-open shows the message, then recovers on `online`.
5. Sign up with a session goes to setup. Without one it goes to verify.
6. Setup posts the opening entries with exact paisa. A double click creates one business. A retry after a lost reply reuses the business.
7. MFA: a user at aal1 with a verified factor is sent to `/mfa`. A wrong code shows the message, and the right code opens the app.
8. Every auth error code in §3 shows its exact string, and typed input is kept.
9. The status text in each state, including rejected winning.
10. Sign-out: no dialog when nothing is pending. With pending, the dialog shows. "Remove books from this computer…" is blocked while pending, and when confirmed it signs out and deletes only that user's databases.
11. Back restores the query string and the scroll position.
12. Shortcuts don't fire inside inputs. Ctrl K opens the palette, and choosing a page navigates.

**Live (`test:live`, Docker):** Playwright against local Supabase: create account → setup with cash Rs 15,000 → the shell shows the business and "Synced" → sign out → sign in → still there. Add it to the CI `live` job.

**Screens (`npm run shots`):** sign-in, create account, setup, MFA, the shell on `/overview` (placeholder), and the shell with the "2 not saved" popover open. Each at 1366×768 and 1920×1080, light and dark, with axe and no serious issues. Shots need no backend: use a dev-only fake runtime seeded from the engine fixture, never included in production.

**Size:** change `check-size.mjs` to measure **initial** JS (the entry plus static imports) against 250 KB gzip, and print the total of all chunks too. Report both numbers.

## Not in this task
Real Overview, Quick entry and other pages; MFA enrolment and Settings content; profile photo; Tauri; Urdu.

## Done when
All gates pass (typecheck, test, check:tokens, build, check:size, shots), `test:live` including the new Playwright flow passes locally and in CI, the PR has the screenshots, and the AGENTS.md report is filled in with both size numbers.
