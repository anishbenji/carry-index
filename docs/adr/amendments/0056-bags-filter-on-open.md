# Amendment to ADR-0056: `/bags` applies the filters in its address as it opens

- **Status:** Proposed (2026-12-25). The owner decided on 2026-12-25 that `/bags` applies them as it opens; the record
  is accepted when the owner merges its pull request
- **Amends:** [ADR-0056](../0056-addresses.md), how `/bags` reads a shared link, and the timing in point 1 of
  [ADR-0051](../0051-controls-after-paint.md) on those addresses only

## Context

`/bags` opened with every bag and a button, "Apply shared filters and sort". Longer backpack and sling lists apply the
filters in their address by themselves. The owner's conditions: no visible jump as the list shortens, and the page stays
within its speed limits (ADR-0017).

## Decision

1. **The unfiltered list is not painted first, with the one exception in point 3.** When the address names `fabric`, `style`, `carry`, `volume` or `sort` (since 26 Dec 2026 also `maker` or `build`), the
   boot snippet sets `data-q` before the first paint. The stylesheet then keeps everything below the title out of sight, in
   its place. The controls script presses the directory's own "Apply shared filters and sort" button as soon as it works,
   closes the panel that opens with it and removes the mark, all before the next paint (`filtered-open.ts`).
2. **On those addresses the controls and the filters' script are requested together** after the first frame painted once the
   page is parsed, without waiting for the load event. Both still start after the first paint.
3. **The exception: if that has not happened within five seconds, the whole list shows**, unfiltered. Scripts that come later than that leave the
   button to the reader, so nothing moves under them.
4. **An address without filters is unchanged**, and so is the page without JavaScript: every bag.
5. **The filters' script is unchanged.** It is shared with the shorter lists and had no bytes left under its 7,000 limit.
   Those lists keep the button.

## Measured

Chromium, Pixel 7 size, 4x CPU slowdown, the built site served with Brotli, Slow 4G at 1.6 Mbps with a 150 ms round trip
(ADR-0051's profile), median of 7 loads, the versions taken in turn. Each cell is the first paint, the largest paint and
the first bag shown, in ms. "Hide only" waits for the load event and then for each script in turn, and was measured in an
earlier run.

| Address | Before | Hide only | Chosen |
|---|---|---|---|
| `/bags` | 332 / 332 / 308 | 328 / 392 / 312 | 348 / 384 / 316 |
| `?fabric=ultra` | 328 / 396 / 309 (all bags) | 324 / 352 / 1259 | 328 / 356 / 816 |
| `?fabric=ultra,x-pac&volume=10-19,20-24&sort=weight-asc` | 332 / 408 / 310 (all bags) | 332 / 1276 / 1254 | 320 / 848 / 837 |

Hiding alone takes the largest paint past ADR-0017's 1.0 s on the third address, where a bag's line is larger than the
title. Applying the filters shifts nothing, also when no bag matches.

An inline script that filters the list before its first paint showed it at about 350 ms (median of 5). It was not chosen: a
version with only the filters and the weight sort was already 1,372 bytes, and an inline script must stay under 1,000
(ADR-0015). It also left layout shifts of 0.004 and 0.012 when the deferred script finished the work, and needs one more
hash in the policy.
