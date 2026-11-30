# ADR-0050: Brand font: Archivo, one self-hosted file

- **Status:** Accepted (owner, 29 Nov 2026)
- **Date:** 2026-11-29
- **Supersedes:** [ADR-0019](0019-system-fonts.md) (N4, system fonts only at launch)
- **Amends:** [ADR-0017](0017-budgets.md) (N2), two rows: "0 KB of web fonts" becomes "one font file, at most 63 kB",
  and "1 request before LCP on text-led and 2 on image-led pages" becomes "2 on text-led and 3 on image-led pages, the
  font being the extra one" (the owner's decision, 29 Nov 2026)
- **Amended by:** [no font preload](amendments/0050-no-font-preload.md) (owner, 1 Dec 2026): no page preloads the
  font, so what this record says about preloading no longer applies
- **Source:** the owner's answer to the director's font question on 29 Nov 2026 ("Go ahead to achieve top 1% look"),
  relayed in brief 34

## Context

The approved v29 design sets its titles in Archivo at its widest and heaviest, its subtitles in Archivo's condensed
cut and its text and labels in the normal width. ADR-0019 kept the site on system fonts and allowed a brand font
later "only against a measured cost that fits the budgets". System fonts have no wide or condensed cut, so the
design's hierarchy could not be reproduced without the font. This record is that measured cost.

## Decision

1. **One file.** The site ships Archivo as one self-hosted variable WOFF2 with the weight (300 to 900) and width (72
   to 125) axes: `apps/web/src/fonts/archivo-latin.woff2`, 62,312 bytes, with its SIL Open Font License beside it.
   It is cut from the Latin file Google Fonts serves (90,096 bytes): the axes narrowed to the range the site uses
   and the glyphs to Basic Latin, the accented letters of western European names and the site's punctuation
   (`apps/web/src/fonts/README.md` has the source, the hashes and the commands). A character outside the file is
   drawn in the system font.
2. **Served from the site only.** The build emits it under `/assets/` with a content hash, so the existing immutable
   cache rule applies, and every page preloads it. The Content Security Policy gains `font-src 'self'` and nothing
   else. No request ever goes to another origin (the "0 third-party requests" row stands). The deploy gate's
   allow-list gains one row: a hashed `.woff2` under `assets/`, pinned to the reviewed file's SHA-256
   (`REVIEWED_FONT_SHA256` in `packages/deploy/src/allow-list.ts`), since the canary and email scans cannot read a
   WOFF2's compressed body. A new font changes that line, which never auto-merges.
3. **`font-display: optional`.** The browser uses the font when it has arrived by first paint and otherwise keeps
   the system font for that page view; it never swaps a font in under text that is already shown. So the font cannot
   shift layout (CLS stays 0 in the lab on every template, ADR-0017). From the second page of a visit the file is
   cached and is always there in time.
4. **A failing size row.** `bun run size` fails if the font file exceeds 63 kB uncompressed (WOFF2 is already
   compressed). The build fails if it emits more than one font file.
5. **Use.** Titles: width 125, weight 850. Subtitles: width 72, weight 300. Card and fabric titles: width 112,
   weight 800. Text and labels: width 100.

## Why `optional`, not `swap`

Brief 34 asked for `font-display: swap` with a size-matched local fallback. Measured on the built site with the
font response held for 1.2 s, so that every page first paints in the fallback (10 pages at 412 and 1350 px wide,
Chromium), with fallback faces matched to Archivo's width at each of the three widths (98% of Arial for text, 131.8%
of Arial Bold for titles, 75% of Arial for subtitles) and to its ascent and descent:

- `swap`: 17 of 20 page loads shifted. Most by 0.0001 to 0.0006 (nav links and inline text moving 3 to 10 px), the
  listing by 0.011 at 412 px (the chips re-wrap) and 0.021 at 1350 px (the title goes from one line to two).
- `optional`: 0 of 20 shifted.

A fallback can match a font's average width, not each word's, so some line always re-wraps. The lab budget is CLS 0
and the field budget 0.01; neither is relaxed (ADR-0017), so `swap` is out. The cost of `optional` is that a first
page view on a slow connection is drawn in the system font (see the numbers below).

## Measured cost

Local lab, Chromium, phone viewport (412 x 823), cold cache, median of 7 runs, the built site served with Brotli.
"Slow 4G" is 1.6 Mbps down, 150 ms round trip and 4x CPU slowdown, applied in the browser. Before is the same
branch's base without the font. After is the build as it ships: the font preloaded on every page, at low fetch
priority on bag pages.

| Page | LCP unthrottled, before to after | LCP Slow 4G, before to after | CLS | Archivo on a cold first view |
|---|---|---|---|---|
| Listing (text-led) | 68 to 76 ms | 276 to 432 ms | 0 | unthrottled yes, Slow 4G no |
| Bag page, Travel Pack 4 (image-led) | 48 to 48 ms | 768 to 680 ms | 0 | unthrottled yes, Slow 4G no |
| Fabric note, ULTRA (text-led) | 48 to 60 ms | 268 to 348 ms | 0 | unthrottled yes, Slow 4G no |

On the slow profile a preloaded `optional` font holds the first paint for up to about 100 ms. On a bag page the font
shares the connection with the sketch that is the page's largest element: with the preload at the default priority
the bag page's Slow 4G LCP was 1,060 ms. Bag pages now preload the font with `fetchpriority="low"`, so the sketch
goes first (680 ms) and the font is still there by first paint on a fast connection (7 of 7 unthrottled runs). Page
HTML budgets are not affected by the file (it is a separate request); the pages grew by the preload link and the
`@font-face` rule.

## Requests before LCP

The font is one more request before the largest paint. The owner allows it (29 Nov 2026): text-led pages make 2
requests before LCP (the page and the font) and image-led pages 3 (the page, the sketch and the font). Nothing else
may be added before LCP, and every other limit in ADR-0017 stands.

## Consequences

- ADR-0017's budget table reads "one self-hosted font file, at most 63 kB" where it read "0 KB of web fonts", and
  "2 requests before LCP on text-led and 3 on image-led pages, the font being the extra one" where it read "1 … and
  2". Every other row stands.
- A second font file, a font from another origin or a larger file needs a new record.
