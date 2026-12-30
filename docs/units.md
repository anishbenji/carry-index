# Units on the public site

The rules for metric and imperial on carryjournal.com. The owner agreed them on 13 Nov 2026 in the project document
`claude/units.md`; rules 1 to 7 and the rounding table below are copied from it word for word (30 Nov 2026), and
[ADR-0052](adr/0052-units.md) records them in the repository with the two rulings of 30 Nov 2026. A change to a rule
needs a new record the owner accepts.

In the owner's words: "The page has one switch, Metric / Imperial, and everything worked out from data follows it."

## Rules

1. **Keep the source's own figure.** Where a maker or an airline prints a figure in a unit system, that figure is stored as printed and shown as printed.
2. **Convert only what is missing.** Where the source prints one system only, the other is worked out by us and marked `converted`. So are pounds a maker rounds until they differ from its own grams by more than 4% (ALPAKA's 428 g and 0.9 lb): the printed text stays in `as_written`, and the pounds shown are converted from the grams.
3. **Work things out from metric.** Airline fit, sort orders and weight per litre are always calculated from the metric figures, so the switch can never change a verdict or an order.
4. **Sourced wording is never converted.** Pros, cons, "Good to know" and "Maker says" lines stay as written.
5. **Not switched:** volume (litres), laptop size (inches), prices.
6. **Weight per litre** is g/L in metric and L/lb in imperial (litres per pound, the way Nomads Nation writes it; higher is better).
7. **Default** is metric, or imperial when the browser's time zone is in the United States. The reader's own choice is saved in the browser and wins.

## Rounding

| Figure | Stored | Shown |
|---|---|---|
| Grams converted from pounds | whole gram | as stored |
| Pounds converted from grams | 2 decimals | as stored |
| Pounds from a maker's ounces (27.4 oz) | 2 decimals, beside the maker's own figure | "27.4 oz (1.71 lb)" on the card; lb alone in tables |
| Centimetres converted from inches | 1 decimal | whole centimetre |
| Inches converted from centimetres | 1 decimal | 1 decimal |
| A maker's own figure | as printed | as printed (EVERGOODS prints 48.2 × 29.2 × 20.3 cm) |
| L/lb | not stored | 1 decimal |
| Difference between two builds, imperial | not stored | ounces to 1 decimal under 1 lb, otherwise pounds to 2 decimals |
| Airline limits converted to imperial | not stored yet (see below) | inches and pounds to 1 decimal |

**Whole grams (owner, 30 Nov 2026).** Grams are stored and shown in whole grams, even where a maker prints a
fraction of a gram (ULA prints 799.5 g for one pack; the data holds 800 g).

**Whole millimetres.** A maker's half millimetre is kept to the nearest whole millimetre, halves up (Moment prints
15.25 cm for one sling; the data holds 15.3 cm).

**Two decimals of a pound.** A maker's pounds with three decimals are rounded to two, halves up (Osprey prints
"2.326 LBS."; the data holds 2.33 lb). Ounces are kept as printed, in `shown`.

These are the three exceptions to rule 1: the maker's own figure is kept as printed in every other unit and precision.

The last row's "not stored yet" dates from 13 Nov 2026: the airline file now stores the converted figures (see
"Airlines" below).

## The owner's rulings of 30 Nov 2026

- **F-3: chart reference values are round in the unit shown.** A tick or reference line reads as a round number in
  the unit on screen: whole grams per litre in metric, whole litres per pound in imperial, never one system's round
  value converted into the other (40 g/L is 11.3 L/lb). Applied by the chart pull request (site audit row 0.18,
  with F-4; release 2026.12.02.9), which drew the imperial view's own lines at the owner's list of 7, 8, 9, 10, 11,
  12, 15, 20 and 30 L/lb. The interactive charts have their own lists of whole numbers (`SCALES` in
  `apps/web/build/weight-scale.ts`).
- **F-5: volume is never converted,** as rule 5 already says. The bag community gives pack volume in litres whichever
  system it uses, so volume reads in litres in both unit systems, wherever it appears: hero sentences, cards, tables,
  bag pages, sort labels and the chart. A laptop size is a nominal screen size in inches in both, and a price is
  shown in the currency the maker lists it in. Non-USD prices include a US dollar estimate rounded to
  the nearest $10, using the dated rate in `data/exchange-rates.yaml`. The units switch leaves both figures alone.

## Bags: what is stored

Each build in `data/bags/` has a `units` block, checked by `tools/validate.py`. The maker's exact wording stays in `as_written`. To catch typing
slips, the validator stops on a volume or a `from: maker` or `other-source` figure that is not in that wording with
its unit; text it cannot read is only counted. Which of several printed figures applies (a range, an expanded volume, another version,
height or width) stays with the reviewer who checks the source.

A figure is `from: maker` (the maker prints it) or `converted` (ours, from the other system). A weight may also be
`other-source`: neither the maker nor we took it, and the review or shop its weight source names gives it. The export
stops unless the check it credits is a public one and not the maker's. `as_written` then holds the source's wording.
One weight never mixes the maker's figure with another source's, and a size is never `other-source`. The page credits the weight to its source as always, and says "converted from the source's grams" (or
pounds), not the maker's; a table's note says "the source's own units", or "the maker's or source's" when it has both.

```yaml
units:
  weight:
    metric:   {g: 777, from: maker}
    imperial: {lb: 1.71, shown: 27.4 oz, from: maker}
  dims:                                  # height, width, depth
    metric:   {cm: [47, 27.9, 17.8], from: converted}
    imperial: {in: [18.5, 11, 7], from: maker}
```

All 23 builds on file (18 listed, 5 kept for comparison) have a `units` block with both weights; 21 have both sizes
(the two Aer comparison builds have no `units.dims`). The figures marked `converted`, that is ours:

| Maker | Converted by us |
|---|---|
| Aer | grams for the two comparison builds (City Pack Pro 2 24L and Travel Pack 4 28L in nylon), whose pages give pounds only |
| Ctactical, EVERGOODS, Matador, Tortuga | nothing |
| Db | pounds and inches for the standard Hugger 30L (a comparison build), whose page gives metric only |
| ULA | centimetres for every build: ULA gives sizes in inches only |

A card's max load (`maxLoad`) has its own rules, and the 4% tolerance below doesn't apply to it. The figures stay as the
maker prints them. Only a missing unit is converted (pounds to two decimals). Two printed figures must agree at the
printed precision of at least one of them: 25 lb and 11 kg pass, 25 lb and 12 kg stop the build.

The publish export (`packages/pipeline/src/public.ts`) carries each build's `imperialWeight` (pounds, the maker's
ounce wording in `asPrinted`, and whether the pounds are ours) and `dimensionsInches`, and each other build's
`imperialWeight`. Where the data holds no imperial figure, the export works one out from the metric one (pounds to
two decimals, inches to one) and marks it converted. It stops the build when a `units` block disagrees with
`weight_g` or `dims_cm`, when pounds have more than two decimals or converted inches more than one (a maker's own
inches stay as printed: 17.875 in), when two figures the maker printed sit more than 4% apart (the grams and its ounces
where it prints them, so 746 g and 27.4 oz stop the build, though its 1.71 lb is within 4%; a side printed in whole centimetres may instead be less than 1 cm from its inches, whatever the other sides, as a maker's
rounding alone passes 4% on a small bag: 2.5 in printed as 7 cm), when a figure marked `converted` is not the other system's figure converted and rounded as the table
above says (pounds to two decimals, grams to the whole gram, inches and centimetres to one decimal; grams from the
maker's own figure, its ounces where it prints them, so 27.4 oz is 777 g, never 776 g from its 1.71 lb), when the
maker's ounces are not its pounds, when both systems are marked converted, or when a build has `units.dims` but no `dims_cm`.

Where the newest check of a figure read a maker's or a shop's page, the figure links to the version's own product page
(`page`) if that was read for it too, in both units. The newest check stays:

- where it read a page listed as a `page` in the version's `colourways` (a colour page named only in the check moves);
- where the figure's `maker_prints` note already links the product page;
- for a weight that is `from: other-source`;
- for a volume.

### A maker's figure too far from ours

Where a maker's two figures are more than 4% of the metric one apart, the page shows the metric one with our conversion,
and says beside it what the maker prints ([amended ADR-0052](adr/amendments/0052-makers-figure.md)). Where another
source supports the maker's inches, the page keeps the inches and the note gives its centimetres. A side printed in
whole centimetres and less than 1 cm from its inches is rounding and gets no note.

```yaml
units:
  weight:
    metric:   {g: 250, from: maker}
    imperial: {lb: 0.55, from: converted}
    maker_prints: {figure: 0.6 lb, source: example-pouch}
  dims:
    metric:   {cm: [24, 53, 36], from: maker}
    imperial: {in: [9.4, 20.9, 14.2], from: converted}
    maker_prints: {in: [9, 21, 14], source: example-pouch}   # height, width, depth; or cm
```

The note reads "its page prints 0.6 lb", in that unit system only, in the Weight or size row of bag pages and list cards.
On a bag page "its page" is a link. `us_page: true` makes it "its US page", for a figure on the maker's US page beside
one from another of its pages.

The export stops when the figure is within the limit, and when its source is not a page of the maker's named by one of
the version's checks for `weight_g` or `dims_cm`. `tools/validate.py` applies the same limit, and stops where
`as_written` holds a figure that needs a note and has none.

It also stops unless `as_written` holds the noted figure, a size as all three sides together, in the text read from the
note's source. Where a version's checks name several pages for the figure, the text has a part for each, divided by
semicolons, and every part ends with its source id in brackets:

```yaml
as_written:
  weight: 42 oz (example-pack-us); 1.41 kg (example-pack-eu)
```

### Volume not stated

When the maker publishes no volume, the version says so. The figure is never worked out from the dimensions.

```yaml
volume_l: not_stated
checks:
  - fields: [volume_l]
    source: example-pouch-page
    date: 2026-12-25
    basis: page
```

The newest check that names `volume_l` must be a reading of the maker's page, and its date says when that page gave no
volume. A field left out or empty, a zero or any other word stops the build. The bag page reads "Volume: Not stated".
The version has no weight per litre, is in no volume filter, size group or chart, and sorts last by either figure. It
cannot carry `expands_to_l` or `compresses_to_l`.

A review, a shop or another site may give the volume of that exact version. Then `volume_l` is that figure and its check
names that source, as for weight, and the bag page credits it: "3 L per Example Reviews". A volume read on the maker's
own pages has no credit line.

### Estimated volume

When no source gives a volume, it can be our own estimate. That is a choice someone writes in the data; code never works
one out.

```yaml
volume_l: { estimate: 1.7 }
```

It needs the same check of the maker's page as a volume that is not stated, and cannot carry `expands_to_l` or
`compresses_to_l`. Every version of a bag has the same estimate, or none has one. It reads "about 1.7 L" wherever it
shows, and the bag page's source line is "our estimate", never the maker or a reviewer. The words are in one place,
`ESTIMATE` in `apps/web/src/format.ts`. An estimate counts in sorting, filters, size groups and charts. It gives no
weight per litre: a rate worked out from an estimate would look exact and could rank first.

### Expanded and compressed volume

A build that expands can give the maker's larger figure beside its volume. Both are in litres, as printed.

```yaml
volume_l: 45
expands_to_l: 65
as_written:
  volume: 45L, expands to 65L
```

The larger figure must be more than `volume_l`, and its check names `expands_to_l`. It reads "expands to 65 L" beside
the volume in both unit systems.

A build that also packs down to a stated smaller volume gives it as `compresses_to_l`, which must be less than `volume_l`
and is checked under that name. It reads "compresses to 30 L", before any larger size.

The lines that give a bag in short give the whole range, "30–45 L": At a glance, `/bags` and the sharing picture. The
volume filter finds a bag at either end of its range or anywhere between.

Weight per litre, ranks and sorting use `volume_l` only, and so does a bag's main mark on a chart. A level bar joins that
mark to a small one at each of its other volumes.

Where the maker also gives the outside at that volume, a bag with one version can hold it, checked as
`expands_to_dims_cm`, with the maker's inches where it prints them (`expands_to_dims_in`), else ours to one decimal:

```yaml
expands_to_dims_cm: {h: 62, w: 31, d: 21}
```

It needs a drawing set of the expanded bag, each row marked `expanded: true`. Both sizes need the same views, with the
front, side, back, three-quarter and open ones among them; the export and `tools/validate.py` refuse the bag otherwise.

### Packed size, weight, strap length and waist

A build can give any of these four figures. The bag page shows each one with its own source. This example
includes all four.

```yaml
packed:
  dims_cm: {h: 16.5, w: 22.5, d: 6.5}
  dims_in: {h: 6.5, w: 8.9, d: 2.6}
  weight_with_cord_g: 470
shoulder_strap:
  cm: [74, 140]
  in: [29.1, 55.1]
waist_fit:
  cm: [68, 105]
  in: [27, 41.5]
```

`waist_fit` is the range of waists the maker says a hip pack fits, shown as "Waist". It is not the strap's length,
which leaves out the bag itself; a waist strap's length is not recorded.

Packed dimensions, strap lengths and waists need both sets of positive figures as printed. Centimetres must give whole
millimetres. Each inch figure must agree with the centimetres within the 4% limit for printed pairs. Each range runs from the shorter length to the longer one.

The packed weight includes the cord. Record whole grams only, from 3 g (the smallest weight that rounds to a
positive number of pounds) to 100,000 g. The export converts grams to pounds to two decimal places. The switch
changes “470 g with the cord” to “1.04 lb with the cord”, marked “converted from the maker’s grams”.

The public checks name `packed.dims_cm` (both sizes), `packed.weight_with_cord_g`, `shoulder_strap` and `waist_fit`
(both ranges of each) independently. These figures appear only on the bag page. Weight per litre, airline fit, sorting, filters,
charts and drawing scale still use the ordinary figures.

## Airlines

`data/airlines/airlines.json` holds each airline's limits in centimetres and kilograms (`d`, `l` and `kg` per piece,
`co` the carry-on and `pi` the personal item). The airline checker (`tools/airline-checker/lib/units.mjs`,
`tools/airline-checker/units.mjs` and hooks in `check.mjs` and `apply.mjs`) also records, per piece, a `units` object
beside those fields: which systems the airline prints for each quantity (`printed`, kept per quantity because airlines
often print size in both systems and weight in one), its own inches and pounds where it prints them (`d_in`, `l_in`,
`lb`), and which of those are our conversions (`converted`, inches and pounds to one decimal), with the date and kind
of the reading. `data/airlines/build_airlines.py` carries the readings into `airlines.json`: it merges the files in
`data/airlines/verified/` in name order, so `zz-manual.json`, read last, sets the figures for the airlines it lists,
while the units readings from every file are kept. In the file at this commit 192 of the 198 airlines carry `units`
on at least one piece.

The public site shows no airline limits yet (the airline widget is a later slice); when it does, it follows rules 1
to 3 with these stored figures.

## What the site does today

The units switch (Metric, Imperial) sits on the listing and the bag pages. The pages are built in metric, and each
switched measurement is a span carrying its imperial text, worked out when the page is built (`data-i`, from
`apps/web/src/measures.tsx` and the formatters in `apps/web/src/scripts/units.ts`). The boot snippet
(`apps/web/src/scripts/boot.ts`) and the controls script (`apps/web/src/scripts/controls-dom.ts`) only swap that text
with the metric text, which they keep in `data-m`; nothing is converted in the browser. Text that is not a single
measurement (unit labels, conversion notes, chart ticks and lines, the title block) is in the page in both systems
and CSS shows one.

| Measure | Metric | Imperial | Switched |
|---|---|---|---|
| Volume | litres as published: `28 L` | the same: `28 L` | **No** (rule 5) |
| Weight of a build | whole grams, a narrow no-break space between thousands: `812 g`, `1 150 g` | the maker's own pounds as printed (`2.57 lb`, `2.6 lb`; pounds and inches are stored as numbers, so a printed `2.60 lb` shows as `2.6 lb`); where the maker prints ounces, `27.4 oz (1.71 lb)` on the card and `1.71 lb` in tables; ours, from grams, to two decimals | Yes |
| Weight range (hero, comparison table, bag page) | whole grams | the lowest to the highest of the builds' own pounds as the tables show them, so every build's figure falls inside it (Matador's 18 oz is 1.13 lb and Db's is 1.15 lb, both 520 g); ends of the same weight (`1.8 lb` and `1.80 lb`) are one figure | Yes |
| Difference between builds | whole grams | ounces to one decimal under a pound (`3.6 oz`), else pounds to two decimals, from the makers' own figures when both builds have them and they agree with the grams (and differ by a tenth of an ounce or more), else from the gram difference (with "About"); a gram difference under a twentieth of an ounce stays in grams (`1 g`, never `0.0 oz`), with "About" only where either build's grams are converted, as in metric. The two builds' weights beside it read as on the card, the maker's ounces with our pounds (`3.6 oz lighter … (27.4 oz (1.71 lb) against 31 oz (1.94 lb))`), so the difference adds up on screen | Yes |
| Weight for volume | grams per litre to 1 decimal: `27.1 g/L` | litres per pound to 1 decimal, worked out from the grams per litre: `16.7 L/lb` (the inverse, so a range lists its ends the other way round) | Yes |
| Dimensions (H × W × D) | centimetres: as the maker prints them (`48.2 cm`, `46 cm`), to the whole centimetre when converted from the maker's inches (`47 cm`) | the maker's own inches as printed (`19.25 in`, `18 in`); ours, from millimetres, to 1 decimal (`20.5 in`) | Yes |
| Laptop size | inches as the maker gives it: `16″`, `15.5″` | the same | **No** (rule 5) |
| Price | on a bag's card and page, the maker's currency, with a rough USD figure for other currencies, e.g. `₹5,999 (about $60)`; everywhere else (a list's price range, the comparison table), that dollar figure alone: `$60` | the same | **No** (rule 5) |
| Chart | volume across in litres, weight up in grams every 100 g on the slings, totes, duffels and pouches charts and every 200 g elsewhere by default (zoomed interactive charts pick another step), lines at whole grams per litre (110 to 15 on backpacks and fabric pages, `COMPACT_LINES` from 1,000 to 7 on slings, totes, duffels and pouches) | volume across in litres, weight up in pounds every quarter pound on the slings, totes, duffels and pouches charts and every half pound elsewhere by default (zoomed interactive charts pick another step), lines at whole litres per pound (4 to 28 on backpacks and fabric pages, `COMPACT_LINES` from 1 to 65 on slings, totes, duffels and pouches, F-3) | Weight axis and line labels |
| Title block | `litres · grams` | `litres · pounds` | Weight only |

- **Marked converted (rule 2).** A card says "converted from the maker's pounds" or "converted from the maker's inches"
  beside a metric figure that is ours, in metric only, and "converted from the maker's grams" or "converted from the
  maker's centimetres" beside an imperial one, in imperial only. The comparison table and the bag page’s Versions
  table put a star on a figure in the unit system where it was converted ("458*–503 g*"), with one note beside the table:
  "* Converted from the maker’s own units." The note shows only while the units on screen have a starred figure in that
  table. Screen readers hear "converted" with the figure. A comparison-table price worked out from another currency is starred in
  both systems. The note names what the table's versions have: "units" for weights, "currency" for prices alone
  ("* Converted from the maker’s own currency."), and "units or currency" for both. A range end carries the star
  if any version at that figure needs it. A difference worked out from a converted figure
  starts "About" in the system where it is ours, as does an imperial difference worked out from the grams because
  the makers' own pounds show none or point the other way (the export accepts printed pounds within 4% of the grams).
- **Orders and verdicts (rule 3).** Sorting, ranks, the "lightest" and "same weight" lines and the comparison
  table's best and weakest marks use the metric figures. A joint rank whose bags’ lightest versions have different pounds (Db's 1.15 lb
  and Matador's 18 oz, both 520 g) carries the deciding metric figure in imperial: "(520 g each)", and so do the
  table's tied marks and a "same weight" line between two such builds, or between two whose makers print different
  ounces for the same pounds. A "same weight" line gives the other build's weight as its card does, the maker's ounces
  with our pounds (`27.4 oz (1.71 lb)`). Switching units never moves a row: with the
  comparison table sorted by weight per volume, the rows stay and the column's arrow and announcement turn round,
  since litres per pound runs the other way to grams per litre. An ascending L/lb sort uses the highest g/L
  end and sorts those figures descending. A descending L/lb sort uses the lowest g/L end and sorts those figures
  ascending.
- **Default (rule 7).** With no saved choice the page shows imperial when the browser's time zone is one of the
  United States' (the tz database's `US` zones, `US_TIME_ZONE` in `apps/web/src/scripts/prefs.ts`; territories with
  their own country code, such as Puerto Rico and Guam, are not included) and metric anywhere else. Either choice the
  reader makes, metric included, is saved in `localStorage` (`cj-units`) and wins.

Conversion factors are exact: 1 lb = 453.59237 g, 1 oz = 1/16 lb, 1 in = 25.4 mm.

## How the rules are enforced

- `apps/web/test/units-rules.test.tsx`: rule 1 (the maker's pounds, ounces and inches in `data-i`, on cards, tables
  and a bag page), rule 2 (each conversion note in its own system, on the cards and in the tables), rule 4 (sourced lines unchanged in imperial),
  rule 6 and the rounding table (pounds, card weights, inches, differences between builds).
- The note of what a maker prints: `apps/web/test/maker-prints.test.tsx`, `packages/pipeline/test/public.test.ts` and
  `tools/test_validate_maker_prints.py`; the last two share one file of limit cases.
- Rule 3: `apps/web/test/scripts-r6.test.tsx` (a units switch keeps the table's rows and turns the arrow round).
- Rule 5: `apps/web/test/scripts-units.test.ts`, `apps/web/test/scripts-v29-pages.test.tsx` and
  `apps/web/test/scripts-boot.test.ts`; on built pages, `bun run size` (run after the build, as CI does) reads every
  HTML page under `apps/web/dist` with `findCubicInches` (`packages/deploy/src/volume-units.ts`) and fails on `cu in`,
  `cu. in`, `in³` or `cubic inch` (`cubic-inch`) anywhere in one: text, attributes or inline scripts; and, in the text a
  reader sees (tags removed, white space inside them too, so `in<sup>3</sup>`, `in<sup\n class="unit">3</sup>` and
  `cu <abbr>in</abbr>` count, while a block, table cell, line break or link keeps the text either side apart, so `<li>13 in</li><li>3 pockets</li>` and a footnote link after `58 in` do
  not) and in the attributes that hold text (`data-i`, `data-m`, `aria-label` and the other ARIA text, `title`, `alt`,
  `content`, `placeholder`, `label`; not URLs or asset names), on `cu-in`, `cu ins`, `cubic in.`, and `cubic in`, `in3`
  or `inches³` just after a number ("cubic in shape" passes). A `>` inside a quoted attribute value does not end a tag,
  so `in<sup title="3 > 2">3</sup>` still counts. Spaces written as character references (no-break, narrow no-break,
  thin) count as spaces, and a run of white space (spaces, tabs, new lines) counts as one space, as a browser shows
  it, so `1343    cubic in` fails like `1343 cubic in`. Pages are read as the deploy gate reads them: a link is never
  followed, and a special file, a page replaced while it is read or one over the seal's size caps fails the check
  unread. In CI it prints the counts of failing and unread pages and a fixed hint only, as the CI log is public and
  the pages' words are not yet checked, and stops reading a page at its first mention. A local `bun run size` prints
  each failing or unread page by an opaque reference (`#<n> <ref8>`, as `bun run copy-voice` does) and writes each
  page's name, line, phrase and excerpt to an owner-only `diagnostics.txt` in a fresh folder under the temp folder,
  outside the checkout and the build (never paste or upload it); it lists at most 5 mentions per page and 50 per
  build. The deploy gate runs the same scan on the sealed site with check 2 (`volume-units`), stopping at a page's
  first mention, so a production deploy stops before upload on any such page.
- Rule 7: `apps/web/test/scripts-prefs.test.ts`, `apps/web/test/scripts-boot.test.ts` and
  `apps/web/test/scripts-dom.test.tsx`.
- F-3: `packages/checks/src/chart-labels.ts` (run over every built page by `apps/web/test/static-site.test.ts`) and
  `e2e/chart.spec.ts`.
- The export: `packages/pipeline/test/public.test.ts` ("carries the maker's own pounds, ounces and inches as printed")
  and `packages/schema/test/public.test.ts`.
- End to end, on the built site: `e2e/drawings-units.spec.ts` (the unit switch and rule 5 on the listing and a bag page),
  `e2e/scripts.spec.ts` (the switch, and rule 7 in a United States time zone), `e2e/chart.spec.ts` (the
  `/pouches` chart's metric and imperial line labels, at 4.5:1 contrast in the light and dark themes, and a units
  switch drawing each line at its round rate in the other unit) and `e2e/weight-chart.spec.ts` (the interactive charts
  on `/backpacks`, `/backpacks/uhmwpe`, `/slings`, `/pouches`, `/totes` and `/duffels`, including their round metric and imperial guide captions). The
  suite runs in the Europe/London
  time zone (`playwright.config.ts`), so its default is metric wherever it runs.
