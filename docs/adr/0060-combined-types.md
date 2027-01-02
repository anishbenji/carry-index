# 0060: Lists and charts

**Decision.** Every list page works the same way.

- **A set number of full bags a page,** then numbered pages. `/bags` shows short rows, so it holds more.
- Similar types share a list: a small table in `packages/deploy/src/type-pages.ts` says which.
- **A shared link keeps its filters and sort,** and opens already filtered.
- The rest of a long list loads as the reader needs it. It respects the reader's data-saver setting, stops after a time with a
  way to try again, and prints whole.
- **One weight chart for each list, loaded only when needed.** A short list gets a lower one. Its steps fit its range.
- A bag that changes size has a level bar on the chart, from its smaller to its larger volume.
- A name shows only where it fits, and never sits on another bag's mark.

**Why.** Each new type of bag used to bring its own layout, limits and exceptions. One rule keeps pages quick to load and lists easy to compare.

The numbers: [lists](../public-site.md#lists) and [the chart](../public-site.md#the-chart).
