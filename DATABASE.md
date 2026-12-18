# Database

Supabase PostgreSQL owns cloud ledger data. RLS, constraints, triggers and posting RPCs enforce its boundaries. Check the deployed schema, migration history, and current tests before changing financial behavior.

## Model

- `organizations` stores shop identity and regional settings.
- `organization_members`, `profiles`, and `shop_members` currently share identity/role responsibilities. Consolidating authorization onto active organization membership is planned; their presence is not proof that every revocation flow is consistent.
- `categories` and `category_aliases` classify entries.
- `transaction_drafts` holds reviewed work awaiting posting.
- `transactions` records cashbook activity in integer minor units.
- `payment_accounts` and `account_ledger_entries` hold current balances and movement history.
- `ai_accountant_conversations` / `ai_accountant_messages` hold scoped assistant history.
- `user_preferences` stores per-user preferences.

Legacy inventory, sales, expense, customer and closing tables remain in the schema. Some compatibility paths are still reachable. Do not remove them until their records and callers are reconciled with the current ledger.

## Financial contract

For PKR, 100 paisa equals one rupee. Preserve integer minor units, business-date/timezone semantics, correction history, and existing negative-balance behavior. Operating result is active income minus active operating expenses; capital, drawings, openings, adjustments and transfers have separate meanings.

The online cashbook persists a draft and posts through `post_transaction_draft`; account effects are handled in the database. Uncertain responses must retry with the same posting identity. Offline queued work is not evidence of a completed server posting.

Read-only aggregate checks on 2 December 2026 found zero stored-balance/movement differences and zero cross-shop transaction/account references. Repeatable checks are in [audit_cashbook_readonly.sql](scripts/audit_cashbook_readonly.sql). They do not rewrite records or certify historical classifications.

## Migration state

The live ledger records the launch baseline, MFA/profile corrections, AI history tables/indexes, and five 28 November rollout migrations. The authoritative list is recorded in [Rollout](docs/ROLLOUT.md).

Two older checked-in versions are absent remotely: `20261017062800_launch_authorization_hardening` and `20261117054753_ledgermate_multi_conversation_history`. Later November migrations reassert much of the former's authorization work. Do not apply the old proposal simply because its version is absent. The multi-conversation uniqueness constraint is still present live and conflicts with the current frontend.

The launch baseline was reconstructed from archived incremental SQL; byte-for-byte parity with the originally applied baseline is not established. `supabase/migration-history/` is historical evidence and test material, not a migration queue for the existing project. PGlite tests validate selected migration behavior, not complete hosted schema/auth/runtime parity.

## Migration and recovery workflow

Inspect live catalog/history, review exact SQL, verify on an isolated compatible database, and confirm a current recoverable backup before production changes. Preserve before/after financial invariants. Apply narrowly scoped reviewed migrations individually; do not blindly push all local files through migration-history differences.

The application-table JSON export has validation/checksums but is not a consistent full database backup. Current full archives cannot be restored through the supplied REST restore tool. Rehearse a coordinated database-level restore with auth and storage dependencies before claiming recoverability.
