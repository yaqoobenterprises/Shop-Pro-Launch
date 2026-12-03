# Overview source recovery and long data

3 December 2026 (Asia/Karachi). [Draft PR #124](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/124), branch `codex/overview-recovery-experience`, stacked on Entries PR #123 at `9e0a854`. Existing QA evidence is preserved. No production merge, migration, release or customer-data mutation was performed.

## Implemented

- Account balances, daily totals and daily categories load concurrently and have separate loading/error/retry states. An account failure no longer hides verified period income, expenses or charts. A category failure no longer discards the daily summary. Month/week/custom analytics retain their shared complete-read boundary.
- Retry accounts/categories only reloads that supporting daily source. Retry totals refreshes the selected period and comparison without refetching accounts. Successful recovery returns keyboard focus to the Overview heading if the initiating retry disappeared and the user has not moved focus elsewhere.
- Date changes immediately hide the previous period's figures. Request generations discard late results after a range change or unmount. Mounted ledger refreshes reload accounts and period data and invalidate previous comparison figures.
- Comparison failure has a direct retry. Refresh clears its prior figures while the new comparison is pending; late responses cannot replace a newer period or re-enable disabled comparison.
- Account balances must be safe integer minor units. Their combined total uses BigInt before conversion and refuses unsupported totals with a useful error. The account destination remains available during loading/failure or when no active accounts exist. This is a display guard, not validation of all underlying financial aggregates or account inventory completeness.
- Overview period and trend-link controls have 44px minimum targets. Account names wrap; phone account amounts occupy a separate row. Capital/adjustment labels and large amounts wrap without page overflow. Exact amounts and existing reduced-motion behavior are preserved.

## Automated checks

- Full suite: **562 tests / 87 files passed**, including nine new recovery regressions. Focused dashboard/recovery tests: **12 passed**, repeated after the cleanup callback adjustment.
- Lint, strict TypeScript, token generation check, file-size check (300 files), build and whitespace check passed. Main entry remains about 803.88 kB raw / 242.19 kB gzip; this batch does not claim a measured performance improvement.
- Regression coverage includes blocked account reads, independent account/category/totals failures, retry scope and focus, unsafe combined balances, late period/category results, local ledger refresh and comparison retry/invalidation.
- The first lint run identified cleanup-ref warnings; stable invalidation callbacks resolved them. A subsequent concurrent local QA helper generated Vite cache files inside artifacts and lint scanned that temporary cache. The helpers were stopped and the cache/source moved outside the repository; the final lint passed. No lint rules or production configuration were weakened.

## Visually verified

Isolated Vite fixtures rendered the actual Overview components with synthetic data and no cloud configuration. The matrix covered **360/390/768/1280/1440px in both themes**; document scroll width equalled client width in all ten ready samples, and the four period targets measured 44px high. Additional captures cover all-source failure/recovery, loading, empty activity, direct comparison retry, device-partial wording and long data with the exact maximum `.91` amount. The long-data category mismatch deliberately exercises the existing coverage warning.

Native Tab/Return at a short 390×650 viewport reached the visible 44px Retry totals control and recovered it with focus on Overview. Account and comparison keyboard retries were also observed to recover and return focus. Browser reduced-motion emulation was used for the fixture matrix and reset afterward; Motion logged expected reduced-motion notices and no captured fixture errors.

The full application demo separately verified Overview at 390px in dark mode, exact sample income/expense/net/account figures, no horizontal page overflow and Overview's account-count button → Accounts. That fresh application tab recorded no warnings/errors. The integrated capture is the visible workspace viewport because the application scrolls within its main region. No cloud writes or demo financial actions were exercised.

Evidence: [theme/width matrix](qa/2026-12-03-overview-recovery/contact-overview.jpg), [recovery/state matrix](qa/2026-12-03-overview-recovery/contact-states.jpg), [long data](qa/2026-12-03-overview-recovery/long-360-dark.jpg), [integrated phone viewport](qa/2026-12-03-overview-recovery/app-overview-390-dark.jpg). Full captures, measurements and logs remain under local `artifacts/overview-recovery-qa/`; fixture sources are archived outside the repository in the task's local Temp folder.

## Pending

- Hosted authenticated reads and reconciliation, cloud-source completeness, real-device behavior, OS reduced motion, screen-reader announcements and browser zoom are not established by these local checks. Account inventory retains the documented server-row-limit risk.
- Cashbook clarification/batch/undo and LedgerMate history/stream/context/action failure coverage remain the next frontend work. Backend/financial authorization, import retry safety, staging journeys, encrypted backup/restore rehearsal, measured performance and release gates remain in [the worklist](OVERHAUL_PROGRESS.md).
- Latest published-head CI/preview evidence is recorded in [draft PR #124](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/124). A skipped Supabase Preview is not database integration validation.
