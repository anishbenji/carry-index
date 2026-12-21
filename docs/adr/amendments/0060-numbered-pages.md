# Amendment to ADR-0060: Numbered pages for combined lists

- **Status:** Proposed (2026-12-21, accepted when the owner merges the pull request that carries it)
- **Amends:** [ADR-0060](../0060-combined-types.md): "There are no numbered or comparison addresses for this group. The
  build refuses more than 20 cards."
- **Source:** the reviewed plan for combined lists past 20 bags

## Context

A list page holds at most 20 full cards in its HTML ([ADR-0056 amendment](0056-large-lists.md)). `/slings` has 15 bags
and grows with each batch, and the build stops at the 21st.

## Decision

1. **A combined list of 20 bags or fewer is one page, as before.** It loads no extra script and has no new address.
2. **From the 21st bag it has numbered pages of 20 full cards:** `/slings`, then `/slings/page/N`. `/pouches` follows the
   same rule. Combined lists skip the one-page stage that backpack lists have from 21 to 30 bags.
3. **The whole table is at `/slings/compare`,** which can be sorted. Its canonical address is the list's, and it is not in
   the sitemap. Each numbered page has its own canonical address and is in the sitemap.
4. **The chart is on the first page** and covers every bag. Later pages link to it.
5. **Type, the other filters and the sort work over every page.** A choice of 20 bags or fewer shows on one page. Shared choices apply on
   arrival, as they do on numbered backpack lists.
6. **Old addresses keep working.** `/crossbodies` still leads to the crossbodies on every page. With JavaScript,
   `#bag-<slug>` opens the page that holds the bag; without it, the first page links that bag's own page.
7. **When the bags on other pages can't be loaded, the list and its address stay as they were.** The page says how many bags didn't load,
   offers another try and links to the bag the address names. Page links work without JavaScript.
8. **When a list shrinks to 20, its page addresses lead to the list and its comparison address to the table,** each with a
   302.
9. **No limit changes.** The filters script and the combined list's script share the 14,000 B limit the backpacks pair has,
   in a check of their own.

## Consequences

- `/backpacks` and `/backpacks/uhmwpe` are built as before, with the same scripts.
- The numbered script is built twice, once for backpacks and once for combined lists. Neither pays for the other's steps.
- The first pull request that takes a combined list past 20 bags also adds its new addresses to
  `data/published-addresses.json`.
