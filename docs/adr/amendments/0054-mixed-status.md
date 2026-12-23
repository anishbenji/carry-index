# Amendment to ADR-0054: bags with current, limited and discontinued versions

- **Status:** Proposed (2026-12-23). Decisions 1 and 2 are the owner's (D728 and D727, 23 Dec 2026). Decisions 3 to 6
  are recommendations and need the owner's answer before this merges.
- **Amends:** [ADR-0054](../0054-category-model.md), decision 4, and its
  [discontinued versions amendment](0054-discontinued.md) (D538). What a discontinued version must record is unchanged.

## Context

One bag can have a version on sale beside one that is limited or discontinued. D538 covers discontinued versions and
bags, but not how a bag that mixes them is labelled, measured or ranked. It also asks the owner to decide again before
a discontinued bag would rank lightest or heaviest.

## Decision

Decided by the owner:

1. **A status belongs to the version it is true of** (D728). "Limited edition", "Discontinued" and "Last seen for sale"
   show on that version only. The whole bag carries a status only when it is true of every version. Where a card
   shows some of a bag's versions, the status names its version.
2. **Status does not change the preselected version** (D727). The rules every bag follows choose it.

Recommended:

3. **The best and worst marks for weight and for grams per litre go to versions on sale.** A discontinued version keeps
   its place in lists, filters and sort order, and can come first there, but is never marked.
4. **A bag's weight, volume, grams-per-litre and price ranges cover its versions on sale**, and so does its weight
   rank. A bag with none on sale uses all its versions, and has no price.
5. **Discontinued versions still count** in the number of versions, the fabric column, filters and the weight charts.
6. **The home line-up shows only versions on sale** of a bag that has any.

## Consequences

- Decisions 1, 2, 4, 5 and 6 describe the site as this change builds it. Decision 3 needs a further change to the
  comparison tables.
- `tools/validate.py` accepts a bag that mixes current and discontinued versions. Each version still meets the rules
  for its own status.
