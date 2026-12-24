# Amendment to ADR-0017: chart data is limited per page, not added up

- **Status:** Accepted (owner, 2026-12-24)
- **Amends:** [ADR-0017](../0017-budgets.md), its [deferred backpack chart files](0017-chart-files.md) and
  [the same on every list that loads them](0017-chart-files-lists.md)

## Context

The two amendments above give each page with a weight chart 14,000 bytes for its chart's data. The route check holds
each page to that. A row in the root `package.json`, written when the site had one chart, also matched every chart data
file by pattern. With seven charts it held all seven together to 14,000 bytes, a limit no record had set but which
builds had to meet. On 24 December 2026 they came to 13,314 bytes. Each backpack adds about 120, which left room for
about five more. A reader of one page loads one of the files, 3,545 bytes at most.

## Decision

1. The chart data limit is 14,000 bytes for each page, in both gzip and Brotli at the existing edge settings. The
   number does not change.
2. The two `package.json` rows that add the files together are removed. The size check still prints the largest file
   and the total.
3. A page with a chart names exactly one chart data file, once, in the chart's frame, so the limit covers all the chart
   data the page loads. Only `/backpacks`, `/slings` and the fabric pages may have such a chart.
4. Every chart data file in the build belongs to one of those pages.
5. The chart's script loads the file its frame names and no other, and only as the chart comes near the screen. A
   browser test checks this on every page with a chart.

The chart script's 11,000 bytes and every other limit stay as they are.

## Consequences

A reader who opens several charts loads one file for each, and the total across charts has no limit. With made-up bags
shaped like the real ones, the `/backpacks` file is about 9,900 bytes at 200 backpacks and reaches 14,000 at about 290.
That estimate covers the chart's data only, not the page's other limits.
