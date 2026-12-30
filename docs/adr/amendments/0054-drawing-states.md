# ADR-0054 amendment · Drawings of a bag's other states

- **Status:** Accepted when the owner merges the pull request that carries it (the owner approved the first bag's drawings
  on 27 Dec 2026).
- **Amends:** the amendment on [drawings per version and size](0054-drawings-per-version.md). Its rules stand.

## Decision

1. A bag with one version may also be drawn in other states, such as worn as a backpack or at a volume between its
   smallest and its largest. Each row of such a set carries the same `state`, which is the caption its page shows.
2. A caption is public, so it is never free text: it is a volume ("46 L") or a word from a short list in the schema, which
   holds "Backpack". A new word needs a change to the schema. A row with a `state` has no `version` and is not `expanded`.
   The bag needs a published volume and size, which name its usual set and give every set their scale.
3. A state may be a three-quarter view alone. Every other set needs its front.
4. Only the bag's own page draws a state, after the bag's other sets and at their scale. Lists, cards, the comparison
   table, the sharing image, the airline check and every figure stay as they were.
5. A state is drawn to a length in `STATE_LENGTHS` (`apps/web/src/drawings.ts`): the maker's where it publishes one, or
   else measured against the bag's published size, with a comment that says which. Its page prints no size for it.
6. The size a bag expands to keeps its own rule: with a sourced size and all five views it is an `expanded` set.

## Consequences

- The Piorama Adjustable Bag A10 can show 46 L, 62 L and the bag worn as a backpack, for which it has no full second set.
