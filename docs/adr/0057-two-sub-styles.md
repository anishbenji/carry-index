# ADR-0057: One or two sub-styles per bag

- **Status:** Accepted when the owner merges the pull request that carries it
- **Date:** 2026-12-08
- **Supersedes:** [ADR-0055](0055-bag-types.md) decision 2 (at most one sub-style) and, in decision 10, the rule to take
  only the first sub-style the evidence supports and the field name `model.sub_style`. The rest of ADR-0055 stands.
- **Source:** the owner's review of #92, 8 Dec 2026

## Context

ADR-0055 gave each bag at most one sub-style. Some bags are as much one as another: a pack sold for travel can also be an
everyday pack. With one value, such a bag is missing from one of the two lists a reader would look in.

## Decision

1. **`model.sub_styles` is a list of one or two different sub-styles** from the type's own list, the main one first. It is
   left out when none applies. It replaces `model.sub_style`, and the public export has `subStyles`.
2. **The main one** is still the first that the definitions in
   [`docs/bag-types.md`](../bag-types.md#rules-from-adr-0055-and-adr-0057) support, unless the owner decides otherwise.
3. **A second one** needs published evidence that the bag is sold, reviewed or commonly used that way, or the owner's
   decision.
4. **Anything else stops the build:** an empty list, a value that is not a list, more than two, a repeat, an unknown
   sub-style, one from another type, or the old key.

The owner set four bags to `[travel-pack, daypack]`: Aer Travel Pack 4 28L, Db Weigh Lighter Hugger 30L, EVERGOODS CIVIC
Travel Bag 26L and ULA Dragonfly 30L. The other eight live bags keep one.

## Why

Two is enough for a bag with two real uses. A limit, an order and evidence for the second keep sub-styles from growing
into the open tags that ADR-0055 removed.
