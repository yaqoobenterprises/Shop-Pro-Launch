# Shop Pro inventory

## Audit baseline

The inventory review used GitHub main at `411b89e88fcbb5234376319af81eac1ad907b641` and compared the code with a read-only inspection of the linked Supabase project.

| Area | Finding |
| --- | --- |
| Cash Book | Chat and the current Quick Expense form post through the draft service. Posting creates the account movement in the database. The standard form previously passed its selected category back through the chat parser, which could reinterpret a name such as “A4 Printing Today.” |
| Historical stock | The schema contains legacy product, stock movement and sales tables. Cash Book rows carry amounts and categories. They have no quantities, units or unit costs from which to reconstruct stock. |
| Account balances | Stored balances reconciled to the signed account-ledger movements. A credit sale or bill needs separate document and settlement records to preserve that reconciliation. |
| Overview and reports | Income and expenses come from Cash Book transaction categories. Capital, withdrawals and internal transfers are separate. The old report export called the difference “Net profit.” The changed label names the source and calculation. |
| Recovery | The legacy application-table export has no inventory coverage. An isolated database-level restore must preserve document, stock and payment links before this feature is used for the live books. |

The [December audit](audit/2026-12-02.md) has earlier findings on cashbook posting retries, bulk import, identity and recovery. The inventory review confirmed that Quick Expense has since moved to the shared posting service.

## Recording stock and payments

1. Add a stock item and choose the unit used to count it. Enter physical opening quantities and original unit costs through **Opening stock**.
2. Add a service and link the stock it uses per service unit. A service sale deducts the recorded material quantities. Selling a stock item deducts its quantity directly.
3. Record stock purchases and stock or service sales from **Inventory** or the links in the **Cash Book**. Record ordinary income and expenses with the chat or standard Cash Book forms.
4. Choose the amount paid now and its account. Name the customer or vendor when there is an outstanding balance. Use **Receivable** or **Payable** to open a particular invoice or bill and record another payment.
5. Use **Stock count** to record a physical discrepancy with a reason. History shows the quantity and carrying-value changes from that count.
6. Open an invoice or bill from **Activity** to reverse an incorrect posting. Enter a reason. The correction is recorded on the current shop date and linked to the original entries.

| Event | Stock and operating result | Money and outstanding balance |
| --- | --- | --- |
| Physical opening count | Adds counted quantity at documented cost. | No cash or outstanding balance. |
| Purchase bill | Adds stock at acquisition cost. Cost is carried in inventory until the stock is used or sold. | Creates a vendor payable for the unpaid amount. Money paid now reduces the chosen account. |
| Stock or service sale | Records sales value and deducts stock at moving weighted-average cost. The detail shows the sale less stock cost. | Creates a customer receivable for the unpaid amount. Money received now increases the chosen account. |
| Later receipt or payment | Keeps stock, sales value and stock cost as posted. | Applies the payment to that document and updates the chosen account. |
| Reverse a receipt or payment | Keeps stock and stock cost as posted. | Posts the opposite movement to the original account and reopens that amount on the invoice or bill. |
| Reverse the whole sale or bill | Cancels its stock movements at their originally recorded values. Later activity for any affected item must be resolved first. | Clears the outstanding balance and reverses any payments still applied to the document. |
| Stock count correction | Records the gain or loss in stock quantity and carrying value. Increases use the current average cost when stock remains. Enter a cost for a gain from zero stock. | No cash or outstanding balance. |
| Ordinary Cash Book entry | Records the selected income, expense or other Cash Book category. | Posts to the selected account through the existing draft service. |

Line totals round half up to the nearest minor unit. Stock cost allocation uses the remaining carrying value and quantity. The last issue consumes any rounding residual. Amounts are integer minor units, and stock quantities use up to four decimal places. Account movements retain the original payment reference. Purchases, stock consumption, the invoice balance, and any first payment are posted in one database transaction.

Sales less stock cost is a per-sale measure. It excludes operating expenses and other income. The Cash Book, Overview income and expense figures, Reports, and their workbook summarize the Cash Book. Current account balances also include inventory receipts and payments. The inventory cash activity in the Cash Book shows payments by the date money actually changed hands.

The weighted-average and expense-recognition rules are based on [IAS 2](https://www.ifrs.org/issued-standards/list-of-standards/ias-2-inventories/). That standard also covers valuation at the lower of cost and net realizable value. The reversal workflow corrects entire mistaken documents and individual payments. A fully paid anonymous sale or bill can be corrected by reversing the whole document, since reopening it would create an unnamed debt. Record any money returned separately in the real account before using a reversal to reflect it in Shop Pro. Partial merchandise returns, tax calculations, and net realizable value reviews are future work.

## Verification and rollout

The inventory tests apply the new migrations over the reconstructed launch schema and exercise actual PostgreSQL stock and account writes through the same RPCs used by the app. Supabase auth functions are simulated locally. The tests cover stock and service sales, settlement, exact stock and payment reversals, cost rounding, rejected stock or credit inputs, shop and MFA boundaries, stale payment reviews, and lost-response retries with the same ID.

The local recovery rehearsal used PostgreSQL 17.12 and PostgREST 14.1. Sample documents posted under the first inventory migrations survived the reversal migrations. The reversal screens were tested at phone and desktop widths against the local API, including a retry after a lost response. A custom-format `pg_dump` restored into a fresh instance with zero stock or account balance discrepancies. The restored API retained the original history, reversal links, duplicate protection, and shop access controls. The rehearsal used synthetic accounts and authentication. Confirm hosted Supabase authentication, backup access, and recovery on the chosen test environment before rollout.

Inventory requires an online session. A posting attempt retains its reference in the current browser tab for an explicit retry. The stock calculation rejects dates before later inventory activity, because accepting them requires recalculating intervening costs. After a payment reversal, record replacement payments on or after that reversal date.

The preview uses `VITE_ENABLE_INVENTORY=true`. For a hosted rollout, verify the reviewed inventory migrations on an isolated Supabase database with the target history, including PostgREST relationships, authenticated access, reconciliation, and recovery. The environment flag defaults to false. Use an opening count agreed with the shop owner for the cutover.
