# Amendment to ADR-0015: each kind of page loads its own script

- **Status:** Accepted (2026-12-11; the owner approved the third inline-script hash)
- **Amends:** [ADR-0015](../0015-static-first.md), Decision. Adds to "only an inline theme and units snippet under
  1 KB"; the limit is unchanged.
- **Source:** task 93

## Context

Every page loaded one controls script holding the code for every kind of page. Bag pages had about 100 bytes of their
8,000-byte script budget left, with the photo viewer still to come. A page's inline boot snippet names the script it
loads, so a script per kind of page needs a snippet, and a CSP hash, for each.

## Decision

1. There are three controls scripts: one for pages with no figures to convert, one for bag pages and `/bags`, and one
   for the bag listing.
2. There are three inline boot snippets, one per script, each under 1 KB and each allowed by its own SHA-256 hash in the
   one Content Security Policy every page shares. They differ in the script they load and the settings they restore
   before first paint.
3. The build fails when a snippet does not name the script it is given, or a script is missing.

## Consequences

- The largest compressed script total per page falls from 7,987 to 2,759 bytes on bag pages, from 7,574 to 2,160 on
  fabric pages and from 5,123 to 3,892 on the listing before its controls are used.
- The policy allows one more exact inline script. It allows no new origin, no unhashed inline script and no `eval`.
