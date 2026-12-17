# ADR-0060: Combined type listings

- **Status:** Accepted when the owner merges the pull request that carries it
- **Date:** 2026-12-17
- **Amends:** [ADR-0056](0056-addresses.md), address list and decision 2

## Decision

At about four live bags the owner may approve a group of primary types. Its first type serves the listing.
The directory keeps a section for each type. Bag and version addresses stay the same.

Slings and crossbodies share `/slings`. Its trailing slash normalizes away with the query intact.
Both `/crossbodies` and `/crossbodies/` redirect temporarily (302) to `/slings#type=crossbody`, retaining
the query. The exact Type fragment takes precedence over the query. The page moves it to the first query
field and removes that fragment. Ordinary anchors stay in place.

Type shares the filters and sort under decision 4. A live Type applies the whole selection on load.
Ignore a Type with no live bags and hide the control when only one type is live. Without JavaScript
the complete list remains available. Only the unfiltered canonical belongs in the sitemap.
There are no numbered or comparison addresses for this group. The build refuses more than 20 cards.

The page exists only while slings are live. Removing the last sling requires a separate manual
pull request covering the address.
