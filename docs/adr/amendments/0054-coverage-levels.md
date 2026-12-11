# Amendment to ADR-0054: a description at every depth, and drawings in place of photos

- **Status:** Proposed (the owner agreed to both changes on 2026-12-11). Accepted when the owner merges the pull request
  that carries it.
- **Amends:** [ADR-0054](../0054-category-model.md), decision 4 only. The three depths, every other field each one
  requires, and the rule that pages say nothing about what is absent stay the same.

## Context

Reliable specs and a short description are the minimum for every bag: the specs let it be compared and checked for
airline fit, and the description says what it is. Some makers may not permit their photos, and Reviewed requires permitted photos, so a bag the owner
has reviewed could never reach that depth.

## Decision

1. **Listed also requires a short description**. Researched and Reviewed inherit it.
2. **Where a maker does not permit photos, drawings stand in**, at every depth. Reviewed then uses the drawings that
   Researched already requires ([ADR-0013](../0013-photos-at-launch.md) keeps photos to those with permission).

## Consequences

- The depth check, when it is built, follows this amendment.
- A refused permission never holds a bag back.
