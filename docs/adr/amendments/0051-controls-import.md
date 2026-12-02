# Amendment to ADR-0051: the boot snippet loads the controls module with `import()`

- **Status:** Proposed (2026-12-02, pending owner acceptance with #49)
- **Amends:** [ADR-0051](../0051-controls-after-paint.md), Decision 1. Replaces how the boot snippet loads the controls
  module (it appends `<script type="module" src="/assets/controls-<hash>.js">` to `<head>`); when it loads it is
  unchanged.
- **Source:** work item #49, branch `feat/49-security-txt` (`security.txt` and the Trusted Types policy)

## Context

Work item #49 adds Trusted Types to the site's Content Security Policy: `require-trusted-types-for 'script'` with
`trusted-types 'none'`, so every DOM script sink refuses a string and no policy may be created to turn one into a
trusted type. A script element's `src` is such a sink, so the snippet's appended `<script type="module" src=…>` would
be refused on every page, and the controls would never load. `import()` is not a Trusted Types sink; the CSP's
`script-src 'self'` still decides whether the module may load.

## Decision

1. The boot snippet loads the controls module with `import("/assets/controls-<hash>.js")`, once, instead of
   appending a script element. Every page keeps exactly one `<script>` element, the inline boot snippet.
2. The timing is ADR-0051's, unchanged: the import runs in a task queued from the next animation frame, starting at
   the window's load event or 3 seconds after the page is parsed, whichever comes first, and at once on a hidden page.
3. The request counts are unchanged: the module is still requested after the first paint, so the listing makes 2
   requests before LCP (the page and the font) and a bag page 3 (the page, the font and its LCP sketch).

## Consequences

- The site can enforce `trusted-types 'none'` with no policy, because nothing it runs needs one.
- The full boot snippet with the controls path is 926 bytes (787 without it; the theme-only snippet 314 with the path),
  still under ADR-0015's 1,000-byte cap (`BOOT_SCRIPT_MAX_BYTES`).
- A module that fails to load or evaluate rejects the `import()` promise, which the snippet leaves unhandled: the
  end-to-end tests see it as a page error, and visitors keep the controls hidden, as with scripts off.
