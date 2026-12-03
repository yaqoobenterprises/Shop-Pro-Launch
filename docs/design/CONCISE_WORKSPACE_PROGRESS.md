# Concise workspace copy — 3 December 2026

The owner requested removal of repetitive explanatory wording throughout Shop Pro, provided exact Overview/Reports/Accounts/demo examples, and explicitly requested releasing the completed application work now, with later improvements to follow.

Implemented cleanup removes persistent chart tutorials, movement footnotes, account allocation/status descriptions, report footer/export explanations and redundant Settings section descriptions. Account allocation is labelled **Positive balances**; Overview zero/negative accounts have their own short heading. Refresh remains an accessible icon action. The full-width sample-workspace banner is replaced by a small **Demo** badge in the header; Exit demo remains available in the account menu. Cashbook keyboard help is screen-reader-only. LedgerMate shows composer guidance only for connecting/sync errors. Recovery export scope remains available on demand under **Export details**.

Field labels, source errors, missing/mismatched coverage, negative-balance warnings, pending/sync states and financial action confirmations remain. Exact money calculations and persistence paths are unchanged in this wording batch. This is a copy/layout cleanup, not a new audit or financial/backend completion claim.

Existing tests were updated for concise headings while retaining distribution, negative-balance, exact-amount, selection and recovery assertions. Final local/CI results and the exact release head belong in the production release PR. New visual rendering remains unverified because browser access is unavailable. Previously recorded hosted financial/session, authorization/AI, recovery and performance work remains pending.

The production request is limited to the completed application candidate through the existing Git-linked project. No SQL, backup export, live financial test data, environment variables or permissions will be changed as part of that deployment. Record the resulting production commit, deployment evidence and public HTTP/asset smoke results after release; do not equate those checks with authenticated integration testing.
