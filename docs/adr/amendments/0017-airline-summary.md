# Amendment to ADR-0017: the airline summary's address

- **Status:** Draft recording owner approval on 22 December 2026. The 1,200-byte limit awaits the owner's approval
- **Amends:** [ADR-0017](../0017-budgets.md) and its [route budgets](0017-route-type-budgets.md)

## Decision

A bag page and a list name the airline summary, a JSON data file, on `<main>`: its address in `data-summary` and its
SHA-256 digest in `data-sri`. The page's scripts fetch it when an airline result comes near the screen, and the browser
refuses a file that does not match. The address used to sit in the scripts, so each added bag, which then changed
the summary, gave the shared scripts new names and readers downloaded them again.

On bag pages and lists only, the route check does not count that one address as page JavaScript. The file must be in the
build, be its only `assets/summary-*.json`, match the digest in its name and in `data-sri`, and stay within its own
limit in gzip and in Brotli (below). A second mention, another element or attribute, a script tag, preload or
import of it, and any other `.json` address are counted as before. No other limit changes.

## The file's own limit

1,200 bytes. The file holds the words, the styles and the address of the airline rules, which every page shares: 1,033
bytes, however many bags there are.

Each bag page carries its own counts and sizes, and each card its own counts, so they count towards the page they are
on. They used to sit in the summary and in five files of sizes. The summary then held a few counts for every bag: its
limit was 3,000 bytes, and from 22 December 2026 40 bytes for each bag, up to 10,000. At 372 bags it was 8,446 bytes.
