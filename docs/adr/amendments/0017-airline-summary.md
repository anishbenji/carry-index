# Amendment to ADR-0017: the airline summary's address

- **Status:** Draft recording owner approval on 22 December 2026
- **Amends:** [ADR-0017](../0017-budgets.md) and its [route budgets](0017-route-type-budgets.md)

## Decision

A bag page and a list name the airline summary, a JSON data file, on `<main>`: its address in `data-summary` and its
SHA-256 digest in `data-sri`. The page's scripts fetch it when an airline result comes near the screen, and the browser
refuses a file that does not match. The address used to sit in the scripts, so each added bag, which changes the
summary, gave the shared scripts new names and readers downloaded them again.

On bag pages and lists only, the route check does not count that one address as page JavaScript. The file must be in the
build, be its only `assets/summary-*.json`, match the digest in its name and in `data-sri`, and stay within its own
limit in gzip and in Brotli (below). A second mention, another element or attribute, a script tag, preload or
import of it, and any other `.json` address are counted as before. No other limit changes.

## The file's own limit

40 bytes for each bag page in the built site, never under 3,000 bytes or over 10,000 (owner, 22 December 2026). The
limit was a flat 3,000 bytes. The file holds a few counts for every bag, so it grows with the catalogue: it was 2,943
bytes at 78 bags. A flat 10,000 bytes would let the file triple in size with no new bag. Past 250 bags the file
has to get smaller for each bag.
