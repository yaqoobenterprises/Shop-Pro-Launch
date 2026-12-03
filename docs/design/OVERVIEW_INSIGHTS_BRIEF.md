# Overview: understand the shop

Owner feedback, 3 December 2026: Overview and several other screens still need more design work. The workspace should explain the business through meaningful graphs, donuts, lines and enjoyable animation. Existing recovery/precision QA is preserved; it does not mean the product design is finished.

## Next design batch

Lead with the selected period and its operating result. Keep current account balances visibly separate from period income/expenses. Answer a clear shop question with each visual:

| Question | Presentation | Financial meaning |
| --- | --- | --- |
| How did the business perform over time? | Income/expense bars with a net-result line mode and a selected-day detail strip | Net result = income minus expenses; never label it available cash |
| What changed from the previous period? | Same-length comparison and exact absolute changes beside percentage context | Missing/zero prior activity must have honest labels; do not fabricate improvement |
| Where did the money go? | Expense-category donut/ranked bars with selectable shares and exact legend | Selected-period operating expenses, with incomplete/mismatched coverage visible |
| What brought income? | Income-category distribution with the same selection contract | Income sources, distinct from capital added and transfers |
| Where is the shop's money now? | Account balance distribution and an exact account list | Current balances, distinct from historical period totals; negative balances need explicit treatment |
| Why is cash movement different from net result? | Short operating/non-operating movement breakdown | Capital, withdrawals and adjustments are separate; transfers do not change the combined total |

Use the existing chart primitives and complete/scoped reads before adding dependencies. Day view must not pretend a one-point chart is a time trend; offer a clear weekly/monthly exploration. Expose keyboard selection and exact-data access, readable long labels and empty/error/loading states.

Motion should guide attention: short chart entry/selection transitions, clear period changes and a small completion response. Do not count financial numbers through invented values, loop decorative motion or delay input. Respect reduced motion and test both themes at phone, tablet and desktop widths.

## Acceptance and status

- The follow-on [Overview business-insights batch](OVERVIEW_BUSINESS_INSIGHTS_PROGRESS.md) implements income sources, account distribution, signed movement explanation and direct comparison access. It remains visually unverified. Final composition/refinement and owner acceptance are still pending.
- Keep existing source failures independent and preserve exact integer minor units. Use checked aggregates/BigInt where totals can exceed safe integer bounds.
- Verify the new composition visually before claiming it complete. Current chat's browser automation is unavailable; the Windows fallback stopped because it could not confidently determine the browser URL. Automated tests do not replace that visual review.
- After Overview, revisit remaining screens for the same standard of understanding and enjoyment without discarding validated workflows. Hosted/authenticated financial reconciliation remains a separate release gate.
