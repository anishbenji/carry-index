# ADR-0051: The controls script loads after first paint; image-led pages count only the LCP image

- **Status:** Accepted (owner, 30 Nov 2026, decision D-4, option 1)
- **Date:** 2026-11-30
- **Amends:** the reading of one row of [ADR-0017](0017-budgets.md) (N2), as [ADR-0050](0050-brand-font.md) set it:
  "2 requests before LCP on text-led and 3 on image-led pages". The numbers stay; this record says what is counted.
- **Source:** the site audit of 30 Nov 2026 (finding P-10) and the owner's answer to its decision D-4

## Context

ADR-0050 allows 2 requests before the largest paint on text-led pages (the page and the font) and 3 on image-led
pages (the page, the sketch and the font), and nothing else. The audit found the row failing as built:

- Every page named the controls module in `<head>` (`<script type="module" src="/assets/controls-….js">`). A module
  script is deferred, but the browser's preload scanner starts fetching it at once, so on the listing the page, the
  font and `controls.js` all started before the first paint: 3 requests where 2 are allowed.
- A bag page shows two sketches side by side, both above the fold, so both are requested before the largest paint,
  and the controls module too: 5 requests where 3 are allowed.

The controls module does nothing visible at load: the inline boot snippet (ADR-0015) already sets the saved theme
and units before the first paint, and the controls it reveals are hidden until it runs (`hidden` in the markup), so
a page with scripts off shows none.

## Decision

1. **The controls module loads after the first paint.** No page names it in its markup. The inline boot snippet
   waits for the next animation frame and then, in a task queued from that frame (so after the frame has been
   rendered), appends `<script type="module" src="/assets/controls-<hash>.js">` to `<head>`, once. That wait starts
   at the window's load event or 3 seconds after the page is parsed, whichever comes first, so a stalled image or
   font cannot hold the controls back (in that case the request may start before the largest paint). A page that is
   hidden when the wait would start runs no animation frames and has nothing to paint, so it appends the module at
   once. The build writes the hashed path into the snippet (`bootScript` in `apps/web/src/scripts/boot.ts`) and
   fails unless it is a hashed same-origin `/assets/*.js` file; the snippet's CSP hash is computed from that text as
   before, and the policy keeps `script-src 'self'` for the module. The snippet stays under its 1 KB budget with the
   path in it (994 bytes on 1 Dec 2026, after shortening the units code; the conversions are unchanged).
2. **On image-led pages the budget counts only the LCP image.** A bag page's two sketches are both above the fold and
   both load at once, but only the one that is the page's largest element (`fetchpriority="high"`, P-9) counts. So:
   a bag page makes 3 requests before LCP (the page, the font and the LCP sketch), and the listing, a text-led page,
   2 (the page and the font). Nothing else may start before LCP, apart from the controls module on a
   load held back past the 3 seconds in point 1.

## Measured

Local lab, Chromium, phone viewport 412 x 823, cold cache, Slow 4G (1.6 Mbps down, 150 ms round trip, 4x CPU
slowdown), median of 7 runs, the built site served with gzip. Requests counted are those whose resource timing
starts before the paint, plus the page itself.

| Page | Before first paint and LCP, before | After | Started before LCP after |
|---|---|---|---|
| Listing (text-led) | 3 | 2 | the page, the font |
| Bag page, Dragonfly 30L | 5 | 4 (3 counted) | the page, the font, the side sketch (LCP), the front sketch |
| Bag page, Travel Pack 4 | 5 | 4 (3 counted) | the page, the font, the side sketch (LCP), the front sketch |

The controls module now starts at about 700 to 870 ms on that profile, after the largest paint (432 to 684 ms).
On a fast local load (no throttling) it starts after the load event, by which time everything the page paints has
arrived, but Chromium can report the first paint's time (the moment the frame reached the screen) about 10 ms later
than the request: the frame has been rendered, not yet shown. So the budget is checked at the throttled profile,
where `e2e/site.spec.ts` asserts that the request starts after both the first and the largest paint, and unthrottled
only that it starts after the load event. With a sketch held back, `e2e/site.spec.ts` asserts that the request
starts before that image arrives and after the first paint. The theme and units buttons work as soon as the page has
loaded (or the 3 seconds have passed) and rendered once.

## Consequences

- ADR-0017's row reads: "2 requests before LCP on text-led pages (the page and the font) and 3 on image-led pages
  (the page, the font and the LCP image; other images above the fold load at once at normal priority and are not
  counted)".
- The theme and units buttons are revealed by the module, so they appear once the page has loaded (or 3 seconds
  after it is parsed) and painted, a little later than before; until then they are hidden, as they were until the
  module ran. With scripts off nothing changes: the controls stay hidden and the page follows the system theme.
- Any later script must also load after the first paint, or come with a new record.
