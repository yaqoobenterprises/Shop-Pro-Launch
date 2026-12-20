# Client data boundary

Mount `DataProvider` with a `DataRuntime`. It owns the default env-configured
Supabase Auth client, remembered business selection, local-store connection,
Book projection and Sync lifecycle. A user change immediately removes the
old workspace; disposal aborts requests and unregisters timers/listeners.
MFA blocks sync until the current session reaches the required assurance.

`LocalStore` exposes a stable snapshot, subscription, atomic synchronous
update callback, reload and close. One database belongs to one user/business.
The IndexedDB adapter serializes read/write transactions across all stores.
Never await a network call inside an update callback. A SQLite adapter must
implement the same all-or-nothing commit. The initial adapter reads/writes
snapshots for simplicity; incremental table updates can be added behind this
interface when measured data volumes justify them.

Entry records hold `server` and `pending` separately. Server rows carry SQL
quantities; pending rows carry engine integer thousandths. Only the complete
server page advances the cursor. A local mutation validates through Book and
commits the pending projection and its outbox operation together. A rejected
or currently underivable draft remains in the outbox for review, never as a
committed financial posting. A dependent held behind a rejected master also
remains queued while excluded from valid Book projections.

Operations use stable UUIDs and increasing local creation timestamps. Sending
arguments are prepared and persisted once. When several offline changes
target an entry, the next operation uses its predecessor's acknowledged server
edit version, rather than guessing from provisional engine versions. Successful
post request identities remain with the local entry to make caller retries
idempotent even after updates. Network uncertainty reuses the same request.

`Sync` serializes run requests and uses Web Locks when available for browser
tabs sharing a database (with in-process serialization as a fallback). A
crashed sending item is recovered. Permanent rejections keep code, message and
the user's request; related entries/people are held and unrelated work proceeds.
Conflicts explicitly load the server row, including when it is behind the
current change cursor. Close/reopen can only be initiated while connected;
their original queued identity survives a lost response and server rows own
the resulting lock date and closing entry.

React selectors cache snapshots and support equality functions. Unchanged
Book rows preserve references, and outbox sending/status changes do not replace
an unchanged financial Book. Mutation hooks route every write through the
data boundary, not through mutable engine methods on a selected read view.

`db:start`, `db:reset` and `db:stop` target only `shop-pro-v2` in local Docker,
on ports 55321/55322. Start runs only the database, auth, REST and gateway
services. The wrapper suppresses credential output and checks all four are
running. Public config comes from the two Vite variables in `.env.example`.
Live tests obtain ephemeral local credentials from CLI status in memory; a
service key is never part of this module or the browser bundle.

Conflict request fields `p.version` and `p_version` carry `entries.edit_version`.
Acknowledgements retain that edit counter for dependent queued writes. A
backdated posting may change `version` and lines without invalidating a queued
edit or delete. Sync row ordering continues to use `version`.
