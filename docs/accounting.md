# Shop Pro accounting

**Overview** answers how much money is available, what is due, and whether the shop made a profit during the selected period. Connected owners and managers can switch between posted profit and loss and Cashbook activity. The underlying sources and dates remain distinct.

**Accounts** opens cash and bank accounts, an individual account ledger, the general journal, and the trial balance. Ledger CSVs follow the selected account and date range. The trial balance exports opening and closing debit and credit balances separately.

**Customers and Suppliers** show each party’s outstanding amount, overdue amount, advances, documents and payments. Export the statement from its header. **Receivables and Payables** narrow those books to what needs attention.

**New entry** chooses a sale, stock purchase, expense, income, receipt, payment or stock use. A purchase puts value into inventory. A sale issues goods at moving-average cost and recognizes the resulting cost of sales. Stock used by the shop decreases quantity and carrying value and records a stock-use expense. Ordinary rent, wages and utility expenses only move money and post an expense.

The journal reads authoritative posted Cashbook, transfer, Inventory and party subledger records in PostgreSQL. Each journal event has balanced debit and credit legs. The original posting, accounting and reversal rules stay with their source. Existing Cashbook expense rows remain expenses. Earlier free-text entries have no item quantity or unit cost to reconstruct stock. Unclassified balance adjustments appear in the review account.

Release requires isolated migrations, reconciliation of cash, inventory and party balances, and a comparison of production record fingerprints before and after. The production flag `VITE_ENABLE_GENERAL_LEDGER` controls journal and profit and loss availability. Stock use depends on the accounting migrations.
