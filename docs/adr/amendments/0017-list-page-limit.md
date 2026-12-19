# Amendment to ADR-0017: 39,999-byte HTML limit for list pages

- **Status:** Accepted (owner, 2026-12-20)
- **Amends:** [ADR-0017](../0017-budgets.md) (N2), its [route-type budgets amendment](0017-route-type-budgets.md)
  (4 Dec and 13 Dec 2026, dropping the 90% early stop on listing routes) and
  [ADR-0056's large-lists amendment](0056-large-lists.md) (updating the quoted HTML ceiling from 35,999 B to
  39,999 B while keeping 20 full cards in HTML). Applies only to the five listing route types (`listing`,
  `backpacks`, `backpack-comparison`, `directory`, `collection`). No other route changes.
- **Source:** owner approval of 20 Dec 2026, conditioned on slow-phone measurements (Slow 4G, 4x CPU, 412 x 823,
  15 alternating cold loads per side) showing median first paint (FP) and median LCP do not worsen by more than
  50 ms.

## Context

ADR-0017 sets the listing HTML ceiling under 40 KB compressed, with everything above the fold in the first 14 KB.
Decision 4 of the 4 Dec 2026 amendment added a 90% early stop (35,999 B passes, 36,000 B fails), mirrored as
`MAX_HTML = 35_999` in `apps/web/build/backpack-size.ts`. Multi-version bag cards push `/backpacks` (20 full cards
in HTML) close to 35,999 B while staying over 4 kB under 40 KB.

On 20 Dec 2026 we tested `/backpacks` in scratch builds from `17936cc4` served in Brotli quality 4 (matching
Cloudflare's edge encoding for modern browsers, with ~2.3–2.4 kB of production response headers) over 15
alternating cold loads per condition (Chromium, Slow 4G: 1.6 Mbps down, 750 kbps up, 150 ms RTT, 4x CPU,
412 x 823). Both variants rendered the exact same 20 cards in the same order with identical default versions,
opening fold (11.5 kB Brotli-4) and LCP element (`p.thin`), comparing baseline (33,982 B Brotli-4 / 33,736 B
gzip-8 / 34,082 B gate) against a 20-card multi-version build (39,898 B Brotli-4 / 39,846 B gzip-8 / 39,998 B
gate). Decision statistic: difference in medians (`B − A`), reported with IQR (p25–p75) and min–max:

- **Slow 4G (full response):** FP 288 vs 284 ms (−4 ms; IQR 288–296 vs 280–290; range 248–300 vs 232–304),
  FCP/LCP 288 vs 288 ms (0 ms; IQR 288–296 vs 284–294; range 276–300 vs 280–304), CLS 0 vs 0, first card
  DOM/frame ready 237.1 vs 277.0 ms (+39.9 ms), prefs controls ready 1,034.4 vs 1,022.6 ms (−11.8 ms), sort/filter
  bar ready 1,249.8 vs 1,242.2 ms (−7.6 ms).
- **12,500 B body split (+150 ms RTT; headers and framing count in burst 1):** FP/FCP/LCP 284 vs 284 ms (0 ms;
  IQR 280–288 vs 284–286; range 276–292 vs 276–288), CLS 0 vs 0, first card DOM/frame ready 378.0 vs 377.9 ms
  (−0.1 ms), prefs ready 1,134.2 vs 1,129.6 ms (−4.6 ms), sort/filter bar ready 1,348.4 vs 1,348.7 ms (+0.3 ms).
- **12,500 B + 37,500 B B-only slow-start split (baseline finishes in flight 2; only trial crosses 37,500 B):**
  FP/FCP/LCP 284 vs 288 ms (+4 ms; IQR 282–288 vs 284–288; range 276–288 vs 280–288; paired median 0 ms), CLS 0
  vs 0, first card DOM/frame ready 377.5 vs 377.4 ms (−0.1 ms), prefs ready 1,126.2 vs 1,156.8 ms (+30.6 ms),
  sort/filter bar ready 1,343.6 vs 1,368.3 ms (+24.7 ms).

Every median FP, FCP and LCP delta stays within ±4 ms (inside the 50 ms stop rule). Limits of this evidence:
`/backpacks`'s opening fold remained 11.5 kB Brotli-4 (`p.thin` inside the 12,500 B first burst), so this does not
test a listing whose standalone fold grows between ~12.5 kB and the unchanged 14,000 B fold cap; 15-round medians
do not measure physical cellular links.

## Decision

1. **Drop the 90% early stop on the five listing route types in `packages/deploy/route-budgets.json`**
   (`listing`, `backpacks`, `backpack-comparison`, `directory`, `collection`), setting their inclusive HTML limit
   to **39,999 bytes** (`"html": "39999 B"`, `"failAt": 1`), so 39,999 B passes and 40,000 B fails — strictly under
   ADR-0017's 40 KB ceiling.
2. **Raise `MAX_HTML` in `apps/web/build/backpack-size.ts` from `35_999` to `39_999`.**
3. **Keep `CARDS_IN_HTML` at 20** (20 full cards in HTML; up to 30 on the enhanced list via data), keep the 14 kB
   above-the-fold HTML budget and 15 kB JavaScript budget on every listing route, and leave non-listing routes
   unchanged.

## Consequences

- `bun run size`, `live-size` and the build's `checkBackpacksPage` gate all pass list pages at 39,999 B and
  fail them at 40,000 B.
- Unit tests in `apps/web/test/backpacks.test.tsx` and `packages/checks/test/` pin the five listing route
  types at 39,999 B and verify that a listing page at 40,000 B fails.
- ADR-0017's 40 KB listing ceiling itself has not increased; reaching 40,000 B still stops the build.
