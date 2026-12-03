# Charts, entry receipts and keyboard return

3 December 2026 (Asia/Karachi). [Draft PR #120](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/120) on `codex/chart-receipt-resilience`, stacked on PR #119 at `949f6da`. Existing public/Settings QA was preserved. No merge, production deployment, migration or customer-data mutation was performed.

## Implemented

- Receipts put the exact amount first, with wrapping category/account names, notes, void reasons and complete audit identifiers. Routine actions and copy controls have 44px targets. Missing legacy account names, operator names and timestamps show their absence instead of inventing Cash In Hand or Staff Member.
- Screen and paper receipts share amount/direction presentation. Expenses, owner withdrawals and outward adjustments carry the outgoing sign; adjustments explicitly identify increase/decrease or an unavailable direction. Stored amounts, classifications and posting rules are unchanged.
- Clipboard success waits for completion. Denial leaves a persistent useful message and selectable identifiers. An in-flight guard prevents duplicate copies while keeping the initiating control focused.
- Programmatically opened shared modals retain the initiating control. Escape from an Entries receipt returns to its exact row; an open replacement dialog keeps its focus. Existing explicit return refs and busy-state dismissal guards remain supported.
- Category legends wrap long labels and place amounts on their own line on phones. Large totals move below the donut instead of splitting inside its narrow center. Chart navigation has touch-sized controls; the scrollable exact-data table is keyboard focusable.
- Browser printing uses normal page flow, removes the dialog's individual CSS translation and forces a light paper color scheme. Long notes continue across pages rather than being trapped in a fixed overlay. Screen controls and the underlying workspace are excluded from paper output.

## Exact-formatting correction

Long-data QA reproduced `formatPaisa(Number.MAX_SAFE_INTEGER)` displaying `Rs 90,071,992,547,409.90` despite the stored integer ending in 91 paisa. Dividing by 100 lost precision before formatting. The shared regional formatter now formats an exact BigInt whole part and substitutes the exact two-digit remainder into Intl's locale-aware parts. It retains signs, grouping, currency placement, explicit rounding behavior and negative sub-unit values. No stored record or financial arithmetic was changed.

Tests cover positive/negative boundaries, USD/EUR locale placement, exact half-unit rounding and 200 successive near-limit input/format round trips. The screen/print regressions cover all six supported classification/direction combinations used by receipts. This fixes display precision; it does not establish correctness of every aggregate or financial write path.

## Visually verified

The actual receipt and chart components were rendered in isolated Vite fixtures with synthetic data and no cloud configuration. A 20-sample matrix covered receipt and chart layouts at 360/390/768/1280/1440px, in light/dark themes. Reviewed screenshots and DOM measurements showed no horizontal overflow in these samples. The full application demo separately verified Entries → expense receipt → Escape → originating row at 390px, including a visible 2px focus outline and exact sample account/type/date/operator content. A fresh actual-app tab returned no captured warnings or errors during this check.

Additional fixtures covered 140-character unbroken names, the maximum safe amount, long posting keys, missing/invalid time, voided records, eight-category ranked charts, 31 daily observations, signed net results, empty activity and invalid chart amounts. End/Home selection and keyboard scrolling of the exact-data region were exercised. Copy completion retained focus. Sampled light receipt text/control pairs were at least **4.81:1**; dark voided-receipt pairs were at least **6.07:1**. These are selected solid-color checks, not a complete accessibility audit.

Paper verification generated an A4 normal receipt and a three-page long-note receipt from Chromium. Every rendered page was inspected after the final print fixes; the final note (line 36), footer and exact `.91` amount were also found in extracted PDF text. The [paper contact sheet](qa/2026-12-03-chart-receipt/contact-print.jpg) preserves review evidence; PDFs remain local test artifacts. Physical printer output, thermal layouts and other browser print engines are unverified.

Evidence: [Receipt matrix](qa/2026-12-03-chart-receipt/contact-receipt.jpg), [Chart matrix](qa/2026-12-03-chart-receipt/contact-charts.jpg), [Long receipt, light](qa/2026-12-03-chart-receipt/receipt-long-360-light.jpg), [Voided long receipt, dark](qa/2026-12-03-chart-receipt/receipt-long-360-dark.jpg), [Integrated demo receipt](qa/2026-12-03-chart-receipt/app-receipt-390-dark.jpg). Full captures, measurements, archived fixture source and print verification remain under local `artifacts/chart-receipt-qa/`. Temporary served fixture source was moved out of the repository after verification.

The fixture development tab logged Fast Refresh/createRoot warnings while its temporary root was being edited, and Motion logged expected reduced-motion notices during emulation. Those are separate from the fresh actual-app check. Responsive fixture captures used reduced-motion emulation; no physical OS preference or screen-reader behavior is claimed.

## Automated validation

- Full local suite: **501 tests across 80 files passed** after the implementation changes. A later receipt-to-edit focus regression also passed in the final **11-test** receipt run. Earlier receipt/shared-dialog checks passed **31 tests across five files**. Published [PR CI](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47034566266) verified **502 tests across 80 files**, all static checks, dependency audit (zero vulnerabilities) and build at code commit `499cc4e`; its companion push CI also passed.
- Final production build (including TypeScript), lint, strict TypeScript, generated tokens, the 289-file size ratchet and whitespace checks passed. The last change after those implementation checks adds only the replacement-focus test and progress text; lint was repeated for that test.
- Final local main JavaScript: **803.13kB raw / 241.93kB gzip**. These are bundle measurements, not evidence of improved interaction or field performance.
- The React review checked hook ownership, native semantics, focus, duplicate-request guards, shared formatting and retained service boundaries. No dependency was added. Existing host Node experimental localStorage notices still appear in test runs.

## Remaining work and hosted access

The [overhaul worklist](OVERHAUL_PROGRESS.md) tracks the remaining sequence. The source audit's financial, authorization, AI, recovery and performance gates remain open. This batch does not validate authenticated cloud posting, database permissions, real OAuth/MFA/recovery, offline/reconnect or a cloud restore.

Vercel deployment `dpl_5kH6LkE7LCbSEGGi6cM4LtNFciHq` was READY with source `499cc4e` and a non-production target. An authenticated connected-tool request returned HTTP 200 and Shop Pro's HTML/asset markup. Direct browser access reached Vercel's login/protection page. That HTTP delivery check is not hosted rendering, a signed-in journey or database validation. No protection setting was changed. Supabase Preview was skipped. Follow-up documentation-only commits still require their own final CI status check.

Connected Supabase metadata showed no development branches for Shop Pro and no separate staging project. No project, branch, schema or test identity was created. The owner was asked whether an existing isolated shop/staging URL and test identity can be supplied, or whether a separate staging proposal is needed. Supabase Preview being skipped is not database integration evidence.

Reference: [ECMA-402 number formatting](https://tc39.es/ecma402/#sec-intl.numberformat.prototype.formattoparts) defines locale-aware formatting parts; the application retains exact minor units through that presentation boundary.
