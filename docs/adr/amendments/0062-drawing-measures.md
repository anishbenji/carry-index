# ADR-0062 amendment · Measures beside the drawings

- **Status:** Accepted when the owner merges the pull request that carries it.
- **Amends:** [ADR-0062](../0062-prepared-drawings.md), point 7 of [ADR-0061](../0061-drawing-classes.md) and point 5 of
  the amendment on [drawings of a bag's other states](0054-drawing-states.md), only where they say in which file a figure
  is kept. Their rules stand.

## Context

What a person measured in each drawing was spread over four tables in the site's code, keyed by drawing set, beside a
fifth that said which bag has which set and a sixth of fingerprints. Every new bag added rows to most of them.

## Decision

1. **Files hold what was measured.** `drawings/<set>/sketch/measures.json` has one entry for each measured view: where
   the body's top, base and middle are, its edges where its width sets the scale, its angle where the bag is drawn tilted, and
   the length of the body in a three-quarter view that needs one (the list in ADR-0061, point 7). `none` names the views
   the set leaves out on purpose. It is written by hand and is not published.
2. **Code holds what was decided.** `apps/web/src/drawing-decisions.ts` has the families, the bag drawn at another height,
   the approved sizes of angled views and the lengths of states (ADR-0054's `STATE_LENGTHS`).
3. **A mark says which drawing was measured.** Each view's `of` is the start of a hash of the raw drawing's SHA-256 and its
   frame's four numbers, both from its row in `prepared.json`. A redraw, or the same drawing in another frame, stops the
   build until the view is measured again.
4. **The bag's record says which set is whose,** by the addresses of its drawings.
5. **The import neither reads nor writes the measures.** The merge check therefore leaves that one file out when it
   compares a set with a fresh import, and still refuses any other file an import does not write.
6. **The owner's part is easier to see.** The merge check gives the owner every change to the decisions file, except whole
   new families without a `reason`.

## Consequences

- A new bag's drawings need no change to the site's code, unless its sizes cross a class limit.
- The published site does not change, and no drawing changes size.
