# Amendment to ADR-0051: gallery photos before the largest paint

- **Status:** Accepted by the owner on 13 Dec 2026.
- **Amends:** [ADR-0051](../0051-controls-after-paint.md), requests before the largest paint.
- **Source:** D282, work item #113.

A browser may start fetching a bag's own gallery photos before the main text appears. Each must use
lazy loading and follow both sketches in the document. On slow 4G, nearby photos sometimes start just
before the text appears. In seven alternating loads per device and bag, the median text paint was no
later, though the second sketch took up to 0.3 seconds longer. The text budget, the timing of the
controls and the limits on other requests stay the same.
