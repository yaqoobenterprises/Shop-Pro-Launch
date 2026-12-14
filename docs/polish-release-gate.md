# Shop Pro polish release gate

Approved scope: UI and read workflows only. LedgerMate remains enabled. No production database writes, schema changes, historical deletions or changes to posting calculations.

## Recovery audit
The existing on-demand GitHub backup exports public application data and validates an archive. It is not evidence of a full Auth/private-schema recovery. Do not enable a new schedule or store additional sensitive data until encrypted backup destination, scope, retention and credentials are verified. Verify an isolated restore (schema, roles, Auth, row counts, balances, RLS and private schemas), then confirm production backup policy. No restore into production.

## Release requirements
- All required existing CI jobs pass; do not remove required push/PR checks until branch rules are independently verified.
- Verify responsive pages, keyboard/touch navigation, both themes, date boundaries, receipt opening, account filters, signed balances, offline retry, Excel/CSV parity and authorization in an isolated environment.
- Verify database policies and actual backup recovery separately; record evidence and blockers.
- Vercel preview disabled for this branch; no merge, promotion or deployment before explicit final approval.
- Preserve retired inventory history and server-side dependencies. Delete legacy code only after import/reference and test coverage verification.
