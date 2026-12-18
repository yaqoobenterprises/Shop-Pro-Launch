# Shop Pro accounting workspace redesign

Restore the approachable character of Shop Pro and make everyday posting, account lookup, and financial review easy to scan.

- Keep Manrope, the existing green and semantic tokens, and the signed-in shell. Use thin separators and flat rows for records, soft green for selection, and one strong action per panel.
- In Cash Book, put the entry form first on mobile and pair it with a compact daily summary and register on desktop. Show income, expense, credit, payment, and other entries in one selector. Keep payment details contextual and make common credit actions visible.
- In Accounts, offer a searchable, grouped chart with direct ledger links. In each ledger, give the closing balance prominence and keep period controls, search, export, and print together. Preserve opening and running balances, account codes, and references.
- In People, align the two outstanding balances and use the same visual language for account links and history. In Reports, show one financial statement at a time alongside the existing operational reporting.
- Reuse existing posting, reads, exports, auth, and theme infrastructure. Verify entry routing and account selection with focused tests, then use Playwright for signed-in desktop and phone flows in Docker.
