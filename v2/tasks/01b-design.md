# Review fixes design

Add migration 0006 only. Add/backfill `entries.person_ids` and its partial GIN index, and replace posting/update/delete/restore/rebuild functions to maintain/use cached arrays. Reject kind changes for people referenced by non-deleted entries, including cash sales and journals. Map cross-business duplicate entry IDs to the requested stable error. Preserve membership checks, serialized writes, replay, and deferred balancing.

Drop/recreate the seven report functions whose result types change, cast only money outputs to bigint, and restore their explicit grants. Quantities and unit costs remain numeric. Update exact test expectations to the new money contract.

Add strict noEmit TypeScript checking for tests with the requested development-only Node types and run it before tests in the v2 workflow (the sole authorized root-file change).

Acceptance: existing financial/security tests remain green; migration upgrades/backfill preserve data and populate caches; post/edit/journal/delete/restore maintain dependency arrays; referenced cash-sale people cannot change kind; duplicate IDs have stable errors; all seven reports return numeric money and retain decimal quantities/costs; a balanced 5,000-entry, 50-customer, 20-item fixture proves only the affected customer's later versions change and the update takes under two seconds. No live migrations or production data changes.
