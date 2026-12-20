# Task 03 audit and implementation plan

Branch: `v2/03-engine`, from updated `v2-foundation` at `4653975`.

## Audit findings requiring clarification

The task pre-approves rewriting `private.issue_cost` and `private.unit_cost`
in migration `20261220000007_exact_cost.sql`. However, the positive
`stock_adjust` branch in `private.derive` rounds
`q * private.unit_cost(...)`. A numeric unit cost cannot represent every
rational exactly, so rewriting those two functions alone leaves this
posting path different from exact BigInt arithmetic.

Verified in a fresh PGlite database:

```sql
select 1::numeric / 3 as unit_cost,
       round(1.5 * (1::numeric / 3)) as current_adjustment,
       round(1.5 * 1::numeric / 3) as exact_adjustment;
-- unit_cost: 0.33333333333333333333
-- current_adjustment: 0
-- exact_adjustment: 1
```

The state is reachable: acquire 0.5 units at 1 paisa (rounded value 1),
then acquire another 2.5 units at zero cost. A positive adjustment of
1.5 units using average cost exposes the difference.

Proposed correction: allow migration 0007 to also replace the relevant
`private.derive` calculation with multiplication before division, using
the exact stock value/quantity or last acquisition value/quantity.
Preserve the existing signatures, permissions, validation and other
posting behavior. Include a regression for the reachable scenario above
and the corresponding issue-cost rounding case. No earlier migration changes.

The parity task also requests 25 invalid drafts, "one per error code",
from `post_entry`. Its reachable stable codes include server-only auth,
membership and MFA checks, while update/delete-only codes cannot be
produced by a draft posted through that RPC. Proposed interpretation:
25 invalid draft cases covering all applicable posting validation codes,
with repeated codes for separate validation rules; retain server-only
security coverage in the existing database tests.

The task explicitly requires stopping and asking when SQL behavior is
believed wrong. Both clarifications are now approved in the task Answers section, pulled at d446362. Implementation proceeds with every average-cost valuation using multiplication before division and repeated error codes covering distinct rules.

## Planned implementation after clarification

- `src/engine/types.ts`: synced table types, pending entry shape, per-kind
  input schemas and EngineError; integer quantities throughout the engine.
- `src/lib/qty.ts` and engine arithmetic: strict quantity conversion,
  checked integer results and exact BigInt rational rounding.
- `src/engine/derive.ts`: match reference validation order, messages,
  line ordering, balance splits and inventory valuation.
- `src/engine/book.ts` and indexes: transactional local mutations,
  chronological chain rebuild, person control checks, pending ordering,
  and indexed account/person/item lookups.
- `src/engine/reports.ts`: all seven reports matching effective SQL,
  preserving report ordering and quantity/unit-cost edge conversions.
- Migration 0007: approved exact costing and the clarified adjustment fix.
- Tests: quantity/math boundaries; rollback, ordering and chain rules;
  three fixed seeds of 400 RPC operations and engine replay; exact lines,
  amounts and seven reports on three dates; invalid draft parity;
  20,000-entry backdated-edit benchmark with a 50 ms ceiling.

## Acceptance and delivery

No DOM, React, network, storage, sync or UI engine dependencies. No new
dependencies planned. All changes stay inside `v2/`.

Run typecheck, test, check:tokens, build, check:size and shots. Review the
diff, push this branch, open a draft PR into `v2-foundation`, and verify
the v2 workflow. Report files, test proofs, SQL surprises, limitations
and questions as required by AGENTS.md.
