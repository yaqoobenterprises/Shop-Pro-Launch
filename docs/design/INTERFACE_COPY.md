# Shop Pro interface wording

Use short, concrete labels. Let amounts, status, grouping and familiar icons explain the screen. Keep visible input labels and actionable errors; fewer words must not make an action ambiguous.

| Meaning | Label | Where |
| --- | --- | --- |
| One cashbook record | Entry | Navigation, reports and receipts |
| Prepare a record | New entry | Composer and primary navigation |
| Inspect the parsed record | Review / Review entry | Composer button / accessible name |
| Confirm a financial write | Post entry | Review and pending-entry actions |
| Waiting for confirmation | Pending entry | Device queue and retained drafts |
| Repeat the retained posting | Retry posting | Draft with an existing posting account |
| Confirmed posting | Posted | Confirmation; never use for pending work |
| Prepare an expense | New expense | Expense dialog |
| Confirm an expense write | Post expense | Expense primary action |
| Request is in progress | Posting… | Disabled expense primary action |
| Retained draft with an ambiguous response | Posting not confirmed | Persistent expense error heading; reuse its identity on Retry posting |
| Sum excludes inactive accounts | Active account total | Accounts balance heading |
| Recover a failed supporting read | Retry loading | Account and expense recovery |
| Commit an edited account label | Save name | Inline account editor |
| Export is being prepared | Preparing CSV… | Disabled Entries export action |
| Browser download requested | CSV download requested | Entry export acknowledgement; never claim the file was saved |
| Read failed before a reliable count | Count unavailable / Page unavailable | Register pagination; avoid fabricated zero records |
| View a record | Entry receipt | Receipt dialog |
| Income minus expenses | Net result | Cashbook, Overview and Reports |
| Owner puts money in | Capital added | Classification label |
| Owner takes money out | Owner withdrawal | Classification label |
| Explicit balance correction | Balance adjustment | Classification label |

Classification labels are shared in `src/lib/entryLabels.ts`; stored enum values and accounting rules stay unchanged. Contextual plurals remain natural: expenses, owner withdrawals, entries. Use singular for one entry, including a one-row batch retry.

Receipt labels stay truthful when older fields are missing: **Account name unavailable** or **Not recorded**. Do not infer Cash In Hand, a staff identity or a timestamp. Screen and paper receipts identify outward money consistently; balance adjustments state Increase/Decrease when that direction is available. Exact amounts retain all recorded minor units, including near the supported integer boundary.

Review is distinct from posting. A category suggestion is not a confirmed financial action. Errors must preserve the user's work and explain the next action. Use “Choose a start and end date” rather than a generic invalid-input message.

Report filters show the applied period. Changes inside the dialog apply only after **Apply filters**; **Cancel** discards them. Presets operate on the applied classification and category. Show only non-default filter chips. Export labels name their format: **Export Excel**, **Export CSV**.

Keep source inputs and audit identifiers available on demand. Do not place infrastructure terminology in routine labels. “Recorded at” is sufficient in a receipt; technical timestamps and idempotency identifiers belong in audit details.

Composer labels and review actions have matching English and Urdu keys. This batch is not a claim that every historical string in the product is translated or consolidated.

Reference: [W3C labels and instructions](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html). Persistent labels and just enough guidance support clear data entry; reducing clutter does not justify removing required cues.
