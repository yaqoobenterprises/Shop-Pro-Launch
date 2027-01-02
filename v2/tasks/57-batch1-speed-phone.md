# Task 57: batch 1, speed, unfinished forms and phone (Release 4 and 5 of the 27 Dec 2026 plan)

App only, no migration. The first half goes live as release 27g.

- **Unfinished forms** (`src/app/daily/saved-draft.ts`): Quick entry and the New entry window keep a half-filled form per person,
  business and entry type in `localStorage` (`v2-drafts:<user>:<business>`) for a week. It comes back with a request id of its own and is
  checked against the books (archived people, closed accounts, removed items). Posting clears it, and so does Cancel. Forms a link
  filled in are not kept. `deleteLocalStores` removes them with the person's other data.
- **Warm screens** (`src/app/screen.tsx`): after the first screen is open the others load one by one, not with data saving on. A slow
  screen shows an outline after 150 ms.
- **Keyboard:** Enter and Space on a button inside a row do that button's work.
- **Phone:** purchase boxes are named, a message stands above the New entry bar, strips of three cells leave no hole.
- **Scroll bars:** one thin style in the theme's ink (Chrome drew Windows' old bar on four boxes that also had
  `scrollbar-width: thin`), touch screens keep their own, the page keeps the bar's place, and long tables scroll with the page
  (`useWindowVirtualizer`) with the header under the page header. `shots/scroll.spec.ts` looks at every page at four widths.

Still to do in Release 5: own amount first in Ledger, statement and stock card; the second line in Transactions; dates carried by
links from Profit, Balance and Overview; Items labels; Settings on a phone; paused and future bills; one default payment account.

Moved after batch 3: only visible rows drawn in the Journal, keeping the previous version's offline files.
