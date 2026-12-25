# ADR-0054 amendment · Drawings per version and size

Accepted by the owner on 25 Dec 2026.

Amends [decision 5](../0054-category-model.md) on what a bag that changes size shows, and adds when a bag may hold more
than one set of drawings.

1. A bag has one set of drawings, unless one of its versions looks different or it expands.
2. **A version:** a set may name one version and is shown only for that one. The other versions keep the bag's own set.
3. **An expanded size:** a bag with one version may also be drawn at the size it expands to, when that size's
   dimensions have a source. The bag page always shows both sizes, at one scale, with the same views of each. The
   front, side, back, three-quarter and open views are required at both.
4. The smaller size still drives sorting, weight per litre, ranks, charts and cards. The airline check on the bag page asks
   which size, and uses that size's own dimensions. An expanded result is never worked out from the smaller size.
5. The `{ range }` and `{ sizes }` forms of volume in decision 5 are not built. `volume_l` stays one number, with
   `expands_to_l` and `expands_to_dims_cm` beside it for the larger size ([units](../../units.md)).
6. The build stops when a bag with more than one set is missing a required drawing.
