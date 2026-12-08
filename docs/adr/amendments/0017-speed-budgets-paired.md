# Amendment to ADR-0017: changed pages that miss the two speed budgets are compared against base on the same runner

- **Status:** Proposed. Accepted when the owner merges the pull request that carries it.
- **Amends:** the pull-request rows of the [per-page loaded-files amendment](0017-speed-budgets-page-by-page.md) to
  [ADR-0017](../0017-budgets.md). Which two budgets are covered (LCP minus TTFB under 100 ms on text-led pages, and
  0 ms total blocking time on content pages), every budget number, the page list, stage 1's three runs, and the `main`
  and live rows stay the same.
- **Source:** work item #96c

## Context

Under the per-page loaded-files rule (#96b), unchanged pages warn on the two runner-sensitive speed budgets, while
changed pages still fail on them. On GitHub's runners, the bag page exceeded 0 ms in 8 of 27 sampled CI runs on 7–8
December, including pull requests, reruns and runs where it was identical to base, and task 124 found no invisible page
change that keeps its first layout task under Lighthouse's 25 ms threshold on slow runners. Text-only pull requests
(such as #93) therefore fail at random while real slowdowns on changed pages still need to be caught.

## Decision

| Case, for each measured page on a pull request | Two speed budgets |
|---|---|
| Loaded files, serving config, `_redirects` and normalized `_headers` match base (#96b) | warn, as today |
| Page changed and passes stage 1 (3 runs, representative run) | pass, as today |
| Any hard budget or integrity check fails, or a page misses a speed budget and its record is invalid or incomplete | fail immediately; no stage 2 for any page |
| Page changed, all hard budgets passed, and one or both speed budgets failed stage 1 | compare against base on the same runner (stage 2) for the failing speed budget(s) |
| Stage 2 confirms slowdown (at least 8 untied pairs and pull request faster in at most the allowed count below) | fail |
| Stage 2 does not confirm slowdown on any active budget | warn (with pair counts and annotation) |
| Base can't be built or recorded, or the pull request's build can't be recorded | a missed speed budget fails, as today |
| Base can't be served, or any stage 2 check fails (server, deadline, Lighthouse, report, or body, header or request check) | the job fails |

- **Equal same-runner pairs.** CI keeps the base checkout built and recorded before pull-request code runs. When
  stage 2 runs, the gate stops the stage 1 server and starts two fresh servers (`e2e/serve.ts` from base and from the
  pull request) with ports and start order chosen at random, neither paused. Every triggered page runs in turn before
  results are reported. For up to 15 pairs per page, a cryptographic coin flip picks which side loads first, each side
  runs one fresh Lighthouse load in its own report folder with a 60 s deadline, and received bodies, `robots.txt` and
  `_headers` are verified on both sides (base against the record made before pull-request code ran). Every request must
  also have finished with a 200.
- **15-pair sign test with ties ignored and exact early stopping.** Each failing speed budget counts pairs where the
  pull request is slower, faster, or tied (ties ignored). A budget fails when at least 8 pairs are untied and the pull
  request is faster in at most **0** of 8–11 untied pairs, **1** of 12–14 untied pairs, or **2** of 15 untied pairs.
  A page stops early only when a budget can no longer pass or every active budget can no longer fail; a budget still
  open when another fails is reported as not decided. When the change has no effect on speed, both servers are equally
  fast, and pair signs are independent fair flips conditional on ties, vote failures are at most 1 in 256 (0.39%) per
  budget and 1.56% across all four budgets.
- **Everything else still fails everywhere:** all hard budgets in stage 1, every response-body, header, `robots.txt`
  and egress check in both stages, and every server, deadline, crash, or signal error. A pull request build that fails
  still fails the job; a base that can't be built or recorded only means there is no stage 2.

## What this leaves unprotected

- Small slowdowns that sit inside runner jitter can pass stage 2, including small real slowdowns that still fail
  sometimes on slow runners. Modelled from loads on a Mac, not measured on GitHub: +25 ms of LCP is caught in 28–53% of
  cases on noisy machines, and with heavy-tail noise (task 124's interleaved groups A and B) +20/+70 ms of blocking time
  in 50/89% and 14/33%.
- Slowdowns on only some loads can pass. Modelled catches for a 20 ms stall on 70% of loads are 65% on the bag page and
  83% on the fabric note (GitHub runs of 7–8 December), and lower if it only lengthens existing work.
- LCP slowdowns staying under 100 ms on fast runners pass stage 1 as today, and gradual multi-PR drift is watched via
  `main` and live warnings rather than failing a single pull request.
- The 1.56% vote ceiling holds only under its stated assumptions (no speed effect, equally fast servers, independent
  pair signs); a persistent server difference can tilt all pairs, and crashes or timeouts still fail closed.
- Pull-request code runs as the same user as the gate, so it could alter the base folder. Base's responses are checked
  against the earlier record, which catches a changed page or header but not a changed server or a slowed machine.
