# ADR-0055: Bag types by construction

- **Status:** Accepted (owner, 8 Dec 2026, by merging #88), together with [ADR-0056](0056-addresses.md).
  Decision 2 and part of decision 10 (one sub-style, `model.sub_style`) superseded by
  [ADR-0057](0057-two-sub-styles.md): one or two, in `model.sub_styles`
- **Date:** 2026-12-08
- **Supersedes:** [ADR-0054](0054-category-model.md) decision 1 (categories, `styles`, carry modes) and its first
  consequence, which adds `styles` to every model file. What stays of them is repeated here. ADR-0056 replaces decisions
  2 and 3 (listings and collections). Decisions 4, 5 and 6 (depth of record, volume, schema library) stand as written.
- **Source:** the owner's directions of 7 Dec 2026 and [the bag-type reference](../bag-types.md)

## Context

ADR-0054 put every bag in one of five broad categories and left slings, totes, messengers, satchels and briefcases to a
list of `styles`. Makers' labels don't fill that gap: a top-zip crossbody is sold as a "satchel", and a pack with a frame
and a fixed harness as a "duffel". The owner replaced the categories with types that follow how a bag is built.

## Decided by the owner, 7 Dec 2026

1. **One type per model, by construction, whatever the maker calls it.** `model.category` is one of sixteen:
   - worn on the body: `backpack`, `sling`, `crossbody`, `hip-pack`, `messenger`, `satchel`;
   - carried by hand or on the shoulder, or wheeled: `briefcase`, `tote`, `duffel`, `weekender`, `garment-bag`, `roller`;
   - organisers and sleeves: `pouch`, `dopp-kit`, `packing-cube`, `laptop-sleeve`.

   [`docs/bag-types.md`](../bag-types.md) defines them and settles borderline cases.
2. **At most one sub-style**, from those the reference lists for that type, and only where one genuinely applies. It
   replaces `styles`. *Superseded by [ADR-0057](0057-two-sub-styles.md): one or two.*
3. **`carry_modes` holds each way of carrying that the maker documents and that needs nothing beyond what comes with the
   bag.** A secondary mode counts. Improvised rigging the maker does not document never does.
4. **`category_reason`**, one line of data that never renders, is required when the type differs from the maker's wording.
5. **The approved rulings in the reference apply.** Three of them were settled after the first list:
   - ALPAKA Flight Satchel: `crossbody` / `commuter-crossbody`, `[shoulder]`.
   - Db Split Duffel 70L (Roamer, Roamer Pro and Weigh Lighter): `backpack` / `haul-pack`, `[backpack_straps, hand]`.
   - Matador Freefly 30L: `duffel` / `packable-duffel`, `[hand, shoulder, backpack_straps]`. A data note gives the limit
     of its backpack carry: thin, unpadded webbing, best for short carries. A comment on fit goes on the site only with a
     source.

## Accepted with this record

6. **Add `waist` to `carry_modes`**, beside `hand`, `shoulder`, `backpack_straps` and `wheels`. Without it a hip pack
   cannot record its main way of being carried. A backpack's hip belt is part of `backpack_straps`.
7. **`hand` counts when the maker's own page states or clearly shows a handle made for grabbing or carrying the bag.** A
   loop only for hanging the bag does not count. The owner already counted a carry that Matador shows (the Freefly). The
   approved rulings win over this rule: the Flight Satchel stays `[shoulder]`.
8. **`carry_modes` may be empty for `pouch`, `dopp-kit`, `packing-cube` and `laptop-sleeve` only.** Some organisers have no
   documented carry of their own. Every other type needs at least one mode.
9. **A product name that names no bag type needs no `category_reason`** ("Clamshell", "Zipper Pocket"). This clarifies
   decision 4.
10. **The sub-style definitions** in the reference's section
    ["Rules from ADR-0055 and ADR-0057"](../bag-types.md#rules-from-adr-0055-and-adr-0057): take the first one the
    evidence supports, and leave the field empty when none is. The field is `model.sub_style`. *Superseded by
    [ADR-0057](0057-two-sub-styles.md): a second one may follow, and the field is `model.sub_styles`.* The section also
    states rules 6 to 9 for people classifying a bag.
11. **No `other`.** A bag that fits none of the sixteen types waits for the owner. Categories for things that are not bags
    are chosen when the first one is added.
12. **Invalid values stop the build:** an unknown type, sub-style or mode, or a sub-style under another type.
13. **ADR-0054's `group` is left out** until there are items that aren't bags.

Kept from ADR-0054 decision 1: the list of types binds published records only, so a Kit Watch entry may hold any category
until the publish step; `model.family` is the model line.

## What changes after approval

*As planned on 8 Dec 2026, before ADR-0057 replaced `sub_style` with `sub_styles` and `subStyle` with `subStyles`.*

This record changes documents only. The classification pull request then changes, together:

- `packages/schema`: the types, the sub-styles of each type and the modes, defined once; `category`, `subStyle` and
  `carryModes` in the strict public export. `category_reason` stays out of the export. New public field names are checked
  against `packages/deploy/src/never-public.ts`, and `packages/deploy/public-surface.json` is regenerated for the owner.
- `packages/pipeline`: `catalogue.ts` requires a type where it now accepts any string or none; `public.ts`, which reads
  no category today, reads the new fields. The type and sub-style pair is checked here, before export, because the
  export schema cannot hold custom checks.
- `schema/carry-journal.schema.json`, kept by hand and read by `tools/validate.py`: the same values and pairs, without
  `other`. One test compares the values in `packages/schema`, this schema and the reference, and both validators must
  reject the same bad records. Whether a `category_reason` is needed is checked in source review, not by code.
- `data/bags/`: `carry_modes` in every model file, `sub_style` and `category_reason` where they apply. All twelve live
  models are already `backpack`.
- `docs/bag-types.md` (its schema status, and the heading of its rules from this record) and `README-data.md`.

## Why

A type that follows construction puts comparable bags side by side and does not move when a maker renames a product.
One sub-style per type keeps `helmet-bag` or `sacoche` findable without tags growing into a second set of categories. A
carry mode tied to the maker's own page, in words or pictures, can be checked by anyone with the link.
