# Task 02: app scaffold and UI kit (no screens yet)

Read first: `v2/AGENTS.md`, then `v2/DESIGN.md` (it decides every visual value), then `v2/prototype/src/js/40-ui.js` (behaviour reference for the charts, donut, picker, calendar, sheet and toast).

Branch: `v2/02-ui-kit`. Everything goes in the existing `v2/` package; add the dependencies to `v2/package.json`.

## Deliver

1. **Scaffold**
   - Vite with React 19 and TypeScript in strict mode (`noUncheckedIndexedAccess` on), Tailwind 4.
   - Entry at `v2/index.html` and `v2/src/main.tsx`.
   - Scripts: `dev`, `build`, `preview`, `typecheck` (covering `src` and `tests`), `test`, `check:tokens`, `check:size`.
   - Dependencies, exactly as DESIGN.md §6:
     - `react`, `react-dom`, `@radix-ui/*` (only the primitives you use), `cmdk`, `lucide-react`.
     - `@tanstack/react-table`, `@tanstack/react-virtual`, `@tanstack/react-query`, `date-fns`, `@date-fns/tz`, `zod`, `@fontsource-variable/onest`.
     - Dev: `@testing-library/react`, `@testing-library/user-event`, `jsdom`, `@playwright/test`, `axe-core`.
   - No other UI or chart libraries.
2. **Tokens**
   - `src/styles/tokens.css` with every token in DESIGN.md §2, light and dark, mapped in the Tailwind `@theme`.
   - The theme is set by `data-theme` on `<html>`: `light`, `dark`, or system by default. A small `useTheme()` stores the choice in localStorage (wrapped in try/catch).
3. **Money helpers** in `src/lib/money.ts`. No floating point anywhere:
   - `parseAmount(text): { ok: true, paisa: number } | { ok: false }`.
     - Accepts `1250`, `1,250`, `1250.5`, `1250.50`, `Rs 1,250`, and calculator expressions using `+ − * /` with normal precedence (`1200+350*2`).
     - Parse each number into integer paisa from its digits (string split, at most 2 decimals).
     - `+` and `−` are integer operations. `*` and `/` use BigInt with rounding half away from zero.
     - Reject: empty input, more than 2 decimals, a result ≤ 0 or above 99,999,999,999, division by zero, and any other characters.
   - `formatMoney(paisa, { rs?: boolean, sign?: boolean })`.
     - International grouping, with decimals only when they aren't `.00`.
     - Negatives use U+2212.
     - Examples: `formatMoney(125000000) === '1,250,000'` and `formatMoney(-5050, { rs: true }) === '−Rs 50.50'`.
   - Unit tests covering every case listed here, including `0.1+0.2` giving exactly 30 paisa.
4. **Components** in `src/ui/`, one file each, all in DESIGN.md §3:
   - Button, Field, Input, AmountInput, Picker, DateInput, PeriodPicker, Segmented, Card, KpiStrip, Table, Drawer, Dialog, Menu, Toast (with a `toast()` API and an Undo action), Avatar, Badge, Empty, Skeleton, BarChart, LineChart, Donut, CommandPalette.
   - Components are dumb: props in, events out.
   - Charts and Donut are ported from the prototype's `UI.chart` and `UI.donut` as React and SVG, with the empty state, hover tooltip and a text summary for screen readers.
5. **`/dev/ui` page.**
   - Simple hash routing is fine for now.
   - Show every component in every state (default, hover via a forced class, focus, disabled, loading, error, empty) with realistic shop data ("Kashif Property Dealer", "Rs 52,950").
   - Add a theme toggle.
6. **Checks**
   - `check:tokens` (a Node script) fails the run if any file in `src/` other than `tokens.css` contains:
     - a hex colour or `rgb(`;
     - a font size outside 12/13/14/15/20/22/24;
     - a radius outside 6/8/12/9999;
     - a `font-weight` above 650.
   - `check:size` builds the app and fails if the initial JS is over 250 KB gzip.
   - Add `typecheck`, `check:tokens`, `build` and `check:size` to `.github/workflows/v2.yml`.
7. **Behaviour tests** (Vitest + Testing Library):
   - AmountInput emits paisa and shows an error for bad input.
   - Picker works by keyboard alone (type, arrows, Enter, Esc).
   - Drawer traps focus, closes on Esc and returns focus to the trigger.
   - Toast Undo calls back.
   - Donut and BarChart render their empty state with no data.
8. **Screenshots for review.**
   - `npm run shots` (Playwright) saves `/dev/ui` at 1366×768 and 1920×1080, in light and dark, to `v2/review/02/*.png`, full page.
   - Commit them, because Claude reviews from these.
   - Also run axe on `/dev/ui` and fail on any serious or critical issue.

## Not in this task
Screens, data fetching, Supabase client, routing library, sign-in.

## Done when
All checks pass locally and in CI, the screenshots are committed, the PR into `v2-foundation` is open, and the report follows AGENTS.md. Note any DESIGN.md value that proved impractical in the report rather than changing it.
