# Adding a fabric

**A new fabric is checked against every fabric page and list before its own page ships.** Ask the owner before a new note,
`/fabrics/<id>`. A list page, `/backpacks/<id>`, follows [the rule for new addresses](public-site.md#pages-and-addresses).

A fabric sits in one group, by its main fibre or by how it is made, and its text gives the shares. A bag with two main fabrics is found under both.

Three kinds:

- **Listed** (`nylon`, `canvas`): bags are filtered under it. Do every step.
- **A grade with its own note** (ULTRA, DCF): its bags are listed as UHMWPE. Skip the steps marked *listed*.
- **A grade without a note** (Axodyne): its record, a fabric card and a link from its bags to any section about it.

`apps/web/test/fabric-places.test.tsx` prints each gap as `<fabric>: <place>`. A fabric left out on purpose needs a reason in its `LEFT_OUT`, and a grade
with a note needs a line in its `GRADES`. Steps marked **by hand** fail nothing when forgotten.

## Records

- `data/materials.yaml` and `data/sources.yaml`: each grade, with its `family`, `fibre` and sources.
- *Listed:* the id in `FABRICS` (`packages/schema/src/bag.ts`), `FAMILIES` (`packages/pipeline/src/catalogue.ts`) and `listed_as`
  (`schema/carry-journal.schema.json`), and its name in `FABRIC_NAMES` (`apps/web/src/format.ts`). A UHMWPE fibre always maps to `uhmwpe`.
- `data/published-addresses.json`: each approved address.

## The note

- `content/materials/articles/<id>.md` holds the text, and `content/materials/<id>.md` its sources and date.
- `FABRIC_SHEETS` in `apps/web/build/notes.ts` makes the page, and adds it to the menu, `/learn` and the sitemap. The note then lists every bag in that fabric by itself.
- One maker's nylon or polyester goes in `nylon-makers.md` or `polyester-makers.md`, under that maker, as a bullet that starts with the fabric's exact name. These two notes [cite sources by key](../content/materials/README.md#sources-for-maker-notes).
- **When the list of bags takes a note over its size limit,** the list gets its own page, `/fabrics/<id>-makers`, which the owner has approved for any fabric. Add the id
  to `MAKER_PAGES` (`apps/web/build/maker-lists.ts`), the address, and a line in `CONTENT` (`e2e/content.spec.ts`) and `WITHOUT` (`e2e/figures.spec.ts`). Decide it
  here, never by measuring during a build: an address must not come and go.
- **A makers' page numbers its own pages** by [the number of bags](public-site.md#makers-pages). A further number needs only its line in
  `data/published-addresses.json`, which `bun apps/web/build/add-further-pages.ts` writes; the build stops and names a missing
  one. If the number of bags falls, the address forwards to the first page, so the line stays.

## Other fabric pages

- **Home:** `FABRICS` in `apps/web/src/HomePage.tsx`, under how it is made.
- **`/fabrics`** (`articles/index.md`): a link under its class. **By hand:** anything new about its fibre, weave, weight, finish or care.
- **`/fabrics/compare`** (`compare.md`): a trade-offs entry that links to the note. **By hand:** its published figures in each table.
- **`/glossary`** (`glossary.md`): an entry that links to the note. **By hand:** each new term.
- **Other notes, by hand:** link the first mention.
- Number the sources of all these in `content/materials/index.md`, `compare.md` and `glossary.md`.

## Bag lists

- **Fabric cards:** `FAMILIES` in `apps/web/src/listing-view.ts`. In the same file, `fabricNoteId` links a grade to its note and makes its filter, and
  `FAMILY_NOTES` links a bag's page to a listed fabric's note. For a grade without a note, that link is **by hand**.
- **Filter button:** `NAMES` in `apps/web/src/scripts/directory-dom.ts`, unless the name is the id with a capital.
- **Chart**, *listed*: a name and two colours in `apps/web/build/weight-scale.ts`; the name, the three counts and `index.max` in
  `packages/schema/src/weight-chart.ts`; the key's colour in `apps/web/src/weight/plot.css`. **By hand:** look at the key.

## A list page, `/backpacks/<id>`

- A row in `FABRIC_PAGES` (`packages/deploy/src/fabric-pages.ts`), its paragraph in `FABRIC_TEXTS` (`listing-view.ts`), and its pages in
  `packages/deploy/route-budgets.json`.
- Its id in `APPROVED_FABRICS` (`packages/deploy/test/approved-lists.ts`), which the tests hold the table to. **By hand:** `PAGES` in `e2e/fabric-pages.spec.ts`.

## Last

- Run `bun apps/web/build/make-sharing.ts` and commit the new sharing images.
- **By hand:** `CONTENT` in `e2e/content.spec.ts`, and `FIGURES` or `WITHOUT` in `e2e/figures.spec.ts`.
- `FABRIC_NOTES` in `e2e/site.spec.ts`, once a bag has a version in this fabric and one in another.
- A page over its size limit goes to the owner. The limit doesn't move.
