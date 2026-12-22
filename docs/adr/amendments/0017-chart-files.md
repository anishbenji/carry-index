# Amendment to ADR-0017: deferred backpack chart files

- **Status:** Draft recording owner approval on 21 December 2026 (D656)
- **Amends:** [ADR-0017](../0017-budgets.md) and its [route budgets](0017-route-type-budgets.md)

## Decision

On the first backpack listing page, the weight chart has two separate limits. Its script
may cost up to 11,000 bytes and its JSON up to 14,000 bytes. Each must pass in both gzip
and Brotli at the existing edge settings. Both load only when the chart approaches the screen.
The still drawing remains available without either download.

Only the two deferred addresses in the chart frame qualify. A second reference, preload,
import or other file stays in the ordinary accounting. The listing keeps its 15,000-byte
script limit, 14,000-byte external script limit, 39,999-byte HTML limit and 10,000-byte
limit per stylesheet. The route check measures the two files separately on every build.
