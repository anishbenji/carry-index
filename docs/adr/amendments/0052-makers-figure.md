# Amendment to ADR-0052: a maker's figure too far from ours

- **Status:** Accepted by the owner on 30 Dec 2026.
- **Amends:** [ADR-0052](../0052-units.md), rule 2 in [`docs/units.md`](../../units.md).

Rule 2 shows the maker's metric figure and our conversion where its imperial one is more than 4% away. The maker's own
figure stayed in the record, so a reader who opened the maker's page could not see why the two differ.

1. The page now says what the maker prints beside the figure shown, in that unit system only: "its page prints 0.6 lb",
   or "its US page prints 42 oz" where the figure shown is from another of the maker's pages. On a bag page it links
   to the page that prints it.
2. The limit is 4% of the metric figure. A gap under 1 cm is rounding when the maker prints whole centimetres.
3. The metric figure is the one shown, unless another source supports the maker's other figure.
4. Any of the maker's own stores counts as a source for the exact version, not only its US and home-country pages.

The note sits in the Weight and size rows, not in summaries, comparisons or charts, which show no sources.
