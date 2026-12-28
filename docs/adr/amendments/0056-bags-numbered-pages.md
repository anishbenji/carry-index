# Amendment to ADR-0056: `/bags` in numbered pages

- **Status:** Proposed (2026-12-28). The owner decided on 2026-12-28 that `/bags` has numbered pages; the record is
  accepted when the owner merges its pull request
- **Amends:** [ADR-0056](../0056-addresses.md), which lists every bag on one page; the
  [list page limit](0017-list-page-limit.md) of ADR-0017, for `/bags` alone; and [ADR-0015](../0015-static-first.md) and
  [ADR-0051](../0051-controls-after-paint.md), for one inline script on these pages

## Context

`/bags` weighs 35,653 B with 363 bags and may weigh 39,999 B. That is room for about 37 typical bags, or about 9 of the
longest rows. A busy day adds 10 to 40.

## Decision

1. **`/bags` lists up to 200 bags a page:** `/bags`, then `/bags/page/2` and on, headed "Bags · Page 2". The order of types
   and makers stays. A type that does not fit in what is left of a page starts the next one. Only a type of more than 200
   bags is cut, and it goes on at the top of the next page. Up to 200 bags there is one page, as before.
2. **Each page is its own main address in search** and is in the site map, as the numbered pages of `/backpacks` are.
3. **The type links stay on every page** and lead to the page a type starts on. The short addresses do too, so
   `/briefcases` goes to `/bags/page/2#briefcases`. `/bags#totes` lands on the type with scripts, and without them on a
   link to it.
4. **The filters and sorts cover every bag from any page.** A filtered or sorted list is one list at `/bags?…`, without
   page links, and the count names all bags. Reset filters returns to the page it started from.
5. **The other pages' rows are read when the reader goes for the panel:** a pointer over its button, a finger on it, or the
   keyboard. The script fetches the other pages themselves, so there is no second copy of the rows to keep in step. On an
   address with filters, an inline script asks for them while the page still arrives.
6. **If they do not come within ten seconds, or come from another build,** the page stays as it was, says how many bags
   did not load, and offers the same choice again.
7. **Limits:** a page may be 36,000 B, down from 39,999 B, and the filters' script for these pages 8,500 B. With made-up
   bags whose rows are as long as the 40 longest today, the largest page is 19,916 B at 400 bags, 22,238 B at 1,000 and
   29,408 B at 5,000.

## Consequences

- Find in the browser searches one page.
- A first filter waits for the other pages when the reader is quicker than they are.
- What a first filter downloads grows with the list: about 21 KB for each 200 bags.

## Measured

MEASURED
