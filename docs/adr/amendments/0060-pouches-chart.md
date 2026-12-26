# Amendment to ADR-0060: The pouches chart

- **Status:** Accepted when the owner merges the pull request that carries this record
- **Amends:** [ADR-0060](../0060-combined-types.md), the charts of the lists it covers, and
  [chart data per page](0017-chart-data-per-page.md), decision 3
- **Source:** The owner's decision of 25 Dec 2026: "Also update all remaining charts to the current standard"

## Decision

1. `/pouches` has the deferred weight chart, with the axes and guides of `/slings` and the same limits as every other
   list. The still chart it had, drawn into the page at build time, is retired, as no other page used it.
2. A pouch over 454 g/L lies past the first imperial guide, 1 L/lb. Guides are whole litres per pound
   ([`docs/units.md`](../../units.md), F-3), so no guide can lie beyond it.
3. Switching units redraws the chart at once. The still chart turned its lines from one unit's rates to the other's.
