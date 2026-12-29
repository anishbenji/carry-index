# Amendment to ADR-0017: measure the text on the live gallery page

- **Status:** Accepted by the owner on 13 Dec 2026.
- **Amends:** [ADR-0017](../0017-budgets.md), Lighthouse on the first bag page with photos.
- **Source:** D282, work item #113.

The largest paint on the two gallery pages measured on phones was text in all 20 loads.
The live check therefore counts at most two requests needed for that paint, the document and
the font. It no longer requires an image. On the representative run, LCP minus TTFB from
100 ms to under 300 ms warns. At 300 ms or more the check still fails.

Every real bag page was held to at most 14,000 bytes at that date; on 20 Dec 2026 the bag detail limit
was raised to at most 16,000 bytes ([bag-page-limit amendment](0017-bag-page-limit.md)), and on 29 Dec to
18,000 ([two-page-limits amendment](0017-two-page-limits.md)). The build measures
each one. The separate test that generated styles for 432 invented photos did not render those
photos on the pages.
