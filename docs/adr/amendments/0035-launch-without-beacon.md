# Amendment to ADR-0035: the site launches without the metrics beacon

- **Status:** Proposed (the owner approved it on 2026-12-13). Accepted when the owner merges the pull request that
  carries it.
- **Amends:** [ADR-0035](../0035-metrics-beacon.md), [ADR-0011](../0011-release-1.md) and
  [ADR-0026](../0026-performance-page.md), which have the beacon collect from launch day, and the field figures of
  [ADR-0017](../0017-budgets.md), which depend on it

## Decision

The public site launches without the beacon. A trial did not show that it leaves every page at least as fast for a
reader: it adds 607 to 663 bytes (gzip) to each page that reports, its effect on a first tap was not settled, and its
script could be requested before the largest part of a page had been drawn.

The first step of the speed work planned from 10 January 2027 is to change when the script starts and measure it again
against the site without it. It is built only if no page gets slower to load or to use. If it is built, the rest of
ADR-0035 holds: one report per page view, no cookies, no stored IP addresses, and the collected fields listed on the
about page.

## Consequences

- No real-visitor speed figures exist until then, and launch visits can never be measured.
- `/performance`, when it is built, shows dated figures from the project's own test browser and says so. ADR-0026's
  real-visitor figures follow the beacon.
- ADR-0017's field figures (LCP, INP and CLS at the 75th percentile) stay targets that nothing measures. Its lab and size
  budgets are unchanged and still enforced.
