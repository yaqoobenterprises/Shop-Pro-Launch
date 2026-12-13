# Credit books verification

These screenshots show the application’s read-only sample workspace. No production customer details appear in the images.

| Surface | Verification |
| --- | --- |
| Customers | Search, no matches, opening a statement, stock sale detail, exact outstanding and advance amounts. [Desktop directory](credit-books/customers-desktop-light.png) · [Desktop statement](credit-books/customer-ledger-desktop-light.png) |
| Suppliers | Stock bill and payment history, unapplied advances, mobile navigation. [390px dark statement](credit-books/supplier-ledger-mobile-dark.png) |
| Receivables | Overview navigation, overdue filter, underlying documents and exact partial receipt values. [768px dark directory](credit-books/receivables-tablet-dark.png) |
| Payables | Amount due, stock bill, posted payment and opening advance. [Wide dark statement](credit-books/payables-wide-dark.png) |
| Migration | The isolated Supabase test signs in to disposable shops and posts stock, payments and Cashbook records before migrating. It compares the original rows and then checks amendments, allocations, tenant separation, retries and cash reconciliation. See [the verification script](../../scripts/verify_isolated_inventory.mjs). |

The browser also checked 360px and 390px phone layouts, 768px tablet, 1440px desktop and 1920px wide. Screenshots were captured with Inter loaded and no document overflow. Browser tests use sample records. Writes were exercised on isolated PostgreSQL and Supabase fixtures.
