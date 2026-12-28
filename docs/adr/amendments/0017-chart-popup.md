# Amendment to ADR-0017: the weight chart's popup

- **Status:** Draft recording owner approval on 28 December 2026
- **Amends:** [ADR-0017](../0017-budgets.md) and its [deferred backpack chart files](0017-chart-files.md)

## Decision

The popup beside a dot on the weight chart has two files, and the owner approved separate limits for them on 28 Dec 2026:

- its script, with its styles inside: 5,000 bytes;
- the details file a page's chart names, with each bag's maker, versions, fabrics, prices and front drawing: 10,000
  bytes.

Each limit holds in both gzip and Brotli. Both files load when a reader first points at the chart, taps it or goes to its
bag picker, never before, so a reader who does not use the chart loads neither. Counted with the page's own scripts, the
popup would take a list past its 15,000 bytes for something most visits never load.

The route check leaves out only these two:

- the popup's script, when the chart's script loads it with `import()`. A script tag, a preload, an import in the page or
  a static import counts it as page JavaScript, as before;
- the details file, at its address in the chart's own frame. In any other place it is counted, and the check fails.

Anything else either file loads is counted. No other limit changes.

The details file grows with a list, by about 36 bytes a bag: 6,495 bytes for the 176 bags on `/backpacks`, which leaves
room for about 95 more.
