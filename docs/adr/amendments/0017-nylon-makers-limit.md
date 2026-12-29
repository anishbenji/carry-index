# Amendment to ADR-0017: 18,000-byte HTML limit for `/fabrics/nylon-makers`

- **Status:** Proposed (28 Dec 2026); accepted when the owner merges it; its limit and route type are
  replaced by the [two-page-limits amendment](0017-two-page-limits.md) (29 Dec 2026)
- **Amends:** [ADR-0017](../0017-budgets.md) (N2) and its
  [route-type budgets amendment](0017-route-type-budgets.md) (4 Dec 2026). Raises only the HTML size limit of
  `/fabrics/nylon-makers`. Every other fabric page, and every other Learn page, keeps its 14,000-byte limit.

## Context

`/fabrics/nylon-makers` lists every nylon bag by maker, so it grows with each batch of bags. With the two batches
waiting on 28 Dec 2026 it is 14,643 B and then 15,397 B under the build check (the larger of gzip 8/9 and Brotli 4/11
plus the edge margin). The last three batches added 33 to 58 B for each nylon bag. Unused table styling is the only
lossless saving found, about 260 B.

On 28 Dec 2026 we loaded the page at four sizes in Chromium at 412 x 823, on simulated slow 4G (1.6 Mbps down,
750 kbps up, 150 ms) with the processor slowed four times: 15 loads of each size in turn, on a laptop, in Brotli
quality 4. Pages above 15,279 B were filled with made-up bag names. The server sent the first 14,000 bytes of the page
at once and held the rest until 300 ms after the request, about one round trip after the first byte. The smallest page
fits in that first part; the others do not.

| Brotli-4 bytes | Build check | First and largest text | Whole page parsed | Last maker shown, from a link to it |
|---|---|---|---|---|
| 13,973 | 14,073 | 280 (268-344) ms | 279 (259-365) ms | 344 (327-389) ms |
| 15,279 | 15,397 | 304 (276-360) ms | 348 (318-378) ms | 378 (353-409) ms |
| 16,714 | 16,913 | 292 (272-364) ms | 352 (334-379) ms | 392 (379-439) ms |
| 17,749 | 18,044 | 280 (264-328) ms | 358 (325-419) ms | 406 (385-425) ms |

Figures are medians with the full range. Against the smallest page, the first text is 0 to 24 ms later. At the
largest size the page is parsed 79 ms later and a link to the last maker shows it 62 ms later. The
[bag-page limit](0017-bag-page-limit.md) used a 50 ms stop rule for first and largest paint only, which every size here
meets. Emulation models a
slow phone; it does not measure one.

## Decision

1. **`/fabrics/nylon-makers` gets its own `nylon-makers` route type in `packages/deploy/route-budgets.json`**, with an
   inclusive HTML limit of **18 kB (18,000 bytes)** in gzip and Brotli (`failAt: 1`) and the existing 8 kB JavaScript
   limit (`widget-code-included`). The route type names that one page and no other.
2. **Every other page of the `learn` route type stays at 14,000 bytes**, the other lists by maker included.

## Consequences

- At 33 to 58 B a bag, the page has room for 45 to 79 more nylon bags after the two waiting batches.
- The limit is a stopgap. When the page nears 18,000 B, split it by maker rather than raise the limit again.
- `bun run size` and the post-deploy `live-size` check hold the page to 18,000 B and its neighbours to 14,000 B.
- The `learn` patterns leave out any fabric page whose name starts with "ny", except `/fabrics/nylon`. A new one stops
  the build until it is given a route type.
