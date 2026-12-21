# Shop Pro v2 — design system

The prototype (`v2/prototype/`) shows **what** each screen contains and how it behaves. This file decides **exact values**. Where they differ, this file wins. Never copy CSS from the prototype: its stylesheet has six layers of overrides.

## 1. Principles

1. **Calm.** Neutral surfaces. Colour appears only in data and in the one primary action per screen.
2. **Numbers first.** Figures are the content. They are tabular, right-aligned in tables, and never animated.
3. **Label first, short words.** "Receivable", not "Total amount receivable from customers". No helper sentences unless an action can lose data.
4. **One way to do each thing.** One button style per job, one table style, one drawer style.
5. **Laptop first.** It must work at 1366×768 and 1920×1080. Tablet and phone layouts are adaptations, not separate designs.

### Never (the "vibe-coded" list)
Gradients · glass or blur panels (except the sticky phone top bar) · coloured or pastel KPI cards · emoji · icons next to every heading · drop shadows deeper than `shadow-1` on cards · centred page layouts · count-up animations on numbers · "AI" sparkles · placeholder text used as a label · `font-weight` above 650 · text below 12px · more than one primary button on screen · red for normal expenses.

## 2. Tokens

Delivered as CSS custom properties in `src/styles/tokens.css` and mapped into the Tailwind 4 `@theme`. Components use tokens only, never raw hex.

### Colour

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | `#f4f5f7` | `#0f0f11` | page |
| `--surface` | `#ffffff` | `#18181b` | cards, tables, drawers |
| `--surface-2` | `#f2f4f6` | `#1f1f23` | hovers, segmented track, search box |
| `--surface-3` | `#e3e6ea` | `#2b2b30` | pressed, outlined button border, scrollbar |
| `--line` | `#e3e6ea` | `#26262b` | dividers, table rules |
| `--line-strong` | `#848a94` | `#66666f` | field borders, the expense chart series (≥ 3:1 on surface and bg) |
| `--ink` | `#111827` | `#f4f4f5` | text, figures |
| `--ink-2` | `#4b5563` | `#a1a1aa` | labels, secondary text |
| `--ink-3` | `#6b7280` | `#8b8b94` | meta, table headers, **on `surface` only** (≥ 4.5:1 there). On `bg` (sidebar, page) use `ink-2` for meta text. |
| `--accent` | `#1d6b4e` | `#7fcfa6` | primary button, active nav, links, focus ring |
| `--accent-ink` | `#ffffff` | `#0f2a1f` | text on accent |
| `--accent-soft` | `#e5f0ea` | `#1c2e26` | selected row, active filter |
| `--nav-bg` | `#0f2c22` | `#0b0c0e` | the sidebar: the app's one strong brand surface |
| `--nav-ink` / `--nav-ink-2` | `#f1f6f3` / `#a8c1b5` | `#f4f4f5` / `#a1a1aa` | sidebar text and labels |
| `--nav-hover` / `--nav-active` | `#183a2e` / `#21493a` | `#18181b` / `#1c2e26` | sidebar hover and current page |
| `--nav-cta` | `#8fdab4` | `#7fcfa6` | "New entry" in the sidebar, with `--nav-cta-ink` text |
| `--pos-soft` / `--warn-soft` | `#e3f1e9` / `#f8eddb` | `#18291f` / `#33281a` | badge backgrounds |
| `--pos` | `#13774f` | `#74d1a2` | money in, gains |
| `--neg` | `#b4432c` | `#f0927b` | losses, overdue, below zero, errors |
| `--neg-soft` | `#f8e6e1` | `#3a221d` | error field background, overdue badge |
| `--warn` | `#9a640f` | `#e9b45b` | 31–60 days, pending sync |
| `--chart-in` | `= --accent` | `= --accent` | income series |
| `--chart-out` | `= --line-strong` | `= --line-strong` | expense series (meets 3:1 graphical contrast) |

Money-in and money-out signs in lists are plain ink with `+` or `−`. Colour is reserved for profit, loss, overdue and errors.

### Type

Font: **Onest** variable, self-hosted (`@fontsource-variable/onest`), with `font-variant-numeric: tabular-nums` on every number.

| Token | Size / line | Weight | Use |
| --- | --- | --- | --- |
| `text-xs` | 12 / 16 | 450 | meta, table headers, captions |
| `text-sm` | 13 / 18 | 450 | table cells, secondary |
| `text-base` | 14 / 20 | 450 | body, fields, buttons, nav |
| `text-md` | 15 / 22 | 600 | card titles |
| `text-lg` | 20 / 28 | 600 | page titles |
| `text-fig` | 22 / 28 (24 / 30 at ≥ 1600px) | 600 | KPI figures |
| `text-hero` | 32 / 40 | 600 | the one focal figure on Overview (net profit) |

Letter spacing: −0.006em for body, −0.02em for 20px and above. Only these seven sizes exist, and `text-hero` appears once per screen.

### Space, radius, elevation and layout

- **Space:** 4-point scale: 4, 8, 12, 16, 20, 24, 32, 40.
  - Card padding is 20.
  - The gap between cards is 16.
  - Page padding is 32 horizontal and 24 top.
- **Radius:** three values only.
  - `r-sm` 6: badges and chips.
  - `r-md` 8: buttons, fields and menu items.
  - `r-lg` 12: cards, drawers, dialogs and popovers.
- **Elevation:**
  - `shadow-1` (`0 1px 2px rgb(24 24 27 / .04)`) for cards in light mode only.
  - `shadow-pop` (`0 12px 32px rgb(24 24 27 / .14)`) for popovers, menus and drawers.
  - Dark mode uses no card shadow.
- **Layout:**
  - The sidebar is 224px wide, on `--nav-bg`.
  - Every page has one sticky header (64px, `surface`, bottom rule): title left, then search, then the page's actions on the right.
  - Content has a maximum width of 1440px, left-aligned, with 24px top and 32px side padding.
  - Cards in one row are the row's full height (`.page-grid`: `cols-4`, `cols-3`, `cols-2`, `main-side` = 2fr / 1fr). Side columns with two cards stretch the last one, so bottom edges line up.
  - Below 1024px the sidebar becomes a top bar plus a bottom "New entry" button.
  - Below 720px, table rows become stacked rows.
- **Controls:**
  - Buttons and fields are 36px high (`sm` 30).
  - Nav items are 34px.
  - Table rows are at least 44px with 8px × 12px cell padding.
  - Touch targets are at least 40px on touch screens.

### Motion

All motion uses CSS only, with the curve `cubic-bezier(.2,.8,.2,1)`.

| Element | Duration | Animation |
| --- | --- | --- |
| Hovers | 120ms | — |
| Popovers | 160ms | fade with 4px rise |
| Drawers | 240ms | slide |
| Toasts | 200ms | — |
| Page content | 200ms | fade only, once per route |
| Overview cards | 320ms | fade with 8px rise, once, staggered by 30 to 60ms in reading order |
| Share bars | 300ms | grow from the left once, by `transform` |
| Button press | 120ms | 1px settle |

Charts draw bars from 0 over 300ms once. Everything animates `transform` and `opacity` only. Numbers never animate, and every animation is disabled under `prefers-reduced-motion`.

## 3. Components

Each component lives in `src/ui/` and is dumb: props in, events out, with no data fetching. Each has a story on the internal `/dev/ui` page, covering default, hover, focus, disabled, loading, error and empty states in both themes.

| Component | Spec |
| --- | --- |
| `Button` | Variants: `primary` (accent), `secondary` (surface-2), `ghost`, `danger` (neg text on neg-soft). Sizes are md 36 and sm 30. Icon-only variant is square, with `aria-label` required. Loading state keeps the width and shows a spinner. |
| `Field` | Label above, 13px 500 ink-2, never a placeholder used as the label. One error line below in neg. Groups `Input`, `AmountInput`, `Select`, `DateInput`, `Picker`. **One field look for all of them:** `surface` background, 1px `line-strong` border, r-md, 36px. Hover: border `ink-3`. Focus: border `accent` plus the focus ring. Error: border `neg`, background `neg-soft`. Disabled: `surface-2`, text `ink-3`. |
| `Select` | Short fixed lists (entry type, month). Radix Select with the same trigger as a field and the same popover as `Picker`. Never a native `<select>`. |
| `AmountInput` | Right-aligned, tabular, with a "Rs" prefix. Accepts `1,250`, `1250.5` and calculator expressions (`1200+350`), and shows the parsed value on blur. Emits integer paisa. |
| `Picker` | Searchable list in a popover (Radix Popover + cmdk). Used for accounts, people and items. Shows the code or kind as meta. Keyboard: arrows, Enter, Esc. |
| `DateInput` / `PeriodPicker` | Calendar popover. Presets: Today, This month, Last month, This FY, Last FY, Custom. |
| `Segmented` | Track on surface-2; the active segment is surface with `shadow-1`. |
| `Card` | Surface, r-lg, padding 20. Header row has the title (text-md) and at most one link on the right. No nested cards. |
| `KpiStrip` | One card divided into 2–4 cells by 1px lines. Each cell has the label (xs, ink-2), the figure (fig) and one meta line (xs). |
| `Table` | Header line only, no zebra stripes and no vertical rules. Numbers right-aligned. Clickable rows get a surface-2 hover. Subtotal rows use 600 weight; the final row has a double rule above it. Virtualised above 200 rows (TanStack Virtual). |
| `Drawer` | Right side, 480 (`md`) or 720 (`lg`) wide. Header with title and close; footer with actions on the right (primary last). Esc and the scrim close it, and focus is trapped. |
| `Dialog` | Confirmations and the Settings popup (`xl` 960). |
| `Menu` | Radix DropdownMenu, r-lg popover with r-md items. |
| `Toast` | Bottom centre, ink background, with an optional single action ("Undo"). Lasts 5s. |
| `Avatar` | Initials on surface-3, or a photo, in 24, 32 and 40px. Never random cartoon faces. |
| `Badge` | xs, r-sm. Tones: neutral, pos, neg, warn. |
| `Empty` | One title in plain words that says what is missing, and an optional single next step. No stock icon or illustration. |
| `Skeleton` | Matches the final layout's blocks, with a shimmer at most 1.2s. Shown only after 150ms. |
| `BarChart` / `LineChart` / `Donut` | Own SVG components, ported from the prototype's `UI.chart` and `UI.donut`. Thin 1px grid lines, axis labels in xs ink-3, a tooltip on hover, and an empty state. Donut stroke is 7. No chart library. |
| `CommandPalette` | Ctrl K, cmdk. Searches pages, people, accounts, items and entries. |

## 3a. Overview

1. A `KpiStrip` of four cells: net profit for the period, income, expenses, cash and bank. Each meta line compares with the same span of the previous period.
2. `main-side` row: the income and expense chart (Bars, Trend, Net) beside To collect (total, the four age buckets as bars, the top five people, and what you owe suppliers at the foot).
3. `main-side` row: recent entries as a table beside Cash and bank (each account with a share bar, total at the foot) and Where money went.

## 4. Content rules

- **Numbers:** International grouping (`1,250,000`). Show "Rs" in figures and totals, and omit it in table cells when the column header says "(Rs)". Show decimals only when they aren't `.00`. Negative numbers use `−` (U+2212), never brackets.
- **Dates:** `20 Dec 2026` in lists. "Today" and "Yesterday" appear only in recent-activity lists. The business time zone is Asia/Karachi.
- **Copy:** short. A label, a figure and at most one short meta line. No explanatory sentences on screens; the help is the label.
  - Sentence case.
  - Buttons say the action: "Post entry", "Receive payment", "Close books".
  - Errors come from the database `message` as written.
  - Confirmations name the thing: "Delete entry #482?"
- **Pending offline entries:** a clock icon and no number. Reports show "Includes 3 pending entries".

## 5. Accessibility

- WCAG 2.2 AA.
- Every control is reachable and usable by keyboard, with a visible 2px accent focus ring offset by 2px.
- Contrast is at least 4.5:1 for text and 3:1 for UI edges.
- Meaning is never carried by colour alone: overdue shows days, and below-zero shows the sign.
- Charts have a text summary for screen readers.

## 6. Stack decisions

| Need | Use | Not |
| --- | --- | --- |
| Primitives | Radix (Dialog, Popover, DropdownMenu, Tooltip, Tabs) | shadcn defaults (its template look reads as generic) |
| Styling | Tailwind 4 with the tokens above | inline hex, CSS-in-JS |
| Icons | lucide-react, 16px, stroke 1.75 | icon fonts, emoji |
| Tables | TanStack Table + TanStack Virtual | — |
| Server state | TanStack Query | hand-rolled caches |
| Dates | date-fns + @date-fns/tz | moment, dayjs |
| Charts | own SVG (section 3) | ECharts (about 1 MB for bars and a donut) |
| Motion | CSS | `motion` / framer-motion |
| Validation | the shared engine plus zod for RPC payloads | duplicated rules in components |

## 7. Quality gates (every frontend PR)

1. The `/dev/ui` page shows every changed component in both themes.
2. Playwright screenshots of each changed screen at 1366×768 and 1920×1080, in light and dark, are attached to the PR.
3. No raw hex, no off-scale font size or radius: the `npm run check:tokens` script greps for them.
4. axe check passes with no serious issues.
5. Initial JS is at most 250 KB gzip, and route changes take at most 100ms on a mid laptop.
