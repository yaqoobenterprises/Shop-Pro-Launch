# Task 07: Items, the books pages, results and Settings

Start after PR 06 is merged. Branch: `v2/07-books`, one PR into `v2-foundation`. Write `tasks/07-design.md` first.

Read first: `v2/AGENTS.md`, `v2/DESIGN.md`, the task 06 rules in §0 of `tasks/06-daily.md` (they apply here unchanged), and `v2/prototype/src/js/65-items.js`, `70-books.js` and `80-settings.js`.

This is the last screens task. After it, Shop Pro is complete for one shop. Keep it complete but add nothing beyond this list.

## 1. Items (`/items`, one item at `/items?id=<uuid>`)
Follow `65-items.js`.
- **List:**
  - A `KpiStrip`: Stock value (engine `stockOnHand`), Items, Out of stock (count of items with qty ≤ 0).
  - Search, then a table: Item, On hand (qty and unit), Avg cost (Rs), Sale price (Rs), Value (Rs).
  - "Add item" is the primary button. The task 06 item drawer gains unit, sale price, note and Archive/Restore.
- **Item page:**
  - Figures: On hand, Avg cost, Value, Sale price.
  - Actions: Sell (→ `/entry?kind=sale&mode=items&item=<id>`), Buy (purchase), and **Adjust stock**.
  - The **stock card** (engine `stockCard`) with Date, No, Details, In, Out, Balance and Value, for a period, with CSV.
- **Adjust stock drawer:** a `stock_adjust` entry with the item, qty change (+ or −, integer `qtyMilli`), unit cost for increases (defaults to avg cost), date and reason. Show the resulting qty and value before posting, computed by the engine. Below-zero stock shows the engine's error under qty.

## 2. Receivables and Payables (`/receivables`, `/payables`)
One component with two modes, following `70-books.js`.
- **`KpiStrip`:**
  - Total due.
  - Over 30 days (`neg` when above 0).
  - Advances: received for receivables, paid for payables.
- **Ageing table** (engine `ageing`, as of a date picker, default today):
  - Columns: Customer or Supplier, 0–30, 31–60, 61–90, 90+, Total, Oldest (days).
  - Sorted by total.
  - The row opens the person.
  - A "Receive" / "Pay" ghost button per row goes to `/entry` with the person and the full due prefilled.
- **Advances:** a small table of people with advances.

## 3. Journal (`/journal`)
- **List:** entries for a period, newest first, in classic journal form.
  - Each entry shows its date, the entry no (L.F. column), and its lines: debit lines first, then "To …" credit lines indented, with Debit (Rs) and Credit (Rs).
  - Pending entries show the clock.
  - Search and period are in the query string.
  - Clicking an entry opens the task 06 edit drawer, or the journal drawer for `journal` kind.
  - CSV export: one row per line, using the 06 CSV helper.
- **New journal entry** ("New journal entry" button, and `/journal?new=1`): a `Drawer lg` with date, note, and line rows (account `Picker`, person `Picker` when the account is a control account, Debit, Credit) and "Add line".
  - Live totals show Debit, Credit and the difference.
  - "Post" stays disabled until the entry balances and has ≥ 2 lines. The engine still validates.
  - Editing a journal entry uses the same drawer, with Delete.
  - The task 06 post rules (lock, Undo and errors) apply.

## 4. Ledger (`/ledger?account=<id>&person=<id>&from=&to=`)
- Account `Picker`, plus a person `Picker` when it is a control account, and a period.
- **Figures:** Opening balance, Debits, Credits and Closing balance, with Dr/Cr shown as words after the amount.
- **Table** (engine `ledger`): Date, Particulars, Entry, Debit (Rs), Credit (Rs), Balance (Rs) with Dr/Cr. Virtualised above 200 rows. The row opens the entry.
- CSV and Print.

## 5. Chart of accounts (`/accounts`)
- Accounts grouped by type (Assets, Liabilities, Equity, Income, Expenses): Code, Name and Balance (as of today), with a group subtotal. Archived accounts are hidden behind "Show archived".
- **Add account** (`Drawer`): name, plus either type or "Bank account" → `save_account`. Show the code the server assigns after sync, not a guessed one.
- **Rename and Archive/Restore** for non-system accounts. System accounts show a lock icon with "Built-in account" and cannot be archived.
- The row opens the ledger.

## 6. Profit account (`/profit`) and Balance sheet (`/balance`)
- **Profit account** (engine `profitAndLoss` for the period):
  - Income accounts, then Total income.
  - Expenses, including cost of goods sold, then Total expenses.
  - Net profit or Net loss on the final row (double rule, `neg` if a loss).
  - Each line shows its share of the total.
  - The row opens the ledger.
  - CSV and Print.
- **Balance sheet** (engine `accountBalances` as of a date):
  - Assets on one side. Liabilities, then Equity (capital, drawings, and the profit to date as "Profit this period"), on the other.
  - Totals on both sides.
  - Below 1024 px the two sides stack.
  - It must balance to the paisa. If it ever doesn't, show "The books don't balance by Rs X. Contact support" in `neg`, and fail a test. Never hide the difference.
  - CSV and Print.
- **Pending entries:** both pages show the "Includes N pending entries" note when pending entries are included.

## 7. Settings (`/settings`, a `Dialog xl` over the current page as in the prototype)
Tabs use Radix Tabs, and the URL is `/settings?tab=…`.
1. **Profile:** your name (`save_profile`) and email (read-only).
2. **Business:** name, phone, address and financial year start month (`save_organization`, using the fields the RPC accepts).
3. **Security:**
   - **Two-step verification:** enrol shows the QR code and the secret, then verifies a code. Remove asks for a current code first.
   - **Change password:** current password, then new (8+).
   - Use the existing `Auth` methods, adding `unenrollTotp` and `changePassword` with tests.
4. **Books:**
   - "Books closed through 30 Sep 2026" or "Books are open".
   - **Close books:** date picker, then a confirm "Close the books through 31 Dec 2026? Entries on or before this date can't be added or changed."
   - **Reopen:** a confirm.
   - Both are online-only (task 04 hooks). Offline, show "Connect to the internet to close or reopen the books" with the button disabled.
5. **Data:**
   - "Download backup": a JSON of this business's synced rows from the local store, named `shop-pro-<business>-<date>.json`. This is the user's own copy; there is no restore in the app.
   - "Export journal (CSV)".
6. **Appearance:** theme (Light / Dark / System).

No sample shop and no restore-from-backup. Those were prototype-only.

## 8. Tests
**Unit / component:** exact paisa, and the engine fixture with ≥ 3 months of entries.
1. Items:
   - Stock value equals `stockOnHand`.
   - Adjust stock +2.5 at Rs 120 adds `30000` paisa to inventory.
   - Adjusting below zero shows the engine error.
   - The stock card balance after each row matches the engine.
2. Ageing: an invoice 30 days old is in 0–30, 31 days old is in 31–60, and 90 vs 91 days likewise. Totals equal the receivable control balance. "Receive" prefills the person and amount.
3. Journal:
   - Post is disabled until balanced.
   - A 3-line journal (Dr Rent 5,000; Dr Electricity 1,500; Cr Cash 6,500) posts the exact lines.
   - A control-account line requires a person.
   - Edit and delete work.
4. Ledger: opening balance plus period debits minus credits equals closing, checked for an asset and a liability account. Running balances match the engine `ledger`.
5. Accounts: add a bank account (code assigned by the server after sync), rename, archive, and a system account can't be archived. Subtotals equal `accountBalances`.
6. Profit account totals equal `profitAndLoss`. **Balance sheet balances** for the fixture at 5 different dates, including right after a close and after a reopen.
7. Settings:
   - Profile and business saves are queued and synced.
   - Close and reopen are online-only. After a close, a backdated post is rejected with "Books are closed through …", and it shows in the task 05 rejected list.
   - The backup JSON contains only this business's rows.
   - MFA enrol and remove, and change password, call the right auth methods and show errors in place.

**Live (`test:live`):** enrol TOTP in Settings (generate the code in the test from the secret), sign out, sign in, the `/mfa` step passes, and the books open.

**Screens:** Items, an item page with the adjust drawer, Receivables, Journal with the new-entry drawer, Ledger, Chart of accounts, Profit account, Balance sheet, and Settings (Business, Security, Books). Shoot each at 1366×768 and 1920×1080, light and dark, with axe and no serious issues.

## Size
Initial JS is 240.6 KB of the 250 KB limit after task 06. Every new page must be a lazy chunk. Nothing from this task may enter the initial bundle; report both size numbers.

## Done when
All gates pass, `test:live` passes locally and in CI, the PR has the screenshots and the report, and every nav item opens a real page. No placeholder pages remain.
