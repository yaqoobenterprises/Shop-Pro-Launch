# Task 04c design and acceptance plan

Audit: `private.derive` updates entry rows when dependent lines change, and the
existing trigger increments `version`. The effective update/delete/restore
definitions are in migration 0006; migration 0007 only replaces derivation.
The queue currently sends and acknowledges the sync version. Book also checks
that version for edits, so both boundaries need the separate edit counter.

Apply only the task-authorized additive `20261220070000_edit_version.sql`:
existing and new entries start at edit version 1; update, delete and restore
increment it once in their existing transaction. Copy the effective RPCs,
preserving signatures, authorization, per-org lock, replay, validation and
grants. Keep derivation, sync triggers, financial inputs and lines unchanged.
Request `p.version` / `p_version` now mean `entries.edit_version`.

Affected files: migration, engine entry type/Book, client book-store/sync,
their contract READMEs, SQL fixture/RPC callers, focused SQL and IndexedDB
regressions, parity assertions, then the live convergence test after rebasing
`v2/04b-live`. Keep sync ordering on `version`; acknowledgements and mutation
arguments use `edit_version`, including chained offline writes.

Acceptance: a backdated receipt re-derives a later sale without changing its
edit version; an edit or delete using that original edit version succeeds.
Real edits invalidate stale updates/deletes. Restore increments edit version;
replays increment nothing. Failed writes leave counters and lines unchanged.
IndexedDB FIFO receipt/edit pushes without rejection and matches server lines
and reports. Live device B also backdates while A queues receipt/edit offline;
both books converge. All v2 gates, unit/parity and local Docker live tests pass;
both existing PRs remain open, are pushed, and have green CI. No hosted writes,
new dependencies, or schema changes beyond the task's migration are planned.
