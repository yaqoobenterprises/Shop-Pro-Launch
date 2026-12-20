# Task 01 — posting functions, reports and sync (database only)

Read first: `v2/AGENTS.md`, `docs/v2/DATABASE_PLAN.md`, `v2/supabase/migrations/20261220000001_core.sql` (already done; do not edit it, add new migrations).

Deliver:
- `v2/supabase/migrations/20261220000002_helpers.sql`
- `v2/supabase/migrations/20261220000003_posting.sql`
- `v2/supabase/migrations/20261220000004_master.sql`
- `v2/supabase/migrations/20261220000005_reports_sync.sql`
- tests in `v2/tests/*.test.ts`

## 1. Helpers (`private` schema, no grants)

| Function | Behaviour |
| --- | --- |
| `fail(code text, msg text)` | `raise exception using message = msg, hint = code, errcode = 'P0001'` |
| `require_member(org)` | `auth.uid()` null → `auth` "Sign in first". Not an active member → `forbidden` "No access to this business". `not private.mfa_ok()` → `mfa` "Verify your sign-in code". |
| `begin_write(org)` | `require_member`, then `select … from private.counters where org_id = org for update`. Serializes all writes per business. |
| `next_no(org)` | increments `private.counters.next_entry_no`, returns the old value |
| `today(org)` | `(now() at time zone organizations.timezone)::date` |
| `check_date(org, d)` | null → `date` "Choose a date". `d > today` → `date_future` "Dates can't be in the future". `d < 2000-01-01` → `date` "Choose a date after 2000". `d <= lock_date` → `date_locked` "Books are closed through {DD Mon YYYY}". |
| `j_uuid(j, key)` | null/missing/'' → null; not a UUID → `invalid` |
| `j_int(j, key, min, max, msg)` | must be a JSON number with no fraction, within range, else `amount` with `msg` |
| `j_qty(j, key, signed bool)` | JSON number, at most 3 decimals, non-zero, `abs ≤ 9999999.999`, `> 0` unless `signed`; else `qty` "Enter a quantity" |
| `rs(paisa)` | `'Rs ' || to_char(paisa / 100.0, 'FM999,999,999,990.00')` |
| `role_acct(org, role)` | account id for a role (fails `setup` if missing) |
| `money_acct(org, id)` | account must have role `cash` or `bank`, else `money_account` "Choose cash or a bank account" |
| `person_of(org, id, kind)` | missing or wrong kind → `person` "Choose a {kind}" |
| `item_of(org, id)` | missing → `item` "Choose an item" |
| `bal(org, account, person, date, no, entry)` | `sum(debit − credit)` of lines for that account (and person, when given) where `(date, entry_no) < (date, no)` **or** `entry_id = entry`. Debit-positive. |
| `item_state(org, item, date, no, entry, out qty, out value, out last_cost)` | over lines on the `inventory` account for the item, same position rule as `bal`: `qty = sum(qty)`, `value = sum(debit − credit)`, `last_cost = debit/qty` of the latest line with `qty > 0 and debit > 0` |
| `unit_cost(...)` | `value/qty` when `qty > 0`, else `last_cost`, else 0 (numeric) |
| `issue_cost(e, item, q)` | cost of taking `q` out: if on-hand `qty > 0 and q >= qty` → `value + round((q − qty) × unit)`; else `round(q × unit)`; never below 0 |
| `put(e, account, person, item, qty, dr, cr)` | inserts one line copying `org_id, entry_id, entry_no=e.no, date=e.date`; skips when `dr = 0 and cr = 0 and (item is null or qty = 0)` |
| `lines_hash(entry)` | md5 of the entry's lines in a stable order |
| `entry_json(entry)` | `to_jsonb(entry) || {lines: [...]}` |
| `replay(org, key, fn, hash)` / `remember(...)` | read/write `private.requests`. Same key + same hash → return stored result. Same key + different hash → `idempotency` "This request was already used". |

## 2. `private.derive(entry_id, touch bool)` — lines from input

Deletes the entry's lines and writes new ones from `entries.input`. Sets `entries.amount`. If `touch` and `lines_hash` changed, or amount changed, update the entry row (this bumps `version` and logs a sync change). `A` = amount, `P` = person, `M` = money account.

| Kind | Input | Lines |
| --- | --- | --- |
| `sale` | `items?: [{item_id, qty, unit_price}]`, `amount?`, `income_account_id?` (required with `amount`, type income), `money_account_id?`, `person_id?` (customer) | Per item: Cr item's income account `round(qty × unit_price)`; Dr `cogs` / Cr `inventory` (item, `−qty`) at `issue_cost`. Plus Cr income `amount` if given. Total `T` must be > 0 (`amount` "Enter an amount"). Debit side: `M` → Dr M `T`. No `M` → person required (`person` "Choose a customer for a credit sale"); `adv = −bal(customer_advance, P)`; Dr customer_advance `min(T, max(adv,0))`, Dr receivable the rest (both with P). |
| `purchase` | `items: [{item_id, qty, unit_cost}]` (≥1), `money_account_id?`, `person_id?` (supplier) | Dr inventory per item `round(qty × unit_cost)` with `+qty`. Credit side `T`: `M` → Cr M. Else supplier required; `adv = bal(supplier_advance, P)`; Cr supplier_advance `min(T, max(adv,0))`, Cr payable rest. |
| `expense` | `amount`, `expense_account_id` (type expense, role null), `money_account_id?`, `person_id?` (supplier) | Dr expense `A`; credit side as purchase |
| `receive` | `amount`, `money_account_id`, `person_id` (customer) | Dr M `A`; `due = bal(receivable, P)`; Cr receivable `min(A, max(due,0))`, Cr customer_advance rest |
| `pay` | `amount`, `money_account_id`, `person_id` (supplier) | `due = −bal(payable, P)`; Dr payable `min(A, max(due,0))`, Dr supplier_advance rest; Cr M `A` |
| `transfer` | `amount`, `from_account_id`, `to_account_id` (both money, different) | Dr to, Cr from |
| `owner_in` / `owner_out` | `amount`, `money_account_id` | Dr M / Cr capital · Dr drawings / Cr M |
| `loan_in` / `loan_out` | `amount`, `money_account_id`, `person_id` (lender) | Dr M / Cr loan (P) · Dr loan (P) / Cr M |
| `stock_adjust` | `item_id`, `qty` (signed), `unit_cost?` | `qty > 0`: value `round(qty × (unit_cost ?? unit_cost()))`, Dr inventory (+qty) / Cr cogs. `qty < 0`: value `issue_cost`, Dr cogs / Cr inventory (qty). |
| `opening` | either `item_id, qty (>0), unit_cost` → Dr inventory / Cr capital; or `account_id, person_id?, amount, side?` (`dr`/`cr`, default account's normal) → account vs capital | Account may not be income, expense, or role capital/profit/inventory/cogs (`account` "Opening balances are for assets, liabilities and equity"). Control account needs a person of its `control` kind; other accounts must have none. |
| `journal` | `lines: [{account_id, person_id?, debit, credit}]`, 2–60 lines | Each line exactly one side > 0. Inventory role forbidden (`account` "Use a stock adjustment for inventory"). Control/person rule as opening. Unbalanced → `unbalanced` "Debits and credits differ by {rs}". |
| `close` | never derived | |

All amounts: `j_int(…, 1, 99999999999, 'Enter an amount')`; prices/costs allow 0.

## 3. Re-derivation and checks

`private.rebuild(org, from_date, from_no, persons uuid[], items uuid[], edited uuid)`: for every non-deleted, non-close entry with `(date, no) >= (from_date, from_no)` and (`person_id = any(persons)` or `item_ids && items` or `id = edited`), in `(date, no)` order: `derive(id, id <> edited)`.

`private.check_people(org, persons)`: per person and control account, sum each entry's lines in the account's normal direction, running total in `(date, entry_no)` order. First negative → `below_zero` "{Person}'s {account in lower case} would go below zero on {DD Mon YYYY}".

## 4. Write RPCs (`public`, `security definer`, grant to authenticated)

All take `p_org uuid` first and return `jsonb`.

- `post_entry(p_org, p)` — `p = {id, kind, date, memo?, input, device_id?}`. Idempotent by `id` (hash of `p`). `kind = 'close'` → `kind`. Check date, memo ≤ 200. Archived account/person/item referenced → `archived` "{name} is archived". Insert with `next_no`, `person_id`/`item_ids` taken from input. `rebuild(date, no, [person], items, id)`, `check_people`. Return `entry_json`.
- `update_entry(p_org, p)` — `p = {id, op_id, version, date, memo, input}`. Idempotent by `op_id`. Missing/deleted → `not_found` "This entry no longer exists". Close → `locked` "Reopen the books to change a closing entry". `version` differs → `conflict` "Changed on another device". Old and new dates must both pass the lock check. Kind cannot change. Archived refs allowed only if the old input already used them. Rebuild from the earlier of old/new position, persons and items = old ∪ new.
- `delete_entry(p_org, p_id, p_version, p_op_id)` — soft delete (`deleted_at`), remove its lines, rebuild from its position, `check_people`.
- `restore_entry(p_org, p_id, p_op_id)` — undo of delete; lock check; re-derive and rebuild.
- `close_books(p_org, p_through, p_op_id)` — `through` > lock date and ≤ today. New `close` entry dated `through`: per income/expense account, its balance through that date (all lines, earlier closes included) moved to zero; net to the `profit` account (Cr profit for profit, Dr for loss). Insert `closings`, set `organizations.lock_date`.
- `reopen_books(p_org, p_op_id)` — latest closing: soft-delete its entry and lines, delete the closing, lock date = previous closing or null. None → `not_closed` "Books are not closed".

## 5. Master data (`…0004_master.sql`)

- `create_organization(p_name, p_owner_name)` → org id. Needs `auth.uid()` and `mfa_ok`. Creates org, counter, owner membership, profile if missing, and the chart: core accounts (codes and names exactly as `CORE` in the prototype `src/js/10-engine.js`, roles cash/receivable/supplier_advance/payable/customer_advance/loan/capital/drawings/profit with `is_system`), plus `1200 Inventory` (role inventory, system), `5000 Cost of goods sold` (role cogs, system), and the starter chart from `starterChart()` (1010 Bank account role bank, 4010 Sales, 4020 Service income, 4900 Other income, 5010 Purchases, 5020 Rent, 5030 Salaries & wages, 5040 Electricity & utilities, 5050 Transport, 5060 Repairs & maintenance, 5900 Other expenses). `normal`: dr for asset/expense and drawings, cr otherwise.
- `save_person(p_org, p)` — insert or update by client `id`. Name 1–60, unique per kind (`name_taken` "A {kind} called {name} already exists"). Kind can't change once the person has lines. Archive only when every control balance is 0 (`has_balance` "Settle {name}'s balance before archiving").
- `save_account(p_org, p)` — insert or update. On insert `type` required; `bank: true` → role bank, asset. Code: next free in its range (bank 1001–1099, asset 1200–1999, liability 2000–2999, equity 3000–3999, income 4000–4999, expense 5000–5999), `codes_full` when none. Name unique. `is_system` accounts can't be archived. Asset/liability/equity archive only at zero balance. Keep at least one active income and one expense account.
- `save_item(p_org, p)` — name unique, sku unique when set, `income_account_id` must be income; archive only when quantity on hand is 0.
- `save_organization(p_org, p)` — owner only: name, phone, address, fy_start_month.
- `save_profile(p)` — own row: name, photo_path.

## 6. Reports and sync (`…0005_reports_sync.sql`, `security definer`, `stable`, `require_member`)

- `account_balances(p_org, p_to)` → account_id, code, name, type, role, debit, credit, balance (normal direction).
- `person_balances(p_org, p_to)` → person_id, account_id, balance (normal direction), non-zero only.
- `profit_and_loss(p_org, p_from, p_to)` → account_id, code, name, type, role, amount; excludes `close` entries.
- `ledger(p_org, p_account, p_person, p_from, p_to)` → first row is the opening balance (entry_id null), then lines with running balance. `p_account` null + `p_person` → all control lines of that person, debit-positive.
- `ageing(p_org, p_role, p_to)` (`receivable` or `payable`) → person_id, total, d0_30, d31_60, d61_90, d90_plus. FIFO: payments clear the oldest charges, so what is outstanding is the newest charges.
- `stock_on_hand(p_org, p_to)` → item_id, qty, value, unit_cost.
- `stock_card(p_org, p_item, p_from, p_to)` → opening row, then movements with running qty and value.
- `pull_changes(p_org, p_after bigint, p_limit int default 500)` → `{cursor, more, organization, accounts, people, items, entries}` where entries carry lines. Latest row state only; `p_limit` capped at 1000.

## 7. Tests (all must pass)

Write one fixture helper that creates two users and two businesses. Then prove:

1. Every kind posts the exact lines in §2 (one test per kind, exact paisa).
2. Credit sale uses advance first; receipt settles dues then the rest becomes an advance; same for suppliers.
3. Backdated receipt before a credit sale: editing dates re-splits later entries correctly.
4. Inventory: buy 10 @ 100.00, buy 10 @ 130.00, sell 15 → COGS 1,725.00; sell remaining 5 → COGS exactly the remaining value; stock value 0.
5. Selling with no stock: allowed, negative quantity, cost from last purchase.
6. Delete then restore returns the same balances. Deleting a credit sale turns a later receipt into an advance.
7. Journal that takes a person's receivable below zero is rejected and nothing is saved.
8. Lock date: posting, editing and deleting on or before it fail; `close_books` zeroes income and expense, profit account equals net profit; `reopen_books` reverses it.
9. Idempotency: same `id` posted twice → one entry; same `op_id` with a different payload → `idempotency`.
10. Version conflict on update.
11. Future date and date-before-2000 rejected.
12. Security: user B can't read or write business A (tables and RPCs); a user with a verified factor at `aal1` is refused; direct `insert` into `entries` as `authenticated` fails; `anon` can execute nothing.
13. `pull_changes` returns re-derived later entries with bumped versions after a backdated edit.
14. Trial balance (from `account_balances`) always nets to zero after a random mix of 300 entries.
