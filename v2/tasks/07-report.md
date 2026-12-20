# Task 07 report

Branch `v2/07-books`, based on `a104f3a` including merged PR #200. Design was
committed first in `060f1c8`. All changes stay in v2; no new dependencies.

## Files changed

- `src/app/books/`: Items/stock card/adjustment, shared receivables/payables,
  Journal/editor, Ledger, Accounts/editor, Profit, Balance and six Settings tabs;
  synced tenant-only backup, CSV and print helpers.
- `src/engine/books-reports.ts`: checked aggregates, copied-Book adjustment
  preview, ageing/oldest unpaid charge, journal totals, ledger/account summaries,
  P&L shares and exact balance-sheet reconciliation. No financial sums in screens.
- `src/app/{App,Shell,navigation}.tsx`, daily entry/editor modules and EntryPage:
  lazy routes, Settings over its retained page, prefilled settlements/items,
  shared item editor and journal/adjustment edit/rejection routing. Removed the
  unused placeholder. `ui/{KpiStrip,Table}` supports count KPIs and repeated fields.
- `src/data/{auth,auth-security}.ts`: current-code TOTP removal and independently
  verified current password, preserving the main MFA session.
- `supabase/migrations/20261220120000_item_notes.sql`, `engine/types.ts`: optional
  item note and additive save_item extension, preserving RPC authorization,
  tenant locks, idempotency and grants.
- `styles/books.css`, `dev/`, `tests/books-*`, existing daily/live tests,
  `shots/books.spec.ts`, `review/07/`, `scripts/check-size.mjs`: token styling,
  synthetic three-month data, regression coverage, screenshots and manifest gate.

## What the tests prove

- Engine/SQL: exact 30000-paisa adjustment, stock/card parity and negative-stock
  failure; 30/31/90/91-day ageing; exact three-line journal, required control
  person, edit/delete/restore; asset/liability ledger identities; assigned bank
  codes, archive/restore/system locks; P&L/account totals and balanced sheets at
  five dates plus close/reopen. Deliberately corrupted data exposes its difference.
- Data/UI: settings queue and real RPC sync; remote close rejects an earlier
  offline draft into review; reopening/retry recovers; tenant-only synced backup;
  adjustment error placement/duplicate guard; balanced-only Post, journal
  edit/delete/targeted Undo; full settlement prefill; Settings preserves its page;
  offline closing denial; MFA/password calls and inline errors. Existing daily
  regressions preload lazy editor modules before assertions, without changing
  their behavior checks or time limits.
- Auth: code verified before removal, rejection preserves the factor; password
  length/current credentials/identity checks fail closed; ephemeral verification
  does not replace the main session; server errors propagate.
- Screens: 44 required scenes (11 × two sizes × two themes), with axe rejecting
  serious/critical issues and an overflow check. Updated Items/Journal captures
  and both interaction regressions were rerun after fixes. See
  [screenshot index](../review/07/README.md).
- Live: actual local GoTrue/PostgREST/Postgres, tenant/MFA/concurrency checks and
  dump/restore rehearsal; production browser profile/business saves, Settings
  TOTP enrollment, sign-out/sign-in, MFA step and opening the same books.

## Gates and limits

- `npm run typecheck`, `npm run check:tokens`, `npm run check:size` (including
  production build and lazy-manifest assertions): passed.
- `npm test -- --reporter=dot`: **369 passed, 32 files**. A subsequent focused
  `tests/books-ui.test.tsx` run passed all **5** cases after adding the exact
  corrupted-sheet message assertion.
- Playwright: all **44** required screenshot/axe cases passed; the **10** changed
  Items/Journal captures and interaction cases passed their final rerun.
- `npm run test:live`: **7 passed**, including the production browser MFA flow,
  with throttled route paints
  **21.9–67.4 ms**. Earlier concurrent runs measured 108.4/111.2 ms on different
  routes; no timing threshold was relaxed. CI measured **8.7–14.9 ms**.
- [Implementation CI](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/50625151064)
  passed both `test` and `live` (7 tests). Final-head checks are linked in the PR.

Initial JS **217.2 KB gzip / 250 KB**, all chunks **319.2 KB gzip**. Foundation
was 240.6 KB initial. The manifest gate checks every new route is dynamic and
books/security modules are outside the initial graph; the daily overlay now
loads lazily too.

Task precedence: prototype sample/restore/photo/opening-item/default-account
controls are omitted. Existing SQL/engine history allows negative inventory;
the new engine preview rejects below-zero stock specifically for adjustments,
without rewriting historical costing. Balance profit uses unclosed nominal
balances so closing does not count retained profit twice.

PGlite checks are local schema evidence. Docker evidence uses only isolated
`shop-pro-v2` on ports 55321/55322, including a reset with this migration. No
production migration or live customer/payment change was made. The configured
Playwright MCP surface was unavailable; repository Playwright/Chromium was used.
No open product questions. Keep the PR draft and unmerged pending Claude review.
