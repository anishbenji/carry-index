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

## Amendment of 4 Dec 2026: reading 3 is five runs, three of which pass every budget together (#81)

- **Status:** Proposed 2026-12-04 with work item #81. The owner approved the plan on 4 Dec 2026 (phase 2 of #78);
  the record is accepted when the owner merges its pull request.
- **Amends:** reading 3 above. Readings 1 and 2 and every budget number stand.
- **Source:** work item #81, branch `chore/81-lighthouse-gate-telemetry` (`packages/checks/src/lighthouse.ts`,
  `packages/checks/src/lighthouse-telemetry.ts`, `packages/checks/src/lighthouse-reference-build.ts`,
  `packages/checks/src/cli/lighthouse.ts`, `packages/checks/src/cli/lighthouse-reference.ts`,
  `.github/workflows/ci.yml`)

### Context

Main's commit `3d3a1b7` failed the gate in both attempts of ci run 47219825268 on 3 Dec 2026, on the fabric note's
TBT in the first and on the listing's LCP minus TTFB in the re-run, each in the one representative run, while other
runs of the same page passed. The readings follow the runner's CPU: on one laptop, a 3.7 times lower Lighthouse
benchmarkIndex gave about four times the LCP minus TTFB. With one representative run of three, a single slow run can
decide the page. A median per measure over more runs would let a page pass on budgets that each pass in a different
run, which reading 3 was written to prevent.

### Decision

3. **(Replaces reading 3.) Five runs per page; the page passes when at least three of them pass every budget
   together.** The gate runs Lighthouse CI in five rounds, one run of each page per round, so a slow minute falls on
   every page rather than on one page's runs. A run passes when every budget on its page passes in that run: the
   category scores, CLS, TBT, LCP minus TTFB, the server response and the request limits of reading 1. The page
   passes when at least three of its five runs pass. Budgets that pass in different runs do not add up: if LCP minus
   TTFB passes in runs 1 to 3 and TBT in runs 3 to 5, only run 3 passes and the page fails. On an image-led page every
   run must still show an image as the largest paint, requested before it (reading 1). Lighthouse CI's representative
   run is printed, and nothing is judged on it.
4. **Every gate run records its runner and what it measured, and two further verdicts that never gate.** The gate
   prints, and in CI uploads as a small artifact, the runner's CPU model and core count, the runner image, Chrome's
   and Lighthouse's versions, each run's benchmarkIndex, every reading at full precision, the LCP subparts and a
   summary of main-thread work (no page text, no script URLs, no environment beyond the image's name). After the
   candidate, on the same runner, CI measures a fixed reference release (`packages/checks/src/lighthouse-reference.json`)
   in a step of its own, which continues on error and has its own time limit; the gate's step measures the candidate
   only and alone decides the result. Only a commit in main's history is built: it is checked out in a worktree of its
   own, built from its own lockfile, and sealed and privacy-scanned as the candidate is before it is served. A
   reference that is refused or fails to build, seal, scan or run is recorded in its telemetry and leaves the gate's
   result as it was. From it that step prints three verdicts that never gate, on the candidate's runs as the gate
   recorded them: the candidate's readings scaled by how much slower the reference ran here than on a normal runner,
   judged against the unchanged budgets by the rule of reading 3; the candidate against the reference on the same
   runner, within a regression margin; and the readings scaled by the runner's benchmarkIndex. Measured after the
   candidate rather than between its rounds, the reference sees the runner a few minutes later, not in the same
   minutes; the comparison keeps the same machine. The reference values and margins are provisional until replaced by medians of at
   least ten normal runners' telemetry. None of them can pass or fail a run: making one gate needs its own record.

### Consequences

- A page fails only when three of its five runs miss at least one budget; a single slow or noisy run no longer
  decides it, and a page still cannot pass on budgets that pass in different runs.
- The gate takes 15 runs instead of 9. In CI it runs in a job of its own beside the checks; the reference is built
  and measured 15 times after it, in the same job, by a step that cannot fail the job; the required check
  `script contract` passes only when both jobs passed.
- The listing can still fail on a normal runner with no change to its code. Its LCP minus TTFB had a median of 96 ms
  on the three normal runners of 3 Dec 2026, against a budget of under 100 ms, and one run's spread is about 5 to
  10 ms. Taking runs as independent and normally spread, one run passes 66 to 79% of the time and three of five
  pass 77 to 93% of the time, so about 7 to 23% of normal-runner CI runs can fail on the listing alone (11 to 27%
  under the median of three runs this replaces). The bag page and the fabric note, with medians of 84 ms, fail
  under 1% of runs that way. The budget does not change.
- Follow-up: a work item to cut the listing's LCP render delay, so its median sits clear of the budget.
- The telemetry shows whether failures follow slow runners, which the logs of 3 Dec could not show. Whether a
  calibrated reading should ever gate is left to a later record, with that evidence.
