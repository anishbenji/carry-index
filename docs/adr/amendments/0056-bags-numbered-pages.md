# Amendment to ADR-0056: `/bags` in numbered pages

- **Status:** Proposed (2026-12-28). The owner decided on 2026-12-28 that `/bags` has numbered pages; the record is
  accepted when the owner merges its pull request. Its 36,000 B page limit is replaced by ADR-0017's
  [two-page-limits amendment](0017-two-page-limits.md) (29 Dec 2026): 39,999 B
- **Amends:** [ADR-0056](../0056-addresses.md), which lists every bag on one page; the
  [list page limit](0017-list-page-limit.md) of ADR-0017, for `/bags` alone; and [ADR-0015](../0015-static-first.md) and
  [ADR-0051](../0051-controls-after-paint.md), for one inline script on these pages

## Context

`/bags` weighs 36,292 B with 372 bags and may weigh 39,999 B. That is room for about 30 typical bags, or about 8 of the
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
   did not load, and offers the same choice again. A shared link does the same. All numbered pages of a build carry one
   name, made from all their text. Rows are joined only from pages with the same name, each bag once and all of them
   there. Try again opens the filtered list's address, so every page is read afresh.
7. **On Back and Forward the list follows the address.**
8. **Limits:** a page may be 39,999 B, like every other list page (36,000 B until ADR-0017's
   [two-page-limits amendment](0017-two-page-limits.md) of 29 Dec 2026), and the filters' script for
   these pages 8,500 B. With made-up bags whose rows are as long as the 40 longest today, the largest page is about 19,900 B at 400 bags, 22,200 B at 1,000
   and 29,400 B at 5,000.

## Consequences

- Find in the browser searches one page.
- A first filter waits for the other pages when the reader is quicker than they are.
- What a first filter downloads grows with the list: about 21 KB for each 200 bags.

## Measured

On a simulated slow phone (1.6 Mbps, 150 ms round trip, Brotli; Chromium also with a CPU four times slower), 372 bags,
one page against two, taken in turn, medians of 15 runs, in ms. The times run from opening the panel to the filtered
list. "At once" leaves no pause between the two, which is quicker than a reader can choose.

| First use | Chromium | WebKit |
|---|---|---|
| A volume, at once | 118 → 333 | 49 → 308 |
| A fabric, at once | 114 → 362 | 59 → 328 |
| A sort, at once | 177 → 398 | 57 → 331 |
| A volume, after half a second | 116 → 75 | 48 → 35 |
| Opening `/bags?fabric=ultra` | 673 → 679 | 1,001 → 1,084 |
| First paint of `/bags`, font not saved | 248 → 248 | 331 → 744 |

**The first paint in WebKit.** When a page is all in before the font's 0.1 s grace is over, and it has neither a picture nor
much running text, WebKit keeps the previous page on screen until the font arrives. `/bags` has only short lines. On one
page it took 0.36 s to arrive and so was drawn in the system font first; in pages it is all in by 0.28 s.

- `/bags` paints later only between about 1.6 and 2.5 Mbps (at 150 ms). At 1.3 Mbps and below, and at 3 Mbps and above,
  the two are within 10 ms of each other. With the font saved from an earlier page both paint at about 210 ms.
- `/learn`, `/journal` and `/sources` already wait like this at every speed measured (`/learn`) or on the slow phone (the
  other two). `/`, `/backpacks`, `/slings`, a bag page, `/fabrics/ultra` and `/about` paint within 340 ms.
- macOS 27.3's own WebKit does the same: 310 → 731 ms on the slow phone, 172 → 165 ms at 12 Mbps.
- A layout change by script, a CSS animation, `font-display: swap` and `fallback`, and a long paragraph did not end the
  wait. A picture did, but one added only for that would be for the browser and not for the reader.
