# Public entry and Settings visual QA

2 December 2026 · Draft continuation on `codex/public-workspace-feedback` (PR #119), starting from `e257f2f`. PR #118 was inspected as inherited in this stacked branch, not as a separate checkout. The fixes below belong to #119; #118's original head was not modified. No merge, production promotion, migration or live account change was performed.

## Browser access

The first Browser request to `http://127.0.0.1:3000/` reached a blank document. No process was listening on port 3000. After starting Vite on `127.0.0.1:3000` with cloud configuration disabled and reloading, the application rendered and both public and isolated demo journeys worked. The previous browser-access blocker is resolved for this session.

The actual application was used for landing, sign-in, signup, reset-link requests, demo entry/exit and Settings. Synthetic `example.invalid` credentials verified local sign-in failure and retained fields; no account was created. Separate temporary Vite fixtures on port 3001 rendered the actual components with mocked auth and demo callbacks for otherwise unavailable loading, recovery and failure states. These fixtures had no real credential, email, MFA or database effect and were removed from the served source after inspection.

## PR #118 — Settings and account access

| Check | Result and evidence |
| --- | --- |
| Appearance and recovery matrix | Inspected at 1440×1000, 1280×900, 768×1024, 390×844 and 360×800 in both themes. Grouped desktop navigation becomes the labelled native selector below 1000px. No sampled document had horizontal overflow. |
| Theme choices | Light and Dark previews retain their own colors in both app themes; selection is programmatically pressed. Space activates a choice. Dark mode survives a reload. |
| Other Settings sections | Profile, Security, Categories and Currency inspected at 390px light and 1440px dark. Demo categories are read-only; currency is locked once entries exist. No profile, password, category or currency mutation was submitted. |
| Recovery content | Device recovery, cloud transaction exports and paper-register import remain distinct. Expanded scope text wraps; the database-backup limitation stays visible. Phone scrolling reaches both export formats and the import action above the dock. |
| Keyboard | End selects Data & recovery in the mobile selector; Tab reaches Download recovery file with a visible 2px outline. Space expands the scope disclosure. Desktop section buttons retain focus. |
| Account forms | Sign-in, signup and reset-link request layouts inspected at all five widths in both themes. Long forms scroll vertically. Incorrect local sign-in preserves the entered fields; unconfigured reset requests show a visible configuration failure. |
| Callback presentation | Mocked access-denied diagnostics remain collapsed until requested. Literal `100%` error text renders without crashing and the query is cleared. This checks AuthScreen presentation, not an actual Google redirect or popup handshake. |
| Password recovery and MFA | Mocked reset mismatch and expired-link feedback inspected at 360px light; recovery form also inspected at 1440px dark. MFA and its failure inspected at 360px dark, with a 1440px light check. No actual password or factor changed. |
| Busy/export safeguards | Recovery busy fixture disables conflicting device actions and both record-export buttons, with a preparing status. Actual demo export displays its unavailable notice and produces no cloud record download. Complete cloud export behavior remains covered by the existing service tests. |

**Repair:** MFA's cancel action was a small unstyled text target and the form actions lacked shared spacing. The form now uses `aq-auth__form`; Cancel and sign out measures **320×44px** at a 360px viewport and receives shared hover/disabled treatment. Rechecked both normal and error layouts after the change.

Evidence: [Appearance matrix](qa/2026-12-02-118-119/contact-appearance.jpg), [Recovery matrix](qa/2026-12-02-118-119/contact-recovery.jpg), [Sign-in matrix](qa/2026-12-02-118-119/contact-signin.jpg), [Signup matrix](qa/2026-12-02-118-119/contact-signup.jpg), [Reset request matrix](qa/2026-12-02-118-119/contact-reset-request.jpg), [MFA repair](qa/2026-12-02-118-119/mfa-360-dark.jpg).

## PR #119 — Public entry and workspace feedback

| Check | Result and evidence |
| --- | --- |
| Landing matrix | All five widths in both themes inspected. Sample identity, exact illustrative amounts and screen-reader data table remain present. At 360px the two hero actions stack; the desktop preview stacks below the introduction on tablet. |
| Actual public journey | Landing → sign-in/signup → Back to home and landing → demo → Settings → Exit demo work through the application gate. |
| Focus repair | Opening an auth screen originally left focus on body, as did Back to home. The auth heading now receives focus on initial entry and mode changes; returning home focuses the landing heading. Typing does not repeatedly move focus. Tab then reaches a meaningful action with a visible outline. Regression assertions cover these paths. |
| Demo pending/failure | Mocked opening exposes a disabled busy button. Rejection shows a persistent inline error; retry re-enters the busy state. Actual demo setup succeeds. Duplicate-call prevention remains covered by the regression test. |
| Session/view loading | Opening status is indeterminate with product identity and no percentage. Neutral list skeleton fits at 390px dark. |
| Render failure/retry | At 360px dark and 768px light, failure actions and unsaved-form note fit. A persistent fixture failure remains contained after retry; allowing the fixture to recover makes Try again render the recovered screen. Reload was not used to discard real work. |
| Reduced motion | Browser emulation of reduced motion returned `animation-name: none` for the opening track and all 14 skeleton pulses. Public/auth matrix captures also used that preference; Settings matrices and the initial public traversal used normal motion. Entrance animations were observed and their finite one-run CSS retained. Physical OS behavior remains unverified. |
| Console | Final actual-app reload and Settings traversal returned no captured warning/error entries. Intentional render-failure fixture logs are separate from that check. |

Evidence: [Landing matrix](qa/2026-12-02-118-119/contact-landing.jpg), [Desktop landing](qa/2026-12-02-118-119/landing-1440-light.jpg), [Loading and failure fixtures](qa/2026-12-02-118-119/contact-states.jpg). The extra Allow recovery in fixture control in the failure image is test instrumentation outside the production boundary.

## Contrast and capture method

Sampled computed text/control colors passed their applicable 4.5:1 normal-text or 3:1 large-text threshold. The lowest sampled auth pair was **4.81:1** in light mode; the dark sign-in sample was **6.36:1**. Expanded recovery in light mode sampled **5.56:1** or higher, and dark recovery/Settings navigation **6.34:1** or higher. Disabled controls were excluded. These are selected solid-color text/control checks, not a complete WCAG audit, placeholder/non-text audit or screen-reader review.

Some initial browser captures lagged behind the DOM during rapid batched transitions. Those public/auth images were replaced with captures taken in a subsequent tool call after each screen settled; the checked-in contact sheets were then visually inspected. Full-size captures, sampled DOM measurements and contrast calculations remain locally under `artifacts/visual-qa-118-119/final/` (excluded from Git); the reviewed contact sheets above are committed review evidence.

## Validation and remaining overhaul

- Full regression suite: **486 tests across 79 files passed** after the focus repair. The subsequent MFA change only adds layout classes/styles and was rechecked visually.
- Focused public/access/export checks: **19 tests passed**. Final production build (including TypeScript), strict TypeScript, lint, generated tokens, the 286-file size ratchet and whitespace checks passed. The review followed the React component guidance for hook dependencies, focus, semantic controls and shared styling.
- Final local main JavaScript: **804.23kB raw / 241.84kB gzip**; primary CSS: **167.41kB raw / 30.30kB gzip**. These are build measurements, not mobile performance results.
- No dependency, financial calculation, posting service, authentication service or database schema was changed.

**Local visual QA for these two stacked batches is complete within the scope above. They remain drafts and are not release-cleared.** Real hosted Google callbacks/popup handshakes, email delivery, recovery tokens, real MFA, authenticated cloud exports/restores and permission/session outcomes remain unverified. Physical phone keyboards and viewport overlap, OS reduced motion, screen-reader announcements, device/PWA behavior and exhaustive accessibility/state coverage still need direct testing.

The overall overhaul remains open. Follow the [experience brief](CASHBOOK_EXPERIENCE.md), [copy guide](INTERFACE_COPY.md) and [full audit](../audit/2026-12-02.md): finish remaining screen/state coverage and representative long data; consolidate financial posting/import retries; resolve authoritative identity/membership and session races; prove encrypted consistent backup/isolated restore; reconcile AI schema and server authorization; verify read provenance; measure mobile performance and reduce initial imports; and continue architecture/style consolidation behind tested contracts. This visual batch closes none of the audit's broader financial, backend, database, security, reliability or performance release gates. Production merge, migrations and release require concrete review and validation first.
