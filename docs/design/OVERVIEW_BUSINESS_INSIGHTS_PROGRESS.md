# Overview business understanding

3 December 2026 (Asia/Karachi). [Draft PR #128](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/128), branch `codex/overview-business-insights`, stacked on LedgerMate recovery PR #127 at `ef4314e`. Implements the first part of the owner's [Overview feedback](OVERVIEW_INSIGHTS_BRIEF.md). Earlier recovery/precision QA is preserved. No production merge, migration, release or shop-data mutation was performed.

## Implemented

Overview now explains five financial questions using the existing chart system:

| Question | Visual and explanation |
| --- | --- |
| How did income and expenses change? | Existing bars/lines/net-result chart now has a precise Income & expenses heading, day-versus-trend explanation, date selection and exact data. A one-day view explicitly offers weekly exploration rather than implying a time trend. |
| What changed from the previous period? | Compare periods is directly visible beside the period label. Existing equal-length comparison now also shows the exact previous amount under each ready metric. |
| Where did operating expenses go? | Where money went retains the category distribution/selection, now explaining that owner withdrawals and corrections are separate. |
| What brought income? | New income-source distribution, independently filtered from expense categories, with selectable exact shares and a source-total coverage warning. Capital added is explicitly separate. |
| Where is money held now? | Current account distribution shows positive balances with account-specific labels. Zero/negative balances stay explicit below it, and the combined balance still includes them. The chart is labelled as positive balances from loaded active accounts; it is not a complete-inventory claim. |
| Why does money movement differ from operating result? | New signed contribution chart and selectable exact rows: net result + capital − owner withdrawals + upward adjustments − downward adjustments. Recorded net movement is separate from current balances/opening money. Transfers between shop accounts do not change it. |

The movement total uses BigInt before conversion; unsafe inputs/combined totals do not become rounded financial values. Exact per-contribution amounts remain available even if the combined result exceeds the supported range. The actual chart coordinates are approximate display positions, backed by exact labels/controls. A genuinely empty period gets a clear no-movement state.

All new visuals reuse registered ECharts SVG primitives and the current theme colors; no dependencies or database reads were added. Existing 320ms entry/260ms update chart transitions and reduced-motion handling apply. Financial numbers are immediately exact and never tween through invented amounts. Supporting loading/failure/retry states stay independent. Phone movement controls form a compact list; desktop uses a horizontal exact-value strip.

## Automated verification

- Initial Overview recovery/chart/insights checks: **19 tests / 3 files passed**. Final focused run after negative-account coverage: **21 tests / 3 files passed**.
- Full local suite before the final coverage assertion/expense note: **615 tests / 94 files passed**. Final published-head CI repeats the whole suite. Static checks passed: lint, strict TypeScript, token check, 313-file size check, build and whitespace. Main entry remains 803.88 kB raw / 242.18 kB gzip; additional mounted chart interactions still need performance measurement.
- New regressions cover exact signed operating/non-operating contributions, negative net movement, unsupported aggregate precision, loading/error/zero-chart states, separate income filtering and coverage, selected account wording/exact maximum amount positive-versus-negative account shares, missing income coverage and invalid category amounts.

## Not yet visually verified

The current chat's browser connection is unavailable, and the documented Windows fallback stopped because it could not confidently determine Chrome's URL. No further computer input was attempted. This batch is **implemented and automated-tested, with visual QA pending**. Earlier screenshots do not prove the new composition.

Required next visual review: five widths in both themes, all five charts, chart/legend selections and keyboard paths, long labels/maximum amounts, negative/all-zero accounts, period changes/comparison, category coverage warnings, independent read failures, short screens and reduced motion. Also verify that the larger Overview stays understandable and enjoyable without becoming repetitive or overcrowded. This remains the owner's design priority before declaring the frontend finished.

Hosted authenticated data completeness/reconciliation, real-device journeys, server authorization/AI context, encrypted backup/restore and release gates remain in [the worklist](OVERHAUL_PROGRESS.md). Skipped Supabase Preview is not database integration validation.
