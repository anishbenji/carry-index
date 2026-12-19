# Carry Journal data, v0.13

The 12 bag records from the published page (Rev AE, v20), in the data model agreed on 13 Nov 2026, with Anish's rulings of that day applied. Design notes and decisions are in the project doc `claude/data-model.md`.

Sits in `~/code/the-carry-index/`, beside the existing `data/airlines/` and `tools/airline-checker/`. Nothing here touches those folders. In the repo this file is `README-data.md`, so it does not replace the repo's own README.

## Layout

| Path | What it holds |
|---|---|
| `data/bags/<brand>/<model>.yaml` | One file per bag: the model (with its review list and sourcing line), its builds (specs, link out, check log), maker features, pros and cons, lines now computed, and the old page's strings under `legacy` |
| `data/brands.yaml` | Makers, with image-permission state |
| `data/materials.yaml` | Fabrics, with the UHMWPE-section decision per fabric |
| `data/sources.yaml` | Every page a fact points at |
| `data/sections/uhmwpe-backpacks.yaml` | The listing page: rule, exclusions, revision |
| `schema/carry-journal.schema.json` | JSON Schema for all of the above |
| `tools/validate.py` | Schema check, reference check, per-field provenance, lint rules, report |
| `tools/airline_fit.py` | Airline fit per build from `data/airlines/airlines.json`, with the page widget's rules; writes `reports/airline-fit.md` |
| `data/my-notes.yaml`, `data/my-bags.yaml` | Optional local files, ignored by git and never published |
| `tools/migrate/` | The old `BAGS` array as transcribed and the one-off scripts that built the data from it, ending with `apply_decisions.py` |
| `research/` | Raw results of the 13 Nov 2026 source search and the drafted rewrites; `research/reviews-2026-11-17/` holds the 17 Nov 2026 wider search (research files, checker files, merged results, the plan per bag and `applied.json`) |
| `_backup-archive-2026-11.tar.xz` (local, never committed) | The retired one-off scripts of the 17 Nov 2026 pass, inside `_backup-2026-11-17-review-scripts/`: `tools/reviews_2026_11_17/` and `tools/factcheck_2026_11_17/`, which applied the search and the fact-check fixes, and `summary_lines.py`, `applied_doc.py`, `review_list.py` and `extra_reports.py`, which wrote the review reports of the retired mock page (the site now ranks builds in `packages/pipeline/src/public.ts`). Also the data from before that pass (`_backup-2026-11-17-data/`). Do not re-run them: they rebuild or edit `data/` from the 17 Nov backup and would undo every later change |
| `reports/` | Generated reports, plus `findings-2026-11-13.md` and `sources-search-2026-11-13.md` |

## Run

```
uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python tools/validate.py --today 2026-11-13
uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python tools/airline_fit.py > reports/airline-fit.md
```

`validate.py` exits with 1 on any error. Errors block publishing: an unknown or missing type or carry mode, a sub-style under another type, a third or repeated sub-style, a key `model` does not have, a key given twice in a bag file, a broken reference, a current build with no link out, a listed build with no `card` block, a launch-critical field (name, current price, volume, weight, dimensions) with no check, a card value or pitch with an invalid schema, unknown or `own` source, or invalid or future date, a pro or con with no source, a maker statement filed as a pro or con, a line from another build that does not name the build, text that names another bag, or text that says a review was not found. Warnings cover stale checks (price after 30 days, other fields after 180). `my_note` links are checked only where
`data/my-notes.yaml` exists (the owner's checkout); elsewhere the validator prints that it skipped them.

`tools/migrate/run_all.sh` rebuilds `data/` from the old page. Do not run it once the YAML has been edited by hand: it overwrites edits.

## What the records hold

- **Type and carry.** `model.category` is the bag's type by construction, one of sixteen, whatever its maker calls it. `model.sub_styles` lists one or two of that type's sub-styles, the main one first, and is left out when none is supported. `model.carry_modes` lists each way of carrying it that the maker documents and that needs nothing beyond what comes with the bag: `hand`, `shoulder`, `backpack_straps`, `wheels`, `waist`. It is required, and may be `[]` only for a pouch, dopp kit, packing cube or laptop sleeve. `model.category_reason` is one line of text, written when the type departs from the maker's wording, and is never exported. The definitions and the order to apply them are in `docs/bag-types.md` (ADR-0055, ADR-0057).
- **Builds.** `variants` holds the builds a maker sells or sold. `record: comparison` marks another build of the same bag, kept only so builds can be compared from data; it is not listed in a section.
- **Current builds.** Each current listed build has a `link` (`url`, `kind`, `affiliate_url`). The EDX links to Carryology's page.
- **Discontinued builds.** Set `discontinued: true` on every listed version of the model (omit `record` or use `record: full`), never on comparison rows. Omit `price`, `link` and checks covering price. Point `page` to a `maker-page` or `retailer` source whose `url` is the exact Wayback replay showing the version for sale. Verify the model and final capture after redirects. Its 14-digit timestamp supplies the UTC day last seen for sale. Give earlier evidence its own source. Use replays for its other checks too.
- **Three voices.** Maker statements are `features` ("Maker says"). `claims` are pros and cons from reviewers and owners, each with `voice`, `support` and sources. Anish's own notes will be separate records.
- **Other builds.** A point reported on another build carries `from_build` (label, generation, size, fabric) and `status: to-assign` until Anish decides whether it applies. Each of its sources that covered another build names it in its `source_notes` entry's `version` ("first EDX"), which the card shows after that source only ("JB Outside (YouTube) – first EDX"). When the source does not say which version it covered, the note says so on purpose with `version: null`, and the card shows that source plain. The export stops on a `from_build` line where no note has a `version` (a label or `null`).
- **Review list.** `model.reviews` lists the reviews and owner reports on file with the build each covers; `model.sourcing` is one plain line, kept as a record and not published. Nothing on a card says a review was not found.
- **Computed, not typed.** `computed` records old-page comparisons that are now worked out from data, and whether the rule is built yet.
- **Units.** Each build has `units`: the weight and dimensions in metric and imperial, each marked `maker` (the maker prints it) or `converted` (worked out by us). Converted grams are whole, pounds 2 decimals, centimetres and inches 1 decimal. The page's unit switch reads this; fit and sort orders always use the metric figures. The table of what each maker prints is `UNITS` in `tools/migrate/apply_decisions.py`.
- **Packed size, weight and strap length.** A variant may carry `packed` and `shoulder_strap` as shown in [Units](docs/units.md#packed-size-weight-and-strap-length). In `checks[].fields`, use `packed.dims_cm` for both printed sizes, `packed.weight_with_cord_g` for the weight with the cord and `shoulder_strap` for both printed ranges. One check can name all three. The export withholds and reports each figure without a public check and keeps the others.
- **First-hand checks.** A check can have `basis: own` with a source of kind `own`, which has no url. The public export never cites one: a value that only such a check covers is withheld.
- **Card facts and pitch.** Each listed variant carries a required `card` block with 11 rows (`opens`, `laptop_access`, `laptop_fits`, `zips`, `max_load`, `hip_belt`, `load_lifters`, `frame_sheet`, `bottle_pockets`, `hidden_pocket`, `luggage_pass_through`); `null` (or `[]` for `zips`) means no public value is on record, never a "no". Every filled value names its basis: `basis: page` (`source`, `read`, `quote`) when a public page about that version states it, or `basis: ours` (`decided`, optional `looked_at`) when it is our own dated call (classifications from photos and text, or values carried over from another version or earlier build). A failed check stays on record as `{ failed, source }` without a value and is still source-checked. For exactly one external and one internal bottle pocket, set `bottle_pockets.value` to `{ count: 2, kind: external_and_internal }` and omit `form` and `words`. Verify both pockets against the quote. `laptop_fits` names the device beside the size (`{ inches, device }`); `max_load` keeps the maker's printed unit strings (`metric`, `imperial`), validated at their printed precision. The public export carries `source` and `checked` only for `page` entries (`quote`, `looked_at` and `decided` stay in `data/`). Each model may carry `model.pitch` (`{ text, basis: ours, decided, source }` or `{ failed, source }`), linked to the source it cites, which is credited by its own name.
- **Photos.** A published `model.photos` row names a `file`, bounded `alt` and `caption`, unique `versions` (1–20 listed build slugs belonging to this bag), `credit_text`, `widths: [640, large]` (large is 641–1600), `trim: { left, right }` (whole per-mille removed from each blank edge, each 0–450 and total below 700), and four full `sha256` values: `avif`, `webp`, `avif_large`, `webp_large`. Optional fields are `view` and `edits`. Each file uses its own hash: `/photos/<file>-<first eight hash characters>-<width>.<format>`. Small AVIF/WebP caps are 56,000/103,500 bytes; large caps are 120,000/180,000. Repeated canonical files retain their first position and union their version labels; conflicting image or attribution fields stop the build. The public model export carries paths, widths, trim, hashes, alt, caption, `viewer_caption` (description plus caption), version names, short tile label and credit; source metadata stays in data. Tiles distinguish versions only on multi-version bags, with the D201 notes appended. Old `img/` records remain unpublished. Files stay outside this public repository.
  - A maker file (`example-maker/pack-front`) belongs to the model’s brand or collaborator with `image_permission.status: granted`. Include `source_page`. The `credit_url` backlink is optional except for Carryology. Both links follow the public HTTPS rule.
  - Only photos the owner took use `carry-journal/` (`carry-journal/pack-front`). This folder works for any bag without maker permission. The brand id `carry-journal` is reserved. Omit both `source_page` and `credit_url`, even as empty or null values. Set `credit_text` to `Carry Journal, edited` when `edits` is present and `Carry Journal` otherwise. See [approval before upload](docs/adr/amendments/0059-own-photos.md).
- **Old page.** `legacy.claims` keeps every old line, what the source search found, and what happened to it.
- **Lines added by a later search.** A line can carry `added_in`, the name of the research pass that added it (first use: `reviews-2026-11-17`). Such a line is `status: draft` until Anish has read it. The page shows a draft only when the build script names its pass (`build_v28.py` shows `reviews-2026-11-17`), and never marks it as a draft. A line whose sources cover more than the listed build names the other builds in `from_build.label` ("Also from ...", "Mostly from ...").
- **Support.** `support` is the count of independent publishers with confirmed evidence, in words: "one review", "one owner review", "two reviews", "one review and one owner review", "three reviews agree", "four reviewers and owners agree". A maker's page cited only as a spec check is not counted; owner reviews on one store count once.
- **What the pages are.** The section file has `approach_note`, one or two plain sentences. It, the selection rule (`rule.tests`, `rule.disqualifier`) and `exclusions` are kept as the section's record and not published; only `scope_note`, without its first-person sentences, is exported.

## How provenance works

Values are stored plainly. Each build has a `checks` list; a check is a date, a source, the fields confirmed there and a basis (`page`, `sibling` or `own`). A field no check lists is unverified. The validator resolves this to a source and date per field.

## State on 13 Nov 2026

12 models, 18 listed builds, 6 comparison builds, 39 lines on the cards (23 pros, 15 cons, 1 "Good to know" note; 10 of them from another build, each with its build named), 22 maker features, 10 computed lines, 113 sources. 0 errors, 0 warnings. 238 field values checked, 15 unverified. Nothing from the old page was lost.

Anish read every line on 13 Nov 2026, one question at a time. All lines and maker features are `status: approved`. The checks behind the data were made by Claude and search subagents reading each page through WebFetch, a few through Firecrawl or the browser (see `opened_by` in `data/sources.yaml` and the notes on each line); none has been checked by hand.

## State on 17 Nov 2026

A wider source search added reviews, videos and owner posts for all 12 bags; a separate checker re-opened every source and confirmed each quote, and a second check compared every new or widened line with its quotes (`research/reviews-2026-11-17/`, applied by one-off scripts now kept in `_backup-archive-2026-11.tar.xz`). 80 lines on the cards now (49 pros, 29 cons, 2 notes; 42 of them name another build): the 39 lines Anish kept on 13 Nov 2026, 13 of them with wider support, plus 41 new lines with `status: draft` that he has not read. Two more new lines are `held` (EDX). A kept line gained sources only where their quotes back the whole line as worded; nine kept lines the new sources back in part were left untouched. 174 sources. 0 errors, 0 warnings. What changed, line by line, is in `reports/review-sources-2026-11-17.md`; the data before this pass is in `_backup-2026-11-17-data/` inside `_backup-archive-2026-11.tar.xz`.

The page built from this data is `design/carry-journal-v28.html` (Rev AM, 17 Nov 2026), made by `design/build/build_v28.py` (build_v27.py aimed at v28, plus the Rev AM changes: draft lines from the 17 Nov pass shown, the note under the intro, source links that wrap between links); that runs `build_v27.py`, `build_v25.py`, `build_v23.py`, `build_v22.py` (the unit switch) and `build_v21.py` underneath it.
