# ADR-0054: Category model, record depth and volume forms

- **Status:** Accepted (owner, 4 Dec 2026; restructure questions 4, 5 and 6); superseded in part on 2026-12-08: decision 1 and the first consequence by [ADR-0055](0055-bag-types.md) (Accepted), decisions 2 and 3 by [ADR-0056](0056-addresses.md) (Accepted); decision 4 amended by the
  [coverage-levels amendment](amendments/0054-coverage-levels.md) when it is accepted and by the [discontinued versions amendment](amendments/0054-discontinued.md) (accepted 18 Dec 2026) and the [mixed-status amendment](amendments/0054-mixed-status.md) (accepted 23 Dec 2026), whose decision 6 is amended by the [home line-up amendment](amendments/0054-home-line-up.md) (accepted 25 Dec 2026)
- **Date:** 2026-12-04
- **Supersedes:** an earlier owner instruction that a bag fitting two categories is listed in each (no written record
  of it is in the repository; see Context)
- **Leaves standing:** [ADR-0002](0002-effect-pipeline.md) (A13, no Effect in v1) and the AGENTS.md stack rule (Zod 4
  schemas in `packages/schema`)
- **Source:** the restructure plan of 3 Dec 2026 (sections 2 and 3) and the director's category-model memo of 4 Dec
  2026, revised after one review round; the owner's answers of 4 Dec 2026: R4 (a), R5 (a), R6

## Context

Three layers hold the same data: the input files (`data/bags/`, checked by `tools/validate.py` against the hand-kept
`schema/carry-journal.schema.json`), the pipeline's own Zod shapes (`packages/pipeline/src/catalogue.ts`, where
category is a free string), and the public export (`packages/schema/src/public.ts`, one `section`), whose surface the
deploy gate compares with `packages/deploy/public-surface.json`. Today `model.category` is one of `backpack`, `sling`,
`pouch`, `duffel`, `tote`, `other`, and `variant.volume_l` is one number. The restructure needs one home per item
([ADR-0053](0053-item-addresses.md)), collections instead of the one section, a declared depth of record, and bags
whose volume is a range or a set of sizes. An earlier owner instruction, given before the restructure plan and not
recorded in the repository, said that a bag fitting two categories is listed in each; the restructure plan replaces
it with one home per item.

## Decision

1. **One category per model, many tags.**
   - `category` is one shared enum in `packages/schema`, used by the pipeline and `validate.py`: `backpacks`,
     `shoulder-bags` (shoulder bags and slings), `duffels`, `luggage` (wheeled), `pouches` (pouches and organisers);
     later `watches`, `pens`, `multitools`, `wallets`. Today's values map `backpack`→`backpacks`,
     `sling`→`shoulder-bags`, `duffel`→`duffels`, `pouch`→`pouches`; `tote` and `other` go. The enum binds published
     records only: a Kit Watch entry may hold any category until it is published, and the publish step requires an
     enum value.
   - `category_reason`, one line of data that never renders, is required only when the category departs from the
     maker's own word.
   - `group` (Bags or EDC) is derived from the category, not stored. `model.family` keeps its meaning, the model line.
   - `styles`: zero or more of `backpack`, `tote`, `duffel`, `sling`, `messenger`, `satchel`, `briefcase`, `roller`.
     The list is empty where no style applies (an ordinary pouch or organiser); no style is invented to fill it.
     Totes are a style and a style collection (`/collections/totes`), never a category; a pure tote's home is
     `shoulder-bags` by shape.
   - `carry_modes`: one or more of `hand`, `shoulder`, `backpack_straps`, `wheels`, counted only when the maker sells
     the item as carried that way.
2. **Listings are the owner's decision** (`data/categories.yaml`, ADR-0053). The build fails closed: every published
   model lands in its category's listing or `/other-bags`, a collection whose filter matches no model fails, and a
   category outside the enum fails validation.
3. **Collections replace sections.** Each is `data/collections/<slug>.yaml`: an intro, a filter and optional pins
   and exclusions, whose reasons stay data only. The filter's predicates are `category` (one or more enum values),
   `styles` (contains a given style) and the facets (material, maker, `use`, packable, made in, price, weight, airline
   fit); its format is validated like every other input. UHMWPE backpacks is category `backpacks` with every shell
   material in the UHMWPE section, the rule the pipeline applies today; Totes is every item whose `styles` contains
   `tote`, whatever its category. The export's `section` becomes a list of collections, and its readers change
   in the same PR.
4. **Depth of record is declared and checked:** `depth: listed | researched | reviewed`, a discriminated union in which
   each depth requires its fields; a record claiming a depth without them stops the build. Pages render what is
   present and say nothing about what is absent.
   - Listed: name, maker, price, core specs, link and one image (a drawing, or a photo with permission on record,
     ADR-0013).
   - Researched: Listed, plus the maker's pitch, features, For and Against, and all four drawings.
   - Reviewed: Researched, plus a published review, a score and permitted photos, later a video. Its "notes" are
     reader-facing text inside the published review only. No private note, Observation or ownership mark becomes a
     public field, and the never-public list (`packages/deploy/src/never-public.ts`) is unchanged; new field names are
     checked against it in the PR that adds them.
5. **Volume is a union on the version:** `{ fixed: 22 }`, `{ range: [60, 125] }` (one bag that expands continuously)
   or `{ sizes: [31, 46.5, 62] }` (one bag that reconfigures between set volumes). Sizes sold separately are separate
   models. Litres stay as the maker prints them, with the printed text kept beside them. The smallest configuration
   drives the volume sort, the per-litre figure and its sort, similar-volume lines and airline fit; the full range is
   always shown. Airline fit uses the sourced external dimensions of that smallest configuration and the version's sourced weight; when
   they are not sourced, its fit is unknown, never computed from another configuration's dimensions. Volume is never converted ([ADR-0052](0052-units.md)).
6. **Schema library.** Zod 4 in every layer. Standard Schema types (copied from the spec, no new dependency) at the
   seams between packages. Zod Mini (`zod/mini`, part of the same `zod` package) may be used in the private Worker if
   its size matters. Effect is revisited only when source re-verification work starts; ADR-0002 stands.

The changes land in phases: classification with the restructure's first cut, then depth of record, then volume forms.
Each phase changes `schema/carry-journal.schema.json`, `validate.py`, the pipeline shapes and `packages/schema`
together.

## Consequences

- Every model file on `main` when the first cut starts gains `styles` and `carry_modes`, and `category_reason` where it
  applies.
- Each phase regenerates `packages/deploy/public-surface.json`; every added or removed line is listed in the PR body
  for the owner, and the PR never auto-merges.
- Rank lines move to similar-volume comparisons once the volume union exists.
- Adopting Effect, Valibot or ArkType, or Zod Mini outside the private Worker, needs a new record.

## Why

One category per item keeps one spec table per listing and one card per bag; tags find hybrids. A declared depth stops
a missing drawing from silently demoting a record. Rejected: listing a bag in every category it fits (duplicate cards
and ranks), tags without a category (no fixed spec columns), depth computed from the fields present (silent demotion)
and a `totes` category (clashes with the Totes collection). On the library, Zod 4 already gives JSON Schema output, which
the privacy wall's surface check uses, and Standard Schema support; the alternatives checked on 4 Dec 2026 are in the
appendix.

## Appendix: schema libraries checked on 4 Dec 2026

Versions from the npm registry, re-checked by hand that day; status from each project's source and docs.

| | Effect | Valibot | ArkType | Zod (in use) |
|---|---|---|---|---|
| Latest | 4.2.0 (2 Dec) | 1.6.0 (4 Dec) | 3.0.2 (3 Dec; 3.0.0 on 2 Dec) | 4.6.7 (12 Oct) |
| Status | `Schema` stable; `HttpApi`, `SqlClient`, `D1Client` marked unstable; `platform-cloudflare` experimental | no stability caveat found | 3.0 two days old; long breaking-change guide from 2.x | stable |
| Size, gzip | about 104 kB, the whole `Schema` export (bundlejs; one schema not measured) | about 1.4 kB for a login form (Valibot's comparison) | 1.3 kB precompiled, about 101 kB dynamic (ArkType docs) | 13.1 kB, Mini 4.0 kB, for a three-field object (Zod Mini docs) |
| JSON Schema | built in | separate package | built in | built in (`z.toJSONSchema`) |
| Standard Schema | through an adapter | yes | yes | yes |

| Layer | Verdict |
|---|---|
| `packages/schema` | Zod 4. Moving would rewrite the data model and the surface check for nothing Zod lacks |
| `packages/pipeline` | Zod 4. Effect at the edges only once source re-verification with retries is built, by a new record superseding ADR-0002 |
| Private Worker | Zod 4, or Zod Mini if its size matters |
| `apps/web` | Types only. Zod Mini would take the controls script (3,791 B br live) to about 7.8 of 8 KB |
