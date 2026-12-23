# Task 52: batch 1 money and data guards (audit 23 Dec 2026)

From the end-to-end audit. Each rule below was accepted before this change and is now refused,
in `private.derive` and in `src/engine/derive.ts` alike (engine parity).

| Audit | Rule | Error |
| --- | --- | --- |
| A2 | A purchase return cannot send back more than is in stock | `stock`: "Only N item in stock to return" |
| A3 | A stock adjustment cannot take stock below zero (was only checked in the UI preview) | `qty`: "Only N item in stock" |
| A4 | A counter return (no `sale_id`) cannot bring back more than was sold and not yet returned | `qty`: "Only N item sold and not yet returned" |
| A5 | A return of a known sale goes to that sale's customer (a cash sale's return is a refund), at no more than the sale's unit price for that item | `person` / `amount` |
| S2, A9 | `delete_entry`, `restore_entry`, `close_books` and `reopen_books` are for the owner only | `forbidden`: "Only the owner can do this" |
| A9 | Reopening books bumps the closing entry's `edit_version`, so entry history records who reopened and when | (history row `delete` on the closing entry) |
| Receipt | Item lines on a receipt read `qtyMilli` (they read `qty` and rendered NaN, which crashed the page) | |

This replaces the "Stock may go below zero" policy in task 17 for returns and adjustments. Sales already refused it (F-001).

Database: migration `20261223190000_money_guards.sql` (additive: new `private.require_owner`, `create or replace` of `private.derive`
and the four RPCs). Production has no item, purchase or return entries yet (checked 23 Dec), so no existing entry is re-derived differently.
Staff accounts: none in production yet; the app does not hide the owner-only buttons, a staff attempt is refused by the server with the message above.

Tests: `tests/money-guards.test.ts` (each case, before/after), `tests/receipt.test.ts` (item receipts), the parity scenario now buys and
sells every item before its random operations, and the 0007 test checks that below-zero adjustments are refused on both sides.
