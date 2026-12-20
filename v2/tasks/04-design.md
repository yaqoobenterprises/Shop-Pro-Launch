# Task 04 design and acceptance plan

Approved clarification: the user authorized an additive user-scoped replay
migration for `save_profile`, which previously ignored `op_id`. Preserve its
signature, MFA gate, user advisory lock and grants. Test replay after a later
profile edit, changed-payload refusal and isolation between users. No other
SQL behavior changes are planned.

Split into two draft PRs: `v2/04a-data` (client data layer, Docker configuration,
unit tests) and `v2/04b-live` (real Docker integration/recovery tests and CI).
Both target `v2-foundation`; the second depends on the first and will include
its commits until the first merges. Neither PR will be merged by the agent.

## Audit and contracts

The server has seven immutable migrations, UUID request identities and a
bigint sequence cursor. `pull_changes` returns latest rows, including complete
entry lines and deleted entries. The older database plan's timestamp cursor
does not apply: use the effective RPC's sequence cursor. Pending entry inputs
and lines use engine integer quantities internally; convert RPC quantities
only at the boundary. Keep server entry numbers/versions separate from local
provisional versions when creating queued RPC arguments.

One IndexedDB database per user/business holds authoritative server rows,
separate provisional projections within entry records, and a durable outbox.
The LocalStore interface exposes snapshots and synchronous atomic updates;
the future SQLite adapter must preserve that transaction boundary. Persist
the pending projection and its operation together, never one without the other.

Every write keeps its first request/op identity across reload and network
uncertainty. Entry methods validate through Book before queueing; master writes
project pending people/accounts/items so later offline entries can reference
them. Rebuild projections from synced rows plus queue order. Rejected writes
are excluded; dependents stay queued and held, with their drafts retained.
An entry held behind a rejected person cannot be derived until that dependency
is repaired, so it stays in the outbox rather than appearing as a valid posting.

FIFO sync has one request in flight, serializes concurrent run requests, pulls
all pages atomically per page, and pulls after each successful push. A sending
item survives uncertain outcomes and is retried with the same identity after
reload. Nonretryable rejection retains draft/error and does not block unrelated
entries. Conflicts fetch the server row even if its change was already behind
the current cursor. Backoff is 1/2/5/10/30 seconds; triggers are sign-in, online,
focus, visible interval and local write completion. Disposal cancels requests,
timers and subscriptions; auth/org switching cannot apply old responses to a
new user's database. No service-role key enters src or committed environment.

React hooks use external-store subscriptions and selector equality so stable
selections do not re-render on unrelated changes. Close/reopen are accepted
only online, with stable request identities and server-authoritative results.

## Verification and delivery

Fake IndexedDB tests cover offline/reload, lost reply, master-before-entry
ordering and rejection dependency holds, locked-period rejection, conflicts,
paged pulls/cursor atomicity, retries, status, lifecycle and selector stability.
Real Docker tests use GoTrue users/JWTs, RLS/MFA/grants, parallel posts/retries/
updates/close races, two-device convergence and pg_dump/restore report parity.
Record actual dump/restore timings. Existing financial engine/SQL tests stay.

Use the task-approved pinned dependencies (Supabase JS/idb/fake-indexeddb) plus
the pinned Supabase CLI for reproducible db scripts. All six gates and local
test:live must pass. The task explicitly permits adding live tests to the root
CI workflow despite the normal v2-only rule. No hosted schema or account changes.
