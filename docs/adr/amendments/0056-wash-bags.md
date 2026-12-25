# Amendment to ADR-0056: wash bags

- **Status:** Accepted when the owner merges the pull request that carries this record
- **Amends:** [ADR-0056](../0056-addresses.md), **Names, each used once its type has a live bag**: `/wash-bags` replaces
  `/dopp-kits`, which was never published. Nothing else in that record changes
- **Source:** the owner's decision of 25 Dec 2026

## Decision

Readers see bags of type `dopp-kit` as "Wash bags". Their section on `/bags` is `#wash-bags`, and `/wash-bags` redirects
temporarily (302) to it from the first live wash bag. The record keeps the type name `dopp-kit`
([ADR-0055](../0055-bag-types.md)).
