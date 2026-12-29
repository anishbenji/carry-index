# ADR-0017: Performance budgets are failing CI checks

- **Status:** Accepted
- **Date:** 2026-11-25
- **Source:** `docs/brief/decisions.md`, entry "N2: Budgets"

## Context

The site's claim is speed, so the budgets must fail the build, not sit on a dashboard.

## Decision

Adopt the brief's proposed budget table as failing CI checks: field LCP under 1.0 s (75th percentile), INP under 50 ms, CLS 0 in the lab and under 0.01 in the field, content-page JavaScript under 8 KB compressed (beacon included), listing under 15 KB before a widget opens, whole-site CSS under 10 KB, content-page HTML with inlined CSS under 14 KB, listing HTML under 40 KB, system fonts, no third-party requests, every page restores from the back/forward cache. Starting estimates: reset after the spike only by an explicit, recorded decision.

## Consequences

The budget table in `docs/brief/unified-brief.md` ("Performance plan", "Budgets", proposed column) is the
authoritative checklist, and each row is a failing check (rows in `docs/brief/architecture.md` that this table
does not cover, such as time to first byte and the airline data loading only when the widget opens, stay as
failing checks too; Lighthouse is enforced by the architecture doc's quality-gate table, a median Performance
score of 95 or more with the metric budgets passing, while 100 stays the target): field LCP (p75) under 1.0 s; LCP minus TTFB under
100 ms on text-led and 300 ms on image-led pages; LCP when moving between pages in Chromium under 200 ms; INP
(p75) under 50 ms; CLS 0 in the lab on every template and under 0.01 in the field; total blocking time at 4x CPU
0 ms on content pages and under 50 ms on the listing; JavaScript under 8 KB compressed on content pages
(beacon included; the brief's "none of it before first paint" is read as allowing ADR-0015's inline theme and units snippet, under 1 KB and counted in the 8 KB, the one reconciliation of N1 with N2 this record makes) and under 15 KB compressed on the listing before a widget opens;
whole-site CSS under 10 KB compressed; content-page HTML with inlined CSS under 14 KB compressed; listing HTML
under 40 KB compressed with everything above the fold in the first 14 KB; 1 request before LCP on text-led and
2 on image-led pages; 0 KB of web fonts; 0 third-party requests; every page restores from the back/forward
cache. Budgets are never relaxed to meet a date, and reset only by an explicit, recorded decision.

Changed 2026-11-29 ([ADR-0050](0050-brand-font.md), the owner's decision): two rows of this table. "0 KB of web fonts"
is now "one self-hosted font file, at most 63 kB". "1 request before LCP on text-led and 2 on image-led pages" is now
"2 on text-led and 3 on image-led pages, the font being the extra one". Every other row stands.

Read as of 2026-11-30 ([ADR-0051](0051-controls-after-paint.md), the owner's decision D-4): on image-led pages the
requests-before-LCP row counts only the LCP image (a bag page: the page, the font and the LCP sketch), and the
controls script loads after the first paint. The numbers stand.

Changed 2026-12-09 ([content blocking-time amendment](amendments/0017-content-blocking-time.md), the owner's
decision): one row of this table. "Total blocking time at 4x CPU 0 ms on content pages" is now "under 50 ms on content
pages", the listing's budget. When that budget warns instead of failing is unchanged. Every other row stands.

Changed 2026-12-20 ([bag-page-limit amendment](amendments/0017-bag-page-limit.md), the owner's decision): bag detail
pages (`/bags/<slug>`) move to their own `bag` route type with a 16,000-byte compressed HTML limit (gzip and Brotli).
Every other non-listing route type keeps its 14,000-byte limit (`/gear/<slug>`, home, learn notes, glossary, hubs,
journal, `/sources`, `/about` and `404`), and bag-page JavaScript stays at 8,000 bytes.

Changed 2026-12-20 ([list-page-limit amendment](amendments/0017-list-page-limit.md), the owner's decision): the five
listing route types (`listing`, `backpacks`, `backpack-comparison`, `directory`, `collection`) drop the 90% early stop
(35,999 B) and hold each page to at most 39,999 compressed bytes (40,000 B fails, still under ADR-0017's 40 KB
ceiling), keeping 20 full cards in HTML, 14,000 bytes above the fold and 15,000 bytes of JavaScript.

Changed 2026-12-28 ([nylon-makers-limit amendment](amendments/0017-nylon-makers-limit.md)): `/fabrics/nylon-makers`, and
no other page, may be up to 18,000 compressed bytes. Every other fabric page keeps 14,000 bytes.

Changed 2026-12-29 ([two-page-limits amendment](amendments/0017-two-page-limits.md), the owner's decision): two page
size limits replace all of the above. A list page may be up to 39,999 compressed bytes, `/bags` included, and every
other page up to 18,000. The opening portion of a list page stays within 14,000 bytes, and no script or file limit
changes.

## Why

Accepted the recommendation.
