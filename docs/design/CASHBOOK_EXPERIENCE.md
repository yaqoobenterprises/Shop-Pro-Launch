# Shop Pro cashbook experience

**Status:** owner-approved product direction, updated 3 December 2026. The overhaul is implemented in reviewable draft batches; it has not been released to production. The existing production financial rules and data remain unchanged.

## Character

A calm, confident shop workspace with warmth and small moments of satisfaction. Use the shop's real daily work as the personality: receipts, clear money movements, precise amounts, and useful summaries. Avoid generic marketing dashboards, decorative metric grids, gradients behind every panel, repeated subtitles, oversized empty heroes, and animations that delay work.

Palette direction: warm paper, deep ink, and a jade action accent, with distinct expense/warning colors and a carefully balanced dark theme. Keep the locally hosted Manrope foundation unless usability testing gives a reason to replace it. Use the current financial meanings consistently and validate contrast in both themes.

Daily work should feel enjoyable and worth returning to. Build that satisfaction into the task: enter an amount and purpose, see an exact preview, receive an honest acknowledgement and see the current figures update. Use small receipt/entry responses, purposeful motion and a clear sense of completion. Keep the experience clean, lively and professional; respect reduced motion and never delay work for an effect. The [expense-entry batch](EXPENSE_ENTRY_PROGRESS.md) applies this direction to one frequent workflow.

The owner requested a further Overview design pass on 3 December: clearer business understanding through purposeful graphs, donuts, lines and animations. Follow [the Overview insights brief](OVERVIEW_INSIGHTS_BRIEF.md); existing recovery QA is preserved and does not represent final design approval.

## Information hierarchy

1. **What happened:** the recorded entry and its account/date/type.
2. **What is true now:** cloud-posted balance, selected-period operating result, and last verified source time.
3. **What needs attention:** pending device work, failed posting, incomplete reports, or stale backup.
4. **What to do next:** one clear primary action in the current workflow.

Show trust information where it explains a financial decision. A connectivity indicator must not imply that a pending entry has reached the server. A backup indicator must be derived from an actual verified backup, never a timer or reassuring static copy.

## Screen contracts

| Surface | Core composition | Essential states |
| --- | --- | --- |
| Public landing | Product-specific visual demonstration, concise promise, sign-in and isolated demo | Loading demo, failed demo, light/dark, small phone |
| Sign-in / MFA / recovery | Focused form, useful error, safe return to the workspace | Invalid identity, revoked membership, MFA challenge, expired recovery, offline |
| Shell | Shop identity, search, compact navigation and unobtrusive sync status | Desktop sidebar, compact tablet navigation, phone dock + More, keyboard focus |
| Overview | Balance and period result clearly separated; one primary trend; account snapshot | Zero activity, negative result, partial/unavailable, comparison, custom period |
| Cashbook | Fast input with concise review and an activity list | Exact match, clarification, amount/date error, multi-entry review, posting, pending, failed, undo |
| Entries | Amount-first phone rows and a capable desktop table | Search, filters, pagination, voided entry, details, export progress/failure |
| Accounts | Account balances plus a focused movement workflow | Empty accounts, inactive account, rename, create, transfer preview, overdraft warning, pending transfer |
| Reports | Results before advanced controls; distinct questions per chart | Presets/custom period, complete/partial, empty data, exact-value table, export error |
| LedgerMate | A concise conversation with explicit source/period and useful follow-ups | Unavailable AI, incomplete context, ambiguous date, empty history, multiple conversations, confirmed action |
| Settings | Clear sections for identity, security, appearance, categories and recovery | Save progress/failure, archived category, permission error, device export and restore validation |

## Interaction rules

- Primary controls should be comfortable on touch devices; target 44px or larger for routine actions. Check WCAG's target/spacing requirements for compact secondary controls.
- On phone and tablet, key amounts and actions must be visible without horizontal table scrolling. Retain the full table as an optional detailed view.
- Use a short press response, 140–220ms state transitions, deliberate panel/sheet movement, and a small success acknowledgement. Honor reduced motion everywhere, including JavaScript chart/motion code.
- Money appears at its exact value. Do not animate through fictitious intermediate balances. Make fractional amounts visible in financial detail and reconcile formatting across screens.
- Keep error messages nearby and persistent long enough to act. Preserve entered work after a recoverable failure. Do not say “saved” when only a local queue accepted it.
- Use one focus-management model for dialogs. Escape closes the current layer, focus returns to the initiating control, and financial submission cannot be accidentally dismissed during an ambiguous response.
- Chart color supplements labels and shape. Preserve exact-value tables, keyboard selection, a real zero baseline, signed results, and empty/unavailable states.
- Avoid technical infrastructure terms in normal workflows. Put source/recovery details behind useful labels such as “Pending on this device” and “Last verified backup”.

## Implementation boundaries

- One set of semantic tokens and shared controls; remove competing style overrides while migrating each screen.
- No recalculation of business rules in presentation components.
- One posting service for cashbook, expenses, imports, and confirmed assistant actions.
- One read-result contract for scope/completeness; one exact amount parser.
- Prefer small refactors with behavior tests over a framework rewrite.
- Test fixtures should resemble the owner's work, use clearly labeled sample data, include long descriptions/large values, and never enter production customer records.

## Acceptance before release

- Every screen reviewed at 360/390px phone, 768px tablet, and 1280/1440px desktop, in light and dark themes.
- Entry → confirmation → posting → account movement → overview → report → export agrees on amount, scope and status.
- Network loss before commit and after commit, reload during posting, two tabs, expired session, revoked membership, and retry do not duplicate money or lose pending work.
- Bulk import can resume after partial failure without reposting successful rows.
- Real keyboard navigation, screen-reader announcements, visible focus, contrast, reduced motion, and mobile keyboard overlap checked in addition to automated scans.
- Cloud history and pending device work can each be recovered through a rehearsed procedure.
- Field performance and bundle budgets are measured on representative hardware. Demo screenshots are not a performance benchmark.

See the [audit](../audit/2026-12-02.md) for evidence and release blockers.
