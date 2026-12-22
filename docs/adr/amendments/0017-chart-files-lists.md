# Amendment to ADR-0017: deferred chart files on every list that loads them

- **Status:** Draft recording owner approval on 22 December 2026
- **Amends:** [ADR-0017](../0017-budgets.md) and its [deferred backpack chart files](0017-chart-files.md)

## Decision

The first page of `/slings` and of each fabric backpack page has the same two separate limits as `/backpacks`: 11,000
bytes for the chart's script and 14,000 bytes for its JSON, each in both gzip and Brotli. The same conditions apply: only the
two deferred addresses in the chart frame qualify, and both load only when the chart approaches the screen. No limit
changes.
