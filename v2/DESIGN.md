# Shop Pro v2 — design system

The prototype (`v2/prototype/`) shows **what** each screen contains and how it behaves. This file decides **exact values**. Where they differ, this file wins. Never copy CSS from the prototype: its stylesheet has six layers of overrides.

## 1. Principles

1. **Calm.** Neutral surfaces. Colour appears only in data and in the one primary action per screen.
2. **Numbers first.** Figures are the content. They are tabular and right-aligned in tables. Only Quick entry's three Today totals roll into place (owner's decision, 22 Dec 2026; the Overview figures stopped rolling the same day); numbers in tables, lists and reports never animate.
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
| `--bg` | `#f4f5f4` | `#0d0f10` | page |
| `--surface` | `#ffffff` | `#17191b` | cards, tables, drawers |
| `--surface-2` | `#f2f3f2` | `#1d2022` | hovers, segmented track, search box, filled entry fields |
| `--surface-3` | `#e3e6e4` | `#292d2f` | pressed, outlined button border, scrollbar |
| `--line` | `#e6e9e7` | `#25292b` | dividers, table rules |
| `--line-strong` | `#848b87` | `#6a746f` | field borders, the expense chart series (≥ 3:1 on surface and bg) |
| `--ink` | `#16191b` | `#eef0ef` | text, figures |
| `--ink-2` | `#4b5350` | `#a6aeaa` | labels, secondary text, any small text on `surface-2` |
| `--ink-3` | `#6a716e` | `#8c938f` | meta, table headers, **on `surface` only** (≥ 4.5:1 there). On `bg` or `surface-2` use `ink-2`. |
| `--accent` | `#0f7a55` | `#4fd69b` | primary button, links, focus ring |
| `--accent-ink` | `#ffffff` | `#062b1d` | text on accent |
| `--accent-soft` | `#e4f2eb` | `#16281f` | selected row, active filter |
| `--nav-bg` | `#16191a` | `#121415` | the sidebar: neutral graphite, so green stays for money and actions |
| `--nav-ink` / `--nav-ink-2` | `#eef0ef` / `#a3aaa6` | `#eef0ef` / `#969e9a` | sidebar text and labels |
| `--nav-hover` / `--nav-active` | `#202425` / `#2a2f30` | `#1a1d1f` / `#22272a` | sidebar hover and current page |
| `--nav-cta` | `#13805b` | `#3ccf91` | "New entry" in the sidebar, with `--nav-cta-ink` text |
| `--nav-mark` / `--toast-mark` | `#4fd69b` / `#4fd69b` | `#4fd69b` / `#0f7a55` | small green marks: the wordmark dot, the current page's icon, the business tile, the toast icon |
| `--pos-soft` / `--warn-soft` | `#e3f2ea` / `#f8eddb` | `#15271e` / `#33281a` | badge backgrounds |
| `--pos` | `#11784f` | `#4fd69b` | money in, gains |
| `--neg` | `#b03a26` | `#f08f78` | losses, overdue, below zero, errors |
| `--neg-soft` | `#f9e7e2` | `#3a221d` | error field background, overdue badge |
| `--warn` | `#946010` | `#e9b45b` | 31–60 days, pending sync |
| `--chart-in` | `= --accent` | `= --accent` | income series |
| `--chart-out` | `= --line-strong` | `= --line-strong` | expense series (meets 3:1 graphical contrast) |
| `--in-1` … `--in-5` / `--out-1` … `--out-4` | emeralds / neutral greys | emeralds / neutral greys | donut slices: tones of one hue, never a rainbow |
| `--hero-bg` / `--hero-ink` / `--hero-ink-2` | `#0f6b4c` / white / `#c4e6d6` | `#124f3a` / `#f1faf5` / `#a7dcc3` | the Net profit card, the only filled card |
| `--paper` / `--paper-line` | `#fffcf4` / `#e9e4d8` | `#1b1e1f` / `#2d3133` | the entry receipt only |

Graphite and emerald (owner's choice, 22 Dec 2026): greys are neutral, not green-tinted, and green appears only on the Net profit card, actions, money in and the sidebar's small marks.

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

| Quick entry Today totals | 1s | each digit is a 0–9 strip that rolls to the real digit, 45ms apart; the accessible name is always the exact amount |
| Donut | 1s | slices sweep in from 0, 110ms apart |
| Settled in full | 420ms + 320ms | a "Received" or "Paid" stamp, then the row folds away |

Charts draw bars from 0 over 750ms once, and redraw only when the data or the chart style changes, never on hover. Everything else animates `transform` and `opacity` only. Every animation, the rolling digits included, is disabled under `prefers-reduced-motion`.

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

Built from the owner's approved Overview prototype (21 Dec 2026, kept outside the repo because it holds his email and photo). Cards have no outline: `shadow-1` on light, a lighter surface on dark.

1. Four cards: Net profit (the green hero card), Income, Expenses, Cash and bank. Name and figure only; the figures do not animate.

Cards on screen when the page opens rise in, in reading order. Cards further down wait, charts included, and rise in once as they scroll into view.
2. `main-side` row (2 : 1): Income and expenses chart (Bars, Trend, Net; by day up to a month, by week up to four months, then by month) with Best, Average and Days in profit underneath, beside **To collect** (total, four age bars, oldest first, Receive on hover, received in the period at the foot).
3. `main-side` row: **Money in and out**, one donut with Came in / Went out and the income − expenses = net equation, beside **To pay** (the same as To collect, by days since the bill; Pay on hover).
4. `main-side` row: **Recent transactions** (the latest 7; click opens the receipt) beside **Cash and bank** (each account with its share, came in and went out today, and a "Cash in hand is low" nudge below Rs 1,000 that moves money from the bank).

Receive and Pay open a small dialog that posts the same Payment in / Payment out entry as Quick entry. New entry (sidebar button, N, the phone's bottom bar) opens a drawer with the full Quick entry form.

## 3b. Quick entry

Built from the owner's approved Quick entry prototype (22 Dec 2026, kept outside the repo).

1. **One screen.** From 1200 × 560 up the page never scrolls; the side menu's rows shrink with the window so it fits too. Spacing (`--g`) and control heights (`--ctl`, `--ctl-lg`) follow the window height. Only the Today list and an item list longer than three rows scroll, inside their card. Narrower or shorter windows get a normal page: the form, then Today.
2. **One control shape** inside the entry form: filled `surface-2`, no border, 12px radius, an accent ring on focus. The rest of the app keeps outlined fields.
3. **Fixed placement.** A two-column grid that is the same for every type: amount | paid from / received in; account chips (sale, expense, sale return); person | date or date | note; note. Items mode puts the item table first. Below 520px wide (drawers, phones) it is one column.
4. **Payment buttons** show each account with its balance: Cash, up to two banks, Credit. A third bank or more sits behind "Other bank". The three most used income or expense accounts are chips; "All accounts" opens the full list.
5. **Errors sit in the label row**, so nothing moves, and clear as soon as the field is answered.
6. **The journal is always visible** beside Post entry: the biggest debit and credit (one row per account), and "+N more" for the rest. In the drawers it sits under the fields.
7. **Keys:** Enter posts, Alt+1 to 4 switch the four main types, N goes to the amount, Ctrl K searches. After posting the button says Posted, the entry slides into Today, the totals roll and the form keeps the type and the account it was paid with.

## 3c. Monthly bills

Payables has a **Monthly bills** card: each active bill's months still to record (late first) and this month's state (Late, Due today, In N days, Recorded). A bill is either **Same every month** (an amount, and optionally a new amount from a known month, like rent going up) or **Changes every month** (no amount; Quick entry suggests last month's). Record opens Quick entry already filled in (expense account, the supplier on credit, amount, "Shop rent, December 2026"). Nothing posts by itself. Overview's To pay card shows "N bills to record" when a bill is late or due within a week.

## 4. Content rules

- **Numbers:** International grouping (`1,250,000`). Show "Rs" in figures and totals, and omit it in table cells when the column header says "(Rs)". Show decimals only when they aren't `.00`. Negative numbers use `−` (U+2212), never brackets.
- **Dates:** `20 Dec 2026` in lists. "Today" and "Yesterday" appear only in recent-activity lists. The business time zone is Asia/Karachi.
- **Copy:** short. A label, a figure and at most one short meta line. No explanatory sentences on screens; the help is the label.
  - Sentence case.
  - Buttons say the action: "Post entry", "Receive payment", "Close books".
  - Errors come from the database `message` as written.
  - Confirmations name the thing: "Delete entry #482?"
- **Pending offline entries:** a clock icon and no number. Reports show "Includes 3 pending entries".
- **Honest state:** "Synced" only when the server answered and nothing waits. A message says Archived, Closed or Restored only after the server confirms it.
- **Paper and files:** a statement for a customer or supplier holds confirmed entries only and counts what it leaves out. Every other print or CSV marks what still waits.
- **Questions before saving** come one at a time, show the figures, focus the way back and never block: money above what is due (kept as an advance), goods taken back without their sale (the refund, the estimated cost, the profit), and cash in hand going below zero.
- **Two versions of one record** stand side by side, "Saved now" and "Yours", with Keep what is saved and Save mine. Nothing is overwritten unseen.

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
