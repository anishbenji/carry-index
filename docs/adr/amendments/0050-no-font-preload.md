# Amendment to ADR-0050: no page preloads the font

- **Status:** Accepted (owner, 2026-12-01)
- **Amends:** [ADR-0050](../0050-brand-font.md), "every page preloads it" and the bag pages' preload at
  `fetchpriority="low"`.
- **Source:** the owner's answer of 1 Dec 2026 to the director's question (option A, drop the font preload)

## Decision

No page preloads the font. The rest of ADR-0050 stands: one self-hosted file, the `@font-face` rule with
`font-display: optional`, `font-src 'self'`, the 63 kB size row and the one-font build check.

## Measured

A local measurement on 30 Nov 2026 (not at the edge), 5 runs per variant, with and without the preload:

| Measure | With the preload | Without |
|---|---|---|
| Listing first paint, throttled slow 4G | 452 ms | 260 ms |
| Bag page and fabric page first paint, throttled slow 4G | | about 104 ms sooner |
| Listing LCP minus TTFB in the local Lighthouse gate (budget: under 100 ms on text-led pages) | 103 ms | 83 ms |

The preload held first paint, and readers on the slow profile did not get Archivo on the first view even with it.

## Consequences

- The first page of a visit is shown in the system font. Archivo appears from the second page, once the file is
  cached. This is the trade-off: the brand font is given up on a first view, on fast connections too.
- CLS is unaffected: `optional` never swaps the font in under text that is already shown.
- No budget changes. ADR-0017's request limits before LCP, as ADR-0050 amended them (2 on text-led and 3 on
  image-led pages, the font being the extra one), stand as upper limits.
- ADR-0050's "Measured cost" table describes the build with the preload.
