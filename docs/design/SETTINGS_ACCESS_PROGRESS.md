# Settings, recovery and account access

2 December 2026 · Stacked on the Accounts/LedgerMate batch. This is a draft continuation, not a production release.

## Experience changes

Settings uses grouped navigation on larger screens and a labelled native section selector below 1000px. Appearance offers visual light/dark previews with a programmatic selected state. Recovery separates device recovery, cloud transaction exports and paper-register imports. Longer recovery scope information is available on request; the limitation that record exports are not database backups stays visible.

The sign-in frame uses a small code-native cashbook illustration and a single product description. Its arrival animation runs once and respects reduced motion. Recovery password labels now identify their inputs. MFA instructions no longer repeat the same paragraph. The sign-up password hint reflects the existing minimum-length validation rather than implying an additional enforced rule.

Google access errors give a concise next step with expandable diagnostics. Access denial no longer asserts that the app must be in testing mode. OAuth descriptions from URLSearchParams are not decoded twice: a literal percent sign previously could throw during rendering.

## Export correction

Settings previously made one unpaginated transactions request. CSV and JSON now use the shared paginated cloud reader with all statuses, preserving integer paisa, record fields and voided entries. Unavailable or detectably incomplete reads reject instead of downloading cached or partial records. CSV uses the existing escaping/formula-neutralization utility. One in-flight record export is allowed; download resources are released on completion or failure.

JSON remains an array of transaction records, with the shared reader's category/account display fields when available. File names now start with `shop_pro_transactions_`; exports follow the shared reader's newest-first ordering. No repository importer consumes the old full-dump name or requires the old ordering.

These are record exports, not consistent database snapshots. Pagination does not provide a point-in-time guarantee during concurrent writes. Device recovery still includes this shop's queued transactions and offline drafts, plus eligible desktop SQLite data; it is not proof of cloud recoverability. Restore authorization, organization validation and confirmation remain in the existing restore services.

## Validation

- Full local suite: **478 tests across 78 files passed**.
- Eleven new tests cover sign-in failure retention and password visibility, reset-link submission, labelled password recovery and mismatch rejection, OAuth diagnostics and percent characters, theme selection, separate recovery actions, busy-state controls, and cloud export/CSV failure behavior.
- Production build, lint, strict TypeScript, generated tokens, size limits and whitespace checks passed. Focused tests and lint passed again after final cleanup.
- Tests use mocked authentication and the isolated test Supabase configuration. No live password, MFA, restore or database mutation was performed.

Local visual browser QA is **complete within the documented scope** on stacked PR #119, which includes this batch. Appearance/recovery and account forms were inspected at 360/390/768/1280/1440px in both themes; other Settings sections received phone/desktop checks. Screenshots, overflow, sampled contrast, keyboard traversal, theme persistence, busy controls and mocked recovery/MFA/callback states are recorded in the [QA report](PUBLIC_SETTINGS_VISUAL_QA.md). MFA spacing and its 44px cancel target, plus auth/home heading focus, were repaired on #119; this PR's original head was not rewritten.

Real hosted callback/popup, recovery-token, MFA and cloud export/restore journeys remain unverified, along with physical-device keyboards/OS preferences and screen-reader interaction. Both batches remain draft and require those checks and the audit release gates before release. Passing local QA is not proof of cloud recoverability.

## Remaining product work

The frontend priority does not remove the rest of the audit scope. Continue the existing audit findings and document evidence for each release condition:

| Area | Required outcome |
| --- | --- |
| UI/UX | Finish remaining screens and loading, empty, failure and pending states; verify responsive layouts, keyboard use, reduced motion and concise labels. |
| Financial logic | Consolidate posting paths, make import retries safe, and preserve exact amounts, account movements and reconciliation invariants. |
| Backend, APIs and security | Authoritative identity/membership, session boundaries, database permissions and AI action authorization tested across shop boundaries. |
| Database and reliability | Consistent encrypted cloud backup, isolated restore rehearsal and measured reconciliation; validated migrations with an application rollback. |
| AI | Repair and verify conversation schema compatibility, source/period context, deterministic financial calculations and confirmed actions. |
| Performance | Measure actual loading and interaction costs on representative mobile hardware/network; reduce the initial import graph and set bundle budgets. |
| Architecture and code quality | Extract responsibilities behind stable contracts, consolidate owned styles, retain useful regression coverage and keep setup/recovery documentation current. |
| Release | Green CI, reviewed preview, verified recoverable backup, staged schema changes and a test-shop smoke test before production promotion. |

The [audit](../audit/2026-12-02.md) remains the source of outstanding findings. The [experience brief](CASHBOOK_EXPERIENCE.md) and [copy guide](INTERFACE_COPY.md) govern the continued frontend work. No merge, production promotion or migration is part of this batch.

## References checked

- [Supabase select](https://supabase.com/docs/reference/javascript/select): pagination is necessary for result sets exceeding the API response limit.
- [W3C labels and instructions](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html): keep useful input cues visible while making longer instructions available on request.
- [PostgreSQL pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html): a consistent database backup has a different contract from application record exports.
