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
