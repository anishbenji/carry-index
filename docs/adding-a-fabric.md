# Adding a fabric

A new fabric is checked against every fabric page and list on the site before its page ships, not only its own page.
Work down the tables. "Check" is what fails when the step is forgotten; "by hand" means nothing does.

There are three kinds:

- **A listed fabric** (`nylon`, `canvas`): bags are listed and filtered under it. Do every step.
- **A grade with its own note** (ULTRA, Graflyte, DCF): its bags are listed as UHMWPE. Skip the steps marked *listed*.
- **A grade without a note** (Axodyne, Ultradyne): only a row in `data/materials.yaml`, a fabric card and, where another
  note has a section on it, the link from a bag page to that section.

Ask the owner before adding a public address: `/fabrics/<id>`, and separately `/backpacks/<id>`.

`fabric-places` below is `apps/web/test/fabric-places.test.tsx`. It reads the fabrics from the bags and from
`content/materials/articles/`, and prints each gap as `<fabric>: <place>`. A fabric left out on purpose needs a line
with its reason in `LEFT_OUT` there, and a grade with its own note needs a line in `GRADES`.

## Data

| Place | What to do | Check |
| --- | --- | --- |
| `data/materials.yaml`, `data/sources.yaml` | Add each grade with its `family` and `fibre`, and its sources | The catalogue export stops on a bag whose material is missing or maps to no listed fabric |
| `FABRICS` in `packages/schema/src/bag.ts` (*listed*) | Add the id | Type check, once a later step uses the id |
| `FAMILIES` in `packages/pipeline/src/catalogue.ts` (*listed*) | Map the family name to the id. A UHMWPE fibre always maps to `uhmwpe` | The catalogue export |
| `listed_as` in `schema/carry-journal.schema.json` (*listed*) | Add the id | `packages/pipeline/test/classification-parity.test.ts` |
| `FABRIC_NAMES` in `apps/web/src/format.ts` (*listed*) | Add the display name | Type check |
| `data/published-addresses.json` | Add each new address once the owner approves it | The site build stops and names the address |

## The fabric note

| Place | What to do | Check |
| --- | --- | --- |
| `content/materials/articles/<id>.md` | Write the note | `fabric-places` (`note`) when bags are listed under a fabric without one |
| `content/materials/<id>.md` | Its numbered sources, series credit and date | The build, and `apps/web/test/fabric-links.test.ts` |
| `FABRIC_SHEETS` in `apps/web/build/notes.ts` | Add the id and label. This makes the page, its place in the notes' menu, its line on `/learn` and its sitemap entry | `fabric-places` (`note`) |
| `withBags` in the same file | Nothing: once the id is in `FABRIC_SHEETS`, the note lists every bag with a version whose main fabric it is, by maker and exact fabric. A note about one maker's nylon or polyester goes in `articles/nylon-makers.md` or `articles/polyester-makers.md`, under the maker's heading, as a bullet that starts with the fabric's exact name from the records (`- **Example 600D:** …`), with its sources in `nylon-makers.md` or `polyester-makers.md`; the build adds its bags, and stops if no bag from that maker has it | `fabric-places` (`note's bags`), and the D115 test in `static-site` |

### When the bags no longer fit the note

`bun run size` stops a note over its 14,000 B. When the list of bags is what takes it there, give the list a page of its
own, as X-Pac, ULTRA and polyester have. The owner has approved the addresses `/fabrics/<id>-makers` for any fabric that needs one.

1. Add the id to `MAKER_PAGES` in `apps/web/build/notes.ts`. The page, the note's links to it and its sitemap entry follow.
2. Add `/fabrics/<id>-makers` to `data/published-addresses.json`.
3. Run `bun apps/web/build/make-sharing.ts` and commit the new image.
4. Add the page to `CONTENT` in `e2e/content.spec.ts`, `WITHOUT` in `e2e/figures.spec.ts`, `docs/public-site.md` and
   `docs/adr/amendments/0056-fabrics-by-maker.md`.

Never choose by the measured size at build time: an address must not come and go by itself.

## The other fabric pages

| Place | What to do | Check |
| --- | --- | --- |
| Home, "What bags are made of" (`FABRICS` in `apps/web/src/HomePage.tsx`) | Add it under its construction | `fabric-places` (`home`) |
| `/fabrics`, "The fabric classes" (`articles/index.md`) | Link it under its class | `fabric-places` (`hub`) |
| `/fabrics`, the rest | Fibre, yarn, weave, weight, coating or finish, and care, wherever the fabric adds something new | By hand |
| `/fabrics/compare`, "Trade-offs" (`articles/compare.md`) | Add an entry that ends with a link to the note | `fabric-places` (`comparison`) |
| `/fabrics/compare`, the tables | Add its published figures to each table it has a figure for | By hand |
| `/glossary` (`articles/glossary.md`) | Add an entry that links to the note, and one for each new term the note uses | `fabric-places` (`glossary`) for the link; terms by hand |
| The other notes | Link the first mention of the new fabric | By hand; a broken link stops the build |
| Sources for all of these | Number them in `content/materials/index.md`, `compare.md` and `glossary.md` | The build stops on a citation with no source |

## Bag lists

| Place | What to do | Check |
| --- | --- | --- |
| Fabric cards on `/backpacks`, `/slings` and `/pouches` (`FAMILIES` in `apps/web/src/listing-view.ts`) | Add a card, or the grade to an existing card | `apps/web/test/static-site.test.ts`, "has a family card for every shell fabric"; `fabric-links.test.ts` for the card's link |
| Links from a grade to its note (`fabricNoteId` in the same file; a grade) | Add a rule for the grade's name. It also makes the `?fabric=<id>` filter | `fabric-places` (`bag filter`) |
| Links from a bag page to a listed fabric's note (`FAMILY_NOTES` in the same file; also Axodyne and the like) | Add the family name | `fabric-places` (`bag page link`) for a listed fabric; by hand for a grade without a note |
| Links from a bag page to a maker's section of `/fabrics/nylon-makers` or `/fabrics/polyester-makers` | Nothing in code: where `maker` in the fabric's `data/materials.yaml` record is the bag's own brand ("Example Maker" or "Example Maker; mill not stated"), its bag pages link to that section, whose anchor is `makerId` of the brand | The build; `fabric-links.test.ts` for the section |
| Filter buttons (`NAMES` in `apps/web/src/scripts/directory-dom.ts`) | Add the name, unless it is the id with a capital first letter | `fabric-places` (`bag filter`) |
| Chart (*listed*): `fabrics`, `light` and `night` in `apps/web/build/weight-scale.ts` | Add the name and a colour for each theme | The deploy gate refuses the chart's data |
| Chart schema (*listed*): `packages/schema/src/weight-chart.ts` | Add the name to the list, raise its three counts and the highest index (`index.max`) | Type check for the name; the deploy gate for the rest |
| Chart key (*listed*): `apps/web/src/weight/plot.css` | Add a `#vplot small span:nth-child(n)` rule with the light colour, for the key shown before the chart loads | `bun run build`, then `bunx playwright test e2e/weight-chart.spec.ts`, once a listed bag uses it. It only proves the colour is somewhere in the chart: look at the swatch too |

## A backpack page (`/backpacks/<id>`)

| Place | What to do | Check |
| --- | --- | --- |
| `FABRIC_PAGES` in `packages/deploy/src/fabric-pages.ts` | Add a row. The routes, sitemap, deploy gate, preview check and Lighthouse list read it | `fabric-places` (`backpack page`) |
| `FABRIC_TEXTS` in `apps/web/src/listing-view.ts` | Add its paragraph | Type check |
| `packages/deploy/route-budgets.json` | Add the page, its numbered pages and its comparison beside the other fabrics' | `bun run build`, then `bun run size`, names a page with no row |
| Tests that list these pages | Add the page to each | `bun run test`; for the sitemap, `bun run build`, then `bunx playwright test e2e/content.spec.ts` |
| `PAGES` in `e2e/fabric-pages.spec.ts` | Add the page | By hand |

## Last

- **Sharing images:** run `bun apps/web/build/make-sharing.ts` and commit the new images. The build stops when one is missing.
- **Browser tests for the note:** add it to `CONTENT` in `e2e/content.spec.ts`, and to `FIGURES` or `WITHOUT` in
  `e2e/figures.spec.ts`. By hand. The menu order in `content.spec.ts` fails by itself. So does
  `FABRIC_NOTES` in `e2e/site.spec.ts`, once a listed bag has a version in this fabric and one in another.
- **`docs/public-site.md`:** add the id to the `/fabrics/<id>` and `/backpacks/<fabric>` rows. By hand.
- **Size limits:** notes, `/fabrics` and the glossary share one limit. If a page goes over, ask; the limit does not move.
