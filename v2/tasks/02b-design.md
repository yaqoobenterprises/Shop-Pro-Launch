# Review fixes design and acceptance

Apply the updated DESIGN.md without modifying business behavior. Add/map line-strong in light, dark and system themes; point chart-out at it. Share field CSS across Input, AmountInput, Select, DateInput and Picker, including hover/focus/error/disabled precedence. Forward Field's ARIA attributes through custom triggers.

Replace the native Select implementation with a prop-driven Radix Select using the existing pick/popover/menu styles and a checked-item indicator. Use a Light/Dark/System Segmented theme control and place the gallery PeriodPicker in a page-header row with a title.

Acceptance: contrast tests read actual CSS tokens and resolve chart-out aliases, checking both fields/charts against surface/bg in both themes and testing failed contrast. Keyboard-only Select selection/cancellation/disabled coverage; browser computed-style assertions for all five controls in every field state and both themes; four regenerated screenshots and existing axe checks. Run typecheck, test, check:tokens, build, check:size and shots. Only v2 changes, no migration/business logic edits; push to PR #195 and verify v2 CI.
