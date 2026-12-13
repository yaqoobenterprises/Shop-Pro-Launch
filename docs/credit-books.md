# Customer and supplier credit books

Customers and Suppliers show a contact directory and statement. Receivables and Payables narrow the same books to outstanding or overdue balances. Open a stock document from its statement to see the original items, movement, and receipt detail. The demo lets users inspect the same layouts and sample advances.

| Action | Financial effect |
| --- | --- |
| Opening balance or opening advance | Starts the party record with the verified outstanding amount or advance. No cash movement. |
| Credit sale or bill without items | Registers the amount due. Stock stays unchanged. An immediate payment posts separately to the chosen account. |
| Sale or bill with items | Uses Inventory posting, stock movements, and costing. The original document appears once in the party statement. |
| Receipt or supplier payment | Increases or decreases the selected account once. Amounts left unapplied are advances. |
| Apply or unapply an advance | Changes the outstanding amount and available advance. No second account movement. |
| Cancel a ledger payment | Posts a reversing account movement for that payment and reopens affected balances. |
| Reverse a stock document | Uses Inventory’s reversal safeguards. Unapply any ledger payments first. |

Credit book reads and writes require a connected owner or manager, with the shop’s existing authentication and MFA policy. Staff have the existing read-only stock books. Pending saves use the original operation key on confirmation and remain separate from posted balances. Cashbook period results retain their operating scope.

## Migration and release

The migrations add details to the existing inventory contacts and create standalone credit, payment, allocation, and retry records. They add an outstanding-balance projection for ledger payments applied to stock documents. Inventory documents, inventory payments, Cashbook entries, and stored account balances are carried forward as-is. Migration checks seed pre-existing records using a disposable Supabase project and assert that the legacy rows and exact balances still match after migration.

Apply the two migrations in order before promoting their application build. Verify the linked project and dry-run output before applying. A frontend rollback can keep both migrations and all new records in place. If a rollback is needed, the prior build still reads the original inventory records and balances. Use the restored credit-books build to access standalone credit history.
