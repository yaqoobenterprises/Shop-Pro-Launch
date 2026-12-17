# Quick Entry layout and receipt positioning

Baseline: deployed main `b76a92ff3508a1e9a2c9064396153b3532596d10` (#183). Dedicated branch: `codex/quick-entry-layout-20261217`. Existing dirty checkout and the pinned backup checkout are preserved. No AGENTS.md was found in the repository/checked parent locations. Scope is presentation and browser regression coverage; no database, transaction, accounting, permission or posting changes.

## Before editing

- The Cash Book entry/register grid explicitly sets desktop `align-items:start`, so the Activity card can shrink below the New entry card. The register already supports size-contained pagination through ResizeObserver, but its desktop body currently has only a minimum height. Confirm actual geometry across viewports before choosing the bounded adjustment.
- The shared receipt uses a Radix body portal and a centered DialogContent primitive with translation and layered animation styles. The reported side alignment must be reproduced in a real browser; DOM-only focus tests do not prove geometry.

## Acceptance and implementation order

1. Reproduce card-height and receipt-center failures with isolated synthetic demo data in a real browser before changing CSS. Record viewport/bounds and review screenshots.
2. Make the desktop cards balance in their row, with readable controls/rows and bounded pagination. At tablet/phone widths, stack naturally rather than forcing empty matching heights. Check short laptop screens, narrow phones, broad desktops and resized views, without horizontal overflow or excessive blank space.
3. Correct the smallest shared positioning/animation boundary responsible for the receipt offset. Verify both axes, safe viewport gutters, scrollable long content, keyboard focus/return, Escape, normal/reduced motion and scrolled openers. Check other shared dialogs for regression.
4. Run relevant receipt/Cash Book tests, lint/types/strictness, build/budgets and the responsive browser suite. Add geometry regressions to CI. Open a draft PR with before/after evidence; merging/deployment awaits owner review of the concrete result.

Existing source-preserving financial behavior and approved rules remain unchanged. Test only disposable local demo data; never post synthetic records to the live business database. Screenshots/results remain in ignored local evidence directories.

## Confirmed browser evidence and bounded fix

At 1440×900 the initial entry card was 500.7px tall versus 413px for Activity; with note/posted feedback, 684.7px versus 501px. The receipt center was 452px to the right of the viewport center. `workspace-pages.css` explicitly turned receipts into top-right drawers at widths >=1024px; remove that override and retain the existing centered, scrollable Radix modal. Focus containment, receipt fields/actions and print rules are unchanged.

Use equal desktop columns, stretch both cards to their row height and enable the existing size-aware Activity pagination with a bounded scroll fallback. Phone/tablet cards stack at natural heights. Keep their gap between 12px and 24px, including narrow widths where the global page spacing previously collapsed to 8px. Controls retain their existing readable sizes.

The new browser regression covers 320/360/390 phones, short landscape, tablet, 999/1000/1024 breakpoints, 1280/1366 laptops, 1440/1920 desktops and reduced motion. It checks initial/posted card geometry, a long receipt and expanded audit details, viewport centering/gutters, no horizontal overflow, focus restoration/Escape, automated accessibility and shared export-dialog centering. Network writes/external requests are blocked; synthetic entries stay on the isolated demo device.
