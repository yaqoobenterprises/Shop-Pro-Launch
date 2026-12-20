# Task 06: Overview, Quick entry, Transactions and People

Start after PR 05 is merged. Branch: `v2/06-daily`, one PR into `v2-foundation`. Write `tasks/06-design.md` first.

Read first: `v2/AGENTS.md`, `v2/DESIGN.md`, `v2/src/engine/README.md`, `v2/src/data/README.md`, and in `v2/prototype/src/js/60-daily.js`: `freshQ`, `formHTML`, `itemsHTML`, `V.overview`, `V.transactions`, `V.people` and `V.person`. The prototype decides **what** each screen holds and how it behaves. DESIGN.md decides how it looks. The v2 engine decides every number.

This is the task that makes Shop Pro usable for daily work. Quality matters more than speed: if it is too big, say so in the report instead of cutting corners.

## 0. Rules for every screen
- **Numbers come only from the engine** (`src/engine/reports.ts` and `Book`). No screen adds up lines itself. If a figure needs a new report function, add it to the engine with a test, not to the component.
- **One `describeEntry(book, entry)` helper** in `src/app/describe.ts` returns `{ title, who, sub, flow: 'in' | 'out' | 'none', amount }` for every kind. It is used by Overview, Today, Transactions and the person statement. It has a test for each of the 14 kinds.
- Money uses `formatMoney` (DESIGN.md §4): `+` / `−` in plain ink, and colour only for loss, overdue and errors. Dates use `20 Dec 2026`. Quantities use the engine's qty helpers, never floats.
- **Pending entries:** a clock icon instead of the number, with the label "Waiting to sync" for screen readers. Every report card that includes them shows "Includes 3 pending entries".
- **Page state** (period, filters, search, kind) lives in the query string (task 05 router), so Back and reload keep it. Defaults: the period is this month (Asia/Karachi) and the Quick entry kind is Sale.
- **Live updates** come from `useBook` selectors: nothing jumps. A newly arrived or posted row gets a soft `accent-soft` highlight that fades over 1 s (off under reduced motion). Numbers never count up.

## 1. Quick entry (`/entry`)
Same layout as the prototype: the form card on the left and the "Today" card on the right. Below 1024 px they stack.

- **Kinds:** a `Segmented` control with Sale, Expense, Payment in and Payment out, plus a "More" `Menu`: Purchase, Transfer, Capital in, Drawings, Loan in, Loan repaid. The prototype's `ownerIn` maps to `owner_in`, and so on. The "Journal entry" header button links to `/journal?new=1` (built in task 07).
- **Fields per kind** follow `formHTML`: amount (big `AmountInput`, calculator expressions shown as "= 1,550" until blur), income or expense account `Picker` with the 4 most-used accounts as chips, Cash/Bank/Credit `Segmented`, bank account, person `Picker` with its due hint, date (`DateInput`), and note.
- **Credit** shows only for sale, expense and purchase.
- **Due hints:** "Due Rs 4,500" is a link that fills the amount. "Advance Rs 2,000 applied first" is a hint.
- **Items mode:** sale ("Sell items" ↔ "Amount only") and purchase use item rows (item `Picker` showing stock on hand, qty, price or cost, row total, remove) with "Add item" and a total. A new row's price comes from the item's sale price, or for purchases from the average cost. Quantity goes to the engine as integer `qtyMilli` through the existing parser (at most 3 decimals). Totals come from the engine, not from `qty * price` in the component.
- **"New item"** in the item picker opens a small `Drawer`: name, unit, and sale price → `save_item`. Task 07 adds the full Items screen.
- **"New person"** in the person picker opens the same Add person drawer as §4.
- **Journal preview:** a collapsible "Journal" row shows the debit and credit lines this draft would post, with "Dr Rs X = Cr Rs X". It is computed by the **same engine derivation** as posting, on a throwaway copy, as of the entry date and excluding the entry being edited. Never re-implement the posting rules.
- **Post** (`Enter` posts when focus is in the form, not inside an open picker):
  1. The button shows a spinner inside and is locked. A double click or double Enter can never post twice: guard by a stable draft id made when the form opens, and reuse it on retry.
  2. Engine validation errors (`EngineError` with a `field`) show under that field. Typed input is never lost.
  3. On success the form resets to the same kind and date, and focus returns to the amount. The entry appears at the top of Today (pending clock until confirmed). A toast says "Sale · Rs 490" with **Undo** for 5 s.
  4. **Undo** calls `remove(id)` through the data layer and toasts "Undone". It works offline. Only that entry is affected.
- **Today card:** Income, Expenses and Net for today (Net red only when below zero), then today's entries newest first. Clicking an entry opens the edit drawer.
- **Edit drawer** (`Drawer lg`): the same form filled from the entry, with Delete (confirm "Delete entry #482?"), Cancel and Save. Save calls `update`. A `conflict` reopens with the server version and the message "Someone else changed this entry. Your changes are kept below". The user's draft stays visible to copy from. Delete then toasts with Undo (`restore`).
- **Rejected entries:** task 05's `onReview(op_id)` opens this drawer with the user's rejected draft and the server message above the form (e.g. "Books are closed through 30 Sep 2026"). Two actions: "Post again" (a new request after the user fixes it) and "Discard" (removes the rejected outbox item; confirm first). Add `discardRejected(op_id)` and `retryRejected(op_id, draft)` to the data layer if missing, each with a test. A discard must never touch a committed entry.

## 2. Overview (`/overview`)
Follow `V.overview`, with these changes:
- **Header:** title and the `PeriodPicker` (presets as in DESIGN.md).
- **`KpiStrip`:** Income, Expenses, Net profit (Net loss when negative, in `neg`), and Cash & bank (as of the period end). The meta line shows the change against the previous period of the same length, as "+12% vs 1 – 30 Nov" in ink-2 with no colour. When the previous figure is 0, show only the comparison label. Each cell links: profit cells → `/profit`, cash → `/balance`.
- **Income & expenses:** `BarChart` by day (periods ≤ 62 days) or by month, with a Segmented for Bars / Trend (`LineChart`) / Net. Income uses `--chart-in`, expenses `--chart-out`.
- **Cash & bank:** a `Donut` per cash and bank account. Clicking a segment opens `/ledger?account=<id>`.
- **Dues:** Receivable and Payable figures, then the top 6 people by absolute balance ("due" / "owed").
- **Top income** and **Top expenses:** up to 6 accounts as horizontal bars (HTML rows with % width).
- **Recent entries:** the last 8, linked to the edit drawer.
- **Overdue:** customers over 30 days, with days and amount in `neg`.
- Each card has its own `Empty` state. A brand-new business shows a single friendly first-run card above the KPIs: "Record your first sale" → `/entry`. It disappears once any entry exists.

## 3. Transactions (`/transactions`)
Follow `V.transactions`:
- **Type chips:** All, Sales, Expenses, Payments, Transfers, Capital, Loans, Journal.
- **Search** (debounced 120 ms) over number, description, person, note, amount and account names. `/` focuses it.
- **Period:** `PeriodPicker` with "All dates", and a "Clear" button when any filter is on.
- **Table:** grouped by day, with the day's in and out totals in the day row. Columns: No, Description, Person, Account, Amount (Rs). A footer has the count and totals. **Virtualised above 200 rows** (TanStack Virtual), with a sticky header. Clicking a row opens the edit drawer. Deleted entries are hidden unless the "Show deleted" toggle is on; then they are struck through, with Restore.
- **Export CSV:** one row per journal line. Protect against formula injection exactly like the prototype's `csvCell`, and prefix a UTF-8 BOM. Amounts are in rupees with 2 decimals from integer paisa (string formatting, no float division).
- **Performance:** with 10,000 entries (seeded from the engine fixture), filtering and typing in search stay under 100 ms per keystroke on the CI runner. Measure it and put the numbers in the report.

## 4. People (`/people`) and one person (`/people?id=<uuid>`)
Follow `V.people` and `V.person`:
- **List:**
  - A `KpiStrip` with Receivable, Payable and Net.
  - Kind chips with counts: All, Customers, Suppliers, Lenders.
  - Search by name or phone.
  - Table columns: Name (Avatar initials), Type, Phone, Receivable, Payable, Advance, Balance (Rs). Sorted by absolute balance, then name.
  - An "Add person" primary button.
- **Add person drawer:**
  - Name, type (Segmented), phone, and opening balance with "They owe me" / "I owe them" (lenders: only "I owe them").
  - Save runs `save_person` and then, if there is an opening amount, an `opening` entry on that person's control account. Both are queued in order, so it works offline.
  - Editing an existing person shows name, phone and note, with no type and no opening.
- **Person page:**
  1. A back link to People, the name, and the type and phone.
  2. Balance figures: "Owes you" / "You owe", then receivable, advances, payable and loan as relevant, and this financial year's credit volume.
  3. The primary action by type: Receive payment, Make payment or Repay loan. It goes to `/entry?kind=…&person=<id>` with the person pre-filled.
  4. A "More" `Menu`: Sale on credit / Purchase on credit / Loan received, Ledger, Copy reminder, and Archive/Restore.
     - **Copy reminder** text: "Assalam o Alaikum <name>. Balance with <business>: Rs 4,500 due." It is copied to the clipboard, with "Reminder copied" (or the text in a toast if the clipboard is refused).
  5. Edit opens the drawer.
  6. **Statement:** the engine `ledger` for this person, newest first, with Date, No, Details, Account, Debit, Credit and Balance. It has CSV and Print buttons. Print opens a clean printable page: business name, "Statement · <name>", date printed, the table and closing balance.
- An unknown id shows "This person no longer exists" with a link to People.

## 5. Tests
**Unit / component** (jsdom, fake transport, engine fixture). Use exact paisa in every amount assertion.
1. **No double posting:** two clicks, two Enters, and a click plus Enter each give one entry and one outbox item. A retry after a lost reply reuses the draft id.
2. **Pending survives reload:** post offline, reopen `LocalStore`, and the entry is still in Today and Transactions with the clock. After going online it gets its number and the clock goes away.
3. **Undo:**
   - Post then Undo leaves the books unchanged (`accountBalances` identical to before).
   - Delete then Undo restores the entry.
   - Undo after 5 s is not offered.
   - Undo works offline.
4. **Fields and posted lines:**
   - Each kind builds the right engine draft. Cover a cash sale, a credit sale to a person with an advance, a bank expense, payment in/out, a transfer, capital in/out, loan in/out, a purchase with 2 item rows (qty `2.5`), and a sale with items.
   - Posted lines are asserted in paisa, e.g. `1200+350` → `155000` on Sales and Cash.
5. Engine errors show under the right field, the input is kept, and nothing is queued.
6. The journal preview equals the lines actually posted for the same draft, including a backdated draft and an edit.
7. **Conflict and rejection:**
   - A conflict keeps the draft and shows the server version.
   - A rejected item opens with its message.
   - "Post again" sends a new request.
   - "Discard" removes only the rejected item.
8. **Overview:**
   - KPI figures equal `profitAndLoss` and `accountBalances` for the period.
   - The previous-period comparison is checked for a 31-day and a 30-day month.
   - The pending note count is right.
   - A new business shows the first-run card.
9. Transactions: the filters, search, query-string restore on Back, "Show deleted", and CSV escaping (`=SUM(1)` becomes `'=SUM(1)`, quotes doubled, paisa `5050` becomes `50.50`).
10. People:
    - The add-person flow works offline, with the person and opening in the right order.
    - The opening balance lands on the control account with the right side.
    - Statement balances equal the engine ledger.
    - The reminder text is exact.
11. `describeEntry` for all 14 kinds.

**Screens (`npm run shots`, fake runtime):**
- Quick entry (sale, credit sale with person hint, purchase with items, the preview open, a field error).
- The edit drawer with a rejection message.
- Overview (sample shop data and the first-run state).
- Transactions (filtered).
- People.
- A person page.

Shoot each at 1366×768 and 1920×1080, light and dark, with axe and no serious issues.

**Live (`test:live`):** extend the task 05 Playwright flow to post a cash sale of Rs 1,550, check Overview income shows Rs 1,550 and "Synced", Undo, and check income is back to Rs 0 on the server through `pull_changes`.

## Not in this task
The Items screen and stock adjustment, the Journal, Ledger, Chart of accounts, Receivables and Payables pages, Profit and Balance sheet, Settings, and person photos. Tasks 07 and later cover them. Links to those pages are fine; they show the task 05 placeholder.

## Done when
All gates pass. The behaviour-guide tests (no double posting, pending survives reload, Undo) are green. `test:live` passes locally and in CI. The PR has the screenshots, and the report includes the Transactions performance numbers.
