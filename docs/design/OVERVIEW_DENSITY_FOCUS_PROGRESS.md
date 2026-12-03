# Overview density and field focus

Updated 3 December 2026 (Asia/Karachi). Continues the Overview insights batch; this is not a fresh audit or release approval.

## Trigger and implemented changes

The owner supplied five desktop demo screenshots showing the custom date controls, a large single-source income donut, stretched detail panels and a money-movement chart with four empty rows. The owner also reported outlines appearing on every field.

- Comparison now belongs to the period/date control group. The duplicate options menu and separate comparison toolbar are removed. The selected range sits under the page title. Date inputs reserve space for their calendar button through the owning field-padding rule; mobile custom ranges use two columns and reflow the comparison action.
- Overview detail panels align to their own content. Compact distributions put the chart beside the exact legend when their panel has room. One positive category/account uses a compact selectable exact-value row instead of a full-circle chart. Other chart consumers retain their existing default layout.
- Money movement plots only nonzero contributions and sizes the chart to those contributions. A single contribution gets a plain explanation. Zero contributions remain available under a disclosure; no financial amounts or contributions are discarded. The combined total still uses checked integer arithmetic and is distinct from current account balances.
- Overview's one-date cash-flow chart shows exact values directly, uses a shorter plot, and omits line mode and date-selection controls. Multi-date exploration retains line mode, keyboard selection and the exact data table. Existing Reports chart behavior is preserved.
- Text fields, native selects and shared select triggers use one inset focus underline. Search, Cashbook and LedgerMate composition use one indicator on their owning group. The old unconditional input outline and duplicate composition frames are removed. Keyboard links/buttons/charts and checkbox/radio/range/file inputs retain visible focus outlines. Invalid-field feedback and focused error summaries are retained.
- Existing chart transitions and reduced-motion handling remain in use. No animated financial counters or new dependencies were introduced.

## Verification and limits

- Focused Overview/chart behavior: 36 tests across four files passed, including signed amounts, filtered chart-index selection, zero-contribution disclosure, one/multiple income sources, exact large values, comparison state and one/multiple-date transitions.
- Full local suite: **622 tests / 94 files passed**. Final production build, TypeScript, lint, strict checks, generated tokens and file-size checks passed. Production dependency audit reported zero vulnerabilities. Local Node was `26.14.0`; CI remains Node 22 and production's last recorded runtime is Node 24. Runtime alignment is still a release gate.
- The supplied screenshots are **before-change evidence**. Browser discovery in this chat returned `Local browser access is unavailable for this chat`. These changes have **not** been visually verified. Do not reuse earlier screenshots as evidence of this layout.
- The shared focus change requires scoped visual regression across sign-in/recovery, Settings, Entries, Accounts, Cashbook and LedgerMate: pointer focus, keyboard Tab, error focus, nested pickers, light/dark, 320/390/768/1024/1440 widths, zoom and reduced motion. Earlier unaffected workflow evidence remains valid; focus appearance is reopened for these surfaces.
- New Overview review must cover custom date controls, single/multiple categories/accounts, long labels and maximum exact amounts, positive/negative/zero movement, loading/failure, phone layout and chart selection. Screen-reader and physical-device results remain pending.

## Access and next gates

The owner chose to connect the existing Shop Pro owner account and provide an isolated test shop. A read-only recheck of all three currently linked Supabase accounts still did not expose Shop Pro project `ienwbrrzsutbispaiymi`. No unrelated project was queried or changed. An intention to connect is not evidence of restored access.

The current Vercel read-only production-list check still returned 403 for `only-me-5f44`. The previous team-authorization attempt returned 404; it was not looped. GitHub can still create the normal branch preview. Deployment success reported there does not establish authenticated hosted journeys.

Finish visual review once browser access returns, then authenticated isolated-shop journeys, import/posting retry safety, authorization/AI boundaries, encrypted backup/isolated restore, measured performance and a concrete release review. No production merge, migration or release was performed.
