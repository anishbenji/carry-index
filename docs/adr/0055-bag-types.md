# ADR-0055: Bag types by construction

- **Status:** Proposed (2026-12-08; awaiting owner approval before any schema or pipeline change)
- **Date:** 2026-12-08
- **Supersedes in part:** [ADR-0054](0054-category-model.md): its five bag category values and their mapping, `styles`,
  and totes as a style and collection (`/collections/totes`). Everything else in ADR-0054 stands: one home per model,
  `category_reason`, `carry_modes` (extended with `waist`), Kit Watch's free category until publish, derived `group`,
  `model.family`, owner-decided listings, fail-closed validation, collections replacing sections, declared depth of
  record, the volume union, and the Zod 4, Standard Schema and [ADR-0002](0002-effect-pipeline.md) decisions.
- **Amends in part:** [ADR-0053](0053-item-addresses.md): decision 2 (mapping singular category values to plural listing
  addresses) and decision 3 (dropping `/collections/totes`). All other decisions in ADR-0053 stand.
- **Source:** the owner's bag-type direction of 7 Dec 2026 and [the bag-type classification reference](../bag-types.md)

## Context

ADR-0054 grouped every bag into five broad categories (`backpacks`, `shoulder-bags`, `duffels`, `luggage`, `pouches`)
and used a multi-value `styles` list for slings, totes, messengers, satchels and briefcases. Checking the full catalogue
and waiting drawing queue showed that grouping slings, crossbodies, messengers, satchels, briefcases and totes under
`shoulder-bags` hides real differences in construction and carry geometry, while marketing labels (a top-zip crossbody
called a "satchel", or a framed harness pack called a "duffel") pull bags into the wrong buckets. The owner replaced
the five-bucket split with sixteen construction-based primary bag types, defined in
[`docs/bag-types.md`](../bag-types.md).

## Decision

1. **Sixteen singular primary bag types.** `model.category` takes one value from a shared enum in `packages/schema`,
   enforced in `schema/carry-journal.schema.json`, `tools/validate.py` and `packages/pipeline`:
   - **Body-carried:** `backpack`, `sling`, `crossbody`, `hip-pack`, `messenger`, `satchel`
   - **Hand-, shoulder- and haul-carried:** `briefcase`, `tote`, `duffel`, `weekender`, `garment-bag`, `roller`
   - **Modular organisers and sleeves:** `pouch`, `dopp-kit`, `packing-cube`, `laptop-sleeve`

   Definitions, physical criteria, sub-styles, boundary tie-breakers and worked rulings live in
   [`docs/bag-types.md`](../bag-types.md) and are not repeated here. Every model still has exactly one primary home;
   `category_reason` stays data-only (never rendered) and required whenever `category` departs from the maker's product
   name or stated category.

2. **One optional, type-scoped `sub_style` replaces `styles`.** `model.sub_style` is an optional single string (`subStyle`
   if exposed in `packages/schema/src/public.ts`). Omit it when no specific structural variant applies; never invent one
   to fill the field. Each sub-style in [`docs/bag-types.md`](../bag-types.md) is valid only under its own primary
   `category`; pairing a sub-style with another category, or setting one on a type with no defined sub-styles, fails
   validation. Collection filters replace `styles` predicates with `category`, optional `sub_style` and `carry_modes`.
   Because `packages/schema/src/public.ts` stays validate-only for the deploy gate's surface check (no `.refine()`
   callbacks), any public export enforces `(category, sub_style)` pairing either structurally via a discriminated union
   or on pipeline input before export.

3. **Add `waist` to `carry_modes`.** Recommended: **yes**. `carry_modes` holds `hand`, `shoulder`, `backpack_straps`,
   `waist` and `wheels`, recorded only for modes the maker documents and for which everything needed comes with the bag
   (never improvised rigging the maker does not document). `docs/bag-types.md` defines `hip-pack` as a primary type; without `waist`, a hip pack cannot
   record its defining carry mode without leaving the field empty or mislabelling it as `shoulder`. A load-bearing hip
   belt on a backpack is part of `backpack_straps`, not standalone `waist` carry.

4. **Mapping today's data, `other` and later EDC categories.**
   - Today's `schema/carry-journal.schema.json` enum (`backpack`, `sling`, `pouch`, `duffel`, `tote`, `other`) maps 1:1
     for the five named types (`backpack`, `sling`, `pouch`, `duffel`, `tote` stay as written; all twelve live models
     keep `category: backpack`).
   - `other` is dropped from the published enum. Unpublished Kit Watch entries keep ADR-0054's free category until the
     publish step. A bag whose construction fits none of the sixteen types waits for an owner decision and ADR amendment
     rather than falling into `other`.
   - Later EDC categories (`watches`, `pens`, `multitools`, `wallets` in ADR-0054) stay deferred until EDC items are
     added, using the same singular form when introduced (`watch`, `pen`, `multitool`, `wallet`), with `group` (`bags`
     or `edc`) still derived from `category`.

5. **Minimal changes to ADR-0053.**
   - **Item addresses stay:** `/gear/<slug>`, unaffected by category or listing changes.
   - **Owner-decided listings stay:** `data/categories.yaml` sets `listing: own | other-bags` per category, and every
     category without `own` shares `/other-bags`. No item count creates or removes a public URL.
   - **Address plural vs. singular data value:** each category row in `data/categories.yaml` declares its plural URL
     `slug` explicitly (`category: backpack` → `slug: backpacks`, `category: crossbody` → `slug: crossbodies`), rather
     than appending `s` in code. The build fails if any enum category lacks a row or two rows claim the same `slug`;
     every declared `slug` stays reserved as a top-level namespace under ADR-0053 decision 3.
   - **`/collections/totes` is dropped:** `tote` is now a primary type (with `totepack`, `helmet-bag`, `work-tote` and
     `gear-tote` as its sub-styles), so no Totes collection is created. Totes live on `/other-bags` until the owner sets
     `tote` to `listing: own` at `/totes`. No redirect is needed because `/collections/totes` has never shipped.
   - **UHMWPE collection filter:** `/collections/uhmwpe-backpacks` filters on `category: backpack` (singular, matching
     today's `data/sections/uhmwpe-backpacks.yaml`) with `shell_material: in_uhmwpe_section.decision == in`. ADR-0053
     decision 7's no-duplicate-listing rule applies unchanged.

## What changes after approval

No code, schema or data file changes in this proposal. Once the owner accepts this record, the implementation PR updates:

- `packages/schema/src/` (new shared `category`, `sub_style` map and `carry_modes` schemas/types; `public.ts`,
  `catalogue.ts` and `bag.ts` if exposed publicly) and `packages/deploy/public-surface.json` (owner-merge path);
- `schema/carry-journal.schema.json` (16-value `category`, category-scoped `sub_style`, 5-value `carry_modes`,
  `category_reason`, dropping `other`);
- `tools/validate.py` (`sub_style`-to-`category`, `carry_modes` and `category_reason` checks);
- `packages/pipeline/src/catalogue.ts` and `packages/pipeline/src/public.ts` (parse and enforce the shared enums instead
  of `z.string().optional()`, keeping `category_reason` data-only and checked against
  `packages/deploy/src/never-public.ts`);
- `data/categories.yaml` (new, declaring all 16 bag categories, their plural `slug`s and `listing` mode) and
  `data/bags/<maker>/*.yaml` (adding `carry_modes`, optional `sub_style`, and `category_reason` where required);
- `packages/schema/test/`, `packages/pipeline/test/` and `packages/deploy/test/` for the new enums and fail-closed rules.

## Why

Sixteen construction-based types let every listing hold comparable bags without hiding slings, totes,
briefcases and messengers under one generic `shoulder-bags` bucket. Replacing multi-value `styles` with one
category-scoped `sub_style` stops tags drifting into duplicate categories while keeping structural distinctions
(`helmet-bag`, `sacoche`, `haul-pack`). Singular data values with explicit plural `slug`s in `data/categories.yaml`
preserve today's `backpack` data, avoid brittle pluralisation rules, and keep `/backpacks` and `/gear/<slug>` intact.
