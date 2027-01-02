# Figures and units

How a bag's figures are sourced, stored and shown. `tools/validate.py` and the export stop on a record that breaks these rules.

## Where a figure comes from

- **Every figure has a source link for that exact version.** What no source states shows as "Not stated", never "no". A feature a source says is missing shows "No".
- A maker's link goes to the brand's main site, for both unit systems.
- If the maker gives no weight or volume, use a review, a shop's page or a measured bag, and name it. Never use a weight with packaging.
- A version with no weight from any source waits.
- A check goes stale after 180 days, a price after 30 and an airline's limits after 60. `tools/validate.py` warns about the first two.
- **Only volume may be our own estimate.** Our judgements are marked as ours.
- The maker's exact words stay in `as_written`.

## Metric and imperial

1. **Store metric. Show the maker's own figure in each system.** Before converting, look on its US page, its home-country page or another of
   its own stores, for that exact version.
2. **Convert only what is missing,** and mark it as ours.
3. **Work everything out from metric:** sorting, ranks, airline fit and weight for volume. The switch never changes an order or a verdict.
4. **Sourced words are never converted.**
5. **Volume is always in litres.** A laptop size stays in inches, and a price in its currency.
6. Weight for volume is g/L, or L/lb in imperial.
7. The page opens in metric, or in imperial for a time zone in the United States. The reader's choice is saved and wins.

One pound is 453.59237 g, one inch 25.4 mm.

| Figure | Stored | Shown |
|---|---|---|
| Weight | whole grams | whole grams |
| Pounds, ours or the maker's | 2 decimals | same. A maker's ounces show as "27.4 oz (1.71 lb)" on a card, pounds alone in tables |
| Maximum load | as the maker prints it | same; when converted, kilograms to 1 decimal or pounds to 2 |
| Height, width, depth | whole millimetres, half up | as the maker prints them; whole centimetres when converted |
| Inches converted from centimetres | 1 decimal | 1 decimal |
| Inches of a height measured from a drawing | not stored | 1 decimal, rounded for display only |
| g/L and L/lb | not stored | 1 decimal |
| Weight difference in imperial | not stored | ounces to 1 decimal under 1 lb, then pounds to 2 |
| US dollars for another currency | rate and date in `data/exchange-rates.yaml` | nearest $10 |

A chart's lines and ticks are round numbers in the unit shown, never converted ones.

## The `units` block

```yaml
units:
  weight:
    metric:   {g: 777, from: maker}
    imperial: {lb: 1.71, shown: 27.4 oz, from: maker}
  dims:                                  # height, width, depth
    metric:   {cm: [47, 27.9, 17.8], from: converted}
    imperial: {in: [18.5, 11, 7], from: maker}
```

`from` is `maker`, `converted` (ours) or, for a weight only, `other-source` (the review or shop its source names). One weight never
mixes the maker's figure with another source's.

A figure read on the version's own product page links there. Four keep the link they have: a figure read on a colour's own page, an `other-source`
weight, a volume, and a figure whose note already links to the product page.

## When the maker's two figures disagree

If they are **more than 4% of the metric figure apart**, show the metric one with our conversion, and say beside it what the maker prints. If another
source supports the maker's inches, keep them and note its centimetres. For a size, check each side on its own. A side printed in whole centimetres and
under 1 cm out is only rounding, whatever the other sides do.

```yaml
    imperial: {lb: 0.55, from: converted}
    maker_prints: {figure: 0.6 lb, source: example-pouch}
```

For a size, `maker_prints` holds `in` or `cm` with all three sides. `us_page: true` says "its US page". `as_written` must hold the noted figure in the
words of that source. When the words come from several pages, write each with its source id: `0.6 lb (example-us); 250 g (example-eu)`.

A maximum load's two figures must agree at the precision of at least one of them.

## Volume

| What is known | Record | Shown |
|---|---|---|
| The maker gives it | `volume_l: 28` | 28 L |
| A review or shop gives it | `volume_l: 3`, with that source | 3 L per Example Reviews |
| It expands or packs down | `volume_l: 45`, `expands_to_l: 65`, `compresses_to_l: 30` | 45 L, and "expands to 65 L"; "30–65 L" in short |
| Nobody gives it | `volume_l: not_stated` | Not stated |
| Our estimate | `volume_l: { estimate: 1.7 }` | about 1.7 L |

- **When a bag changes size, the smaller size sets sorting, weight for volume and airline fit.** Filters find it anywhere in its range.
- "Not stated" and an estimate both need a dated check of the maker's page. Neither gives a weight for volume, expands or compresses.
- An estimate counts in sorting, filters and charts, and is the same for every version. Code never works one out from the size.
- `expands_to_dims_cm` (and `_in`) holds the outside size when expanded, for a bag with one version. It needs a second drawing set, marked
  `expanded: true`, with the same views.

## Extra figures

Packed size and weight (`packed`), strap length (`shoulder_strap`) and the waist a hip pack fits (`waist_fit`) show only on the bag's page. Sizes,
straps and waists need both units as printed.

## On the page

- A figure we converted says so on a card, and has a star with one note under a table. A difference worked out from one starts with "About".
- A tie between bags whose pounds differ gives the grams that decide it.
- `bun run size` and the deploy gate stop on a page that names cubic inches.

Airline limits follow the same rules. Their file format is in `data/airlines/README.md`.
