# Amendment to ADR-0017: the one-run Performance score leaves out blocking time

- **Status:** Proposed (21 December 2026). Needs the owner's decision before it merges.
- **Amends:** [the speed-check amendment](0017-speed-check.md) (option 2a) for [ADR-0017](../0017-budgets.md).

## Context

On pull requests and pushes to `main`, Lighthouse loads each page once and the speed check judges load and blocking
time. Lighthouse's Performance score still counted blocking time, as 30 of its 100 points. On 21 December 2026 one
stalled load took `/slings` to 89 (432 ms of blocking) and stopped a deploy, and another took `/pouches` to 87
(538 ms). Every other part of both scores was at full marks, and the speed check measured 0 ms of blocking on both pages.

## Decision

With `--one-run`, the budget of 95 applies to the score of the other four parts, at Lighthouse's own weights and
rounding: first contentful paint 10, Speed Index 10, largest contentful paint 25, layout shift 25. The full score is
printed and not judged. The live check still judges the full score, on three loads.

## Consequences

- Now passes: a page whose other parts score 95 or more and whose blocking time alone takes the full score below 95,
  which takes about 279 ms when the other parts are perfect. The speed check fails blocking time from 50 ms.
- Neither check on a pull request sees blocking time of that size when it falls in one of the speed check's three loads
  only, when it starts after its 1,000 ms quiet window, or when the main thread waits without using the processor.
- The other parts carry more weight, so each fails sooner than before. Largest contentful paint alone fails at about
  2,760 ms instead of 3,035 ms.
