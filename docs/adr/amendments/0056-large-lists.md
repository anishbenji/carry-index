# Amendment to ADR-0056: a list of more than 20 bags

- **Status:** Proposed (2026-12-13, pending the owner's acceptance by merging its pull request)
- **Amends:** [ADR-0056](../0056-addresses.md): "The card's detail is not fetched" under **Listing cards**, and the first
  sentence of rule 4 under **What readers can rely on**, both for `/backpacks` with more than 20 bags only
- **Source:** the approved large-lists plan, step 1 (one page of up to 30 bags)
- **Changed 2026-12-21:** point 10 added, with its exception to point 9 (D627, approved by the owner on 2026-12-21;
  accepted when the owner merges its pull request)

## Context

Each full card takes about 750 B of the page's HTML; the limit was 35,999 B on 13 Dec 2026 and was raised to 39,999 B
on 20 Dec 2026 ([list-page-limit amendment](0017-list-page-limit.md), keeping 20 full cards in HTML). `/backpacks`
listed 18 bags at 33,125 B (Brotli) on 13 Dec 2026, so it cannot hold many more full cards.

## Decision

1. **The HTML of `/backpacks` holds at most 20 full cards.** Each bag after them is in the same list as its card's top row:
   the heading with the link to the bag's page, prices and shop links, under the id its card has. The chart and the comparison table cover every bag.
2. **The browser builds the other cards.** Once the first card's drawings are in, the page's script gets two data files
   from the same build and turns each short entry into the full card, in place. The card is the one the build would have
   written: the data is made from that markup.
3. **With data saver on, only the short file the filters read is fetched** until the reader presses "Load … more cards", sorts or filters.
4. **A sort or filter chosen before the cards are in registers at once** and is drawn once, from the latest choice. If the
   data does not come within 10 seconds, the page says that the cards didn't load and offers "Try again". The list stays as
   it was.
5. **The page and its data files carry one build's name.** A missing file, or another build's, counts as a failed download.
6. **Before the 21st bag is published, readers without JavaScript have a second page of full cards and a page with the whole
   comparison.** The build enforces it: it refuses more than 20 published backpacks until the change that adds those pages
   raises that limit (`MAX_PUBLISHED` in `apps/web/build/later-cards.ts`). Only the tests' synthetic site lists 21 to 30.
   The top rows in point 1 hold the cards' places for the script; they are not what those readers are given instead of
   cards. This and those pages replace "that page's full list" in rule 4.
7. **A list of 20 or fewer bags fetches nothing** and is built as before.
8. **No page lists more than 30 bags.** Numbered pages, their addresses and the links between them come after that.
9. **A print holds what is on the page when it is asked for** (decided by the owner, 2026-12-13). Once the later cards are
   in, that is every full card, the chart and the table. Before that, or with data saver on and the cards not asked for, it
   is the first 20 cards, the others' top rows, and the whole chart and table. The button that loads the cards is never
   printed. A later page of `/backpacks` prints as point 10 says.
10. **`/backpacks` has its chart on the first page only.** `/backpacks/page/2` and later keep the "Weight against
   volume" section, its heading and its `#map` address, with the link "Chart on page 1" in place of the chart, its text
   and its legend. The link opens `/backpacks` at the chart, without any filter that is on. The chart grows with every
   bag, and the copy on page 2 took that page past its limit at 43 bags. `/backpacks/uhmwpe` keeps its chart on every
   page, however many bags it lists. A reader who starts on the first page of `/backpacks`
   and pages on in place keeps the chart. One who opens or reloads a later page, or prints it then, gets the link. This
   holds until the chart has a file of its own, planned with the January 2027 chart redesign and at the latest when
   `/backpacks` passes 39,000 B.

## Consequences

- `/backpacks` with more than 20 bags has a stylesheet of its own, with its own bags' rules only, under the same 10 KB limit.
- A card's data is a tree of elements. One list of the elements, attributes and addresses it may hold
  (`packages/deploy/src/card-tree.ts`) is checked by the build, the deploy gate and the browser.
- The deploy gate's allow-list has a row for each data file, which accepts that file's exact shape only.
- The gate's reader-copy check reads HTML. The text of a card built from data is also on the bag's own page, which it reads.
- When a later page has led to the first one in place, the link's address is already open without a chart. The page's
  script then reloads it, and the new page scrolls to the chart.
- No budget number, accessibility check, security header or privacy rule changes.
