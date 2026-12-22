# Amendment to ADR-0056: fabric backpack pages and 20 bags a page

- **Status:** Draft recording owner approval on 22 December 2026
- **Amends:** [ADR-0056](../0056-addresses.md) and its amendments on [large lists](0056-large-lists.md) (points 2 to 4, 8 and 10)
  and [lists without JavaScript](0056-backpack-fallbacks.md) (the 21-to-30 stage)

## Decision

1. **One table, `FABRIC_PAGES` in `packages/deploy/src/fabric-pages.ts`, lists the fabrics with a backpack page.** The
   gate, routes, sitemap, preview check and Lighthouse list read it. Where `/bags` or `/backpacks` holds the same bags and
   versions as a fabric page, the fabric page is the main address in search. Adding a fabric needs the owner's OK.
2. **`/backpacks` and the fabric pages follow [ADR-0060's numbered pages](0060-numbered-pages.md):** 20 full cards a page, `/page/N` and
   `/compare` from the 21st bag, their redirects when a list shrinks, and their treatment in search. Filtered lists split
   from the 21st match too. This replaces the single page of 21 to 30 bags.
3. **A fabric page has its chart on page 1, and later pages link to it.** This replaces "`/backpacks/uhmwpe` keeps its
   chart on every page".
4. **ADR-0060's script packaging, made for combined lists, does not carry over.** `/backpacks` and the fabric pages share
   the backpacks script.
5. **Fabric pages share two stylesheets,** one for lists of up to 20 bags and the one numbered lists use. No fabric has a
   stylesheet of its own.

No budget number changes.
