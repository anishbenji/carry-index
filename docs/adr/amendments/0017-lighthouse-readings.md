# Amendment to ADR-0017: how the Lighthouse gate reads three of its budgets

- **Status:** Accepted (2026-12-03, owner Option A); proposed 2026-12-02 with work item #52
- **Amends:** [ADR-0017](../0017-budgets.md), the rows the Lighthouse gate asserts (LCP minus TTFB, requests before
  LCP), as amended by [ADR-0050](../0050-brand-font.md) (and its amendment of 1 Dec 2026) and read by
  [ADR-0051](../0051-controls-after-paint.md) (D-4, 30 Nov 2026); and the architecture doc's "Quality gates" row
  ("On the median run"). No number changes.
- **Source:** work item #52, branch `chore/52-lighthouse-dependabot` (`bun run lighthouse`,
  `packages/checks/src/lighthouse.ts`)

## Context

`bun run lighthouse` runs Lighthouse CI (Lighthouse 13, mobile profile) three times on the listing, one bag page and
one fabric note, in CI on the sealed build and on carryjournal.com after each deploy. Three of the budgets it asserts
cannot be read off a Lighthouse result as the records word them, so the gate reads them in a way of its own. These
readings were made while building the gate and proposed on 2 Dec 2026; the owner accepted them as written on 3 Dec
2026 (Option A), with ADR-0051's rule that nothing else starts before LCP asserted by the end-to-end tests on the
throttled profile (reading 1).

## Decision

1. **Requests before LCP are the requests the largest paint needs.** ADR-0051 says "nothing else may start before
   LCP" and measured "those whose resource timing starts before the paint". Lighthouse has no audit for either, and
   in its simulated profile it loads the page without throttling, so the requests that start before the observed
   LCP depend on the machine. The gate counts instead: the document, every render-blocking request
   (`render-blocking-insight`), every font requested before the observed LCP, and, when the LCP element is an image,
   that image (named by `lcp-breakdown-insight`). The limits stay 2 or fewer on text-led pages and 3 or fewer on
   image-led pages, with no other kind of request; on an image-led page every run must show an image as the largest
   paint, requested before it. Requests that merely start before LCP (the favicon, the deferred controls module,
   another image above the fold) are printed for each run with no budget. ADR-0051's rule itself, that nothing else
   starts before LCP, is asserted by `e2e/site.spec.ts` on the throttled profile ADR-0051 measured with (Chromium,
   Slow 4G: 1.6 Mbps, 150 ms round trip, 4x CPU, cold cache), on the listing, the first bag page it links to and the
   ULTRA fabric note, from each page's resource timeline against its largest paint. Before LCP the listing may start
   the font and nothing else; a bag page the font and the sketches it loads at once (the LCP sketch, and the other one
   above the fold that ADR-0051 does not count); the fabric note the font and the note's own figure files. Any script
   (the controls module, the listing island), stylesheet, other image, file of another origin or request missing from
   the timeline fails the test, and the controls module must start after both the first and the largest paint.
   Measured on 3 Dec 2026, the fabric note's first figure, which the build loads at once because it may be on a
   large screen's first view, starts just before the text LCP on every run, and a lazy figure in reach starts within
   a few ms either side of it. No record counts these figures yet: the test allows them, and whether they should
   count is left to the owner.
2. **LCP minus TTFB is the observed, unthrottled breakdown.** ADR-0017 does not say under which throttling the
   difference is measured. The gate takes the sum of `lcp-breakdown-insight`'s subparts after "time to first byte"
   (resource load delay, load time, render delay), as measured in that unthrottled page load. Lighthouse's simulated
   TTFB is an estimate from the profile's 150 ms round trip, not a measurement, so the simulated LCP and TTFB are
   printed only. The figure depends on the machine that runs the check: CI's runners and the owner's laptop can
   differ.
3. **The median run is Lighthouse CI's representative run.** The architecture doc says "on the median run" without
   saying how that run is chosen. The gate picks it as Lighthouse CI 0.16 picks its representative run
   (`computeRepresentativeRuns` in `@lhci/utils`): of each page's three runs, the one nearest the median first
   contentful paint and the median time to interactive (by the sum of the squared distances; the earliest run on a
   tie). Every budget on that page, the server response included, is judged on that one run, so a page cannot pass
   on budgets that each pass in a different run; the other runs' values are printed beside it. On an image-led page,
   every run, not only the representative one, must still show an image as the largest paint, requested before it
   (reading 1).

## Consequences

- ADR-0017's Lighthouse rows are read as above; `docs/deploy.md`, "Lighthouse", and `packages/checks/src/lighthouse.ts`
  describe them. No budget number moves.
- A later change to any reading needs a new record, and the gate changes to match in its own pull request.
- Not a reading: the architecture doc's lab server-response budget ("Server response under 100 ms in Lighthouse",
  kept by ADR-0017) is asserted as written, on Lighthouse's `server-response-time` audit, apart from LCP minus TTFB,
  which leaves that time out.
