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
15 kB. A page of 18,000 bytes needs a second trip for its last part. These figures model a slow phone (1.6 Mbps down,
150 ms a round trip, processor slowed four times); none was read on a real one.

| Measured | Smaller page | Larger page | Later by |
|---|---|---|---|
| `/fabrics/nylon-makers`, first and largest text (28 Dec 2026) | 13,973 B: 280 ms | 17,749 B: 280 ms | 0 ms; 12 to 24 ms at sizes between |
| The same page, wholly read by the browser | 279 ms | 358 ms | 79 ms |
| The same page, a link to its last maker shows it | 344 ms | 406 ms | 62 ms |
| A bag page's last versions, past the first part sent (20 Dec 2026) | 13,505 B: 235 ms | 15,873 B: 385 ms | 150 ms |

The sizes are Brotli 4, as Cloudflare sends pages. So the top of a page appears as soon as before, and the end of one near
the limit up to about 80 ms later, or about 150 ms where the reader wants something only the second part holds. The
extra 4,000 bytes alone take 20 ms at that speed; the rest is the wait for the second trip.

The home page has not been measured at 18,000 bytes. Nothing checks that the opening of a page that is not a list fits
in its first 14,000 bytes; on every one the styles and the title come first.

## Consequences

- No page gets larger by this change. A page grows only when a later change adds to it.
- `bun run size`, the live size check and the tests in `packages/checks/test/` hold every page to these two limits.
- A page near its limit is split or shortened. A higher limit, or a third one, needs a new recorded decision.
