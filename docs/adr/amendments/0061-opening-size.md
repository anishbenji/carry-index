# Amendment to ADR-0061: a bag that expands is classed by the size its page opens on

- **Status:** Accepted when the owner merges the pull request that carries it (the owner agreed to it on 27 Dec 2026).
- **Amends:** [ADR-0061](../0061-drawing-classes.md), rule 1, "Classes". Its other rules stand.

## Decision

1. **A bag that expands takes its class from the size its page opens on,** not the size it expands to.
2. Its expanded drawing has the same scale. It may pass the class's limit, because no list draws it.
3. The build still stops on an opening size over its class's limit and on a list view wider than 305 px. It does not
   apply those two limits to an expanded drawing, which only the bag's own page shows. The build draws that page's views
   smaller until the widest is at most 343 px. A phone too narrow for that shrinks them further in a browser that can
   divide lengths in CSS; in any other the row scrolls sideways.

## Consequences

- A list draws the bag at the same scale as the bags it matches when it opens.
- On its own page the expanded drawing stands taller than the opening one, by as much as the bag grows.
- The HEIMPLANET Commuter Pack 18L keeps its row in `DRAWN_HEIGHTS`: it is drawn rolled at a height measured from
  photos, not a published one, and the rule reads published sizes.
