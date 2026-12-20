# Task 03b report

## Files changed

- `tests/engine-scenario.ts`: seeded scenario runner, randomized mutations,
  rollback snapshots, counters, intermediate checkpoints and fresh replay.
- `tests/engine-parity.test.ts`: uses the broadened runner for all three seeds;
  retains final seven-report comparisons and the exact-cost regression.
- `tasks/03b-design.md` and this report: audit, acceptance plan and evidence.

No engine, SQL, dependency or root application changes. Foundation was merged
into the existing `v2/03-engine` branch; PR #196 is retained as requested.

## Counts per seed

Each run has exactly 400 financial RPC operations. Mutation counts include
rejected calls; accepted counts are shown in parentheses.

| Seed | Edits | Deletes | Restores | All rejections |
| --- | ---: | ---: | ---: | ---: |
| 17 | 40 (38) | 20 (19) | 10 (9) | 6 |
| 413 | 40 (38) | 20 (19) | 10 (9) | 7 |
| 20261220 | 40 (38) | 20 (19) | 10 (9) | 8 |

Every seed rejects four `date_locked` calls, one `conflict` and one
`below_zero`. Seed 413 also rejects one `amount` call; seed 20261220 rejects
two `amount` calls. No rejection is discarded or replaced by another post.

## What the tests prove

- Updates and deletes select random live entries with shuffled coverage of
  all 13 non-close kinds, rather than repeatedly targeting one sale/purchase.
  Ten restores sample the deleted-entry pool across kinds; each seed must
  restore at least four distinct kinds. Ten calls cannot individually cover
  all 13 kinds, so every kind is eligible rather than restricting candidates.
- Two people of each kind and two items exercise same-kind person changes,
  earlier/later dates, sale/purchase items/quantities/prices, and replacements
  of journals containing people. Credit sale, credit expense, receipt and
  payment amounts cross pre-entry due/advance thresholds; all four kinds
  must be represented. Mutation-mode coverage is asserted per seed.
- After every 50 operations, all entry amounts, deletion states and line
  multisets match SQL, as do person balances on all three report dates.
  All eight checkpoints are checked again during fresh operation replay.
- Every SQL rejection must match the engine's code and message. SQL entries,
  lines, organization, closings and sync changes stay identical to their
  pre-call snapshot. Engine entries, lines, organization, account/person/item
  index rows and index aggregates also stay unchanged. Fresh replay rechecks
  each rejected operation's error and engine rollback.
- End-of-run comparisons still cover all seven reports on three dates,
  including the closed-period end, and an independent rebuild from final
  synced inputs without SQL lines. Close/reopen and negative stock remain
  in each scenario.

## Verification and limitations

Targeted fail-fast run: all three seeds passed; no real mismatch was found.
All six local gates passed: typecheck, test (213 tests in 17 files, including
all three seeds again), check:tokens, build, check:size and shots (5 passing
Playwright checks; four screenshots regenerated). Per-seed counts matched
the table in both runs. JavaScript remains 160.3 KB gzip / 250 KB. The
existing 20,000-entry benchmark measured 22.64–31.08 ms across five edits.

Database evidence is isolated PGlite, not a live Supabase migration. No new
dependencies. The task's tests-only restriction takes precedence over the
usual engine-change workflow; no production code or financial rules changed.

Questions: none.
