# Task 55: refund and stock rules (Release 2 of the 27 Dec 2026 plan)

Migration: `20261228090000_refund_stock_rules.sql`. It replaces `private.derive`, `save_person` and `save_item` and adds
`private.return_room`. `private.derive` is mirrored in `src/engine/derive.ts` (engine parity). No table or row changes.

| Rule | Error |
| --- | --- |
| At every price, no more units come back at that price or above than were sold at it or above. Checked inside the sale and across all earlier sales of the item. One sold at Rs 900 and one at Rs 600 pay back Rs 1,500 together, never Rs 1,800 | `amount`: "Only N item can still be returned at Rs X" (with "from sale #Y" for a known sale) |
| Together the returns of a sale never pay back more than its bill. Rounding of parts of a unit is trimmed to the paisa | none |
| A return of a known sale names its items, not only an amount | `item`: "Choose what came back from sale #X" |
| An item has one live opening stock, on posting, editing and restoring | `opening`: "Item already has opening stock, in entry #X. Use Adjust stock to change the count" |
| `save_person` and `save_item` may carry `version`, the version the form opened with. A newer one is not overwritten | `conflict`: "Name was changed on another device" |

**Cost of a return without the sale.** It takes back the average cost of the units sold and not yet returned, not the
average of the stock on hand. Sold at a cost of Rs 400, bought again at Rs 700 and then returned, the unit goes back at
Rs 400, as it would with the sale. Returns with and without the sale share one pool, so together they never bring back
more cost than was sold. The last unit out carries the rounding remainder.

**What the app asks before saving** (`src/app/daily/SaveChecks.tsx`), one question at a time, never a block:
money above what is due; goods taken back without their sale, with the refund, the estimated cost and the profit; cash in
hand going below zero on the entry's date or any later day. An amount bigger than the cash also shows under Paid from
while typing. When cash is already below zero the question is not repeated on every entry.

**Old item and customer forms.** Only the fields that were changed are sent. When another device changed the same field,
the change waits for review with both values: Keep what is saved, or Save mine.

## Before applying to production

1. Read-only check: no live `sale_return` row that the new rules refuse, and no item with two live openings.
2. `private.derive`, `save_person` and `save_item` in production match the repository (md5 without CR).
3. The app that is live now keeps working with it: it sends no `version`, and refused returns wait for review.

To undo: run `private.derive` from `20261227090000_return_bill_guards.sql`, `save_person` from
`20261220000006_review_fixes.sql` and `save_item` from `20261220120000_item_notes.sql` again. Returns without a sale
posted meanwhile are recalculated only when an earlier entry of that item changes.

Tests: `tests/refund-stock-rules.test.ts` (database and engine, with random sales and returns), `tests/sync-safety.test.ts`
(two devices), `tests/save-checks.test.tsx` (screens).
