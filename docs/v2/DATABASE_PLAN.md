# Shop Pro v2 — database plan

Status: approved · 20 Dec 2026 · Task files hold the exact signatures and win where they differ · Owner: Jamal Yaqoob

v2 is a clean rebuild of Shop Pro from the approved prototype (`shop-pro-prototype.zip`) and the UI/UX plan. It uses **one new Supabase project** with one accounting model. The current project and its data are not touched. v2 starts with empty books (no data migration).

Scope for v2.0: double-entry books (as in the prototype), **inventory with perpetual average cost**, and **offline + desktop (Tauri)**. Out of scope: Urdu, AI accountant, multiple users per shop beyond the owner (the schema allows it later).

## 1. Principles

1. **The database is the authority.** Clients never insert journal lines. They call posting functions; PostgreSQL derives, validates and stores the lines in one transaction.
2. **Money is `bigint` paisa.** Quantities are `numeric(14,3)`. No floats anywhere.
3. **Every entry balances.** A deferred constraint trigger rejects any entry whose debits ≠ credits at commit.
4. **Quick entries store their input.** Lines are a pure function of the input plus balances at that date, so edits stay correct (same rule as the prototype engine).
5. **Idempotent writes.** Every write carries a client-generated UUID and idempotency key; a retry returns the first result.
6. **Tenant isolation in RLS.** Every row has `org_id`; access requires active membership and MFA (aal2), as in the current app.

## 2. Tables

All tables have `org_id uuid not null`, `created_at timestamptz default now()`, `updated_at timestamptz`, and `version int default 1` (for sync).

| Table | Key columns | Notes |
| --- | --- | --- |
| `organizations` | `id`, `name`, `currency` ('PKR'), `timezone` ('Asia/Karachi'), `fy_start_month` (7), `lock_date date`, `phone`, `address` | One per business |
| `members` | `org_id`, `user_id`, `role` ('owner','staff'), `active` | RLS source of truth (replaces the three identity tables of v1) |
| `profiles` | `user_id`, `name`, `photo_path` | Photo in Storage bucket `avatars` |
| `accounts` | `id`, `code int`, `name`, `type` (asset, liability, equity, income, expense), `normal` ('dr','cr'), `role` (see below), `control` (customer, supplier, lender, null), `is_system`, `archived_at` | `unique (org_id, code)`, `unique (org_id, lower(name))` |
| `people` | `id`, `name`, `kind` (customer, supplier, lender), `phone`, `note`, `photo_path`, `archived_at` | `unique (org_id, kind, lower(name))` |
| `items` | `id`, `sku`, `name`, `unit`, `sale_price bigint`, `income_account_id`, `track_stock bool`, `archived_at` | Inventory catalogue |
| `bills` | `id` (client-made), `name`, `expense_account_id`, `person_id` (a supplier, or null), `amount bigint` (null = changes every month), `due_day` 1–28, `starts_on` (a month's first day), `next_amount`, `next_from`, `note`, `archived_at` | Monthly bills (added 22 Dec 2026). A reminder only, saved with `save_bill`; recording one posts an ordinary `expense` whose input has `bill_id` and `bill_month` ("2026-12"). `unique (org_id, lower(name))` among active bills |
| `entries` | `id uuid` (client-made), `no bigint` (server-assigned), `date date`, `kind` (enum §4), `memo`, `input jsonb`, `idempotency_key`, `device_id`, `created_by`, `deleted_at` | `unique (org_id, no)`, `unique (org_id, idempotency_key)` |
| `entry_lines` | `id`, `entry_id`, `line_no`, `date` (copied from entry), `account_id`, `person_id`, `item_id`, `qty numeric(14,3)`, `debit bigint`, `credit bigint` | `check ((debit > 0) <> (credit > 0))`, both ≥ 0 |
| `entry_items` | `entry_id`, `line_no`, `item_id`, `qty`, `unit_price bigint` | Item rows of a sale or purchase input |
| `closings` | `id`, `through date`, `entry_id` | One closing entry per close; `lock_date` = latest `through` |
| `sync_changes` | `org_id`, `table_name`, `row_id`, `version`, `changed_at`, `deleted` | Append-only change feed for offline pull |

**Account roles** (system accounts every org gets, codes as in the prototype): `cash` 1000, `bank` 1010+, `receivable` 1100, `supplier_advance` 1150, `inventory` 1200, `payable` 2100, `customer_advance` 2150, `loan` 2200, `capital` 3000, `drawings` 3100 (normal dr), `profit` 3200, `cogs` 5000. Builders find accounts by role, never by hard-coded id.

**Indexes:** `entry_lines (org_id, account_id, date)`, `entry_lines (org_id, account_id, person_id, date)`, `entry_lines (org_id, item_id, date)`, `entries (org_id, date, no)`, `sync_changes (org_id, changed_at)`.

## 3. Posting functions (RPC)

All are `security definer`, `set search_path = ''`, check membership + aal2, and run in one transaction.

| Function | Does |
| --- | --- |
| `post_entry(p_org, p)` | Validates and inserts a new entry; derives lines; assigns `no`; returns the entry with lines. Idempotent by key. |
| `update_entry(p_org, p)` | Replaces input/memo/date (edit in place, as approved); re-derives lines. Rejects if `version` changed (conflict). |
| `delete_entry(p_org, p_id, p_version, p_op_id)` | Soft-deletes (`deleted_at`) and removes its lines; later dependent entries are re-derived. |
| `close_books(p_org, p_through, p_op_id)` | Posts the closing entry (income and expense → Profit account), sets `lock_date`. |
| `reopen_books(p_org, p_op_id)` | Removes the latest closing entry, moves `lock_date` back. |
| `add_person`, `update_person`, `add_account`, `update_account`, `add_item`, `update_item` | Same validation as the prototype engine (names unique, core accounts cannot be archived, balance must be zero to archive). |

Read functions (all `stable`, RLS-safe): `account_balance(account, from, to, person)`, `trial_balance(to)`, `balance_sheet(to)`, `profit_and_loss(from, to)` (excludes closing entries), `ledger(account, person, from, to)` with running balance, `ageing(account, to)` (FIFO, buckets 0–30/31–60/61–90/90+), `stock_card(item, from, to)`, `stock_on_hand(to)`.

### Validation (same rules as the prototype engine)

- Date valid, not in the future in the org's time zone, after `lock_date`.
- Amount 1 … 99,999,999,999 paisa.
- Cash and bank side must be an account with role `cash` or `bank`; category must be income or expense; person kind must match the entry kind.
- Control accounts require a person of the matching kind; other accounts forbid one.
- After posting, no person balance on a control account may go below zero, checked in date order.

### Re-derivation on edit or delete

Payment splits and stock cost depend on earlier entries. When an entry is created, edited or deleted with date D, the function re-derives **only the affected chain**: later entries for the same person (dues and advances) and later entries for the same items (average cost), in date then `no` order. This keeps the prototype's "edit freely" behaviour correct without rebuilding the whole book.

## 4. Entry kinds and their lines

Same as the prototype, plus inventory. `A` = amount, `P` = person.

| Kind | Debit | Credit |
| --- | --- | --- |
| `sale` (cash/bank) | Cash/Bank A | Income account A |
| `sale` (credit) | Customer advance (up to available), Receivable·P (rest) | Income account A |
| `sale` with items | as above for the total | Item income accounts per line; **plus** Dr COGS / Cr Inventory at average cost × qty |
| `purchase` (stock, new) | Inventory per item at its cost | Cash/Bank, or Supplier advance then Payable·P |
| `expense` | Expense account A | Cash/Bank, or Supplier advance then Payable·P |
| `receive` | Cash/Bank A | Receivable·P up to due, Customer advance·P (rest) |
| `pay` | Payable·P up to due, Supplier advance·P (rest) | Cash/Bank A |
| `transfer` | To account | From account |
| `owner_in` / `owner_out` | Cash/Bank / Drawings | Capital / Cash/Bank |
| `loan_in` / `loan_out` | Cash/Bank / Loan·P | Loan·P / Cash/Bank |
| `stock_adjust` (new) | Inventory or COGS (loss) | COGS (gain) or Inventory | 
| `opening` | Account or person side | Capital |
| `journal` | Lines as entered (validated) | |
| `close` | Each income account; Profit if loss | Each expense account; Profit if profit |

**Inventory method:** perpetual, weighted average cost per item, recalculated in date order. Selling more than on hand is allowed (stock goes negative and is flagged), because shops record sales before purchases; the cost then uses the last known average. Gross profit = Sales − COGS; net profit = gross profit − operating expenses.

## 5. Offline and desktop (Tauri)

- **Local store:** SQLite (Tauri `plugin-sql`) on desktop, IndexedDB in the browser, with the same tables as the server for `accounts`, `people`, `items`, `entries`, `entry_lines`, plus `outbox`.
- **Writing offline:** the client builds the entry with a UUID and idempotency key and runs the shared TypeScript engine to show provisional lines and balances. The entry is marked **Pending** (no number yet) and queued in `outbox`.
- **Sync up:** the outbox is flushed in order with `post_entry` / `update_entry` / `delete_entry`. The server re-derives the lines; the client replaces its provisional copy with the server's. Retries are safe (idempotency key).
- **Sync down:** the client pulls `sync_changes` after its last cursor `(changed_at, row_id)` and upserts rows.
- **Conflicts:** if `version` differs, the server copy wins; the client keeps the user's version as a draft and shows "Changed on another device".
- **Rules shown in UI:** Pending entries show a clock icon and no entry number; reports show "Includes N pending entries" until synced. Closing books and editing locked periods require a connection.

## 6. Security

- RLS on every table: `org_id in (select org_id from members where user_id = auth.uid() and active)`. Write policies deny direct `insert/update/delete` on `entries` and `entry_lines`; only RPCs write.
- MFA (aal2) required for all RPCs, reusing the v1 pattern.
- RPCs `security definer`, `search_path = ''`, granted to `authenticated` only.
- No secret keys in the client. Storage bucket `avatars` is private with signed URLs.

## 7. Reliability and performance

- Deferred constraint trigger `entries_balanced` checks Σdebit = Σcredit per entry at commit.
- Trigger `prevent_truncate` on `entries` and `entry_lines` (kept from v1).
- Balances come from indexed sums over `entry_lines`. If an org passes ~200k lines, add a `daily_balances` table maintained by the posting functions.
- Backups: Supabase point-in-time recovery on the paid plan plus a scheduled nightly `pg_dump` to Storage, and a **restore rehearsal before launch** on a scratch project.

## 8. Shared code

`packages/engine` (TypeScript) holds the money helpers, entry builders, validation, and report maths ported from the prototype's `00-util.js` and `10-engine.js`. It is used by the client for provisional offline results. The SQL functions implement the same rules; one shared fixture suite (`engine.fixtures.json`) runs against both the TypeScript engine (Vitest) and the SQL (PGlite) so they cannot drift.

## 9. Order of work

1. SQL schema, RLS and posting functions with PGlite tests — **Claude**.
2. `packages/engine` port with Vitest tests and shared fixtures — **Claude**.
3. `AGENTS.md` for v2 — **Claude**.
4. App scaffold, tokens, 16 components, screens from the prototype — **Codex**.
5. Inventory screens (Items, item stock card, items on Sale and Purchase in Quick entry) — **design needed first**: Claude adds them to the prototype, then Codex builds.
6. Offline outbox and sync, Tauri shell — **Codex**, following §5.
7. Local Supabase in Docker, full test run, restore rehearsal — **Codex + Docker**.

## 10. Acceptance checks

- Every PGlite test passes: balanced entries, idempotent retry, edit re-derivation, closing, RLS isolation between two orgs, MFA required.
- On the sample shop fixture: trial balance equal, balance sheet difference 0, ageing and P&L equal to the prototype's numbers.
- Offline: post 20 entries offline, reconnect, all sync once with no duplicates and identical balances.
- Restore rehearsal completed and timed.

## Open questions

- Should a sale with items allow selling below cost without a warning? Proposed: warn, allow.
- Should staff users ever exist in v2.0? Proposed: owner only; the `members.role` column is ready for later.
