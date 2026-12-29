# Amendment to ADR-0017: 16,000-byte HTML limit for bag detail pages

- **Status:** Accepted (owner, 2026-12-20); its limit is replaced by the
  [two-page-limits amendment](0017-two-page-limits.md) (29 Dec 2026)
- **Amends:** [ADR-0017](../0017-budgets.md) (N2), its [route-type budgets amendment](0017-route-type-budgets.md)
  (4 Dec 2026) and its [gallery-photos amendment](0017-gallery-photos.md) (13 Dec 2026). Raises only the HTML
  size limit of bag detail pages (`/bags/<slug>`). Every other non-listing route type keeps its 14,000-byte limit.
- **Source:** owner approval of 20 Dec 2026, conditioned on slow-phone measurements (Slow 4G, 4x CPU, 412 x 823,
  15 alternating cold loads per side) showing median first paint (FP) and median LCP do not worsen by more than
  50 ms.

## Context

After trimming bag-page styles and sharing the native version switch with photos (`17936cc4`), all 46 current bag
pages fit within 14,000 bytes, while multi-version bag pages reach 14,035–15,095 B under the build gate (larger of
gzip 8/9 and Brotli 4/11 plus the 100 B edge margin).

On 20 Dec 2026 we tested `/bags/ula-dragonfly-36l` in scratch builds from `17936cc4` served in Brotli quality 4
(matching Cloudflare's edge encoding for modern browsers, with ~2.3–2.4 kB of production response headers) over
15 alternating cold loads per condition (Chromium, Slow 4G: 1.6 Mbps down, 750 kbps up, 150 ms RTT, 4x CPU,
412 x 823). Both variants kept the same default version (`v-36l-ultra-dragonfly`, 7 gallery photos) and LCP
element (`p.pitch`), comparing 3 versions (13,505 B Brotli-4 / 13,484 B gzip-8 / 13,605 B gate) against 8 versions
(15,873 B Brotli-4 / 15,990 B gzip-8 / 15,990 B gate). Decision statistic: difference in medians (`B − A`),
reported with IQR (p25–p75) and min–max:

- **Slow 4G (full response):** FP 240 vs 232 ms (−8 ms; IQR 236–244 vs 232–236; range 232–376 vs 224–256), FCP
  −8 ms, LCP 304 vs 276 ms (−28 ms; IQR 298–308 vs 268–280; range 264–376 vs 256–292), CLS 0 vs 0, photo grid
  DOM/frame ready 283.5 vs 235.0 ms (−48.5 ms), version switch DOM/frame ready 283.5 vs 297.4 ms (+13.9 ms),
  `bag-controls` ready 1,095.6 vs 1,102.5 ms (+6.9 ms).
- **12,500 B body split (+150 ms RTT; headers and framing count in burst 1):** FP 232 vs 224 ms (−8 ms; range
  224–268 vs 220–232), FCP 232 vs 276 ms (+44 ms; IQR 228–236 vs 266–282; range 224–268 vs 256–288), LCP 280 vs
  276 ms (−4 ms; range 264–288 vs 256–288), CLS 0 vs 0, photo grid DOM/frame ready 234.8 vs 234.1 ms (−0.7 ms),
  full 8-version switch DOM/frame ready 234.8 vs 385.3 ms (+150.5 ms; hidden panels 5–8 wait for flight 2),
  `bag-controls` ready 1,090.8 vs 1,116.9 ms (+26.1 ms).
- **14,000 B B-only split (+150 ms RTT; baseline fits in burst 1):** FP 240 vs 228 ms (−12 ms), FCP 240 vs 276 ms
  (+36 ms), LCP 304 vs 276 ms (−28 ms), CLS 0 vs 0, photo grid DOM/frame ready 284.1 vs 236.4 ms (−47.7 ms),
  version switch DOM/frame ready 284.1 vs 278.1 ms (−6.0 ms), `bag-controls` ready 1,095.4 vs 1,111.1 ms (+15.7 ms).

Every median FP, FCP and LCP delta stays within the 50 ms stop rule. Limits of this evidence: 15 alternating rounds
support descriptive medians but cannot rule out occasional > 50 ms single-load tail spikes (one paired FCP
difference reached +60 ms in the split conditions), and CDP emulation models rather than measures physical cellular
radios.

## Decision

1. **Bag detail pages get their own `bag` route type in `packages/deploy/route-budgets.json`**, matching
   `bags/*.html`, with an inclusive HTML limit of **16 kB (16,000 bytes)** in gzip and Brotli (`16,000 B` passes;
   `16,001 B` fails; `failAt: 1`), and the existing 8 kB JavaScript limit (`widget-code-included`).
2. **Non-bag item pages (`/gear/<slug>`) remain in `item` at 14,000 bytes.** Every other non-listing route type
   (`home`, `learn`, `journal`, `site`) and all per-file caps keep their existing limits.

## Consequences

- `bun run size` and the post-deploy `live-size` check enforce at most 16,000 B on `/bags/<slug>` and at most
  14,000 B on every other non-listing route type from `packages/deploy/route-budgets.json`.
- Unit tests in `packages/checks/test/` pin `bag` at 16,000 B and every other non-listing route type at 14,000 B,
  and verify that a bag page over 16,000 B and a non-bag page over 14,000 B fail.
- Any further increase, or any change to another route type's limit, still requires a new recorded decision.
