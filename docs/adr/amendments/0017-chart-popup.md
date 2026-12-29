# Amendment to ADR-0017: the weight chart's popup

- **Status:** Separate limits approved by the owner on 28 December 2026. The two figures are proposed, and the owner
  confirms them by merging this change.
- **Amends:** [ADR-0017](../0017-budgets.md) and its [deferred backpack chart files](0017-chart-files.md)

## Decision

The popup beside a dot on the weight chart has two files. The owner approved limits of their own for them, apart from the
page's, on 28 Dec 2026. The proposed figures, which the owner confirms by merging this change, are:

- its script, with its styles inside: 5,000 bytes;
- the details file a page's chart names, with each bag's maker, versions, fabrics, prices and front drawing: 10,000
  bytes.

Each limit holds in both gzip and Brotli. Both files load when a reader first points at the chart, taps it or goes to its
bag picker, never before, so a reader who does not use the chart loads neither. Counted with the page's own scripts, the
popup would take a list past its 15,000 bytes for something most visits never load.

The route check leaves out only these two:

- the popup's script, when the chart's script loads it with `import()`. A script tag, a preload, an import in the page or
  a static import counts it as page JavaScript, as before;
- the details file, at its address in the chart's own frame. In any other place it is counted, and the check fails. It also fails when a chart has no
  details address, no details file, or no digest that matches the file.

Anything else either file loads is counted. No other limit changes.

The details file grows with a list, by about 35 bytes a bag: 6,527 bytes for the 189 bags on `/backpacks`, which leaves
room for about 100 more.
