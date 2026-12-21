# Amendment to ADR-0017: the one-run Performance score leaves out blocking time

- **Status:** Proposed (21 December 2026). Needs the owner's decision before it merges.
- **Amends:** [the speed-check amendment](0017-speed-check.md) (option 2a) for [ADR-0017](../0017-budgets.md). That
  amendment kept the one-run Performance budget of 95 on purpose; this one changes what the 95 is measured on.

## Context

On pull requests and pushes to `main`, Lighthouse loads each page once and the speed check judges load and blocking
time. Lighthouse's Performance score still counted blocking time, as 30 of its 100 points. On 21 December 2026 one
stalled load took `/slings` to 89 (432 ms of blocking) and stopped a deploy, and another took `/pouches` to 87
(538 ms). Every other part of both scores was at full marks, and the speed check measured 0 ms of blocking on both pages.

## Decision

With `--one-run`, the budget of 95 applies to the score of the other four parts, at Lighthouse's own weights and
rounding: first contentful paint 10, Speed Index 10, largest contentful paint 25, layout shift 25. The full score is
printed and not judged. A result fails unless the category weighs exactly those four parts and blocking time. The live
check still judges the full score, on three loads.

## Consequences

- Now passes: a page whose full score is below 95, whose score without blocking time is 95 or more, and which passes the
  speed check. With every other part perfect that takes about 279 ms of blocking; with less headroom in the other
  parts, less blocking is enough.
- The speed check does not stand in exactly for the part left out. It judges the median of three traces of its own,
  scaled by processor speed, against 50 ms, and Lighthouse scores the wall-clock blocking of its one load, so the two can
  disagree. The speed check also misses blocking in only one of its three loads, blocking that starts after its 1,000 ms
  quiet window, and time the main thread waits without using the processor.
- The other parts carry more weight, so each fails sooner than before. Largest contentful paint alone fails at about
  2,760 ms instead of 3,035 ms.
