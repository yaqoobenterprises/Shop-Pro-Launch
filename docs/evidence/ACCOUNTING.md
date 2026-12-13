# Accounting workspace verification

The captures use the shipped components with disposable records. General ledger and statement rows were loaded from isolated PostgreSQL query results.

- [Overview, desktop](accounting/overview-light.png) shows cash and outstanding balances before the selected period’s results.
- [Trial balance, desktop](accounting/trial-balance-light.png) shows account numbers, debit and credit totals, and opening and closing balances.
- [Customer activity, mobile dark](accounting/party-ledger-mobile-dark.png) shows the subsidiary account number, settlement state, received amount, and running balance.
- [Account ledger, mobile dark](accounting/account-ledger-dark.png) shows the debit and credit accounts and the scoped CSV action.

The isolated Supabase run creates existing stock, Cashbook, account and party activity before migration. It checks account codes after renaming, individual balances against controls, payment reversals, transfer pairing, stock use and tenant permissions. See the [integration test](../../scripts/verify_double_entry.mjs) and [workflow notes](../accounting.md).
