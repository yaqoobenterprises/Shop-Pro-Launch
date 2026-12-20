# Task 01 implementation and acceptance

Implement the four additive migrations specified by Task 01; leave the core schema and the root application unchanged. No live database or production migration is involved.

All organization writes serialize on the existing counter row, authenticate before replay, validate tenant-scoped references, and preserve the deferred balance constraint. Entry operation IDs use `private.requests`; master saves accept an optional `op_id` and identical saves do not update their row. Organization creation and profile saves authenticate directly because an organization does not yet exist or is not applicable. Reports authenticate with `require_member`, without taking write locks.

Derivation uses numeric arithmetic and integer paisa, ordered by business date and entry number. Updates rebuild from the earlier position using old and new references; deletes retain input and remove lines; restores rebuild from retained input. Journal person references also participate in dependency discovery. Changed downstream lines bump their entry version and sync feed. Sync pages advance through change sequence numbers and hydrate current row states.

Acceptance: exact lines for every entry kind; customer/supplier settlement and advances; weighted-average stock and negative stock; backdated edits/deletes/restores; rollback on invalid input, negative control balances and conflicts; lock/close/reopen; idempotency; tenant/MFA/grant isolation; reports and paginated sync; balanced trial balance after 300 mixed entries. Use isolated PGlite tests and `npm install` / `npm test` in `v2/`. Review the scoped diff, push `v2/01-posting`, and open a draft PR into `v2-foundation`; do not merge.

The task's function signatures, role-based chart and existing core schema take precedence over older database-plan examples (including `entry_items`, line numbers, idempotency columns, and timestamp sync cursors).
