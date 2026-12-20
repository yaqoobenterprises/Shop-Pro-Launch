# Task 06 report

Branch `v2/06-daily`, based on merged PR #199 (`e2ccde2`). Design was committed
first in `170ffda`. Everything changed is under `v2/`; no dependency or schema
change, and no production writes.

## Files changed

- `src/app/pages/{Entry,Overview,Transactions,People}Page.tsx`: four daily routes
  and person statements. `app/describe.ts` supplies all entry descriptions.
- `src/app/daily/`: shared entry/person/item forms, edit/rejection recovery,
  query state, pending rows, CSV and printable statements.
- `src/engine/{daily-reports,reports,book,math}.ts`: exact report aggregates,
  copied-Book previews, field errors and safe quantity totals.
- `src/data/{book-store.ts,README.md}`: atomic person/opening queue, rejected
  discard/retry and stable preview timestamps with separate queue ordering.
- `src/app/{App,Shell}.tsx`, `src/styles/daily.css`, `src/main.tsx`: routes,
  actions, notifications, retained query focus and responsive token styling.
- `src/ui/{AmountInput,DateInput,Picker,PeriodPicker,KpiStrip,Donut,BarChart,Input,Table}.tsx`:
  expression display, add actions, report navigation and virtualized visible
  row models. Picker/date buttons cannot implicitly submit an entry.
- `src/dev/`, `shots/`, `review/06/`: synthetic fixtures, updated UI stories,
  screenshot/axe matrix and browser performance evidence.
- `tests/daily-{engine,data,ui}.test.*`, `tests/live/shell.live.ts`: regressions
  and the real sale/Undo browser flow.

## What the tests prove

- Engine: all 14 descriptions; every Quick entry kind; exact `155000` calculator
  posting; advance application; two `2.5` item rows; costing and quantity errors;
  backdated/edit preview parity without mutation; KPI/series/balance parity;
  30/31-day equal-length comparisons; pending deletions; FY loan volume;
  statements, reminder text, filter groups and CSV/HTML escaping.
- Data: atomic/offline person openings on all five control/direction cases;
  rollback; stable-ID retries; pending reload and number assignment after sync;
  post/delete Undo; rejected discard preserves server records; fresh retry
  identities and server edit versions after conflict.
- Components: all three duplicate-gesture combinations; lost reply retry;
  retained field errors; date/picker Enter; targeted offline Undo and its 5-second
  expiry; rejection/conflict review; query Back; unknown person; add/edit drawer.
- Screens: 44 task screenshots (11 scenes × two sizes × two themes), plus shell
  and changed primitive stories. Axe rejects serious/critical violations;
  phone checks reject overflow. The 10,000-row browser check verifies actual
  virtualization, retained search focus and <100 ms after the 120 ms debounce.
- Live: real local GoTrue/PostgREST/Postgres browser signup/setup, Rs 1,550 sale,
  Overview income and Synced, Undo, zero server income and the deleted sale
  returned by `pull_changes`. Existing tenant/MFA/concurrency/recovery checks
  and dump/restore rehearsal remain in the live suite.

## Checks and performance

Local results: typecheck and tokens passed; production build/size passed at
**240.6 KB gzip** initial JS (250 KB limit). Full Vitest: **347 passed**;
final focused daily/UI run: **66 passed**. Live suite: **7 passed**, with the
extended browser sale/Undo flow also rerun successfully. Browser matrix:
**76 passed**, then the corrected Transactions/performance group **5 passed**;
all 72 PNGs are present, including the 44 required task scenes. CI and the final
complete screenshot rerun are checked on the PR before delivery.

Exact commands: `npm run typecheck`, `npm test -- --reporter=dot`,
`npx vitest run tests/daily-ui.test.tsx tests/daily-engine.test.ts tests/daily-data.test.ts tests/ui.test.tsx --reporter=dot`,
`npm run check:tokens`, `npm run check:size`, `npm run shots -- --reporter=line`,
`npx playwright test daily.spec.ts --grep 'transactions|10,000' --reporter=line`,
`npm run test:live`, and `npx vitest run --config vitest.live.config.ts tests/live/shell.live.ts`.

The 10,000-entry search index is built once per financial Book change;
keystrokes reuse it. See `review/06/filter-performance.json` and
`review/06/browser-performance.json` for separate indexing, filtering and
render measurements. The mandated 120 ms debounce is excluded from the render
budget and included in the recorded elapsed duration.

Local final evidence: index **156.26 ms** once, pure filtering **≤15.87 ms**;
browser first paint after debounce **37.2–71.3 ms** (total **157.2–191.3 ms**).
Production navigation at 4× CPU was **27.0–75.5 ms**. CI emits its own search and
navigation measurements in the test logs; local timings are not labeled CI data.

Ubuntu CI evidence ([run 50615434254](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/50615434254)):
**349 unit tests, 77 browser cases and 7 live tests passed**; 10,000-entry index
**37.92 ms**, filtering **≤1.09 ms**, browser paint **10.6–15.8 ms** after debounce.
The phone offline-Undo check explicitly disables network availability; the real
online sale/Undo path remains in the live suite. The final local full browser
run had one render-budget result at **101.3 ms**, while its isolated final rerun
passed at **71.3 ms**; the CI measurement above is the task's runner budget.

## Scope differences and limitations

Task defaults (this month), day/month chart buckets and supplier purchase action
override the older prototype, as documented in `06-design.md`. Float/duplicated
prototype arithmetic is replaced with engine functions. The frozen root Urdu
dictionaries are untouched; existing v2 is English-only. No new dependency.

Browser verification uses the repository's configured Playwright CLI/Chromium;
no Playwright MCP server is exposed in this session. PGlite tests are local
schema evidence; live evidence is from isolated local Supabase, not production.
The 10,000-row browser measurement uses cached offline synthetic data, isolating
interactive filtering from sync/storage work. No production migration or live
account/payment change was performed. Claude approval is required before merge.

Questions: none.
