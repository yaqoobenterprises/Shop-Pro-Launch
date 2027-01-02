# How one sale travels

One credit sale, from the form to the books and back. Paths are from `v2/`. The rules behind it are in `AGENTS.md`.

```text
form -> draft -> engine (provisional) -> IndexedDB + outbox -> sync -> post_entry -> journal lines -> sync back -> screen
|------------------- this device, also offline -------------|        |---------- Postgres ---------|
```

## On the device

1. **The form.** `src/app/daily/EntryForm.tsx` shows the fields. `src/app/pages/EntryPage.tsx` (the Quick entry page) and
   `src/app/daily/NewEntryDrawer.tsx` (the New entry window) hold what was typed as a `FormDraft`, which is text.
2. **The draft.** `toDraft` in `src/app/daily/draft.ts` turns the text into a `Draft`: whole paisa, whole thousandths of a quantity, and the
   id the form made. `src/app/daily/SaveChecks.tsx` may ask first, for example when cash would go below zero.
3. **A try in the engine.** `BookStore.post` in `src/data/book-store.ts` posts the draft into a copy of the books (`Book` in
   `src/engine/book.ts`). `src/engine/derive.ts` works out the lines: debit the customer, credit sales, and for stock items debit cost of
   goods and credit inventory. If a rule is broken, the person sees why and nothing is saved.
4. **One local save.** The request goes into the outbox, and the entry with its provisional lines goes into the local entries. Both are one
   IndexedDB transaction (`src/data/store.ts`), so there is never one without the other. Each person and business has its own database.
5. **The screen.** `project` in `src/data/projection.ts` builds the books again: what the server has, with the waiting work on top.
   Screens read them through `useBook` in `src/data/hooks.ts`. The sale shows at once, marked as waiting, without a number.

## To the server

6. **Sending.** `Sync` in `src/data/sync.ts` runs after a save, when the connection or the window comes back, and every 30 seconds while the
   app is visible. It sends one request at a time, oldest first, through `SupabaseTransport` in `src/data/supabase.ts`. Work that depends
   on something refused stays behind (`heldItems` in `src/data/outbox.ts`).
7. **`post_entry`** (`supabase/migrations/20261220000006_review_fixes.sql`) does all of this in one transaction:
   - `private.begin_write` checks membership and two-step verification, and lets one write at a time into a business.
   - `private.replay` returns the first answer if this id was already posted, so a lost reply is harmless.
   - It checks the date, the closed books and the records, takes the next entry number and stores what was typed in `entries.input`.
   - `private.rebuild` calls `private.derive` for this entry and for every later entry of the same person or item, because those can
     change too. `private.derive` writes the rows of `entry_lines`. Its newest version is in `20270102090000_fast_books.sql`. It starts from
     the balances noted in `private.positions` and `private.sold_positions`, which only repeat what the lines say (`step-3-design.md`).
   - `private.remember` keeps the answer for a repeat.
8. **The last guard.** At commit the trigger `entry_lines_balanced` refuses an entry whose debits and credits differ. Another trigger has
   written every changed entry to `sync_changes`; its lines travel with it (both triggers are in `20261220000001_core.sql`).

## And back

9. **The answer** is the entry with its number and the server's lines. `Sync` stores it over the provisional one and takes the request out of
   the outbox, again in one transaction.
10. **The rest** comes through `pull_changes` (`20261222110039_monthly_bills.sql`): everything in `sync_changes` after this device's cursor.
    That is how later entries that changed arrive, and how other devices get the sale. The page and the new cursor are saved together.

## When it does not go well

- **No connection** (offline, no answer, a gateway error, or the whole database away): the request stays in the outbox, in its place, and is
  tried again after 1, 2, 5, 10 and then every 30 seconds, for as long as it takes. So does a save that met another one (a lock timeout, a
  deadlock). `appError` in `src/data/supabase.ts` tells these apart from the next case.
- **The server cannot finish this one save**, for example in time: it is tried 5 times (`TRIES` in `src/data/sync.ts`), about a minute, and
  the count survives closing the app. Then it is set aside and the rest goes on. The books never refused it, so it still counts on this
  device, marked "Not saved yet", and so does what depends on it, which waits behind it. The app sends the same request again by itself
  every 10 minutes (`LATER`), after all other work, and when it opens. It is also listed under "not saved", where the person can try now,
  change it or discard it; while they look at it the app leaves it alone (`keepStill`). Nothing newer overtakes it wrongly: a later
  change to the same record waits behind it, and an entry the books refuse for want of it (goods whose purchase is set aside) keeps
  counting and goes out after it (`waits_for`). Closing and reopening the books are never tried again by themselves. Posting it again sends the same request or at least the same id, because an earlier try may have been saved.
  What earlier tries sent is remembered (`tried`), so this device's own unseen save is never taken for another device's change (`baseFor`).
- **The server says no:** the request is kept as rejected with the server's words, leaves the totals, and the shop owner reviews it. Other
  work goes on.
- **Two devices edit the same entry:** the date, the note and the rest of the entry (amount, person, items, account) are compared as
  three parts. Changes to different parts are put together. If both changed the same part differently, nothing is overwritten and the
  edit waits for review (`rebaseEdit` in `src/data/book-store.ts`).
- **The two engines disagree:** the server's lines win. `tests/engine-parity.test.ts` exists so that this does not happen.

Known weak points of this path are findings 1 and 4 in [the review](review-2027-01-02.md).
