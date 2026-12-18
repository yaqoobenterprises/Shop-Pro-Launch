# Simple double-entry account ledgers

Scope: a sole proprietor's cash/bank, individual receivables and payables, and the existing equity, income and expense control accounts. No separate supplier module, inventory expansion, bank reconciliation, general-journal editor or new books engine.

- Accounts are created in the existing Accounts workspace. Each receives an immutable account code scoped to the shop. The 1010 cash/bank control includes every money account, 1100 contains outstanding receivables, and 2100 contains outstanding payables. Advances are separately posted to 1150 (paid) or 2150 (received); an individual party ledger presents its net position, not an additional GL account to add to control totals.
- Generate a ledger by account code, with optional start date and end date. The server calculates exact minor-unit opening, period debits, credits, running balance and closing. An individual ledger omits zero-net internal advance allocations; the separate control ledgers retain them. The cash/bank control shows both sides of internal transfers, which net to zero.
- Existing Quick Entry paths continue to post cash income/expense, owner capital/drawings, transfers, credit sales/expenses and collections/payments through their existing verified, idempotent RPCs. Settlement changes cash and due balances without recognizing income or expense twice. An imported opening party balance is offset against opening equity, not revenue or expense.
- The ledger RPC is a read-only projection of the existing paired journal (including original and reversal entries); it cannot write or duplicate the financial source. It is scoped to the selected verified owner/manager and shop, with page snapshots checked for changes. Archived accounts remain searchable.
- Quick Entry also supports cash lent (Dr receivables / Cr cash or bank) and cash borrowed (Dr cash or bank / Cr payables). Principal never changes income, expenses or equity. Repayments use the existing collection/payment routes and apply FIFO; cancellation reverses the original cash leg and preserves other receipts/payments. Arbitrary account-to-account journal posting and interest calculation remain out of scope.
- Test with randomized, isolated database fixtures; confirm control totals and actual cash balances match, period arithmetic works, advances and reversals remain accurate, stale pages are rejected and other shops/cashiers cannot read private ledgers.

## Final Quick Entry and release

- Ledgers is a separate workspace in the sidebar (also in the mobile More menu). Accounts retains only current assets, receivables and payables. View ledger links open the selected account directly.
- Quick Entry has Income, Expense, Capital and Liabilities. Income/Expense switch between cash/bank and credit account types. Under Liabilities, Cash borrowed and Pay payable use payable accounts; Cash lent and Receive receivable use receivable accounts (asset postings, not liability postings). All six party posting actions use the existing verified RPCs with the original idempotency identifiers preserved on uncertain responses.
- Before deploying the frontend to production, back up and apply the five pending migrations in this order:
  1. `20261218044150_simple_account_ledgers.sql`
  2. `20261218051000_direct_party_loans.sql`
  3. `20261218051001_direct_loan_journal.sql`
  4. `20261218051002_direct_loan_reads.sql`
  5. `20261218051003_direct_loan_posting.sql`
- Verify the migration versions and `public.simple_account_ledger(jsonb)` exist, then check the Supabase API schema cache. Only then merge/promote the frontend. A preview against an older database cannot generate ledgers or safely post direct loans. No production data or migrations were changed by the frontend work.
