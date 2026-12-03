# Accounts and LedgerMate experience

2 December 2026 · Frontend continuation, stacked on the Cashbook/Reports batch. Production data and schema are unchanged.

## Accounts

Account cards retain provider marks and now show account kind, primary status and a clearer balance hierarchy. Missing account reads do not become a zero total. The existing financial services remain the write boundary.

Move money previews both balances after posting using integer paisa and explains that the total stays unchanged. A negative source balance produces a warning, preserving the existing overdraft policy. Unsupported preview ranges show an error instead of invented figures. This preview is not an authoritative posting receipt.

The transfer service's queued result now receives pending feedback rather than a completed-transfer claim. Errors are visible inside the active form; completed submissions close it and restore focus. Choosing a source account no longer refetches the account list. Form fields fit the dialog rather than forcing horizontal scrolling.

## LedgerMate

The start screen uses task-specific icons and editable question suggestions. Selecting a suggestion prepares the composer; it does not send an inference request. Suggested and typed questions share textarea sizing.

Assistant connection and chat-storage status are separate. Neither is presented as proof of verified financial data. Unavailable AI still lets the user prepare a question; sending stays disabled. Mobile history returns focus to its trigger on closing. Response actions have larger touch targets; reduced-motion settings disable the assistant's repeated animations.

Financial confirmation buttons identify the action: Post entry, Update amount, Void entry or Retry action. A queued create action reports pending rather than success. Existing authorization, confirmation, posting identity and history services are retained.

## Validation and limits

- Full local suite: **467 tests across 76 files passed**. Four new regressions cover exact transfer preview and queued acknowledgement, no refetch on source selection, editable suggestions without inference, and queued assistant-action feedback.
- Build, lint, strict TypeScript, size, token and whitespace checks passed. Focused account/action tests also run after final presentation changes.
- Local demo: previewing a 50-paisa transfer showed Rs 124,999.50 and Rs 45,000.50 from sample balances Rs 125,000 and Rs 45,000. The queued submission reported pending; sample total remained Rs 188,500.
- Inspected 1440px light Accounts, 768px tablet navigation/account layout and 390px dark LedgerMate/transfer dialog. The phone transfer dialog's client and scroll widths both measured 358px; document width and scroll width both measured 390px.
- Verified suggestion drafting, disabled offline Send, mobile history open/close and focus restoration. No captured console errors returned in the final traversal.

Browser verification used isolated sample data. AI was unavailable in the unauthenticated local demo: real inference quality, streaming against the hosted provider, authenticated cloud transfer/posting and multi-chat schema compatibility are **not verified by this batch**. Existing AI authorization, recovery and read-provenance findings remain release gates. Physical-device keyboards, screen-reader interaction and exhaustive state/theme coverage remain outstanding.

Continue with Settings/recovery organization, landing/auth and complete state coverage. See the [experience brief](CASHBOOK_EXPERIENCE.md), [copy guide](INTERFACE_COPY.md) and [audit](../audit/2026-12-02.md).
