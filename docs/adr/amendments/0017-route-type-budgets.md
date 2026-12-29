# Amendment to ADR-0017: size budgets by route type, judged per page

- **Status:** Accepted (owner, 2026-12-04, restructure question 7, option a); amended by
  [ADR-0056](../0056-addresses.md) on 2026-12-08 (addresses, not numbers), by the
  [bag-page-limit amendment](0017-bag-page-limit.md) on 2026-12-20 (`/bags/<slug>` HTML raised to 16 KB) and by the
  [list-page-limit amendment](0017-list-page-limit.md) on 2026-12-20 (listing HTML raised from 35,999 B to 39,999 B,
  dropping the 90% early stop while keeping 20 full cards in HTML); its HTML limits are replaced by the
  [two-page-limits amendment](0017-two-page-limits.md) (29 Dec 2026)
- **Proposed amendments:** [Deferred backpack chart files](0017-chart-files.md),
  [the same on every list that loads them](0017-chart-files-lists.md),
  [the airline summary's address](0017-airline-summary.md),
  [the weight chart's popup](0017-chart-popup.md)
- **Amends:** [ADR-0017](../0017-budgets.md) (N2), how its size rows are applied; the three combined rows (every front
  and side drawing, every back and three-quarter drawing, all fabric figures) are retired and replaced by per-file caps.
  No other number changes.
- **Source:** the director's route-budget memo of 4 Dec 2026, revised after one review round; the owner's answer R7 (a)
  of 4 Dec 2026

## Context

The size gate is `size-limit` rows in the root `package.json`: a gzip and a Brotli row per named page, and a build
fails when a built page matches no row, so every new bag needs new rows. Three glob rows measure the sum of the files
they match. Measured live on carryjournal.com on 4 Dec 2026 (`curl` with `Accept-Encoding: br`): front and side
drawings 221,431 B against 225 kB, back and three-quarter drawings 436,644 B against 440 kB; the largest single drawing
file 64,795 B. The next bag's drawings fail both combined rows. The restructure ([ADR-0053](../0053-item-addresses.md))
adds route types: items at `/gear/<slug>`, category listings and collections.

## Decision

1. **Budgets by route type, each page judged on its own**, with ADR-0017's numbers:

   | Route type | HTML (gzip and Brotli) | JavaScript |
   |---|---|---|
   | Home `/` | 14 KB | 8 KB |
   | Listing: `/bags`, a type's own page (`/backpacks`), a filter page (`/backpacks/uhmwpe`), and `/uhmwpe-backpacks` until it redirects | 40 KB, the fold in the first 14 KB | 15 KB before a widget opens |
   | Item: `/bags/<slug>` for a bag, `/gear/<item>` for anything else | 14 KB | 8 KB, widget code included; airline-fit data loads on open, outside the cap |
   | Learn note, glossary, hubs | 14 KB | 8 KB |
   | `/sources`, `/about`, 404 | 14 KB | 8 KB |

   The "before a widget opens" cutoff applies to listings only, filter pages included. On every other page, code a widget
   loads on first use counts toward the 8 KB cap, as ADR-0015 requires; data a widget fetches (the airline-fit data)
   stays outside the JavaScript cap and gets its own per-file cap (decision 2).

2. **Per-file caps replace the combined rows.** A drawing file is capped at the larger of today's largest file and the
   largest file in the three drawing sets in progress, plus 15%: about 75 kB Brotli on today's numbers, confirmed
   when those sets are measured. A fabric figure is capped at 2.4 kB per file, today's largest-figure row applied to
   every figure. Photos, airline-fit data, a search index and the listing's card-detail files get a per-file cap
   when each first ships. There is no per-model drawing cap: the version drawings already queued would fail one set
   just above today's largest four-file set.
3. **The table lives in `packages/deploy/route-budgets.json`**, a path that never auto-merges; it is on the standing
   never-auto-merge list in `docs/brief/unified-brief.md`. Rows are keyed by route
   type from the route list. The per-file check in `packages/checks` and the live post-deploy check read it;
   `size-limit` keeps the rows that are not per page: the JavaScript bundles, the CSS sheets (ADR-0017's whole-site
   CSS under 10 KB) and the font file (ADR-0050, at most 63 kB). A built page that matches no route type still fails the build.
4. **A forecast line** prints, for each listing, the marginal bytes per item (card, table row and chart point, gzip
   and Brotli), how many items still fit and the drawing bytes loaded on first view. At first the 90% threshold
   applies to listings only, filter pages included: one fails the build at 90% of its HTML budget. Every other page fails at
   100% of its budget, as today, so the two fabric pages at 96 to 97% do not block the gate PR.
5. **Lighthouse pages are named in the budget file**; swapping one is a reviewed change.

## Consequences

- Not decided here: two per-file drawing rows already exist, 28.5 kB per front or side drawing and 65 kB per back or
  three-quarter drawing (both marked pending the owner's confirmation). They stand until the cap in decision 2 is
  confirmed; whether they are kept beside it is the owner's call at that point.
- A new bag is a data-only change; budgets change only in `route-budgets.json`, by a recorded decision.
- This record adds no budget file: the gate PR adds it, before the Card content release.
- The listing's per-model growth (about 1.3 to 1.5 KB gzip per model on today's card, measured 4 Dec 2026 by removing
  cards from the live listing and recompressing with `gzip -6`) is re-measured on the card-content build and again
  on the slim-card build (ADR-0053, decision 6).
- Two fabric pages sit at 96 to 97% of 14 KB (Brotli, 4 Dec 2026); new note text waits until they are trimmed or
  split.

## Amendment, 12 December 2026 (owner, D248)

On `/backpacks`, keep the full cards until the complete HTML reaches 35,000 B in either gzip or Brotli.
At that point omit At a glance. If the result still reaches 35,000 B, use compact cards.
This replaces the 30,000 B trigger and the rule that simplified cards when two or fewer additional bags
would fit. Decision 4's forecast remains informational for card selection. The listing still fails at
36,000 B, so 35,999 B remains the maximum.

## Amendment, 13 December 2026 (proposed, pending the owner's acceptance by merging its pull request)

`/backpacks` always shows full cards. This replaces the amendment of 12 December 2026: At a glance is never omitted and
compact cards are gone. The HTML holds at most 20 cards, and the cards after them come from data
([ADR-0056's amendment](0056-large-lists.md)). The build fails when the page passes 35,999 B in either gzip or Brotli,
which stays the maximum. Decision 4's forecast is unchanged.

## Amendment, 20 December 2026 (owner): bag detail pages

Bag detail pages (`/bags/<slug>`) move out of `item` into their own `bag` route type in
`packages/deploy/route-budgets.json` with a 16 KB (16,000 B) compressed HTML limit, failing above 100%, and 8 KB of
JavaScript (widget code included). Non-bag item pages (`/gear/<slug>`) remain in `item` at 14 KB, and every other
non-listing route type keeps its 14 KB limit. See [0017-bag-page-limit.md](0017-bag-page-limit.md).

## Amendment, 20 December 2026 (owner): list pages

The five listing route types (`listing`, `backpacks`, `backpack-comparison`, `directory`, `collection`) drop the 90%
early stop from decision 4 and the 13 December amendment: each passes up to 39,999 B and fails at 40,000 B in either
gzip or Brotli (`"html": "39999 B"`, `"failAt": 1`), still under ADR-0017's 40 KB ceiling. `/backpacks` keeps at most
20 full cards in its HTML (`CARDS_IN_HTML = 20`), the 14 KB fold cap and decision 4's forecast stay unchanged. See
[0017-list-page-limit.md](0017-list-page-limit.md).
