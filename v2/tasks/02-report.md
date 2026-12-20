# Task 02 report

Files: Vite entry/config and strict TypeScript config; `src/styles/{tokens,ui}.css`; `src/lib/{money,useTheme}.ts`; 23 files under `src/ui/` (plus Select exported by Input); the `/dev/ui` gallery; token/size scripts; Vitest and Playwright checks/config; four PNGs under `review/02/`; package/lockfile, ignore rules, this report and design plan. Existing database tests only receive assertions needed by `noUncheckedIndexedAccess`. The sole root change is the task-authorized v2 workflow. No migrations or business screens changed.

Dependencies: the React/Radix/cmdk/lucide, TanStack, dates, zod and Onest packages requested by the task; Vite/React-plugin/Tailwind and React type definitions for the scaffold; Testing Library, jsdom, Playwright and axe for the requested verification. Vite 7 / React plugin 5 preserve compatibility with the existing Vitest 3 tooling; TanStack Table uses its stable v8 API. No additional UI/chart library or runtime service was introduced.

Verification: `typecheck`, `test`, `check:tokens`, `build`, `check:size`, and `shots` pass. **162 Vitest tests** (the existing 100 database checks plus 62 new checks); **5 Playwright tests**. Initial plus lazy UI-route JS is **154.6 KB gzip**, below 250 KB. All four requested full-page screenshots are committed, and light/dark layouts were visually inspected. Axe checks all seven gallery states in each desktop viewport/theme, rejecting every serious/critical issue. Phone layout, drawer sizing, command search, calendar and 240-row virtualization are also exercised. Diff whitespace checks pass.

What the new tests prove:

- `money.test.ts` (42): every specified input format, precedence and Unicode subtraction, exact `0.1+0.2`, BigInt half-away rounding (including negative intermediate values), bounds and malformed-input rejection, zero-division failure, grouping/decimals/sign/prefix output, and unsafe-number rejection.
- `ui.test.tsx` (8): AmountInput emits exact paisa and reports errors; Picker supports keyboard search/arrows/Enter/Esc; Drawer traps/returns focus and closes with Esc; Undo calls back; empty charts render; Skeleton waits 150 ms; Toast expires at 5 seconds; theme choice persists and blocked storage is tolerated.
- `tokens.test.ts` (12): forbidden literal colours, off-scale CSS/JSX/utility sizes and radii, and excessive weights fail; design tokens and human entry numbers pass.
- `shots/ui.spec.ts` (5): the four viewport/theme combinations pass accessibility checks in all seven states and save PNGs, drawers close by Esc, virtualization renders fewer than 60 rows and reaches the last of 240; the phone layout does not overflow and its overlays/command search/calendar work.

Design constraint retained: `chart-out` has only **1.65:1** contrast against light surface and **2.02:1** against dark surface, below DESIGN.md's 3:1 graphical-edge target. The exact prescribed colours are unchanged, as Task 02 requires. Charts provide text summaries and keyboard-accessible values; passing axe does not establish complete WCAG conformance. This token requires a future design decision, not an unapproved palette change here.

Limitations: browser evidence is Chromium; other engines and hardware route-transition timing were not benchmarked. Existing development dependency audit advisories remain outside scope. No Supabase client, data fetching, production deployment, or live financial action was added. CI is checked after pushing; Claude approval remains required before merging.

Task precedence: only the explicit workflow exception to v2-only edits. Questions: none.
