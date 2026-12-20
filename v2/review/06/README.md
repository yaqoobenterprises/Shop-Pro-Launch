# Task 06 screenshots

Synthetic engine/data runtime; no customer records. Each scene runs axe with no
serious/critical issues and checks horizontal overflow. Reduced motion is on.

| Scene | 1366 light | 1366 dark | 1920 light | 1920 dark |
| --- | --- | --- | --- | --- |
| Quick entry · calculator | [View](sale-1366-768-light.png) | [View](sale-1366-768-dark.png) | [View](sale-1920-1080-light.png) | [View](sale-1920-1080-dark.png) |
| Credit sale · advance hint | [View](credit-1366-768-light.png) | [View](credit-1366-768-dark.png) | [View](credit-1920-1080-light.png) | [View](credit-1920-1080-dark.png) |
| Purchase · two item rows | [View](purchase-1366-768-light.png) | [View](purchase-1366-768-dark.png) | [View](purchase-1920-1080-light.png) | [View](purchase-1920-1080-dark.png) |
| Journal preview | [View](preview-1366-768-light.png) | [View](preview-1366-768-dark.png) | [View](preview-1920-1080-light.png) | [View](preview-1920-1080-dark.png) |
| Field error | [View](error-1366-768-light.png) | [View](error-1366-768-dark.png) | [View](error-1920-1080-light.png) | [View](error-1920-1080-dark.png) |
| Rejected edit drawer | [View](rejection-1366-768-light.png) | [View](rejection-1366-768-dark.png) | [View](rejection-1920-1080-light.png) | [View](rejection-1920-1080-dark.png) |
| Overview · sample shop | [View](overview-1366-768-light.png) | [View](overview-1366-768-dark.png) | [View](overview-1920-1080-light.png) | [View](overview-1920-1080-dark.png) |
| Overview · first run | [View](first-run-1366-768-light.png) | [View](first-run-1366-768-dark.png) | [View](first-run-1920-1080-light.png) | [View](first-run-1920-1080-dark.png) |
| Transactions · filtered | [View](transactions-1366-768-light.png) | [View](transactions-1366-768-dark.png) | [View](transactions-1920-1080-light.png) | [View](transactions-1920-1080-dark.png) |
| People | [View](people-1366-768-light.png) | [View](people-1366-768-dark.png) | [View](people-1920-1080-light.png) | [View](people-1920-1080-dark.png) |
| Person statement | [View](person-1366-768-light.png) | [View](person-1366-768-dark.png) | [View](person-1920-1080-light.png) | [View](person-1920-1080-dark.png) |

`ui-*` shows changed primitives in both themes and sizes. `shell-*` covers shell
regressions. `browser-performance.json` measures 10,000 virtualized entries;
`filter-performance.json` records the separate pure search/index timing.

Run: `cd v2 && npm run shots`.
