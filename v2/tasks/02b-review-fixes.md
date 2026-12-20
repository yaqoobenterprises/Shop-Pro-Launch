# Task 02b: review fixes for PR #195

Work on branch `v2/02-ui-kit` (merge `v2-foundation` into it first: DESIGN.md changed). Keep the PR.

## Must fix

1. **One field look.** Right now the inputs, DateInput and Picker have a heavy `ink-3` border on a `surface-2` fill, while other triggers have no border at all.
   - Apply DESIGN.md §3 `Field` exactly to Input, AmountInput, Select, DateInput and the Picker trigger: `surface` background, 1px `--line-strong` border, hover `ink-3`, focus `accent` border plus the ring, error `neg` border with `neg-soft` fill, disabled `surface-2`.
   - Add the `--line-strong` token (light `#8a8a93`, dark `#66666f`).
2. **Chart contrast.** Set `--chart-out` to `--line-strong` in both themes, so expense bars, lines and the donut segment reach 3:1.
   - Add a unit test that computes the contrast of `chart-out` and of field borders against `surface` and `bg` in both themes, and asserts at least 3.0.
3. **No native selects.** Replace the `<select>`-based `Select` with Radix Select styled like `Picker`: same trigger, popover r-lg, items r-md, a check on the chosen item, and full keyboard support.
   - The gallery's theme switch becomes a `Segmented` control (Light · Dark · System).
   - Add a test that Select works by keyboard alone.

## Should fix

4. **PeriodPicker placement.** In the gallery, show `PeriodPicker` the way screens use it: as a secondary button in a page header row with a title on the left, not under a field label.

## Done when

- All six gates pass and CI is green.
- The screenshots in `v2/review/02/` are regenerated and committed.
- The AGENTS.md report is filled in.
