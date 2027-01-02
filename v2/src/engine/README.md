# Provisional accounting engine

`Book` accepts an organization and tenant-scoped accounts, people, items,
entries and optionally lines. Rows use the SQL column names, with these
explicit edge conversions:

- `Entry.no` is `number | null`; null sorts after numbered entries on its
  date, then by the instant in `created_at` (id breaks timestamp ties).
- All internal quantities, including input quantities, are integer
  `qtyMilli`. `inputFromSql` / `inputToSql` convert RPC inputs; `parseQty`
  / `formatQty` convert decimal text. Synced line `qty` converts to
  `qtyMilli` at the loading boundary.
- Money is checked safe integer paisa. Products and rational costing use
  BigInt until rounding and safe conversion. Unsafe totals throw instead
  of silently losing precision.
- Report quantities and unit costs are decimal strings matching PostgreSQL
  numeric output; report money is a safe integer. Dates are ISO date
  strings (normalize a driver's Date objects at the SQL boundary).

`post`, `update`, `remove` and `restore` return copies marked pending.
Server-assigned numbers remain stable for edits; a new offline post has
no number. Optional `KnownPosition` on `post` supports replay of operations
whose numbers and creation times are already known. `close` and `reopen`
support pure closing accounting and reference-history replay. The server
still owns authorization, locks, numbering and commitment.

`derive(book, entry)` returns lines and amount without mutation. `Book`
mutations rebuild the affected person/item chains and validate running
control balances atomically. Persistent augmented treaps index account,
account/person and item lines with prefix sums and latest acquisition;
balance and stock lookups are expected O(log n). Rollback restores index
roots and the touched entries. `reports.ts` holds the reports that SQL also
has, `daily-reports.ts` those of the everyday screens and `books-reports.ts`
those of the accounting pages. Both build on `reports.ts`, never the reverse.

Input schemas validate shape and input-level arithmetic; `derive` and
`Book` enforce account/person/item relationships and match the database's
validation order and EngineError messages. Supplied synced lines are
trusted server output. Omitting them rebuilds from entry inputs. Deleted
entries retain their stored amount and contribute no lines.

Performance is proportional to the dependency chain, not the entire book.
The automated 50 ms budget uses 20,000 entries across 100 inventory items
and rebuilds 200 entries for an early stock-cost edit. A single chain with
20,000 dependent entries is a larger workload and is not covered by that
measurement.

No storage, sync transport, UI, network or authorization implementation
lives here. The database remains the financial authority.

`Entry.edit_version` starts at 1 and increments for update/remove/restore.
`Book.update` keeps its optional `version` argument, interpreted as the edit
version. Rebuilding dependent entries changes only the sync `version`.
