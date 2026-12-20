# Task 03b audit and plan

The existing generator has three edits of the same sale, two purchase deletes
and two restores. It builds the engine only after generating the SQL history,
so it cannot check intermediate parity or SQL rollback on rejected mutations.

Tests only: replace that generator with a seeded operation harness while
retaining the final report comparisons and independent input-only rebuild.
No engine, SQL, dependency or root application changes are planned.

Each seed will run 400 financial RPC operations, targeting 40 updates,
20 deletes and 10 restores. Seeded shuffled kind coverage chooses random live
entries for edits/deletes; restore candidates come from deleted entries of
all kinds. All 13 non-close kinds must be represented by edits/deletes;
ten restores sample that whole pool rather than targeting purchases.

Use two people of each kind and two items. Bootstrap both advance and due
histories, then vary settlement amounts around the pre-entry control balance,
move dates in both directions, switch same-kind people, change sale/purchase
items/quantities/prices, and replace journals with person-bearing lines.

Execute SQL and the engine in lockstep. Capture SQL financial/sync state and
engine entries, lines, organization and index rows before each operation.
Every SQL rejection must produce the identical EngineError code/message and
leave each side equal to its own snapshot. Preserve rejected operations for
the independent replay as well. Include locked-date and stale-version calls.

After each 50 operations, compare every entry's amount/deletion state and
line multiset plus personBalances on the three report dates. Store those
checkpoints and check them again during fresh replay. At the end retain all
seven report comparisons and the final input-only rebuild.

Run the three seeds first with fail-fast reporting. If a real mismatch is
found, stop and report its seed, operation, target and draft without editing
the engine or SQL. Otherwise run all six gates sequentially, record attempted,
accepted and rejected edit/delete/restore counts per seed, push to the same
branch and update PR #196. The only implementation files planned are the
parity test and its test-only scenario helper, plus this plan and the report.
