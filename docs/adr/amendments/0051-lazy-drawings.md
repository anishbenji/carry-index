# Amendment to ADR-0051: the back and ¾ drawings before the largest paint

- **Status:** Accepted by the owner on 14 Dec 2026.
- **Amends:** [ADR-0051](../0051-controls-after-paint.md), requests before the largest paint.
- **Source:** D303.

A browser may start fetching a bag's own back and ¾ drawings before the main text appears. Each must use lazy
loading and follow the front and side drawings in the document. From 900 px wide a bag page shows all four
drawings, so on slow 4G these two sometimes start just before the text appears.

In twelve alternating loads per bag on seven bags, on a desktop screen on slow 4G, the median text paint was at
most 8 ms later. The high-priority drawing finished downloading up to 81 ms later, and up to 105 ms later in an
earlier set of runs. At 10 Mbps it finished at most 2 ms later. The text budget, the timing of the controls and
the limits on other requests stay the same.
