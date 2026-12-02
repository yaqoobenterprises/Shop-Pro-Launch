# Shop Pro design

The current application uses the versioned Shop Pro 2.1 tokens in `src/design-system/tokens.json`, generated `tokens.css`, and `manifest.json`. The locally hosted Manrope weights and token source hashes are pinned. LF attributes keep these hashes reproducible across Windows and Linux.

## Current implementation

- Desktop/tablet sidebar and shared search/utility header; phone dock with a More sheet.
- Cobalt actions, neutral light surfaces and a dark theme; separate financial income/expense/warning semantics.
- Manrope 400/600/700, tabular amounts, Lucide icons, 44px standard controls, 36px compact controls and 48px large controls.
- Radix-backed dialogs/popovers; shared date, select, table and confirmation components.
- ECharts-backed financial charts with keyboard/exact-value alternatives and reduced-motion handling. Financial figures appear immediately at their actual value.
- Existing component and global CSS still contain historical layout names and overrides. Consolidation is part of the next implementation, not a reason to add another finishing stylesheet.

The December foundation batch corrects input ARIA semantics and sidebar-label contrast. It does not replace the approved production palette or redesign the layouts.

## Next design direction

Read [Cashbook experience](docs/design/CASHBOOK_EXPERIENCE.md) for the proposed visual character, screen contracts, interaction rules and acceptance criteria. Read the [audit](docs/audit/2026-12-02.md) for observed issues and verification limits.

The priority is an enjoyable, reliable cashbook for its current owner. Use realistic workflows and clear financial scope, concise copy, a distinctive visual hierarchy, purposeful motion and responsive composition on every screen. The next design must preserve posting, authorization and recovery contracts; visual polish alone is not a release criterion.
