# Public entry and workspace feedback

2 December 2026 · Stacked on Settings/recovery PR #118. Draft frontend work; no production promotion or database migration.

## Changes

The landing page now has one introduction, a clearly marked sample workspace and three concise descriptions: Entries, Balances and Reports. Repeated onboarding steps and the second signup pitch were removed. The feature layout uses dividers rather than a repeated row of cards. Existing public styles were updated in their owning stylesheet, including mobile stacking and larger controls.

The sample preview uses a sample-shop identity and the shared term **Net result**. Its figures remain illustrative and its monthly data remains available in a screen-reader table. Neither the preview nor its decorative frame requests customer records.

Demo opening has a synchronous in-flight guard, visible busy feedback and a recoverable error. The theme button names its next action. Sign-in and account creation now wire AuthScreen's existing **Back to home** action through the application gate.

Session restoration shows the product identity and an indeterminate loading state; there is no invented percentage. View-loading skeletons suggest a neutral list rather than dashboard metrics on every screen. The screen error boundary offers a manual render retry before a full reload, with a clear note about unsaved form changes. A persistent failure remains contained; route changes still reset the boundary through the existing view key.

Decorative entrance motion runs once. Loading motion is disabled with reduced-motion preferences. Amounts do not count up or change during animation.

## Verification story and limits

The public journey is landing → sign-in/create account → return home, or landing → existing demo setup → workspace. No authentication or posting API was changed. New regression tests use the real application gate with mocked auth/provider boundaries to verify the return path, alongside demo failure/retry, theme persistence, loading status and recoverable/persistent render failures.

Local browser access is restored and the pending visual pass for this batch and inherited PR #118 is complete within the [recorded QA scope](PUBLIC_SETTINGS_VISUAL_QA.md). Landing, account forms, Settings appearance/recovery were checked at 360/390/768/1280/1440px in both themes, with reviewed screenshots, sampled contrast and keyboard checks. QA found and repaired lost heading focus on auth/home navigation and MFA action spacing/touch targets. Loading, demo failure/retry, render recovery and unavailable auth states were also inspected through isolated component fixtures.

This is not release clearance. Hosted authenticated callbacks/popup handshakes, real recovery/MFA, cloud export/restore, physical keyboards, OS behavior and screen-reader review remain unverified. The branch and both PRs remain draft; no production promotion, merge or migration was performed.

Remaining financial, security, recovery and performance findings are still tracked in the [audit](../audit/2026-12-02.md). A successful app build or record export does not establish a recoverable database backup.

## Automated validation

- Full local suite: **486 tests across 79 files passed**, including eight new public-flow and rendering-recovery checks.
- Production build, TypeScript, strict TypeScript, lint, token generation, file-size limits and whitespace checks passed. The focused application-gate test was rerun after extending it to both account-access modes.
- No new dependency was added. The local build's main JavaScript chunk is approximately 803.90kB raw / 241.77kB gzip, and primary CSS is 167.11kB raw / 30.25kB gzip. These are bundle measurements, not field-performance scores; the initial import graph remains an audit finding.

## Visual QA continuation validation

The follow-up keeps **486 tests across 79 files passing**, with the focused 19 public/access/export checks also passing. Final build, TypeScript/strict, lint, generated tokens, the 286-file size ratchet and whitespace checks passed. Main JavaScript is 804.23kB raw / 241.84kB gzip; primary CSS is 167.41kB raw / 30.30kB gzip. The [QA report](PUBLIC_SETTINGS_VISUAL_QA.md) includes checked-in visual evidence and the still-pending hosted/device checks. CI must be checked against the published continuation; this local validation is not a production release gate by itself.

## References

- [React error boundaries](https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary): retain a boundary for rendering failures and keep recovery explicit.
- [W3C animation from interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html): respect reduced-motion preferences and avoid unnecessary movement.
