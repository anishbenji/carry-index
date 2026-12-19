# Amendment to ADR-0015: home loads its own script

- **Status:** Accepted (2026-12-19; the owner approved the fourth inline-script hash)
- **Amends:** [ADR-0015](../0015-static-first.md) and its [page scripts amendment](0015-page-scripts.md), Decision 1
  and 2. Each snippet stays under 1 KB.
- **Source:** D561

## Context

Home shared the bag pages' controls script. Bag pages now also load the photo viewer and airline fit code, which home
never uses.

## Decision

Home has its own controls script and its own inline boot snippet, allowed by its own SHA-256 hash in the one Content
Security Policy every page shares. There are now four of each.

## Consequences

- Home loads 2,650 bytes of compressed script, against 7,916 if it shared the bag pages' script.
- The policy allows one more exact inline script. It allows no new origin, no unhashed inline script and no `eval`.
