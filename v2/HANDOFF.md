# Shop Pro v2: handoff for a new chat

Last updated: 2 January 2027 (Asia/Karachi). Give this whole file to a new Claude chat first. It contains no passwords, tokens or keys, and must never contain any.

## Next step (start here)

**The goal, decided by Jamal on 2 January 2027:** a free trial with 3 to 5 general shops (grocery, stationery, hardware, cosmetics).
This replaces his "no new features" of 21 December. The app stays English only until after the trial. The work goes in this order, one
step at a time:

1. **Done and live.** Green base: every check passes on any date, project memory, known problems written down (tasks 58 and 59).
2. **Done, except the deletions, which wait for Jamal** (see below). Clean repo, with the code health part of batch 3 (Release 11): one
   format, a true README, no dead code, no import cycles, and the four large screens split. It is in `v2-foundation` and not live yet; it
   changes nothing a shop owner sees or does.
3. **Started.** Database speed and limits, with the rest of batch 3 (Releases 9 and 10). It goes in parts, each from Jamal's own prompt:
   - **Done, not live yet:** the save that blocked all sync behind it (finding 2 of the review). App only, in `v2-foundation`. A save the
     server could not finish stays in the totals, marked "Not saved yet", and the app tries it again by itself.
   - **Built on Jamal's yes of 2 January 2027, open for his senior reviewer (Claude does not merge it):** speed (finding 1) and limits
     (finding 4), see `docs/step-3-design.md`. It has a migration, `20270102090000_fast_books.sql`, and an undo file in `supabase/undo/`.
     Beyond the time limit a change is refused with a clear message. The limits are 5 businesses per owner, 64 KB and 200 item rows per
     entry. **Going live needs Jamal's second yes:** a fresh backup, then the migration at a quiet time, then the app.
   - **For a later prompt, still step 3:** email confirmation, a bot check, sign-in and backup.
4. Discount and part payment on a sale.
5. Staff login (what staff may do is below).
6. A "Today" summary in simple words.
7. First-day setup: old dues, stock and cash.
8. WhatsApp bill and reminder.
9. Final security and speed check.
10. The trial.

After the trial: barcode, the redesign of the other screens (with the rest of batch 1, batch 2 and Release 6), and the daily cash count.

**One standard app for every shop** (Jamal, 2 January 2027). No copies per customer. A special request goes on the list below, and enters
the app when three shops ask for it.

| Request | Shops that asked |
| --- | --- |
| none yet | |

**What staff may do** (Jamal, 2 January 2027). The database enforces this, not only the screens.

- Staff may: add sales, payments and daily expenses; see item prices and stock; see their own entries of today.
- Staff may not: see profit or cost; change or delete old entries; take owner money; change prices; open settings or reports.

Steps 2, 3 and 5 start from [the review of 2 January](docs/review-2027-01-02.md): what is slow, what has no limit, and what a staff
member can do today. Findings 2, 5, 6 and 8 are fixed, 1 and 4 are in the open pull request; 3 and 7 are not.

**Live now: release 2027-01-02a** (#269, `c3bd755`, 2 January 2027, 12:38 PKT, on Jamal's yes). It holds release 27g, which never went live by
itself (#265 is closed), and tasks 58 and 59. It changed nothing in the database. After it, the landing page and sign-in opened on phone
and desktop sizes with no console error; the signed-in screens were not opened on the live shop. To undo it, revert `c3bd755` on `main`.

**Waiting for Jamal: what may be deleted.** Nothing here was touched in step 2. Each needs its own yes:

- the v1 app at the repo root. Tag it first. Keep what the live shop uses there: `scripts/recovery/`, `scripts/audit_cashbook_readonly.sql`,
  `scripts/operations/v2-health.mjs`, `docs/recovery.md`, and the root `package.json` and lockfile that `daily-backup.yml` and
  `restore-test.yml` install from. Two tests also read root files: `tests/go-live-audit.test.ts` (the audit SQL) and `shots/go-live.spec.ts`
  (the workflows);
- old branches (190 on GitHub on 2 January 2027);
- `v2/review/` (pictures, 22 MB). `npm run shots` writes into it, so the tests have to change with it;
- `v2/prototype/` (the first prototype).

Four rules that never change:

1. Each release goes live only after Jamal's own yes to that release. After it, Claude merges.
2. Each migration on the live database needs its own yes, and is tried on a copy first.
3. Never change the data in the live shop, and never touch the old Supabase project.
4. Keep to the order above. The redesign (Release 6) waits until after the trial.

---

## 1. Who and what

- **Owner:** Jamal, Yaqoob Enterprises, Karachi. A beginner, not a developer. He decides every release.
- **Product:** Shop Pro v2 is offline-first double-entry bookkeeping for small Pakistani shops. Quick entries (sale, expense, payment and so on) post real journal lines.
- **Status:** live and in real use since 21 Dec 2026. Public sign-up is open, so anyone with the link can create an account. It is free for now, and Jamal will pay for plans when users grow.
- **Testers:** Jamal is giving the app to developer friends and users. Expect many small screenshots, voice notes and nitpicks. Treat each one seriously, fix it properly, and do no useless work.
- **Claude's role:** senior engineer and tech lead. It does all the work in the cloud environment and on GitHub. Codex is no longer used.

## 2. How Jamal wants to work (keep these)

- Reply **short and plain, in Roman Urdu mixed with English**. Say what changed, what was verified, and what he must click.
- **Professional, research-based, best engineering practice, with no useless work** that wastes usage.
- **Secrets never go in chat.** Never ask him to paste a password, token, key or certificate. He types them only into GitHub, Supabase or Vercel.
- **Database changes** need his **explicit yes in chat**, every time, before anything touches production.
- The backup folder `C:\Users\jamal\ShopPro-backup-2026-12-20` holds customer data. Never share it.
- The **old Supabase project `xarbzazjzcaezcpstiga` is an archive. Never change it.**
- Use the **publishable** Supabase key only, never the secret key.
- **Who merges** (his rule of 27 Dec 2026: "Okay, rule change. You are senior, you merge."): Claude merges to `main`, after Jamal's yes in chat to that release and with every check green. If GitHub refuses a merge or asks for an approval, stop and tell him. Never approve as him and never bypass a branch rule.
  - The repo was private for about an hour on 27 December. GitHub's free plan has no branch rules on a private repo, and after it went public again `main` had none left. Until Jamal sets required checks again, nothing stops a merge with failing checks, so read them first. Still so on 2 January 2027.
- New features only from the list under "Next step", in that order (his decision of 2 Jan 2027, which replaces "no new features" of 21 Dec).
- English only until after the trial.

## 3. Where everything is

| Thing | Value |
| --- | --- |
| Repo | `yaqoobenterprises/shop-pro-launch`. v2 lives in `v2/`. The old v1 app at the repo root is frozen. Removing it waits for Jamal's yes; v2's backup, restore test and health check run from root `scripts/` |
| Branches | Work on `v2/NN-name` from `v2-foundation`, with a PR into `v2-foundation`. Release from a `release/v2-YYYY-MM-DDx` branch with a PR into `main` (squash only, after his yes) |
| Live site | https://shop-pro-launch.vercel.app (`/` shows the landing page `/welcome` when signed out, and the app when signed in) |
| Supabase (prod) | project `iqbkrcgntlaphsjxwtnn`, eu-west-2, Free plan |
| Vercel | project `shop-pro-launch`, root `v2`, `npm ci`, `npm run build`, output `dist`. Env `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (publishable) |
| Vercel and a private repo | On the free Hobby plan, Vercel deploys a commit from a private repo only when its author's GitHub account is the one connected to the Vercel team's owner. Otherwise the commit status says "Deployment was blocked" and the last version stays live. A public repo has no such limit ([Vercel docs](https://vercel.com/docs/deployments/troubleshoot-project-collaboration)). A squash merge takes the author from whoever opened the pull request |
| Backups | private repo `yaqoobenterprises/shop-pro-backups`, workflow `.github/workflows/daily-backup.yml` (nightly at about 06:17 PKT), environment `production-backups` |
| Backup key | Jamal holds the age identity on his PC and a copy in his Google Drive. It is never given to Claude or to a runner |

## 4. Stack and rules (v2)

- **Stack:** React 19, TypeScript, Vite, Tailwind 4, Radix, lucide icons, TanStack Table/Virtual, Supabase, and IndexedDB as the device copy with an outbox sync. A service worker gives the offline app shell.
- **Money** is integer paisa everywhere. Rounding is half away from zero. Negative numbers use U+2212.
- **The database is the authority.** Clients write only through `security definer` RPCs that call `private.begin_write` (membership, MFA and a per-org lock). Every entry balances. Retries are idempotent.
- **How one sale travels**, file by file: `docs/architecture.md`.
- **Blame:** run `git config blame.ignoreRevsFile .git-blame-ignore-revs` once in a clone, so the reformat commit does not hide who wrote a line.
- **Engine parity:** `src/engine/derive.ts` mirrors SQL `private.derive`. `tests/engine-parity.test.ts` replays 400 random RPC operations per seed and compares every report. Any posting change must be made in both places and must stay in parity.
- **Rules files, in order of authority:** the task file `v2/tasks/NN-*.md`, then `v2/AGENTS.md`, then `v2/DESIGN.md` (all UI), then `docs/v2/DATABASE_PLAN.md`. The root `CLAUDE.md` loads `v2/AGENTS.md` by itself; the root `AGENTS.md` is for v1 only.
- **A migration on `main` never changes.** A hook in `.claude/settings.json` blocks the edit. New migration files are free.
- **UI rules (DESIGN.md):**
  - Font Onest, accent `#1d6b4e`.
  - Seven type sizes; `text-hero` 32/40 appears once, on Overview.
  - Motion is CSS only, with curve `cubic-bezier(.2,.8,.2,1)`, `transform` and `opacity` only, and is fully off under reduced motion.
  - Numbers never animate. No gradients, emoji or stock empty-state icons.

## 5. Checks before any PR (run inside `v2/`)

```
npm run format:check         # npm run format puts it right
npx tsc -p .                 # typecheck
npm run lint                 # no warnings allowed; a wanted one is turned off on its line with the reason
npx vitest run               # 702 unit, screen and PGlite database tests
npm run check:tokens         # design tokens
npm run check:cycles         # no two files import each other when the app runs
npm run check:size           # initial JS must stay under 250 KB gzip (now about 244)
npx playwright test          # about 190 screen, axe, phone, scroll bar and production-build tests; about 6 minutes on GitHub
```

- **The date in tests:** the sample shop ends on 20 Dec 2026, so screen tests run on that day, whatever today is. `tests/clock.ts` does it
  once for all of them. Browser tests that depend on the day set it themselves with `page.clock.install`.
- **CI** (`.github/workflows/v2.yml`) also runs `live`, which uses Docker Supabase (Auth, Storage and RLS), and `postgres`: 200 oracle
  runs (old and new database functions must give the same books), the speed of a busy shop, and the same on one slow core.
- **On a real PostgreSQL of your own:** `PG_URL=postgresql://postgres@127.0.0.1:5432/postgres npm run test:pg`. It makes databases there
  (about 4 GB) and never removes them; it refuses any server that is not on this machine. A failing oracle run prints its seed.
- **Playwright in the cloud sandbox:** the browser there is build 1243 and Playwright looks for 1260. `ln -sfn /opt/pw-browsers/chromium_headless_shell-1243 /opt/pw-browsers/chromium_headless_shell-1260` is enough.
- `npx playwright test` rewrites tracked pictures in `review/`. Put them back with `git checkout -- review` unless the task changes how a screen looks.
- **Dev preview:** `npm run dev`, then `/dev/shell?books=1&screen=overview` (or `daily=1`, with `volume=2000` for that many sales). Its fake server returns a dummy reply to every save, so synced entries vanish from the preview. That is a harness artifact, not a bug.
- **GitHub from the sandbox:** use the REST API (`gh api repos/.../pulls`). The GraphQL `gh pr create` and the Actions secrets and variables APIs are blocked by the proxy.

## 6. Production database: how to apply a migration (after Jamal says yes)

1. Make sure the migration is committed in `v2/supabase/migrations/` and CI is green.
2. Check that prod is not drifted. Prod function bodies are stored with **CRLF**, because they were pushed from Windows. Compare md5 after `replace(prosrc, E'\r', '')`.
3. Apply the exact file SQL through the Supabase MCP `execute_sql` in one `begin … commit`. Insert `supabase_migrations.schema_migrations(version, name, statements)` with the **same version as the file name**. Do not use MCP `apply_migration`, because it creates a different version.
4. Verify: the body md5 matches the repo, the privileges are revoked, the history version is present, and `get_advisors security` shows nothing new.

**Applied migrations:**
- the 10 base migrations;
- `20261220180000_avatars` (private photo bucket and 4 policies);
- `20261221090000_returns` (`sale_return` and `purchase_return` kinds).
- `20261222090000_entry_history`, `20261222091000_return_cost` (on `main` since 21 Dec, #238) and `20261222110039_monthly_bills` (22 Dec, #252; this list had left them out. The file names and releases say they were applied; the live database was not looked at again on 2 Jan).
- `20261222161332_close_rls_auto_enable_execute`.
- `20261223190000_money_guards` (23 Dec, audit batch 1: stock and return guards, owner-only delete, restore, close and reopen; task 52).
- `20261227090000_return_bill_guards` (27 Dec, batch 2; task 53).
- `20261228090000_refund_stock_rules` (27 Dec 22:13 PKT on Jamal's yes, Release 2 of the review plan; task 55). No entry changed: fingerprints of `entries` and `entry_lines` were the same before and after.

**Known advisor items that are fine to leave:**
- authenticated users can execute the public RPCs (by design);
- Supabase's own `rls_auto_enable` can be executed by anon (Supabase-managed, approved exception);
- leaked-password protection needs a paid plan;
- `profiles.member_read` calls `auth.uid()` per row (tiny table, fix later);
- the "unindexed FK" on `entry_lines` is covered by `lines_entry_idx`.

## 7. What is built and live (main = `c3bd755`, release 2027-01-02a, 2 Jan 2027)

The list below was written on 21 Dec. Later that day and up to 24 Dec these also went live: entry history, a return at its own cost and
the audit fixes (#238), Overview v3 (#241), avatars, focus style, new colours and landing page (#243), loans on the Payables page (#249),
monthly bills (#252), stock and return guards with owner-only delete, close and reopen (#256). Section 9 has the releases from 26 Dec.

- **Shell, auth and onboarding:**
  - sign up, sign in, forgot password, MFA, setup, business switcher, command palette;
  - landing page with real screenshots.
- **Daily:**
  - Quick entry: sale, expense, payment in/out; More covers purchase, sale return, purchase return, transfer, capital in, drawings and loans;
  - Transactions (search, filters including Purchases and Returns);
  - People with photos and statements;
  - Items with opening stock.
- **Books:** receivables and payables ageing, journal, ledger, chart of accounts, profit account, balance sheet, close and reopen books, CSV exports.
- **Overview (redesigned):**
  - main card: net profit, with income, expenses and the chart;
  - side cards: Money you have, To collect (late people first, with days late), Where money went;
  - first run shows a 3-step checklist.
- **Offline:**
  - a service worker built by `src/sw/plugin.ts` from `src/sw/worker.js`, with one cache `shop-pro-v2-<hash>`;
  - new versions show a "Reload" toast and nothing reloads by itself;
  - it replaces any old v1 worker.
- **Photos:** private bucket `avatars` (profile and people), 256 KB, JPEG and WebP.
- **Returns:**
  - Sale return: Dr Sales; stock comes back at average cost (Dr Inventory, Cr COGS); a refund, or the customer's receivable goes down first and the rest becomes their advance.
  - Purchase return: Cr Inventory at average cost, with the refund difference to COGS; a refund, or what we owe the supplier goes down first and the rest becomes their advance to us.
- **Opening stock:** posts `kind: "opening"` with an item (Dr Inventory, Cr Capital), never `stock_adjust`.
- **Audit results (21 Dec):**
  - 6,400 random operations showed no SQL/engine difference, and the accounting rules were reviewed.
  - Fixed: an expired sign-in during sync used to mark valid entries "not saved". They now stay queued.
  - Fixed: a leftover v1 sign-in token hid the landing page. The scripts now check only `sb-iqbkrcgntlaphsjxwtnn-auth-token`.

## 8. Jamal's books right now

- One user and one business exist in prod, with 0 entries as of 21 Dec at 12:30. Setup was done with cash and bank at 0.
- The plan is a fresh start, with no import of old v1 transactions. He enters opening balances:
  - Cash: use the old app's Cash Wallet balance, through Quick entry, More, Capital in, Cash, with the note "Opening balance".
  - UBL: add a bank account named `UBL` first, then use Capital in, Bank, UBL.
  - Subhaan owes Rs 500: People, Add person, Customer, opening 500.
  - Items, with opening stock.
- Home money is **Drawings**, not Expense.
- Small gap: there is no dedicated "opening balance" screen for cash and bank after setup. Capital in gives identical lines (Dr Cash, Cr Capital). Improve this only if testers ask.

## 9. Still to do

1. **Restore test of a backup.** Upload and decrypt are verified (run #11, checksum OK, archive lists `database.dump` and `manifest.json`), and since 27 Dec `restore-test.yml` restores a fresh snapshot of the live database into an empty one every Sunday and compares them (the run on `main` of 27 Dec passed). It uses a key made for that run, so one thing is still unproven: that a published backup file opens with Jamal's own key. That needs his PC, and a full restore there needs Docker Desktop, following `docs/recovery.md`: `verifyRestore` into a new local database named `shop_pro_restore_<hex>`, and never touch prod.
2. **Feedback:** go through the testers' feedback (screenshots and voice notes). Group it, fix it in small PRs, and release in batches.
3. **Cleanup:**
   - remove the 22 old branch-scoped Vercel preview env vars;
   - delete the v1 code at the repo root (waits for Jamal, see "Next step").
4. **When users grow:** custom SMTP, email confirmation and CAPTCHA on sign-up, a paid Supabase plan (leaked-password protection, email templates), and maybe a custom domain.

### Agreed after the full review (26 Dec 2026)

Jamal agreed to these then. Since 2 January 2027 the order is the one under "Next step". Database changes still need his yes each time.

1. **Released 26 Dec (#258):** the open app moves to the new day by itself; phone layout; close books suggests the end of last month; a readable conflict screen; a warning when work waits unsent for two hours, and a request to the browser to keep local data.
2. **Released 27 Dec (#260)** (task 53, migration `20261227090000_return_bill_guards`)**:** returns (same item on two rows, counter return then linked return, return price above the sale), one entry per bill per month, purchase by row total. Also a weekly automatic restore test of the backup (`restore-test.yml`).
   - **Then the full review of 27 Dec and its plan of 11 releases.** Release 1 (#261, app only; live since #262) is out: entries that are refused stay in view, "Synced" is only said when it is true, old forms and old balances no longer overwrite newer work, waiting work is marked on statements, reports and prints, and amounts are no longer cut on a phone. Release 2 is refund and stock rules (task 55, migration `20261228090000_refund_stock_rules`): he said yes to the database and to going live on 27 Dec, 22:11 PKT; the database part is applied and the app part is release 27e (#263, live 22:24 PKT). Release 3 is lighter saves (task 56, app only): he said yes to going live on 27 Dec, 22:26 PKT; it is release 27f.
3. **Screens:** every income category as a button in Quick entry with its usual notes; a shorter Overview that shows Drawings and real cash; an A4 print design for statements and reports; accounting pages grouped in the menu; a switch that hides stock.
4. **Speed and cleanup:** the local store writes only changed rows (done in release 27f, task 56); tag and then remove the v1 code.
5. **New:** part payment on a sale (step 4), WhatsApp reminder (step 8), app icon, and the daily cash count (after the trial).

### Where the review plan stands (27 Dec 2026, night)

The order under "Next step" comes first. On 2 January 2027 Jamal placed what was left of this plan in it; the table shows where.

The full review has a plan of 11 releases. Jamal can open it himself: [Shop Pro: review ki jaanch aur plan](https://claude.ai/artifact/PW38eRDJrGpRyhxnsoQRFc). He chose option A for all six open questions in it. After Release 3 he asked for the rest to go faster, so they are now three batches, each with one full test run and one go-live yes.

| Part | What | State |
| --- | --- | --- |
| Releases 1, 2, 3 | reliability, refund and stock rules, light saving (tasks 54, 55, 56) | live, 27 Dec |
| Release 27g, the first half of batch 1 | screens load beforehand, unfinished forms are kept, one scroll bar style, long lists scroll with the page, named purchase boxes on a phone, keyboard in rows, messages above the New entry bar (task 57) | live, 2 Jan 2027, in release 2027-01-02a |
| Rest of batch 1 | see the list below | after the trial |
| Release 6: new Overview and Quick Entry | pictures are made, nothing is built. Jamal, 27 Dec: "Flhal page redesign se ht kr baki chzin kro" (leave the page redesign for now, do the other things) | after the trial |
| Batch 2: Releases 7 and 8 | motion (rolling digits in 0.3 s), then statements and print | after the trial |
| Batch 3: Releases 9 and 10 | database, sign-in and backup. It has migrations: compare every account, person and item balance on a restored copy before and after. New accounts stay open, with email confirmation, a bot check and a limit on shops | step 3 |
| Batch 3: Release 11 | code health | done in step 2, in `v2-foundation`, not live yet |

What is left of batch 1:

1. Ledger, statement and stock card show the entry's own amount first, the balance under it, on a phone.
2. Transactions on a phone: number, payment method, credit and "waiting" on the second line.
3. Links from Profit, Balance and Overview carry their dates into Ledger, with a way back.
4. Items: a Stock value label, the sale price beside it, Stock in and Stock out.
5. Settings on a phone as a list of sections, with a steady height.
6. Bills: planned beside recorded, and a list of paused and future bills.
7. The same default payment account in every form.
8. Any other small fault seen on the way (cut text, uneven gaps, slow feedback, a button that moves). List anything bigger instead of doing it.

Moved to later: deleting the v1 code (waits for Jamal), folding groups in the chart of accounts, drawing only visible rows in the Journal, keeping the previous version's offline files.

Only Jamal can do these: set the branch rule on `main` again (Settings > Rules > Rulesets, require "v2 app" and "v2 database"), and open a backup file with his own key on his PC.

## 10. Release checklist (every time)

1. Feature or fix PR into `v2-foundation`, CI green, then merge it (Claude may merge into `v2-foundation`).
2. If the release needs a database change: get Jamal's yes, then apply it (section 6) **before** the release PR.
3. Release branch from `v2-foundation`:
   - `git merge -s ours origin/main` (safe because `main` always equals the previous release branch; check with `git diff origin/main origin/release/<previous>` = empty);
   - push it, and also fast-forward `v2-foundation` to it;
   - open the PR into `main` with the REST API.
4. Wait for CI to be green, get Jamal's yes to this release, then Squash and merge.
5. Check that Vercel shows "Deployment has completed" on `main`, then smoke-test the live site.
