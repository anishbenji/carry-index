# Amendment to ADR-0017: two page size limits

- **Status:** Decided by the owner on 29 Dec 2026; accepted when the owner merges it
- **Amends:** [ADR-0017](../0017-budgets.md) (N2) and its [route-type budgets amendment](0017-route-type-budgets.md).
  Replaces the limits in the [bag-page-limit](0017-bag-page-limit.md) and
  [nylon-makers-limit](0017-nylon-makers-limit.md) amendments and the 36,000-byte limit of `/bags` in
  [ADR-0056's numbered-pages amendment](0056-bags-numbered-pages.md). Keeps the 39,999 bytes of the
  [list-page-limit amendment](0017-list-page-limit.md).

## Context

Pages had five size limits: 39,999 bytes for lists, 36,000 for `/bags`, 18,000 for `/fabrics/nylon-makers`, 16,000 for
bag pages and 14,000 for every other page. Bags and fabrics added to the site kept bringing one page or another to its
limit, and each raise so far was for a single kind of page.

## Decision

1. **A list page may be up to 39,999 compressed bytes.** List pages are the lists of bags, their comparison tables,
   `/bags` and its numbered pages, and collections.
2. **Every other page may be up to 18,000 compressed bytes.** That is the home page, bag pages, items, fabric notes and
   lists by maker, the glossary, `/learn`, the journal, `/sources`, `/sources/makers`, `/about` and the 404 page.
3. **`/fabrics/nylon-makers` has no route type of its own.** It is a `learn` page like the other fabric pages, whose
   pattern is `fabrics/*.html` again.
4. **Nothing else changes.** Sizes are measured as before (gzip 8 and 9, Brotli 4 and 11 plus the edge margin). The
   opening portion of a list page stays within 14,000 bytes. The limits for scripts, stylesheets, data files, drawings,
   figures and airline files stay, and so do the speed limits.

## What it costs a reader

The 14,000-byte limit let a whole page arrive in the first round trip of a new connection, which carries about 14 to
15 kB. A page of 18,000 bytes needs a second trip for its last part.

The only figures are for two pages, from the amendments of 20 and 28 Dec 2026. They are simulated: a browser on a
laptop, slowed to 1.6 Mbps down, 150 ms a round trip and a quarter of its processor speed, with a server that held back
everything after the first 14,000 bytes (12,500 for the bag page). None was read on a real phone.

| Measured | Smaller page | Larger page | Difference |
|---|---|---|---|
| `/fabrics/nylon-makers` (28 Dec): bytes sent / under the build check | 13,973 / 14,073 B | 17,749 / 18,044 B | |
| First and largest text | 280 ms | 280 ms | 0 ms; 12 to 24 ms later at the two sizes between |
| Whole page read by the browser | 279 ms | 358 ms | 79 ms later |
| A link to the last maker shows it | 344 ms | 406 ms | 62 ms later |
| `/bags/ula-dragonfly-36l` (20 Dec): bytes sent / under the build check | 13,505 / 13,605 B | 15,873 / 15,990 B | |
| First text | 232 ms | 276 ms | 44 ms later |
| Largest text | 280 ms | 276 ms | 4 ms sooner |
| The last versions in the version switch | 235 ms | 385 ms | 150 ms later |

**The largest nylon sample is 18,044 bytes under the build check, just over the new limit,** so it stands for a page at
the limit but could not ship. The next largest is 16,913 bytes: its text came 12 ms later, the whole page 73 ms later and
the last maker 48 ms later than on the smallest.

These figures set no upper bound for other pages, real phones or repeated visits. The home page has not been measured at
18,000 bytes. A list page's opening portion is checked against 14,000 bytes; nothing checks that for the other pages.

## Consequences

- No page gets larger by this change. A page grows only when a later change adds to it.
- `bun run size`, the live size check and the tests in `packages/checks/test/` hold every page to these two limits.
- A page near its limit is split or shortened. A higher limit, or a third one, needs a new recorded decision.
