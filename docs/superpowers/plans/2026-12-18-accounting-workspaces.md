# Separate accounting workspaces

1. Test the requested navigation order, the three independent views, and the removal of LedgerMate from navigation. Retain role and feature-flag restrictions.
2. Give Chart of Accounts a grouped account list and a Cash & bank shortcut. Account clicks open General Ledger. Give General Ledger its own account selector, filters, balances, history, and settlement actions using the existing validated reads.
3. Give Journal Entry its own page for the existing posting form. Route ledger settlements there and keep daily Quick Entry in Cash Book. Preserve form recovery and financial posting contracts.
4. Verify focused regressions and desktop and mobile navigation against the isolated shop. Keep the existing demo browser suite aligned with the available screens.

## Accounting verification

- The existing native Supabase verification script passed for posting, tenant isolation, MFA, concurrent transfer and credit replay, settlements, category correction, and statement reconciliation.
- In the isolated shop, capital of Rs 100 and owner drawings of Rs 20 increased cash by Rs 80 with no change in operating profit. A payable payment of Rs 10 reduced the balance from Rs 140 to Rs 130 on mobile without changing profit.
- Aggregate database checks found zero cash balance mismatches, malformed transfers, cross-shop movement references, over-allocations, unbalanced projected shops, duplicate account codes, or unknown journal account codes.
- Accounting remains source-backed in PostgreSQL. Journal Entry uses the existing authorized transaction and people posting operations; all views use the same account and statement contracts. No schema migration is required for this navigation change.
