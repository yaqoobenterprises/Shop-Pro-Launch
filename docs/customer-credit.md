# Customer Credit

The English **Customer Credit** workspace is available to signed-in owners and managers from the sidebar, mobile More menu and command palette. It tracks customer receivables and advances without enabling the retired inventory workspace.

## Recording entries

1. **Add customer:** name is required; phone and notes are optional. Bring forward an existing amount using **Customer owes us** or **Customer has an advance** and an opening date. Opening amounts do not change cash or generate income.
2. Open a customer and choose **New credit sale** for goods or services already supplied. Enter the total, sale date, optional amount received now, receiving account, due date and description. The preview shows income, cash movement and the resulting balance.
3. Use **Receive payment** for later collections or advances. The entire receipt increases the selected Cash/Bank/wallet account once. Available payments clear the oldest outstanding entries first; surplus stays as customer advance and is applied to subsequent sales.

| Event | Income | Cash/Bank | Customer balance |
| --- | --- | --- | --- |
| Credit sale of Rs 5,000, nothing received | +Rs 5,000 | No change | Rs 5,000 outstanding |
| Receive Rs 2,000 against that sale | No change | +Rs 2,000 | Rs 3,000 outstanding |
| Receive another Rs 4,000 | No change | +Rs 4,000 | Rs 1,000 advance |
| New sale of Rs 1,500, existing advance applied | +Rs 1,500 | No change | Rs 500 outstanding |

The existing Cash Book, Transactions, Overview and Reports include credit-sale income and separately labeled customer receipts. Customer payments and advances are excluded from income. Account-filtered reports show events directly posted to that account; credit-sale revenue is held against the customer receivable rather than a cash account. Detailed exports include the source description and actual posted account change, which is zero for credit sales.

LedgerMate directs credit-sale and customer-payment posting requests to this workspace. Its ordinary cash-entry actions cannot edit or cancel customer-credit source records.

## Corrections and recovery

Financial entries retain their source and cancellation history. Cancel an entry from its customer statement with a reason, then enter the correction. Cancelling a sale removes its income and debt, but leaves received money available for other outstanding entries or as advance. It does not issue a cash refund. Cancelling a receipt reverses its original account movement and may reopen debt. Source entries cannot be edited or voided through generic Cash Book controls.

Only settled customers with no remaining advance can be archived. Archived accounts and their history remain accessible and can be restored.

Posting requires an online verified session. Each request is retained in session storage before submission. After an interrupted response, **Check posting** retries the same operation ID, including after a reload. An unresolved posting blocks new credit entries until confirmed; reconnect or renew the session and retry. Read pagination is revision-checked so a changed statement cannot silently mix snapshots.

## Database and release

The four `20261216100000`–`20261216100300` migrations add customer-only RPCs, FIFO allocation, read-only activity projections, report integration and invoker wrappers around guarded private implementations. Existing customer IDs and historical inventory/party sources are preserved. Only newly marked credit-workspace sales enter the new income projection; historical records are not reclassified.

`customer_credit_write` posts sales, receipts, opening balances, edits, archive/restore and cancellations in a single transaction using the existing shop lock and signed account movement ledger. `customer_credit_read` supplies bounded customer lists and statements. Reads derive shop identity from the verified session; writes require active owner/manager membership and applicable MFA. No new direct financial-table write grants are introduced.

The accounting boundary remains the existing cashbook plus these customer credit sales; this feature does not provide a complete double-entry accounting UI, supplier balances, stock costing or customer cash-refund workflow. The demo does not post customer credit.

Automated coverage lives in `tests/customer_credit_database.test.ts` and `tests/customer_credit_ui.test.tsx`, with the Cash Book release contract suite checking generated RPC signatures. Database tests use disposable PostgreSQL engines and synthetic identities rather than production customer records. The production migrations, restore rehearsal and verification boundaries are recorded in the [16 December release evidence](audit/2026-12-16-customer-credit.md).
