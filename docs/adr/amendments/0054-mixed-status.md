# Amendment to ADR-0054: bags with current, limited and discontinued versions

- **Status:** Accepted (owner, 23 Dec 2026: D727, D728, D739 and the answers quoted below).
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
   true of every version. Where a card shows some of a bag's versions, the status names its version.
2. **Status does not change the preselected version** (D727: "Use the same rules as others for default preselected
   version").
3. **Weight ranks and the best (●) and weakest (○) marks count only versions on sale** (D739: "When there is a
   discontinued version as the lightest, move on the next lightest available version"; then, on bags with nothing on
   sale: "Ok in the ranking tables, but keep them in the chart"). This covers weight and grams per litre, in every
   table, list and filter result. A discontinued version or bag keeps its label and its true place in lists, tables and
   sort order, and its mark in the weight charts. A group with nothing on sale has no marks and no ranks.
4. **A bag's weight, volume, grams-per-litre and price ranges cover its versions on sale.** A bag with none on sale uses
   all its versions, and has no price.
5. **Discontinued versions still count** in the number of versions, the fabric column, filters and the weight charts.
6. **The home line-up shows only versions on sale** of a bag that has any.
7. **A bag with nothing on sale loses only its ranks and marks.** It stays wherever it would be if it were on sale: lists,
   sort order, filters, counts, tables, charts, the home line-up and its own page.

The owner accepted decisions 4 to 6 as recommended ("ok"), and decision 7 in these words: "Fully discontinued will also
show up in filters etc. Only rank & best mark are removed - everything else stays".

## Consequences

- One fact in a bag's summary, whether it has a version on sale, decides both the marks and the ranks. The browser
  gets it with each table row, so a filter follows the same rule.
- `tools/validate.py` accepts a bag that mixes current and discontinued versions. Each version still meets the rules
  for its own status.
