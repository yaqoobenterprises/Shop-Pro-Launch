# Foundation verification — 2 December 2026

**Scope:** first reliability/accessibility fixes on `audit/product-foundations-20261202`. This report does not clear the broader product overhaul for production.

## Automated checks

| Check | Result |
| --- | --- |
| Full regression suite | 449 tests passed across 74 files on the final application changes. |
| Focused amount/parser/AI compatibility checks | 87 tests passed after preserving leading-decimal input and existing shorthand formats. |
| TypeScript / strict TypeScript | Passed. |
| ESLint | Passed with zero warnings. |
| Generated tokens / manifest | Passed; token and font hashes unchanged. |
| File-size ratchet | Passed; 272 files checked. |
| Dependency audit | Zero reported vulnerabilities after two development dependency patches. |
| Production build | Passed; no production credentials used. |

The Windows host uses Node 26, while existing CI uses Node 22 and production is configured for Node 24. The host emits experimental localStorage notices during tests. Runtime alignment remains a follow-up; these notices are not test failures.

## Financial input → local storage → UI

An isolated local demo was used for the browser workflow. No production transaction was submitted.

1. Entered `PRINT .50` through the actual Cashbook composer.
2. Review dialog showed the decimal amount `0.5`, Printing category, and Cash Drawer.
3. Confirmed the demo entry; IndexedDB inspection returned exactly `amountPaisa: 50` in the demo shop queue.
4. Verified activity row and undo text both show **Rs 0.50** after the formatter repair.
5. Verified income **Rs 26,000.50**, operating result **Rs 22,350.50**, and Cash Drawer balance **Rs 45,000.50** against the sample starting data.
6. Opened Accounts and Reports and confirmed those exact balances/results. No page errors occurred during the final account/report traversal.

The initial run exposed the rounded activity/undo labels, which were corrected. A transient React context error was observed during development hot reload; the subsequent traversal completed without errors. This is not a production session/MFA/posting test.

## Accessibility and responsive inspection

- Live baseline axe scan on the tablet Entries screen identified invalid ARIA attributes and insufficient sidebar-label contrast.
- Corrected search/date semantics, unique calendar IDs, profile-photo labeling and sidebar-label treatment.
- Local light-theme axe scans of Overview, Cashbook, Entries, Accounts, Reports and LedgerMate returned no selected WCAG A/AA violations. A subsequent Settings scan exposed the unlabeled photo input; after repair and a full reload, Settings also returned no violations.
- A phone dark-theme Overview scan returned no violations. This does not establish complete dark-theme coverage.
- Inspected public/demo layouts at 1440×1000, 390×844 and 768×1024. Sampled screens had no document-level horizontal overflow; the wide entries table still requires horizontal navigation on smaller screens and remains a redesign item.
- Keyboard/calendar/focus behavior remains covered by existing control and review-dialog tests. Automated scans do not establish complete screen-reader, contrast-in-all-states, target-size or physical-device compliance.

## Live read-only boundaries

- GitHub main SHA matches the production Vercel source SHA; deployment READY, public landing HTTP 200.
- Unauthenticated `GET /api/ai-chat` returns **401 JSON** before inference.
- RLS enabled on 28 public tables; three reporting views use invoker security.
- No balance/account-movement discrepancies or cross-shop transaction/account references in the aggregate checks.
- No current unsafe transaction amounts/account balances or membership-role disagreements in the checked aggregates.
- Live multi-conversation uniqueness constraint remains; no migration was applied.
- No Vercel runtime error clusters returned for the preceding seven days; no Supabase health findings. Client error coverage is not established by these checks.

## Still required

Authenticated owner/MFA and revoked-session journeys; staff demotion/removal; cloud lost-acknowledgement tests; legacy expense convergence; resumable import; consistent encrypted backup and isolated restore; AI authorization/usage/privacy evaluations; representative load/network tests; full responsive/theme/state review; physical-device PWA checks.

The [audit](2026-12-02.md) and [release guide](../ROLLOUT.md) contain the remaining release gates.
