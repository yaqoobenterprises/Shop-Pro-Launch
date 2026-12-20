# Task 04c: review fixes for PRs #197 and #198

Work on `v2/04a-data`, then rebase `v2/04b-live` on it. Keep both PRs.

## Must fix: false conflicts from your own earlier entries

**Bug:** `update_entry` and `delete_entry` compare the client's `version` with `entries.version`. But `private.rebuild` also bumps `version` (via `touch`) whenever it re-derives a later entry. So this sequence fails:

1. Offline, post a backdated receipt for customer P.
2. Edit a later credit sale S for P.
3. Push. The receipt re-derives S, which bumps `S.version`. The edit then fails with `conflict`, although nobody else changed S.

The same happens when another device posts anything that re-derives S. A re-derivation changes lines, not what the user typed, so it must not count as a conflict.

**Fix:**
1. **Migration** `20261220070000_edit_version.sql` (additive):
   - Add `entries.edit_version integer not null default 1`.
   - `update_entry` and `delete_entry` compare the client's version against `edit_version`, not `version`.
   - `update_entry`, `delete_entry` and `restore_entry` increment `edit_version`. Re-derivation never touches it.
   - `version` keeps its role for sync (any change).
   - The request field names stay the same (`p.version`, `p_version`), so the RPC signatures don't change. Document that they now mean the edit version.
2. **Client:**
   - Send `edit_version` everywhere a version is sent today.
   - `meta.acknowledgements` stores `edit_version` from the server reply.
   - The engine `Book` and `book-store` use `edit_version` for conflict checks, if they check versions.

**Tests:**
- **PGlite:** the 3-step sequence above succeeds. Then two updates from the same `edit_version` give `conflict` on the second. And `delete_entry` follows the same rules.
- **Unit (fake-indexeddb):** queue offline a backdated receipt, then an edit of a later sale for the same customer. Both push with no rejection, and the final book equals the server's.
- **Live:** add the same sequence to the two-device convergence test, with device B also posting a backdated entry for that customer while A is offline. A's edit must still succeed.
- **Parity:** the engine parity suite still passes.

## Process note
`20261220064236_profile_replay.sql` is accepted after review. From now on, database changes not already in a task file need Claude's OK first. Write them in the design file and stop.

## Done when
All gates, unit and live tests pass, CI is green on both PRs, and the report is filled in.
