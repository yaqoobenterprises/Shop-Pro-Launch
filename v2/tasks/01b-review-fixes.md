# Task 01b: review fixes for PR #194

Work on branch `v2/01-posting` (merge `v2-foundation` into it first). Add a new migration `20261220000006_review_fixes.sql`. Do not edit migrations 0001–0005.

## Must fix

1. **Rebuild speed.** `private.rebuild` calls `private.refs(input, 'person_id')` for every candidate row. That runs recursive plpgsql per entry and gets slow after thousands of entries.
   - Add `entries.person_ids uuid[] not null default '{}'` with a GIN index (`where deleted_at is null`). Backfill it from `private.refs(input, 'person_id')`.
   - Set it in `post_entry` and `update_entry`.
   - Use it in `rebuild`, `delete_entry`, `restore_entry` and `check_people` callers instead of calling `refs` on stored rows. Keep `entries.person_id` as is.
   - **Test:** seed 5,000 entries across 50 customers and 20 items. A backdated `update_entry` on the oldest credit sale must re-derive only that customer's later entries (assert on `version` changes) and finish in under 2 s in PGlite.
2. **Person type change.** `save_person` blocks a type change only when the person has lines. A cash sale stores the customer on the entry, not on a line. If that customer becomes a supplier, any later rebuild of the sale fails.
   - Block the change when any non-deleted entry has the person in `person_ids`.
   - **Test:** cash sale with a customer, then change the type to supplier. Expect `person` "This person already has entries".
3. **Typecheck.** Add `@types/node` (dev), plus a `tsconfig.json` covering `tests/` (strict, noEmit) and `"typecheck": "tsc -p ."`.
   - Run it in `.github/workflows/v2.yml` before the tests. You may edit that one file outside `v2/`.

## Should fix

4. **Numbers come back as text.** Report columns of type `numeric` reach the client as strings.
   - Cast the money columns to `bigint` in all reports. The sums are bounded by line limits times line count, so they fit.
   - Keep `qty` and `unit_cost` as `numeric`.
   - **Test:** `typeof` of `balance` from `account_balances` is a number in the PGlite result.
5. **Duplicate entry ID.** `post_entry` with an `id` that already belongs to another business currently surfaces as a raw unique-violation error. Map it to `private.fail('duplicate_id', 'Try again')`. Add a test.

## Done when

- `npm run typecheck` and `npm test` both pass, and CI is green.
- Push to the same PR, and end with the AGENTS.md report.
