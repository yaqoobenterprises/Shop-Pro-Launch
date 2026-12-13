# Shop Pro accounting

**Overview** answers how much money is available, what is due, and whether the shop made a profit during the selected period. Connected owners and managers can switch between posted profit and loss and Cashbook activity. The underlying sources and dates remain distinct.

**Accounts** opens cash and bank accounts, an individual account ledger, the general journal, and the trial balance. Ledger CSVs follow the selected account and date range. The trial balance exports opening and closing debit and credit balances separately.

**Customers and Suppliers** show each party’s activity, documents, payments, current settlement status, and running due and advance balances. Export the complete activity ledger from its header. **Receivables and Payables** narrow those books to what needs attention.

**Entries** is the Cashbook review queue for submitted and pending rows, with filtering and correction. Account and party history is available from the relevant ledger.

**New entry** chooses a sale, stock purchase, expense, income, receipt, payment or stock use. A purchase puts value into inventory. A sale issues goods at moving-average cost and recognizes the resulting cost of sales. Stock used by the shop decreases quantity and carrying value and records a stock-use expense. Ordinary rent, wages and utility expenses only move money and post an expense.

The journal reads authoritative posted Cashbook, transfer, Inventory and party subledger records in PostgreSQL. Each journal event has balanced debit and credit legs. The original posting, accounting and reversal rules stay with their source. Existing Cashbook expense rows remain expenses. Earlier free-text entries have no item quantity or unit cost to reconstruct stock. Unclassified balance adjustments appear in the review account.

## Chart and controls

Account numbers are stable within each shop and do not depend on the display name. Use 1000–1999 for assets, 2000–2999 for liabilities, 3000–3999 for equity and review, 4000–4999 for income, and 5000–6999 for costs and expenses. These ranges are Shop Pro conventions.

| Control | Account | Subsidiary |
| --- | --- | --- |
| Cash and bank | 1010 series | Each wallet and bank account has its own 1010-series account number and ledger. |
| Trade receivables | 1100 | Each customer has its own 1100-series subsidiary account. |
| Trade payables | 2100 | Each supplier has its own 2100-series subsidiary account. |
| Supplier advances | 1150 | Advance balances remain linked to the supplier. |
| Customer advances | 2150 | Advance balances remain linked to the customer. |

Only control and operating accounts appear in the general trial balance. Subsidiaries explain the control totals at the party level, so their amounts are included once. Posting-group separation and control reconciliation follow established ERP practices. [Business Central posting groups](https://learn.microsoft.com/en-us/dynamics365/business-central/finance-posting-groups) · [Oracle subledger reconciliation](https://docs.oracle.com/en/cloud/saas/financials/26d/faugl/account-reconciliation-and-subledgers.html)

Party application and cancellation dates are fixed at posting. The migration assigns dates to prior party events using the recorded account reversal date where available, then the shop timezone at migration.

## Development priorities

1. Reconcile the journal, stock, account codes and subsidiary balances before release. Preserve the previous production build as a rollback target.
2. Confirm statement drill-down, running balances, payment allocation, scoped exports and mobile layouts on disposable data.
3. Develop bank reconciliation, opening balance import and period-end controls as separate workflows once the core ledgers are in use.

Release requires isolated migrations, reconciliation of cash, inventory and party balances, and a comparison of production record fingerprints before and after. The production flag `VITE_ENABLE_GENERAL_LEDGER` controls journal and profit and loss availability. Stock use depends on the accounting migrations.
