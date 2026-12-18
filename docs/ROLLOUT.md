# Production rollout

Shop Pro serves multiple independent shops at the same Vercel URL. The database is the financial source of truth; a frontend deployment alone does not apply database migrations.

## Release checks

1. Review the exact code, Supabase migration sequence, and live schema for the target release. Confirm the connected Vercel project, branch, and commit.
2. Before any production migration, take a fresh encrypted backup and prove it can be decrypted and restored in isolation. Capture read-only balances and integrity diagnostics before and after migration.
3. Run the required CI checks and review the production build. Use a test shop for posting tests; do not add smoke-test transactions to the owner's books.
4. Verify signup and login, shop isolation, Quick Entry cash/online/credit, settlements, account ledgers, journal balance, reports, mobile layout, and error handling.
5. Compare physical cash and bank balances with Cash Book and account ledgers. Reconcile receivables and payables against source transactions. Investigate mismatches before continuing.
6. Keep the prior application deployment and the tested database recovery procedure available. Rolling back the app does not reverse schema or financial data changes.

## Operations

Review failed postings, offline replay, financial reconciliation, backup freshness, and production errors. Keep credentials server-side; browser variables contain only public Supabase configuration. See [recovery](recovery.md), [database](../DATABASE.md), and [security](../SECURITY.md) for the current contracts.

Historical release records are available in Git history. Use current CI, deployed schema, and read-only production checks for release evidence.
