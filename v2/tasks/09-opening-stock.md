# Task 09: opening stock

Start after the release (task 08) is done. Branch: `v2/09-opening-stock`, one PR into `v2-foundation`. It is small, so no design file is needed. Describe the plan in the PR.

## Why
The only way to add existing stock today is "Adjust stock". That posts `stock_adjust`, which credits **cost of goods sold** and makes profit look higher. Opening stock must be `kind: "opening"` with `{ item_id, qtyMilli, unit_cost }`: Dr Inventory, Cr Capital. The engine and database already support this (`derive.ts`, case `opening` with an item). Only the screen is missing.

## What
1. **Add item drawer** (`src/app/books/ItemDrawer.tsx`, new items only): an optional "Opening stock" section with quantity and cost per unit (`AmountInput`). It shows "Value Rs X", computed by the engine preview, not in the component.
   - Save queues `save_item`, then, if a quantity is entered, the `opening` entry for that item, in order. It works offline, like task 06's `addPerson`.
   - Add `addItem(item, opening?)` to `book-store.ts`, mirroring `addPerson`.
2. **Item page:** when the item has no stock entries yet, show "Add opening stock" next to Adjust stock. It opens a small drawer with quantity, cost per unit and date, and posts the same `opening` entry. Hide the button once any entry exists for the item.
3. **Adjust stock drawer:** under the title, add the hint "For stock you already had before using Shop Pro, use Opening stock", linking to item 2 when it's available.
4. `describeEntry`: an item opening reads "Opening stock · <item>".

## Tests (exact paisa)
- Opening stock of 2.5 at Rs 120: Dr Inventory `30000` and Cr Capital `30000`. **Profit for the period is unchanged** (`profitAndLoss` net is the same before and after). Stock on hand is 2.5 and average cost Rs 120.
- Add item with opening stock offline: the item and the opening are queued in order and synced. A reload keeps both.
- "Add opening stock" is hidden once the item has any entry.
- The balance sheet still balances after an item opening.

Shots: the add-item drawer with opening stock, light and dark, at 1366. Gates as usual.
