# Amendment to ADR-0017: one stalled live load warns

- **Status:** Owner approved on 18 December 2026 (D435).
- **Amends:** [the live server-response cache rule](0017-live-server-response-cache.md) for
  [ADR-0017](../0017-budgets.md).

A single delay at a Cloudflare edge could fail a deploy even when the other two loads were fast.
After a deploy and on the daily run, Lighthouse still loads each page three times in one collection.
At least two loads must answer in under 500 ms. One load at or above 500 ms produces a warning with
its probe number and time. Two or three such loads fail. There are no extra loads or repeat collections.

The check still requires three valid readings and at least two Cloudflare cache hits. Fewer than two
answers under 100 ms still produce a warning. Other budgets and local checks stay the same.

The separate live file requests have six seconds each to finish. A missing response still fails verification.
