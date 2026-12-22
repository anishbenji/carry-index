# Amendment to ADR-0017: the airline summary's address

- **Status:** Draft recording owner approval on 22 December 2026
- **Amends:** [ADR-0017](../0017-budgets.md) and its [route budgets](0017-route-type-budgets.md)

## Decision

A bag page and a list name the airline summary, a JSON data file, on `<main>`: its address in `data-summary` and its
SHA-256 digest in `data-sri`. The page's scripts fetch it when an airline result comes near the screen, and the browser
refuses a file that does not match. The address used to sit in the scripts, so each added bag, which changes the
summary, gave three shared scripts new names and readers downloaded them again.

The route check does not count that one address as page JavaScript. The file must be in the build, and its bytes must
match the digest in its name and in `data-sri`. A second mention, another element or attribute, a script tag, preload or
import of it, and any other `.json` address are counted as before. No limit changes. The summary keeps its own limit of
3,000 bytes in gzip and Brotli (`fabrics-budget.test.ts`).
