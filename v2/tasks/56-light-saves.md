# Task 56: lighter saves (Release 3 of the 27 Dec 2026 plan)

App only. No migration, no change to the device format (`openDB` version 2), so the previous version can be put back.

| Before | Now |
| --- | --- |
| Every save read, cleared and rewrote every table | `store.update` works on the rows in memory and writes only the rows that differ, in one transaction. One sale writes 3 records: the entry, the waiting request and the position |
| A sync with nothing new rewrote everything | It writes the time of the check and nothing else |
| 300 waiting entries made 601 calls | Changes are read back after 25 saves in a row and at the end of the queue: about 313 calls. A refusal for a newer version, business details and closing the books are read back at once |
| The books were rebuilt from every entry up to three times per save | `projection.ts` keeps the server's books in memory, puts only changed entries into them (`Book.load`) and adds new waiting work on top |
| A preview copied the books on every key | `Book.fork()` shares entries, lines and index trees, and copies only the lists |

Measured with simulated device storage, one sale, middle of 5 tries: 5,000 entries 990 ms to 10 ms, 10,000 entries 2,008 ms to
33 ms. A preview while typing: 133 ms to 0.9 ms, and 285 ms to 2.3 ms. A real phone still has to be measured.

## Rules to keep

- **Saved rows are never edited in place.** Inside `store.update` put a new object where the old one was
  (`state.people = state.people.map(...)`). Rows are frozen, so a change inside one throws instead of being shown and never written.
  `outbox` and `meta` are copies and may be edited.
- `project()` returns shared books. Work on `project(state).book.fork()`.
- Another tab's save is recognised by `meta.revision`. If it differs inside the transaction, everything is read again first. A tab
  of the previous version rewrites everything and bumps the same number, so old and new tabs work side by side.
- What is kept in memory is checked against the rows by identity before use. `tests/light-saves.test.ts` compares it with books
  worked out from the start after every step of random days.

## Undo

Put the previous version of the app back. The device data needs nothing.
