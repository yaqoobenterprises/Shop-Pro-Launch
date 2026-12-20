# Task 05 design and acceptance plan

## Audit and scope

The entry point currently mounts the UI kit on every path. The existing data
runtime lists businesses and asks for MFA before opening IndexedDB; Auth throws
when initial session refresh cannot reach the network. The shell must instead
open remembered local books before attempting cloud work. Task 05 supersedes
the prototype's hash routing, demo authentication, setup replacement and mobile
tab bar. DESIGN.md supplies all layout, token and motion values.

Build only routing, authentication, business setup and the persistent shell.
All thirteen workspace pages remain lazy placeholders. No SQL, dependency,
posting-rule, sync ordering, conflict or rejection changes are planned.

## Implementation sequence

1. Data boundary: recover the SDK's stored session before refresh, defer constructing the SDK
   (its constructor itself subscribes and refreshes), retain the session
   only across retryable failures, and expose initialization, MFA and session-end
   state. Definitive failure clears authentication while retaining queued work.
   Open the remembered IndexedDB workspace before business-list/MFA network
   requests. Sync readiness refreshes authentication and keeps the existing
   retry deadlines. Track a complete pull with `meta.synced_at`, never cursor.
   Add user-scoped local-store deletion and phase/business/rejection hooks.
2. History router: validated same-origin next paths, query strings, per-entry
   scroll restoration, route focus/title, development-only UI kit and fixtures,
   lazy auth/setup/placeholder pages and a route error boundary. Keep chrome
   outside page loading and use delayed skeletons only for first complete sync.
3. Auth: centred token-styled panels using existing Field/Input/Button; typed
   input survives errors, submissions are locked, password visibility, signup
   metadata, verification/resend cooldown, MFA, forgot/reset and one exact error
   map. Recovery/verification routes retain the auth context they require.
4. Setup: serialize submissions, list before creating, reconcile uncertain
   create replies before any retry, select/pull the organization, then queue
   stable-identity cash/bank opening entries and optional bank rename through
   BookStore. Empty/zero amounts create no entries. Preserve retry progress in a user-scoped local setup intent (no secrets),
   including the pre-create business list and opening request IDs, so a reload
   after an uncertain response cannot create a second business or opening.
5. Shell: 224 px sidebar, local business/status, grouped navigation, account and
   business menus, rejected-write popover with review callback, command palette,
   typing/modal-safe shortcuts, responsive Drawer/top bar/bottom action,
   accessible pending sign-out confirmation and a separate danger-confirmed
   user-scoped device-removal action (updated task 05, section 4).
6. Verification and delivery: focused real-SDK offline auth, jsdom/IndexedDB,
   router, setup and shell tests; backend-free development screenshot runtime;
   24 desktop/theme captures with axe plus mobile/navigation checks; a real
   Docker Playwright signup/setup/sign-out/sign-in flow under `test:live`.
   The existing live CI job runs this flow after installing Chromium. This is
   the task-authorized exception to the v2-only rule for its workflow update.

## Acceptance and affected files

New `src/app/` modules own router, auth error mapping, application composition,
shell, pages and setup orchestration. Small additions stay in `src/data/`;
extend existing UI primitives only where the shell requires controlled state.
`main.tsx`, `index.html` and `styles/app.css` own startup/chrome styling. Keep
fake runtime and UI kit behind `import.meta.env.DEV` and assert their absence
from the production manifest/bundle. Update `check-size.mjs` to count static
imports for initial gzip, print all-chunk gzip, and keep the 250 KB initial cap.

Every task rule gets a positive/failure regression where applicable: guards and
unsafe next, expired offline versus revoked refresh, zero-network cached open,
first-pull marker and online recovery, signup session/no-session, exact auth
copy and retained input, MFA, exact paisa/capital after sync, duplicate/lost
create replies, status precedence, pending sign-out/device deletion, query and
scroll history, shortcut/modal safety, route errors and production isolation.
Run all six v2 gates and the complete local Docker live suite. Commit captures
under `review/05/` and embed them in one draft PR into `v2-foundation`; record
observed sizes, checks, limitations and questions in `tasks/05-report.md`.

Task clarifications pulled from foundation: separate removal confirmation with
no checkbox in pending sign-out; metadata on bg uses ink-2, while ink-3 is
reserved for surface. Offline/rejection statuses retain warn/neg.
