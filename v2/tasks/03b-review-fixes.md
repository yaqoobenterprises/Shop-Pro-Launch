# Task 03b: review fixes for PR #196

Work on branch `v2/03-engine` (merge `v2-foundation` first). Keep the PR. Tests only: no engine or SQL changes unless a new test exposes a real mismatch. If one does, stop and report it with the failing case.

## Must fix: broaden edits and deletes in the parity generator

Right now each run makes 3 edits, always on the same sale, and deletes only purchases. Settlement re-splits (due versus advance) and stock re-costing are exactly where the risk lives, so in each 400-operation run:

1. About 40 random `update_entry` calls on random live entries of every kind except `close`. Mix these changes:
   - **amount:** for receive, pay, credit sale and credit expense, choose amounts that flip between "settles due" and "creates advance";
   - **date:** both earlier and later than the original, including moving past other entries of the same person or item;
   - **person:** to another person of the same kind;
   - **items:** items, quantities and prices on sales and purchases;
   - **lines:** the lines of a journal that has people on it.
2. About 20 random `delete_entry` calls and 10 `restore_entry` calls across every kind.
3. **Rejected operations count too.** Every operation the SQL rejects (for example `below_zero`, `date_locked` or `conflict`) must also be rejected by the engine, with the same `code` and `message`. Keep both sides unchanged after a rejection, and assert that.
4. After every 50 operations, not only at the end, assert that lines and `personBalances` are equal on both sides.

## Done when
All gates pass with 3 seeds, CI is green, and the report states how many edits, deletes, restores and rejections each seed produced.
