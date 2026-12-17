# Unified Accounts — staged implementation
This branch includes the previous session restoration fix. Automatic Vercel deployment is disabled for this branch.

Stage 1: the existing cash/bank/wallet workspace is unchanged, customer credit is embedded in Accounts under Receivables, old customer links navigate to Accounts, and Payables exposes read-only supplier balances using the existing authorized party_read RPC. Reports show a separate current obligations snapshot, explicitly independent of report period/filter. Cash Book offers direct customer quick entry with the existing verified credit-sale and collection form, retaining the same idempotent recovery key.

Not release-ready: supplier bills, payments, reversals, cashbook projections, historical aging, exports, payable Quick Entry posting and natural-language parsing remain outstanding. The existing party_write workflow must not be enabled from this UI until expense and cash movement reconciliation is established. No data or schema changes are required for stage 1. No production writes or deployments are authorized.

Before release: verify isolated accounting invariants, ensure credit bills and cash settlements are not double counted, protect source entries, test ambiguous input and role isolation, verify report date and export consistency, and obtain explicit deployment approval.

Stage 2: supplier account creation with idempotent opening amounts, read-only document/payment statements and CI hook cleanup. Supplier bills/settlements still require the reporting migration. No production migration or writes performed.

Stage 3: supplier posting and reporting SQL candidate under `supabase/drafts/supplier-credit.sql`, exercised by disposable PGlite tests. Includes explicit operating-expense classification, FIFO, payment reversal, idempotency, and scoped invoker RPC. Not a production migration. Frontend bill/payment controls and full cash movement/report consumer updates remain blocked until reconciliation passes. Use `supabase migration new` in the development CLI to promote the reviewed candidate; no production execution before authorization.
