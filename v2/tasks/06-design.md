# Task 06 design — daily work

Base: `e2ccde2` (`v2-foundation`, PR #199 merged). Branch: `v2/06-daily`.

## Audit

The shell, query-preserving router, primitives, provisional Book, IndexedDB
projection and serial RPC outbox already exist. Daily routes are placeholders.
The engine owns derivation, exact quantity costing, balances, ledger and P&L.
BookStore already persists entry/outbox writes atomically and reuses post IDs.
Rejected writes remain outside the financial projection; review mutations are
missing. EngineError currently has a code, without the task's field property.
No database migration or production write is needed.

## Design and affected files

- `src/engine/`: add tested daily report functions for P&L totals, previous
  periods of equal inclusive length, daily/monthly series, dues, credit volume,
  flow totals and journal previews. Preview uses Book.post/update on a copied
  Book with existing lines and the original edit position, never separate rules.
  Add EngineError field mapping at the engine boundary.
- `src/app/describe.ts`: one description contract for all 14 kinds, consuming
  engine-derived amounts. Shared rows use pending clocks and restrained signs.
- `src/app/daily/`: shared entry draft adapter and form; entry/review drawer;
  person/item drawers; query-period helpers; CSV/print utilities. The form uses
  a stable UUID, synchronous submission guard, engine field errors, persistent
  input on error, and 5-second targeted Undo through BookStore.
- `src/app/pages/`: Quick entry + Today; Overview cards/charts; grouped and
  virtualized Transactions; People list and person statement. Route state lives
  in query parameters; useBook selectors provide live financial snapshots.
- `src/data/`: atomic rejected discard/retry. Discard removes only the rejected
  operation, never a server entry. Retry creates a fresh request identity,
  validates the corrected draft and preserves dependent order. Person creation
  and opening queue in order with stable identities across retry.
- `src/ui/`: extend AmountInput for controlled expression text, Picker add
  actions, KPI links, all-dates PeriodPicker and chart interactions; show changed
  states in `/dev/ui`. Reuse tokens and the existing accessible primitives.
- `src/app/App.tsx`, `src/styles/daily.css`, `src/dev/`: wire routes, global
  edit/review handling, reduced-motion-safe row highlight, development-only
  sample runtime. Frozen root application is untouched.
- `tests/`, `shots/`, `review/06/`: regression tests, fake-runtime screenshots,
  axe checks and a short AGENTS report. Extend the local live browser flow.

## Data transitions and recovery

New draft → Book validation → atomic pending entry + outbox → server number.
Repeated submission/lost response keeps the original ID. A successful form
reset creates the next identity and keeps kind/date. Undo enqueues remove (or
restore after delete) for only the affected ID, including offline. Engine
validation enqueues nothing. Conflict review shows the authoritative server
version beside the retained user's draft; resubmission is a fresh operation.
save_person precedes its control-account opening; queued master dependencies
remain recoverable after reload or rejection. Rejected discard never erases
committed history. No schema transition or new dependency is planned.

## Acceptance and checks

All task 06 screen contents and keyboard flows follow the prototype; appearance
follows DESIGN.md. Every financial figure comes from Book/report helpers and
uses safe integer paisa. Cover all ten quick kinds, 14 descriptions, fractional
items, calculator input, advance application, backdated/edit preview parity,
duplicate gestures, reload/reconnect, Undo expiry/offline, conflict/rejection,
period comparisons, pending notes, query restoration, CSV injection and person
control-account openings/ledger/reminder. Measure filtering 10,000 fixture
entries (<100 ms per search), plus real browser rendering where practical.

Run v2 typecheck, full npm test, check:tokens, build/check:size, shots at both
required sizes/themes with axe, and test:live against isolated local Supabase.
Record exact outcomes and any unavailable infrastructure; local schema tests
are not live evidence. Inspect the final diff, publish one draft PR targeting
v2-foundation with screenshot links and the AGENTS report; do not merge.

## Precedence differences

Task 06 requires a this-month default even though the prototype Transactions
starts at All dates; use this month with explicit All dates. Task requires
day/month chart buckets (62-day cutoff), overriding the prototype's week mode.
Prototype floats and duplicated preview arithmetic are replaced by engine
helpers. Supplier credit action goes to purchase as explicitly requested by
the task. Existing v2 is English-only; do not alter the frozen root dictionaries.
