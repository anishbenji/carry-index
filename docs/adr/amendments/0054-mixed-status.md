# Amendment to ADR-0054: bags with current, limited and discontinued versions

- **Status:** Accepted (owner, 23 Dec 2026: D727, D728, D739, D743, D744, D745, D746 and the answers quoted below).
  Decision 2 is superseded by the [opening version amendment](0054-opening-version.md) (27 Dec 2026).
  Decision 6's place for the EDX is superseded by the [home line-up amendment](0054-home-line-up.md) (25 Dec 2026).
- **Amends:** [ADR-0054](../0054-category-model.md), decision 4, and its
  [discontinued versions amendment](0054-discontinued.md) (D538). Decision 3 replaces D538's rule that discontinued bags
  remain in weight ranks, and settles its open point: a discontinued bag never ranks lightest or heaviest. The rest of
  D538 stands.

## Context

One bag can have a version on sale beside one that is limited or discontinued. D538 covers discontinued versions and
bags, but not how a bag that mixes them is labelled, measured or ranked. It also asked the owner to decide again before
a discontinued bag would rank lightest or heaviest.

## Decision

1. **A status belongs to the version it is true of** (D728: "the label should only be for that"). "Limited edition",
   "Discontinued" and "Last seen for sale" show on that version only. The whole bag carries a status only when it is
   true of every version. Where a card shows only one of a bag's versions, the status names it; where it shows several,
   the version switch does. A comparison table says "Discontinued" under the bag's name, which a phone shows without
   scrolling.
2. **Status does not change the preselected version** (D727: "Use the same rules as others for default preselected
   version"). After that one, the versions on sale come before the discontinued ones. A bag that opens on a
   discontinued version keeps it on its card under a filter that matches both kinds, which must be settled before the
   first such bag is published.
3. **Weight ranks and the best (●) and weakest (○) marks count only versions on sale** (D739: "When there is a
   discontinued version as the lightest, move on the next lightest available version"; then, on bags with nothing on
   sale: "Ok in the ranking tables, but keep them in the chart", D743). This covers weight and grams per litre, in every
   table, list and filter result. A bag with nothing on sale keeps its label and its true place in lists, tables and sort
   order; a bag with some versions on sale takes its place from those. A rank's total counts only bags that can have a
   rank. A group with nothing on sale has no marks and no ranks.
4. **A bag's weight, volume, grams-per-litre and price ranges cover its versions on sale** (D744). A filter that matches
   versions of both kinds uses the ones on sale; one that matches only discontinued versions shows those, labelled and
   without a mark. A discontinued version keeps its own figures. A bag with none on sale uses all its versions, and has
   no price.
5. **Discontinued versions still count** in the number of versions, the fabric column, filters and the weight charts.
   A bag's largest chart mark is its lightest version on sale, or its lightest when none is.
6. **The home line-up shows only versions on sale** of a bag that has any. The Matador × Carryology EDX stays in it
   although it is discontinued. While the line-up shows a bag with nothing on sale, its heading does not read "The
   lightest backpacks by size"; ask the owner before it does (D746).
7. **A bag with nothing on sale loses only its ranks and marks.** It stays wherever it would be if it were on sale: lists,
   sort order, filters, counts, tables, charts, the home line-up and its own page.

The owner accepted decisions 4 to 6 as recommended ("ok"), and decision 7 in these words: "Fully discontinued will also
show up in filters etc. Only rank & best mark are removed - everything else stays" (D745).

## Consequences

- One fact in a bag's summary, whether it has a version on sale, decides both the marks and the ranks. The browser
  gets it with each table row, so a filter follows the same rule.
- `tools/validate.py` accepts a bag that mixes current and discontinued versions. Each version still meets the rules
  for its own status.
