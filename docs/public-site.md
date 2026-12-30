# The public site build (milestone 2, first slice)

`apps/web` builds Carry Journal as static HTML that is complete without script, enhanced by three small scripts (ADR-0015, static first), using the approach spike
PR 8 measured (`docs/spike/static-csp.md` on branch `spike/08-static-csp`): a plain Vite build plus a prerender
step, no Solid start mode, the stylesheet inlined (ADR-0018), one CSP hash set for bag pages and one for every other page (see
"Stylesheets" below).

## Pages

| Route | File in `apps/web/dist/client` | Shows |
| --- | --- | --- |
| `/` | `index.html` | The home page. Under the sub-title, the totals that `/backpacks`, every list of `TYPE_GROUPS` that is built, and `/bags` show beside their filters, each a link to its page; `build/site.ts` counts each from the list that page is built from, and a test compares the built pages |
| `/bags`, `/bags/page/<n>` | `bags.html`, `bags/page/<n>.html` | Every bag by type then maker, each with its volume and versions (`src/BagsPage.tsx`, ADR-0056), up to 200 bags a page ([amendment](adr/amendments/0056-bags-numbered-pages.md)). A type that does not fit in what is left of a page starts the next one, and only a type of more than 200 is cut (`directoryPages` in `src/directory.ts`). The filters and sorts cover every page's bags. While the list is one page its rows also have the weight, up to 30,000 B. While it lists the same versions as `/backpacks/uhmwpe`, its canonical link names that page and the sitemap leaves it out |
| `/backpacks` | `backpacks.html` | All backpack models and versions, with ranges, filters, cards, a weight and volume chart, fabric families, a comparison table and links to their makers |
| `/backpacks/<fabric>` | `backpacks/<fabric>.html` | A fabric page (ADR-0056), one for each row of `FABRIC_PAGES` (`packages/deploy/src/fabric-pages.ts`): `uhmwpe`, `nylon`, `x-pac`, `canvas` and `ecopak`. `/backpacks` with only the bags and versions its `?fabric=<fabric>` link shows (`filterModels` in `src/directory.ts`), and a paragraph about the fabric (`FABRIC_TEXTS` in `src/listing-view.ts`; UHMWPE has an introduction and three grade cards). The main address in search of every listing that shows the same bags and versions (`mainListings`): the others name it as canonical and stay out of the sitemap |
| `/slings`, `/pouches`, `/totes`, `/duffels` | `slings.html`, `pouches.html`, `totes.html`, `duffels.html` | The lists of `TYPE_GROUPS` (`src/routes.ts`), each built while its first type has a live bag: ranges, filters, cards, a chart, fabric families and a comparison table. `footer` puts a list's link in every footer; `/totes` and `/duffels` are reached from the home page's numbers and their headings on `/bags`. The Crossbodies, Hip packs and Weekenders headings there lead to `/slings#type=crossbody`, `/slings#type=hip-pack` and `/duffels#type=weekender`, as `/crossbodies`, `/hip-packs` and `/weekenders` do |
| Other types' short addresses | `_redirects`: `302` to the type on the page of `/bags` it starts on, `/bags#<type>` or `/bags/page/<n>#<type>` | Made by the build for each type with a bag (`src/directory.ts`); a type in `data/published-addresses.json` with no bag left goes to `/bags`, and a page of the same name replaces the rule |
| `/bags/<slug>` | `bags/<slug>.html` | One bag: maker, name, a summary line (builds, weight, volume; no count where the one build listed is compared with others), its spec sheet, for a model with more than one build a Versions table with each version’s short name, weight, volume, fabric style, g/L (L/lb in imperial), and price, "Reviews and sources", and a "Suggest a correction" link, an email to the public contact alias with the bag named in the subject (ADR-0033, amended). A version’s row adds a “Sold as” line, on the first row with that name, when the maker’s product name differs from both the bag’s name and the short name. The spec sheet is the full card (`CardContents` in `src/Card.tsx`, shared by `Card` and `BagCard`): price and maker link, drawings with both switches, each build’s specs with their sources, "At a glance", and every For, Against, Notes and "Maker says" point with its source links (under `#reviews`). It differs from the listing’s card in six ways: the pitch includes its source attribution and archived copy; its heading has no maker and no link to the page itself; its drawings’ bodies are 160 px high, not to the listing’s scale; a build that lists no fabric style names its fabric class; where builds differ in grams per litre, the range across them follows each build’s own figure; and its For, Against, Notes and "Maker says" lists show every point with its source links instead of capping For and Against at three and linking here. A one-build page has no table (F-6, 2 Dec 2026): the card’s heading gives the model name and class, the hero gives the maker’s product name in a “Sold as” line only when it differs from the bag’s name, and Weight says when it is converted (units rule 2). "Reviews and sources" lists the catalogue references that the bag’s own points cite (`bagReferences`), in the reference groups, with titles and archived copies; a maker page the card already links is left out, and so is the section when it is empty |
| `/drawings/<code>/sketch/<code>-sketch-{front,side,back,iso}.svg` | same path | The committed line drawings the cards show (front, side, back and ¾), cleaned and compacted by the build |
| `/drawings/<code>/sketch/<code>-sketch-{open,open-2,open-3,packed}.svg` | same path | Unscaled drawings on bag pages only. Use one packed view or up to three consecutive open files in the [record format](../README-data.md). |
| `/fabrics` | `fabrics.html` | The fabric notes hub, "How to read a fabric" (`content/materials/articles/index.md`); its sources are listed on `/sources` |
| `/fabrics/<id>` | `fabrics/<id>.html` | One fabric (`nylon`, `polyester`, `x-pac`, `ecopak`, `uhmwpe`, `ultra`, `graflyte`, `dcf`, `canvas`) from `content/materials/articles/<id>.md`, with its sources and, from the catalogue, its bags by maker. X-Pac, ULTRA, polyester and nylon link to a page of their own for those |
| `/fabrics/nylon-makers` | `fabrics/nylon-makers.html` | "Nylon by maker": each maker's exact nylons and the bags on them, from the catalogue (`withBags`), with the written notes on some of them and their sources (`articles/nylon-makers.md`). It belongs to the nylon note, which links to each maker's section |
| `/fabrics/polyester-makers` | `fabrics/polyester-makers.html` | "Polyester by maker": the same for polyester (`articles/polyester-makers.md`) |
| `/fabrics/x-pac-makers`, `/fabrics/ultra-makers` | `fabrics/<id>-makers.html` | "X-Pac by maker" and "ULTRA by maker": each maker's exact fabrics and the bags on them, made from the catalogue (`withBags` in `build/notes.ts`). Each belongs to its fabric's note, which links to each maker's section. It has no sources and no date of its own |
| `/fabrics/figures/<name>.svg` | same path | The fabric notes' diagrams, from `content/materials/figures/`, cleaned by the build; only the ones an article places ship |
| `/fabrics/compare` | `fabrics/compare.html` | Every fabric class side by side (`articles/compare.md`) |
| `/glossary` | `glossary.html` | The glossary (`articles/glossary.md`), one anchored entry per term |
| `/journal` | `journal.html` | Every journal post's title and date, newest first (ADR-0056 amendment) |
| `/journal/<slug>` | `journal/<slug>.html` | One post from `content/journal/<slug>.md`: title, date, author, text |
| `/about` | `about.html` | What Carry Journal is, how specs and reviews are checked, independence, privacy, the public contact alias (hello@carryjournal.com, ADR-0033) and licences; it counts no models or makers. The address works only while Email Address Obfuscation is off in the Cloudflare zone: that setting rewrites addresses in the page, and the CSP blocks the script that would restore them. |
| `/sources` | `sources.html` | A link to `/sources/makers`, each sheet with its source count, the hub's numbered sources, and the thanks to the series the notes credit ("Thanks to u/strandedvariable for the r/ManyBaggers series on ..."); the build takes a research note's credit only from a paragraph that opens with "Thanks to u/strandedvariable" |
| `/sources/makers` | `sources/makers.html` | "Bags by maker": every maker with links to its bag pages, from the catalogue; a bag made by two makers is under both. It has the limits of `/sources`, and a test holds a list of 500 bags to them. Split the list into numbered pages before a batch that would bring it near its limit |
| `/sitemap.xml`, `/robots.txt` | `sitemap.xml`, `robots.txt` | Every page but the 404 page at `https://carryjournal.com/...`; `lastmod` comes only from the data (see below). `robots.txt` opens with the Content Signals preamble (its EU Directive 2019/790 Article 4 reservation of rights) and a comment that the signals do not limit Carry Journal's CC BY 4.0 licence on its own catalogue compilation and contributions (pointing to `LICENSE-NOTICE.md` and CC BY 4.0), allows all, signals `search=yes, ai-input=yes, ai-train=no` ([Content Signals](https://contentsignals.org/)) and names the sitemap |
| `/.well-known/security.txt` | `.well-known/security.txt` | RFC 9116: two contacts in order of preference (GitHub private vulnerability reporting, then the public contact alias by email, `mailto:` and the address), a fixed `Expires` date, `Preferred-Languages: en`, its canonical URL and the policy (`SECURITY.md`) |
| any other path | `404.html` | "Page not found", with a link to `/backpacks` |

The deployed Worker serves assets with `html_handling: "drop-trailing-slash"` and `not_found_handling: "404-page"`
(`packages/deploy/src/workers.ts`), so `backpacks/<fabric>.html`, `bags/<slug>.html` and `fabrics/<id>.html` are served
at `/backpacks/<fabric>`, `/bags/<slug>` and `/fabrics/<id>` (ADR-0023), the forms with a trailing slash redirect there, and an unknown path
gets `404.html` with status 404. The gate's allow-list (`packages/deploy/src/allow-list.ts`)
accepts top-level pages, pages under `bags/`, `fabrics/` and `journal/`, the fabric pages, the drawings, the figures under `fabrics/figures/`
(lower-case kebab-case names, SVG only), sharing images under `assets/og-<hash>.png`, plus `robots.txt`, `sitemap.xml` and `.well-known/security.txt`. It also
has three icon rows, at the site root only: `favicon.svg` (an SVG), `favicon.ico` (a 16 px and a 32 px PNG frame) and
`apple-touch-icon.png` (180 x 180, opaque); `packages/deploy/src/icons.ts` accepts a PNG only when its chunks are IHDR,
IDAT and IEND, and both raster icons are pinned to their reviewed SHA-256 bytes in `allow-list.ts` as the self-hosted
font is. Each page links `/favicon.ico` (`sizes="32x32"`) before `/favicon.svg`, plus `/apple-touch-icon.png`.
The SVG favicon has a transparent background and no CSS (the site's `style-src` can block a style inside it): a white
outline under the dark strokes keeps it readable on light and dark tab strips.

`security.txt`'s `Expires` is the constant `SECURITY_TXT_EXPIRES` in `build/notes.ts`, not the build time, so a
commit always builds the same file; once fewer than 60 days remain, the build fails (`crawlerFiles` checks it against
the clock, so the daily scheduled rebuild, which runs no unit test, stops too) and so does a unit test, and the fix is
to move the date forward (under a year ahead). Only whether the build passes depends on the clock, never the file.
Its one email address is the public contact alias hello@carryjournal.com (ADR-0033), written after `mailto:` and
standing alone, as the address scans (CI's and the deploy gate's) require; the gate's own
test (`packages/deploy/test/t9-canary.test.ts`) passes that line in a `security.txt`.

Every visible "Updated" date is a `<time datetime="YYYY-MM-DD">`; the section's revision letter stays in the data
and is not shown. `sitemap.xml` gives a `lastmod` to the pages that show such a date, equal to it: the UHMWPE listing (the
section's `updated`), each fabric note and the glossary (the research note's written date), and each journal post (its
date; `/journal` has the newest post's). Bag pages, `/about`
and `/sources` have none: the export carries no date for a bag page (only the day each source was checked), and no
date is on file for the other two. The build's and the commits' times are never used. These dates are the ones on
file, so a later edit to a page shows only when its date in the data is changed.

The fabric notes, glossary, about and sources pages carry the shared site header and nav, as every page does.

**Journal.** `content/journal/README.md` says how to write and add a post. The build runs
`packages/pipeline/src/cli/journal.ts`, which checks every file with `journalPostSchema` and stops the build on a bad one;
`build/journal.ts` turns the text into blocks with the fabric notes' Markdown parser, and `checkLinks` follows a post's links.
While the folder has no post, no page, menu item, home page line or sitemap entry for it is built.

## Sharing links

Every page's head (`documentHtml` in `apps/web/build/site.ts`) carries `og:title`, `og:description`, `og:type`,
`og:site_name`, `og:locale` (`en_GB`) and a `theme-color` for each system theme. The colour follows the system setting
independently of the header's theme button. Bag pages, fabric notes and journal posts use the type `article`.
Other pages use `website`.

Every page except the 404 has an absolute canonical link and the same `og:url` on `https://carryjournal.com`.
Each also has an absolute `og:image` with width, height and alt text, and sets `twitter:card` to
`summary_large_image`. The 404 keeps a text-only `summary`.

When shipping a content change, run `bun apps/web/build/make-sharing.ts` from the repository root and commit the
changes under `apps/web/build/sharing/`. The script uses the installed Playwright Chromium offline. It draws missing
1200 × 630 PNGs, checks that the text fits and removes obsolete cards. Bag cards use the approved three-quarter
drawing (the front one until a bag has it), maker, model, litres and weight in both units. A journal post's card uses the same drawing of the first bag the
post links to. The slings, pouches, totes and duffels lists each have their own drawing (`LIST_DRAWINGS`, by the list's
first type). Other cards, and posts that link to no bag, use `apps/web/build/bag-site-paper.svg`.
A title whose text does not fit is set smaller (80, then 64 px); if it still does not fit, the script stops with the page's name.
A picture whose compressed bytes spell an email address by chance is compressed again with the same pixels.
Pictures drawn before [ADR-0062](adr/0062-prepared-drawings.md) keep their files, which were drawn from raw drawings:
`apps/web/build/sharing-from-raw.json` gives each such card's name and its picture's. When the card changes, the script
draws a new picture and takes the entry off the list. Never add one by hand.

The script and build share the page list in `build/load-site.ts` and the card definitions in `build/sharing.ts`.
The first 12 hex digits of the card HTML's SHA-256, including its font, drawing and layout, follow the page name
in the committed filename. The build checks for missing and extra cards without starting a browser. The served
filename uses the first 12 hex digits of the PNG's SHA-256, so a changed image gets a new address under the
one-year immutable cache rule for `/assets/*`.

## Data

Pages show only the public surface (`packages/deploy/public-surface.json`). The export is a `PublicCatalogue`
(`publicCatalogueSchema` in `packages/schema/src/public.ts`, strict at every level). The listing (`BackpacksPage`)
renders the matching `PublicModel`s as short cards (at most three For and three Against points each, without
inline sources) and the makers list; each bag page (`BagPage`) renders its `PublicModel` in full with every build, all
points and sources, the cited references, and the bag’s rank from `listingRanks`. The rank comes from each listed bag’s
lightest version, with the deciding grams in imperial when tied bags’ pound figures differ. The ten lightest and the
heaviest are told their place; every other bag a share from the nearer end, rounded up to a tenth, or the middle.

1. `packages/pipeline/src/cli/export.ts` reads `data/brands.yaml`, `data/materials.yaml` and every
   `data/bags/<maker>/*.yaml` (`readCatalogue` in `src/catalogue.ts`). Stripping shapes read only the keys a `Bag`
   is made from; every build is then checked against the strict `bagSchema`, and the build stops on the first file
   that fails, naming it. A build's fabric is the listed fabric its shell materials belong to (a UHMWPE fibre is
   `uhmwpe`; otherwise the material's family). Builds marked `record: comparison` are left out, as README-data
   says they are listed nowhere.
2. It applies the section rule in `data/sections/uhmwpe-backpacks.yaml` for the exported ranks (G2): a build is listed
   when its model's category is the rule's and UHMWPE is the fibre of one of its shell materials. The rule
   text is matched as written, so a changed rule stops the build until the code applies it. Bag pages keep every
   build. The UHMWPE page uses the backpack fabric filter.
   An empty selection still builds every bag page.
3. `src/public.ts` (`readPublicExport`) adds, from `data/` only: per build, the list price and currency,
   the exchange rate (currency units per US dollar) and its date for non-USD prices, the product URL, height, width and depth in whole millimetres (from `dims_cm`; a value that is not whole millimetres
   stops the build), the fabric as the maker names it and its listed styles and families (`data/materials.yaml`),
   opening, laptop size in inches, country of manufacture with the page that states it and the date it was checked, the page and date each of
   the weight, the price, the dimensions, the opening and the laptop size was checked (`weightSource`,
   `priceSource`, `dimensionsSource`, `openingSource`, `laptopSource`), and
   whether the weight or dimensions were converted from the maker's imperial figures (`units`), and the weight in
   pounds and the size in inches (`imperialWeight`, `dimensionsInches`, also `imperialWeight` for each other build):
   the maker's own figures as printed where it prints them, else ours from the metric ones, marked converted
   ([`docs/units.md`](units.md), rules 1 and 2). A volume has a source (`capacitySource`) only when it was not read on
   the maker's own pages. Each source is the
   latest-dated check covering that field that is not a reading of the owner's own bag, a tie going to the later
   entry. A check is `basis: own` exactly when its source is of kind `own`; one where the two disagree (a copied maker
   check marked `own`, or an own-bag check with another basis or none) stops the export, naming the file and build.
   Made-in, opening and laptop size are exported only with such a check; without one the value is left out, and a
   weight or dimensions without one has no source; each case is printed with its file and field. The list price
   fails closed: it is exported only when the newest check covering it, of any source (the owner's own bag
   included), read the maker's or a retailer's own page (`basis: page`, source kind `maker-page` or `retailer`);
   otherwise the price and its source are withheld and reported, and the section's price range leaves it out. Per model:
   the build class, the site's own drawings (`permission: own`, file on disk), the approved For, Against and
   good-to-know lines (text, the note on which build the reviews covered, sources, each source with the version of the
   bag it covered when not the listed build, from the line's `source_notes[].version`) and approved maker statements,
   and the maker it was made with (`collab`, by its name in `data/brands.yaml`; left out when there is none); the
   section's date, revision, scope line and price range per currency; the makers of exported models, a collaborator
   named on a model among them (a collaborator is a maker: Carryology, on the EDX), picked by the `data/brands.yaml`
   id a model credits, so an unused entry that shares a maker's name stays out; the review and launch-coverage
   sources an exported line cites, each with its `kind` from `data/sources.yaml`. A source's `archived` copy goes with
   it wherever it is cited: it must be a Wayback Machine snapshot of that same page
   (`https://web.archive.org/web/<14-digit timestamp>/<the source's URL>`), or the export stops. The page's address in
   it is unescaped and follows the published URL rule itself (`https://`, a public host, no credentials or port, only
   its host's listed query parameters, all of them, in order; a fragment is dropped), which the schema checks too. Pages show the copy as a
   second link, `archived copy`, right after the source's own, and never say why it is there. On a card or in the
   comparison table the copy is named "archived copy of" and the source link's name (`aria-label`); in a reference
   list it is named by its own text and the source link's (`aria-labelledby`, ids unique on the page), so the quoted
   title stays only in the source link, the one marked `data-cite`. Where a list names two entries alike (untitled
   pages of one publisher), each of those source links ends ", source 2" in text only assistive technology reads, so
   they and their copies differ. The copy is never marked `data-cite`: "archived copy" is the site's own words, which
   the copy-voice check reads. The maker line reads "Matador × Carryology" on
   such a model's card, in its comparison row’s Maker column and on its bag page, and the fabric strip's "Used by" line lists the model under it;
   sorting by maker uses the model's own brand, and the maker filter finds it under either maker. No page built from
   the catalogue counts its makers or brands. The pipeline derives grams per litre and the weight difference to the model’s
   other builds, with each comparison weight’s unit provenance. The export carries optional `shortName` from `short_name`
   in the records. The build requires it for each version of a multi-version bag and each comparison-only version with
   a weight, and rejects blank or repeated labels and conflicting countries of manufacture. Kept in `data/` as a record and not exported,
   as no page reads them (site audit 0.16): the section's selection rule, approach note and exclusions, and each
   model's sourcing line. Never read: `migration`, `legacy`,
   wording and evidence notes, review disclosures (`covers`), photos and media, sellers, affiliate links, the
   owner's notes, and lines or statements not `status: approved`. A source of kind `own` is never cited. A maker
   statement requires `applies_to` and must cover at least one selectable version. A claim (For, Against or Notes)
   may use `applies_to` to name distinct selectable version ids on this bag, at least one and fewer than all.
   Omit it for a shared point. `observed_on` records where reviewers saw the point and never controls visibility.
   Listing cards count and cap points after selecting a version. On filtered pages, `filterModels` narrows the
   builds and `claimSection` skips points that match none of them. The catalogue export separately narrows scopes
   in `listing`, omitting unmatched points and treating points covering every listed version as shared. A line with a build note
   (`from_build`) must name a `version` on at least one of its source notes, and a `version` must be on a note for one
   of the line's own sources, or the export stops.
   The ownership filter fails closed: any sentence of the site's own text with a first-person word (I, me, my,
   mine, we, us, our, ours, typographic apostrophes read as plain ones) or opening on a subject-less acquisition
   ("Owned since…", "Picked one up…") is left out whole, unless it is one of `EDITORIAL_SENTENCES` in
   `src/public.ts`, and its file and field are printed. The export stops, naming the file and field, if any
   exported string names the internal project name or holds an email address, or if the site's own prose (not a
   cited page's name or title, a URL or a file path) holds such a sentence or a currency amount; prices come only
   from the price field. Each string is checked on its own.
   Every published URL (sources, product pages, makers' sites) follows one rule, in `packages/schema/src/public-url.ts`:
   no ASCII control character anywhere, refused as written before any URL parser reads the address (a parser drops
   one at either end, so a snapshot address ending `/..` and a control character would be checked as one page and
   open another), `https://` only, a host name in plain ASCII letters, digits, dots and hyphens (a browser maps
   other characters, such as an ideographic full stop, a soft hyphen or `%2E`, before it looks a name up), no
   credentials, no
   preview host (`shopifypreview.com` or any subdomain, in any case, as written and as a browser reads it: a Shopify
   visitor-preview link carries its token in the host name) and no private or local host (`localhost`, `.local`,
   `.internal`, `.home.arpa` or `.invalid`, as the site's own link check refuses them; all four stop the export), no
   port, no fragment, and no
   query unless it is exactly what is
   allow-listed for its host (`PUBLIC_QUERY_PARAMS`: YouTube's `v`, four sites' WordPress `p` and, for a shop whose one page sells several
   versions, Shopify's `variant` or, on `www.peakdesign.com`, `Size` then `Color`: both, once each, in that order, with a
   listed size and Black or Coyote X-Pac, since the backpack's page opens the 20L on a size alone, or, on `bellroy.com`, `size` once with a listed value, or, on
   `en.heimplanet.com`, `country=US`, since some of its pages answer 404 to readers outside the US without it; both on a
   `/products/<name>` page only; YouTube's bare and mobile hosts share its entry; hosts compare without regard to case, parameter names
   in their exact case, so `?V=` is refused). The export
   drops a fragment (and a bare `?`) silently and stops, naming the file and field, on any other query parameter or
   an empty pair such as `?&v=…&` (`publicUrl`): dropping one could send the link to another page. The schema's URL check refuses anything that does not follow
   the rule, so a signed preview link cannot ship its grant.
   An error names the file, a field path and a kind, never a value. The path is read against the schema that
   failed: only the field names it defines and list indices are printed, and every key of a keyed file
   (`data/sources.yaml`, `data/brands.yaml`, `data/materials.yaml`) is shown by its length
   (`(a key of 15 characters).kind: invalid_type`), whatever the failure and however plain the key, in a Zod path and
   in every message that names a key it found there (a material with no fabric or family, the owner's own source).
   Ids written in a model file (a build's, a claim's, a cited source that is not on file) are still named, except
   that two builds in one file sharing an id, comparison rows included, stop the export naming only the file
   (`duplicate build id`). The
   export's list caps (models, listing, builds per model, and the most builds a rank counts) are checked once the
   builds are parsed, before any is ranked or given its public facts; ranking sorts each figure once.
4. It writes the export atomically beside the build's output folder, `<outDir>.catalogue.json`
   (`apps/web/dist/client.catalogue.json` for the normal build), which the build reads once and removes (types
   `PublicCatalogue`, `CatalogueExport` and `CatalogueModel` in `packages/schema`).
   `apps/web` reads that file; it imports schema and pipeline types only (the import ban, `bun run lint`).

## Layout (v29)

The pages follow `design/carry-journal-v29.html`, the local mock the owner approved (never committed: it mixes in
private records). Its layout, colours, type scale and section order are carried over; its photos, prices, owner
notes and scripts are not. Everything a page shows comes from the export; fixed copy (headings, short intros, the
fabric family notes) is in `src/pages.tsx`.

- `src/view.ts` prepares one summary per bag from the versions shown on that page. It orders versions by weight,
  then Standard first on a tie and the remaining names alphabetically. The version a bag opens on comes before the rest:
  one on sale before a discontinued one, then a regular one before a limited edition, then one with a photo, then the
  lightest. Cards, the chart, the comparison table and bag pages use the same ordered versions and summary
  ranges. A bag’s lightest version on sale determines its rank, shown at
  that weight only. The comparison table marks the lowest and highest weights, rates and comparable prices next to
  the figures they describe, with a glyph, colour and screen-reader words. The Model cell carries the version count
  for a bag with several versions. The Maker column names the maker (with "×" and the collaborator when there is one), and the Class
  column names its chart group. Its columns have set widths (`listing.css`), so a sort, a filter or a late row moves none;
  Fabric takes the width the others leave. The Laptop column reads the bag card's facts (`laptopFigure` in
  `src/card-facts.ts`): the size, else the laptop named as fitting ("16″ MacBook Pro"), with "per <source>" when
  someone other than the maker says so. "17″+" is short for "17″ and larger laptops", and "Yes" for "Has a laptop pocket"
  (`card.laptop_access` is recorded, with no size); screen readers get the full words. A dash means the data does not
  say; it never means there is no sleeve. "Yes" and the dash have no size, so both sort last in either direction. The
  table fits its box from a 1280 px window up and scrolls sideways below that.
  The bag page gives each version’s own weight, volume, fabric, rate and price.
  Weight comparisons with comparison-only versions stay on the cards, named by their fabric.
- Typography of values, in both unit systems: a narrow no-break space (U+202F) between a number and its unit and between
  thousands; a laptop size takes a double prime ("16″"). A range whose
  ends share a unit writes it once with a closed en dash ("520–1 480 g"), or with the sentence's own word ("27.1 to
  41.1 g/L"); ends in different units keep both ("12.0 oz – 1.15 lb"); ends that read the same are one figure ("1.76
  lb", never "1.76–1.76 lb"), and the imperial weight range takes its ends from the makers’ own pounds. When the first
  end has a note, both ends keep their units and use a spaced en dash ("1.77 lb* unverified – 1.8 lb"); a star alone, for a converted figure, keeps the closed dash ("458*–503 g*"). A
  marked figure inside the range appears as a separate note after a comma. Unit changes leave the order in place.
- `src/listing-view.ts` holds the listing's other pure parts: prices ("$289", "$349.99"), dates ("13 Nov 2026"),
  centimetres (sizes converted from inches rounded to the whole centimetre), counts in words, support lines, the
  outbound links' names, the reference groups by source kind (reviews, video reviews, owner posts, retailers'
  pages, other sources; retailer pages, whether an owner's review or the shop's own text, are never listed as reviews; a maker's page is left out only when
  every link its entry would show, the page and its archived copy, is already linked from the bag page's card, and
  otherwise goes under other sources), each build class's grams-per-litre range for the chart lede, the ULTRA build count and
  "Used by" lines, and each bag’s range ends and filter keys. `src/Card.tsx` renders one card per model
  and `src/measures.tsx` the measurement spans. On the listing, a card shows at most three For and three Against points
  (the first three in record order, with a "… N more" link when a side has more), all Notes and Maker says points,
  and a single "Sources for these points" line in place of individual citations. A Maker says point that cites no page of
  the maker's own is headed Features instead, after the maker's. Both kinds of link go to
  `/bags/<slug>#reviews` unless the bag has version-specific claims. In that case they go to the selected version's
  row at `/bags/<slug>#v-<version>`. With scripts enabled the spec sheet selects that version. With scripts off it
  starts on the first version until the reader uses the switch.
  A point whose every source covered another version ends with that version
  ("Comfortable to wear around. – first EDX"); one that also has a source on the listed version, or a source whose
  version the data does not know, has no such note on the card. On each bag's own page, every For, Against, Notes and Maker says line ends with its sources' links,
  comma-separated; a source that covered another version of the bag is followed by an en dash and that version, outside
  its link ("JB Outside (YouTube) – first EDX"), and only that source; a source whose version the data does not know
  shows plain. The build note itself is not shown. Outbound links go through `ExtLink`: `https:` only (checked again
  where the link is written), `rel="noopener"`, marked external by CSS (shared-sheet rule on external `https://` links),
  with a name that makes sense out of context ("Pack Hacker on the Travel Pack 4 28L", "View on aersf.com: Travel Pack
  4 28L"). On a bag page, a line under For, Against, Notes or Maker says names each publisher once: one page is a
  link on the name, several are "ULA Equipment (3 pages)" followed by a numbered link to each. Where a bag page's card
  cites more than one page of a publisher, each of those pages has one number on that card, and its link names end
  ", source 2".
- A card's spec grid has two columns from 320 px (four in the card at 1100 px and up). Wide cells take a row of their
  own (two columns of four), and a cell with no partner grows to fill its row, so no cell is ever empty.
- Each figure is credited to its own source: the weight, the H × W × D, the opening and the laptop size each "per
  <source>" (`weightSource`, `dimensionsSource`, `openingSource`, `laptopSource`), and the Source row is the price's
  page and the date it was checked (`priceSource`). A comparison build's weight converted from pounds is marked as
  such ("About …, converted from the maker's pounds"). A null field renders no row. A shown figure no check covers
  (its weight, price, size, opening or laptop source is null) is marked "unverified" in words wherever it shows: the
  spec grid, the card's price, "At a glance" and the table.
- A card's build switch (multi-build models) is native radio inputs; CSS (`:has()`) shows the chosen build's price,
  maker link, dimension labels, spec grid and "At a glance" (`data-bp`). It needs no script; where `:has()` is missing,
  every build shows at once and the switch, which would do nothing, is hidden (`@supports not selector(:has(*))`). The
  switch's rules are written by the build for as many builds as the largest model on the listing, or on any bag page,
  has (`src/build-switch.ts`) and appended to the listing's and the bag pages' stylesheets before they are inlined and hashed. A bag's longest published side sets the scale of its drawings (ADR-0061, see Drawings), with height, width and depth
  lines from the card's builds. When only some of a card's builds have a size, each of those has its own lines, marked
  with its pane, so a chosen build with no size shows none.
- On `/backpacks`, the fabric pages, `/slings`, `/pouches`, `/totes` and `/duffels`, `build/weight-chart.ts` draws two still SVGs in grams and litres. A
  phone gets the narrow picture, and a list of 13 bags or fewer a chart half as tall. As the chart approaches the screen the directory loads the chart script,
  which requests the data with an integrity check. A failed download gets one retry. The picture
  stays until the interactive drawing is ready. In dark themes the page's `--sf` filter recolours it and its
  key alike. The seal checks the data against `weightChartSchema`. `bun run size` holds each page to one data file of at
  most 14,000 B and fails on a chart data file no page owns (`docs/adr/amendments/0017-chart-data-per-page.md`).
- `src/weight/draw.ts` draws the same axes and marks for the still and live views. Shape identifies
  the class and colour identifies the fabric. The largest mark shows the lightest build.
  Builds of one bag at the same volume and weight share a mark, split into equal slices of their fabric colours.
  An upright bar joins a bag's lightest and heaviest builds. A level bar joins the main volume of its first build that
  changes size to a small mark at each other volume (`expandsTo`, `compressesTo`), and the line of text gives them in words.
  The bars and marks belong to the bag's one group, so a tap on any of them picks the bag. No name sits on a bar.
  Dashed guides run from red at the heavy end to green at the light end. Each caption sits nearest its
  own line and can turn sideways when the lines are close together. On a continuous scale a guide with no clear
  place for a caption is left out. A chart with a break keeps the visible parts of that guide without a caption.
  `build/weight-scale.ts` sets the bounds and guides from the full list. The bounds come from the main volumes only: a
  level bar that goes past them stops at the plot's edge, and the mark beyond isn't drawn. If two neighbouring volumes differ by
  at least 20 L, the last such gap gets a break. The strip starts 2 L above the smaller volume rounded up and
  ends 5 L below the larger volume rounded down. Where a bag's other volume lies further along that gap, the strip starts
  there instead, so the mark is at its true place. It takes the space of 2 L. Grid lines and guides stop at its
  edges. Below its caption the strip is as free for names as the rest of the plot. Both sides keep the same spacing per litre. Filtering keeps the break in place, and the live region
  announces the omitted interval when the strip is in view.
  `/backpacks` draws the guides needed to bracket the bags. Metric guides run from 15 to 50 g/L in steps of 5,
  then 60, 70, 80 and 95, with 110 for bags above 95 g/L. Imperial guides are 4, 5, 6, 7, 8, 9, 10, 12, 14, 17,
  21 and 28 L/lb, spaced by slope.
  `/slings`, `/pouches`, `/totes` and `/duffels` set `scale` in `TYPE_GROUPS`, which picks an entry in `SCALES` in `build/weight-scale.ts`: gridlines every 100 g or 0.25 lb and the
  `COMPACT_LINES` guides, from the one at or just past the densest bag to the one just past the lightest. The list
  starts at 1 L/lb, so a denser pouch is past every imperial guide.
  The page reserves space for the controls before the script arrives. Print scales the whole drawing to fit.
  Equal volumes can shift by up to 0.4 L, short of halfway to the next volume. A name can sit beside
  a mark or point anywhere clear on its range. The two saved layouts use tenths of a pixel.
  The browser places names again after a filter or resize and remembers the unfiltered positions.
  Once the names are placed, each one with a pointer moves to the nearest clear place, on one line or two, and a bag
  still without a name takes any room that leaves. Then a single name in the way of a bag still without one moves
  aside if it finds another place with a pointer under 60 px, and can move a further name in turn. Last, a name whose
  pointer crosses a guide's caption moves to a place where it doesn't, if there is one. No name is lost to this.
  Filtering fades the bags outside the selection and leaves the axes in place. The picker lists all
  matches, including unnamed marks. Hover or tap for details, or tap again to cycle through neighbours. A tap
  counts from where the finger lifts, as phone browsers move its click onto a mark nearby.
  Taps under 3 px apart on the drawing step through one list, the bags nearest the first of those taps, even if the page
  scrolled in between. Drawing the marks again, as a zoom does, starts a new list.
  On a fabric page the details name each version instead of its fabric. The key and notes cover only the marks drawn.
- `src/weight/zoom.ts` zooms and pans that chart. A view is the part shown: its left and top edges as shares of the
  whole, and a zoom each way, from 1 to 16. `draw` narrows its axes to the view, so the whole chart comes out exactly as
  the still picture does. Zoom with a pinch, two taps or clicks on empty space, the buttons, + and −, or the wheel with
  Ctrl or Cmd. Pan with two fingers, a mouse drag, the arrow buttons shown while zoomed, or the arrow keys. Reset or 0
  shows the whole chart. A plain wheel and a single finger always scroll the page, zoomed or not
  (`touch-action: pan-x pan-y`). A pinch counts only fingers that came down on the chart. The marks stay connected
  to their touch targets while the plot stretches and moves inside its frame: removing the element a touch started
  on would stop the chart receiving that touch's moves. A second SVG redraws the axes in the margins and the grid
  over the moving plot. When a finger lifts or the browser cancels the gesture, the chart redraws at the final view
  and clears the temporary axes. The buttons are in the page from the start, hidden until the
  script wires them, so their line or lines are held open at any width and text size. They stay at the top of the screen
  for as long as the chart is there, and a dimmed one does nothing.
  The chart itself is not a tab stop, as the buttons do all its keys do. "Zoom to these" fits the compared bags, or what
  the filters leave, or the chosen bag. Several bags take no more of the chart than shows at once, unless
  they are too far apart for it. The page then scrolls by the least that puts them between the buttons and the foot of
  the window, or the details over it; if they cannot all fit, the highest shows. Nothing animates. A name's place is kept from its bag's first mark, so names
  travel with their bags while the chart moves; when it stops (`aria-busy` turns `false`) they are placed again and a
  live region says how many bags are in view, and between which volumes and weights.
- `src/weight/compare.ts` holds up to five bags. They stay highlighted whatever the filters leave, wherever the zoomed
  part shows them, only they are named, and each is listed with its fabrics and weights on a button that removes it.
- `src/weight/popup.ts` shows one bag's drawing, versions, fabrics, weights, densities and prices: beside its marks, or
  in a panel at the foot of a phone. The chart's script loads it with `import()`, together with the details file its frame
  names (`data-details`, checked against `chartDetailsSchema` by the seal), when the pointer reaches the chart or the
  picker takes focus. Until both arrive, or if either fails, the chart's one line of text shows the bag's facts at the
  foot of the window; after that the line is for screen readers only. Each file has its own size limit
  (`docs/adr/amendments/0017-chart-popup.md`). The details follow the order of the chart's own data, and a front
  drawing's address comes from the same set the cards use. A bag with several weights and several volumes has the area
  between them shaded while it is picked or compared.
- Every reference value a reader sees on a chart (gridlines, tick labels and the density lines) is a round number in the
  unit shown. A value is never converted from the other unit and printed with its decimals. Each unit gets its own round
  set. The guides of `/slings`, `/pouches`, `/totes` and `/duffels` come from one fixed list (`COMPACT_LINES`): 7 to
  1,000 g/L, about 1.4 times apart, and 1 to 65 L/lb, whose first step stays wide. `chartReferenceLabelFindings` in
  `packages/checks/src/chart-labels.ts` finds a chart that breaks this, and CI runs it over every page the web app builds
  and the still picture of each list's chart (`apps/web/test/static-site.test.ts`; it is not part of the deploy gate): a
  `<text>` in an SVG (other than a bag's name) showing a decimal number with a unit (a whole word, so "2.2 lbs"
  counts and "1.5 gsm" does not) fails, except an exact quarter-pound tick on the pouches page or an exact half-pound tick elsewhere.
- On a phone (under 700 px) the
  comparison table keeps its sticky model column narrow enough for Weight to show alongside it; it scrolls inside a box at most 75 % of the screen tall, with its header
  row and model column kept in view; a link focused there has a scroll margin that keeps it clear of the header row.
  The box is named by its caption ("UHMWPE backpacks side by side").
- A measurement span shows metric text and carries its imperial text in `data-i`. Only weights carry `data-g`,
  so the build switch can announce the selected version’s weight. Volume stays in litres in both systems, so a plain
  `.litres` span has no `data-i` ([`docs/units.md`](units.md), rule 5). Cards and comparison rows share the bag’s `data-model` key.
  Sorts use the low end for ascending and the high end for descending, with ties in the starting order. A table cell
  carries `data-sort-value` only when the sort key differs from its text and `data-sort-max` only when the range
  ends differ. An imperial L/lb ascending sort uses the high g/L end and reverses the metric direction. The stylesheet
  follows the system theme and honours `:root[data-theme="light"|"dark"]`.
- A version that expands says "expands to 65 L" (`expandsTo`) under its volume, on its card, in its bag page's spec
  sheet, where the figure has its own source link, and in the Versions table. Where one line gives a bag's volume for
  all its versions (the comparison table's row, which shows "to 65 L" and is read out in full, the bag page's summary line), it says so only when every version on sale
  has the same volume and the same larger size (`bagExpandsTo` in `src/view.ts`). A size it compresses to is said the
  same way, except in the comparison. At a glance, `/bags` and the sharing picture give one range (`volumeRange`), and
  `data-vol` holds it for the filter, after the volume that sorts.
- A bag has one drawing set, unless rows of `drawings` name a `version` (a set true of that one only) or are `expanded`
  (the bag at the size it expands to). `DRAWINGS` lists such a set as `<slug>#<version>` or `<slug>#expanded`
  (`src/drawing-sets.ts`), and the build stops when one of a bag's several sets loses a drawing. The bag page draws each
  set, named in its caption: the version switch and the full-size viewer show the chosen version's, both sizes of an
  expanding bag always show, at one scale (`pageScale`), and the airline check asks which size. A `state` ("Backpack",
  "46 L") on rows of a bag with one version is one more set, `<slug>#<state>`, that only the bag's own page draws
  (`pagePanels`): after the others, at their scale, to the length in `STATE_LENGTHS`, with the state as its caption and no
  size printed. A state may be a ¾ alone. With no height line to keep room for, its rows are padded alike on both sides
  (`panelRules`), so a wider pair fits (`PAGE_STATE_PAIR_WIDTH`). A card and the
  sharing image draw the set of the version the bag opens on, at its smaller size. A card keeps that drawing, its
  caption and the sizes of a version it is true of when a version with a set of its own is chosen.
- Every page, the fabric notes, glossary, about and sources pages included, has the one v29 header: the wordmark, a
  divider and the site nav (Bags, Learn, Journal, About; Sources is in the footer), then the controls: the units switch (a two-part
  segmented control, on the home page, `/bags`, `/backpacks`, the listing and bag pages only) and one theme button that cycles Auto, Light and Dark
  ("Theme: Auto"). "Learn" is marked on every fabric note and the glossary, "Journal" on every post, and "Bags" on every bag page; the other fabric pages (ULTRA, Graflyte,
  Compare fabrics, Glossary and the rest) are in the fabric notes' own nav. The header is one line on a screen 1100 px
  or wider, with the controls at the right. Narrower, the controls take the next line where they do not fit; under
  520 px the wordmark also has its own line, so visual order matches HTML and keyboard order (wordmark, links,
  controls) on every page. The links fit on one line at 320 px, Journal included;
  with Journal, 520 to 780 px takes the phone's spacing, so the header stays one line on a 744 px tablet.
  Nothing in the header scrolls sideways (larger text wraps). The fabric notes' nav does scroll sideways on a phone,
  fading out at its end, and at its start once scrolled; the controls script reveals an already-focused link or the
  current page's link on load, and keeps keyboard-focused links in view without moving a link under a pointer press.
  Links and controls are 44 px high to the touch. The fabric family cards on a listing link to their fabric notes.
  Every grade a listing bag card links to a fabric note belongs to one of those four cards (D-12).
- A card names its fabric once, in the Fabric tile: the build's exact fabric and grade from the export's
  `shellFabrics` in order (`fabricGrades` in `src/listing-view.ts`: "ULTRA 400X", or "ULTRA 400X · ULTRA 200X" for a
  shell in two), each linked to the fabric note that covers it (`fabricNotePath`: ULTRA styles to `/fabrics/ultra`,
  Graflyte to `/fabrics/graflyte`). A version sold in two fabrics (`fabric.listed_as`, exported as `alsoFabrics`) names both
  after its one grade ("Shield 210D (Polyester / Nylon)"), matches both fabric filters and has one two-colour mark on
  the chart. A second listed fabric (`fabric.secondary`, exported as `secondaryFabrics`)
  follows the shell grades with the same " · " join and the same links (`shownFabrics` in `src/format.ts`), in the
  tile and the Versions table only: the fabric class, filters, sort keys, chart and UHMWPE listing read the shell
  alone. A base panel's fabric (`base_material`, exported as `baseFabric`) comes last, labelled "base" outside its link
  ("X-Pac X21 · X-Pac X42 base", `shownBase`), on the bag page's tile and Versions table only, never on a listing
  card, and is left out where it repeats a style already named. The maker's own wording (`fabricAsNamed`) stays in the export and is not shown:
  the fabric notes say who makes what. On a multi-build card the tile follows the build switch. The drawing's caption
  says only what the drawing is and how large the squares behind it are ("Sketch · □ 10 cm"), and the comparison table's Fabric column shows the same grade
  for each build.
- Type (ADR-0050): Archivo, one self-hosted variable font. Titles are its widest, heaviest cut (width 125, weight
  850), subtitles its condensed cut (width 72, weight 300), card and fabric titles width 112, text and labels the
  normal width. Small labels are one size (11 px, uppercase, tracked) everywhere.

## Drawings

`src/drawings.ts` maps each model slug to its drawing set under `drawings/` (git-tracked files only). At build start
`build/drawings.ts` reads only the views the validated catalogue approves for each model (`models[].drawings`, the
site's own drawings): the front and side views, and the back and ¾ (`iso`) views where approved. A view the catalogue
does not list, a refused one included, is never read, emitted or shown on a card, even with its file on disk, and a
model normally needs an approved front and side. For a signed-off set with no side, write `side: null` in its
`BODY_CENTRES` row **before** running the drawing tools. Import and approve front, back and three-quarter (`iso`)
and optionally up to three labelled open drawings. To add the side later, replace the null with its measured centre, add its
body box, and import and approve its file. For the three-view set, measure front and back in `BODY_BOXES`. Depth remains in H × W × D. For a signed-off set with neither a side nor a back, write `side: null, back: null` before
running the drawing tools, import and approve front and three-quarter, and measure the front alone in `BODY_BOXES`.
`back: null` is only for a set with `side: null`, and every row with `side: null` states its back, measured or null. A
view declared null that is approved, boxed or in the import folder stops the build or the tools. A missing required file
stops the build even if the export dropped it, and the export itself stops on an approved back whose file is missing when
the record approves no side. Every file the build and the catalogue pipeline read
from `data/`, `content/` and `drawings/` goes through one guarded reader (`packages/deploy/src/repo-read.ts`): a
regular file only, inside its approved folder (checked against the folder's real path; a folder that is not a plain
relative path inside the root is refused when the reader is made), with no link anywhere in its path below the
repository root (a link stops the build), and read no further than 1 MB and one byte, so a larger file stops the
build unread. The opened file must have exactly one link, so a hard link to a private file elsewhere on the volume
stops the build, and must still be the file checked (same device and inode, at the same real path), so a file swapped
between the check and the open does too. Its messages name only the repository path and the reason. Under
`drawings/`, the catalogue exporter lists the contents of kebab-case drawing set folders. It skips hidden
folders and the local reference folders `raw source images/`, `gemini-inputs/` and `svg-inputs/`. A link
directly in `drawings/` still stops the export. The exporter also writes the list of data files it read, which
the site build hands to the build graph, so its private-path check sees them as it sees the drawings and notes.
It drops the `<metadata>`
element (a C2PA manifest in most) and its namespace, then reads the rest once with a small tokenizer against a strict
allow-list that fails closed (`ALLOWED`): the 12 elements and, per element, the attributes the 61 committed sketches
use (with the owner's corrected CT21 Plus side view: a `<clipPath>` or `<mask>` holding shapes only, `mask`,
`clip-path` and a dash pattern of non-negative numbers on a path, `id`, a colour `fill` and `stroke` and the line cap
and join on a group), each with a value rule (numbers, colours, keywords, `matrix(…)`/`translate(…)` of numbers, the
SVG namespace, references only as a literal `#id` or `url(#id)`, each to an id the same file defines). Anything else stops the build with the line and column: another
element or attribute, any `style`, comments, CDATA, processing instructions, a DOCTYPE, character or entity
references, non-ASCII or control characters, single-quoted values, text outside a `<title>`. It reads the viewBox so
each `<img>` has its size (no layout shift).

**Prepared at import** ([ADR-0062](adr/0062-prepared-drawings.md)). The committed drawing is the file the site serves,
byte for byte. The raw drawing it was made from is in the raw store, a private repository, at
`<set>/<same file name>`. `tools/drawings/prepare-cli.ts --store <its checkout> <set>…` prepares a set's drawings,
compares each with its raw one (`tools/drawings/against-raw.ts`: every point within 0.05 of a unit, or 1/3 on the grid,
the same line widths, nothing else changed, no longer than it), paints the two in Chromium, and writes the files with `drawings/<set>/sketch/prepared.json`: for each
file name, the raw drawing's SHA-256 (`raw`) and viewBox (`frame`), the grid (1 or 3) and the prepared file's SHA-256
(`file`). The rows are not published. The build stops, naming the file, on a drawing without a row, a row without a
drawing, or a file that is not the one in its row or is not fully prepared (`checkPrepared`). The import runs the same
check before it writes a set. One of its limits: ink may lie at most 2 units outside the raw frame, or 4 over the top
edge of two approved Matador 30L Packable Duffel views (`TOP_PASS`). With `--all` it
prepares every set; in a clean checkout git then shows any committed file that is not what an import writes. Preparing
takes the three steps below.

*The grid.* A drawing made only of filled paths of `M`, lines and `Z` (most of them),
with a viewBox in whole numbers, is redrawn on a grid of a third of a viewBox unit (`gridDrawing`): the viewBox and the coordinates are multiplied
by 3 and the coordinates rounded to whole numbers, and repeated and in-line points are dropped.
Rounding may flatten a filled outline only to a line, only if the outline is closed and another filled outline survives in the same path.
The viewBox must then cover at least 580,000 square units, and the flattened outlines together may cover at most 0.30 square units per drawing.
The gridded form is kept only when it is smaller to download (compressed as the edge does) than the ungridded
relative form, which takes about a fifth off the files together. The body boxes and the `<img>` sizes keep the raw drawing's units.

*Short paths.* The `d` value of each `path` element the tokenizer found is rewritten
in relative commands (`m`, `l`, `q`, `z`) at the same precision, which halves the files; path data using any
other command, finer numbers, a misplaced comma or a separator other than SVG path whitespace, or that the relative
form would not shorten, ships unchanged. Browsers add relative steps up in 32-bit floats, so in a drawing with a stroke, where the
tip of a sharp corner can jump by most of a pixel, a point that would drift by more than 0.0001 of a unit is written absolute; in any other drawing, by more than 0.01.

*The frame* is trimmed to the ink (see "One gap under every drawing").

Signed-off drawings come at 0.01 precision, so they are optimised before
they are prepared (`tools/drawings/optimise-cli.ts`): rounded to tenths and simplified by the smallest tolerance from
0.3 to 0.6 viewBox units that meets the per-file limits `bun run size` applies. The painted comparison (`tools/drawings/paint.ts`) draws at 2x in tiles of at most
2,000 x 2,000 px (4 Mpx) whatever the viewBox. A prepared drawing must differ from the one it was written from (the grid's, or the raw one) by less than a
0.003 px move of it does (single-precision rounding of the relative steps), and a drawing on the grid from the
raw one by less than the larger of both diagonal moves of a sixth of a unit each way does, in pixels changed and in the largest change (the grid's rounding).
It is also painted cut off at its own frame, as a page shows it: a frame that cuts off ink, such as the point of a sharp corner, refuses the drawing.
`e2e/prepared-drawings.spec.ts` tests that comparison on small drawings.

The listing's cards load every approved view lazily. A bag page's sketch
is its largest element on a phone (LCP), so its first two views load at once, and the front, the one a phone shows
first, gets `fetchpriority="high"` and is decoded with the page. The files ship at their repository paths, which
the gate's drawing row accepts. In dark mode the sketches are inverted with a CSS filter on the `<img>` (an HTML
element, so WebKit applies it).
A redrawn drawing keeps its path, so every address a page uses ends in `?v=` and the first six hex characters of the
SHA-256 of the file's served bytes (`drawingAddress` in `build/drawings.ts`, worked out at build time). Changed bytes
give a new address, so a returning reader never sees the old drawing on the new page; unchanged ones keep their address
and stay in the cache. The server ignores the query: the plain path still works, and a saved file keeps its name.
`e2e/drawing-cache.spec.ts` checks a reader with the old file in cache. The paths themselves carry no content hash, so
`public/_headers` gives `/drawings/*` its own cache rule (owner-approved 29 Nov 2026): `Cache-Control: public,
max-age=86400, stale-while-revalidate=604800`, fresh for a day and then served from cache for up to a week while it
revalidates. `apps/web/test/static-site.test.ts` checks the built `_headers`
carries it, that the security headers are unchanged, and that the deploy gate's header check accepts the file.

A bag's published height is the height of its body, without the handle (D325), so every view is drawn taller than that
height by what its drawing holds above and below the body. The drawings frame the bag differently (a grab handle on top, straps
hanging below the base), so the bag's body can take a different share of each view's height and stand at a different
height. `BODY_BOXES` in `src/drawings.ts` records, in each drawing's own units, where the body sits in every front,
side and back view, with the whole viewBox (all four numbers) each was measured on. Each view then gets a factor,
1 / (its body's share of its height), stored on the view as `scale`, by which the body's height is multiplied: the
bodies of a set's front, side and back are all drawn equally tall. Each approved view's box is checked as its drawing loads. A box upside
down or outside its viewBox, or on a ¾ view, stops the build; so does a box measured on another viewBox (any of the
four numbers differs, so artwork moved inside a frame of unchanged height counts), with the error "remeasure this
body box", so a redrawn view must be measured again. A redraw inside the same viewBox stops it too:
`build/drawing-fingerprints.ts` holds the fingerprint of each drawing its box and middle were measured on, and the error
gives the new one to write once both have been read again. So does a code in the table that `DRAWINGS` does not map. A
view the catalogue refuses is never loaded, so its box does nothing. The ¾ views are never measured (drawn in
perspective).

**Four scales** ([ADR-0061](adr/0061-drawing-classes.md)). A bag's longest published side, in any of its versions, puts
it in the 30, 40, 60 or 80 cm class (`drawingClass`), whose limit is drawn 192 px long on a list. `drawnSize` in
`src/drawing-scale.ts` is the one place that sizes a set. The front's body has the bag's longer published side at that
scale: its height, or for a bag wider than tall its width, for which `BODY_EDGES` holds the body's left and right edges
in the front view. The ¾'s longest inked side is as long as the front's, or an owner-approved share of it
(`ISO_SHARES`). Where a bag's straps stand differently in the two views, `ISO_BODY_LENGTHS` holds its body's length in
the ¾, and that body is as long as the front's body instead; the build stops on such a row for a bag with no front, no
¾ or no known body length in its front. A bag page draws the same at up to 1.4 times, less where a view would not fit (`pageScale`).
`DRAWING_FAMILIES` keeps the sizes of one product in one class, and `DRAWN_HEIGHTS` names a bag drawn at another height
than its published one. The build stops on a bag over 80 cm, on a view over 305 px wide on a list, and on a body more
than 5 % over its class's limit. A bag that expands takes its class from the size its page opens on
([amendment](adr/amendments/0061-opening-size.md)). Its expanded drawing has the same scale and may pass those limits:
only the bag's own page shows it, at that page's scale (`pageScale`).

**The squares.** Behind a set with a scale are squares of 5 cm (30 and 40 cm classes) or 10 cm, and of 2 or 4 in for
imperial readers, named by the caption. They count up from the line the bodies stand on and sideways from the row's middle.
`Grid` in `Card.tsx` writes one square's size and place as an `<svg>`, as the CSP allows no inline style, and `card.css`
repeats it. Open and packed drawings, and bags with no published size, have none.

**One gap under every drawing.** Raw drawings keep whatever white space they were drawn with, so preparing trims
each frame to its ink: `inkFrame` reads the ink's bounds off the paths and `reframe` writes them into the
root's `viewBox`, and nothing else in the file changes. Ink it cannot measure (a transform, an arc, a stroke
without its own width) stops the import with the file's name and what was found. A sharing image is drawn in the raw frame, from the drawing's row.
A view's `<img>` then ends where its ink does, and the width line stands 10 px below the lowest ink of its row on every
page (`.dw` in `card.css`). The bodies of a row stand on one line, with straps hanging under it: `below` on each view is
how far its ink ends under its body's base, and a view that hangs less than its row's lowest gets a spacer `<svg>` of the
difference (`viewHang`, `HangRoom` in `Card.tsx`), as the CSP allows no inline style. On a phone the views stand in
one row, so each has a second spacer for that. Rows that each start with a level front or back share one body middle, and
their height lines start level, by a spacer beside the row (`stackRows`).

**Line weight.** Draw every view so that its lines, outline and detail together, average about 0.6 px wide at the size a
list shows it, and never under 0.5 px. `tools/drawings/line-weight-cli.ts` measures a raw view's average, in the private store, and thickens
its lines to the one asked for: it widens strokes, and puts a stroke round lines drawn as filled
outlines, whose points it rounds to whole units so that the served file stays small.

The card's height line is as long as
the published height whatever the front view's factor: a hidden `<svg>` strut of that height sets it. It stands on
the body's base on the front and the back alike. Each width and
depth line is as long as the size it states at that same scale, and is centred on the bag's body, not on the image:
`BODY_CENTRES` in `src/drawings.ts` records the body's middle in each front, side and back view, and the drawing's
width it was measured on (13 Dec 2026). Side pockets count as body; handles, straps, buckles, zip pulls, bungee cords
and hip belts do not, and a side view's body runs from the back panel's padding to the front panel. A front, side or
back view with no middle, or a drawing of another width, stops the build, so a new or redrawn view must have it
measured. Where the drawn body is wider or narrower than its stated size, the line shows the difference.
A bag drawn at an angle has its long edge's angle as the fourth number of its `BODY_BOXES` row, in degrees clockwise from
level. Its top, bottom and middle are then measured with the drawing turned level about the viewBox's middle, so its scale
comes from the bag's own height. `tiltedLines` in `src/drawing-scale.ts` places the lines: the width line along the bag, the
height line square to it past its lower end, both at the drawing's scale. A list and a bag page fit the lines' room with
the view (`viewWidth`). `e2e/true-length-lines.spec.ts` checks both kinds of line. The second of a pair moves to a row
of its own where the two do not fit side by side (`viewRows`). `e2e/photos.spec.ts` fails when a live bag's page leaves
under 3 px beside either end of any width or depth line. `e2e/drawings-scale.spec.ts` checks the rendered result: each
card and bag page draws exactly the boxed views the build gives that model (from the catalogue export, read by the
build's own loader), every boxed view's body base on its row's base line and on its own height line within a pixel, and
every width line 10 px under its row's ink. `e2e/drawing-grid.spec.ts` checks the squares against the height lines.

## Fabric notes

Fabric note pages are built from two tracked Markdown files per sheet, read by name by `apps/web/build/notes.ts`
(never `factcheck/` or `research/`): the article prose in `content/materials/articles/<id>.md`, and the research
note in `content/materials/<id>.md`, which supplies the numbered sources the article cites as `[^n]`, the series
credit and the date (`content/materials/README.md` has the format). `apps/web/src/markdown.ts` parses the subset
they use (headings with `{#anchor}`, paragraphs, `-` and `1.` lists, pipe tables, `>` notes, links, code spans,
emphasis, source references, backslash escapes) into a tree that Solid renders escaped, in time linear in its length.
A table row whose first cell is all bold and whose other cells are empty (`| **X-Pac** | | |`) heads the rows under
it: it renders as its own `<tbody>` with a `<th scope="rowgroup">`, and a group row with no rows under it stops the
build. A table's first column is row headers, and its caption (hidden) is the heading above it, so every table needs
a heading of its own; the caption names the table's scroll region. Every page marks an outbound link (`https:`, not
`https://carryjournal.com`) with "↗" from one rule in the shared sheet, kept out of the link's name (`content: "↗" /
""`; a browser without that syntax shows no mark); the listing's `.ext` class adds only its link colour.
A table header cell that ends ` {quoted}` marks its column as another publisher's words as written (the ULTRA note's
"Style (as Challenge writes it)" column): the mark is dropped from the header and the column's body cells (its row
headers included) carry `data-quoted`, which both `copy-check`'s AI idiom group and its claim-tag check skip.

A sheet with a `parent` in `SHEETS` belongs to that note. It is not in the fabric notes nav or on `/learn`, its nav marks
the note it belongs to, its one pager link leads back there, and it needs no series credit, which the note carries.

A bag page links a shell nylon that is the bag's maker's own to the maker's section of `/fabrics/nylon-makers`, and every
other nylon to `/fabrics/nylon`; polyester works the same way with `/fabrics/polyester-makers`. The export says which: `shellFabrics[].maker` is set only where the fabric's record in
`data/materials.yaml` names one of the bag's makers.

A source on `/fabrics/nylon` keeps the `#src-` id it had when that page listed 82 sources, whatever its number now
(`keepSourceIds`). The 28 that moved to `/fabrics/nylon-makers` leave their ids unused, so an old link to one opens
the top of the article. A source added since gets an id above 82, so no old link opens a different source.
`/fabrics/polyester` does the same for the 85 it had, 45 of which moved to `/fabrics/polyester-makers`.
The build stops on any other construct; on a link that breaks the public URL rule; on a reference past the last
source; and on a same-site link with a query or to a page or anchor the site does not build, in an article's prose,
its sources or its credit. Each link is resolved against the URL of the page it shows on first, as the browser
resolves it, so `ultra#sources` on `/fabrics/graflyte` is checked as `/fabrics/ultra#sources`, and an absolute
`https://carryjournal.com/...` link is checked as same-site. The hub's credit also shows on `/sources` as the thanks,
so its links are checked against `/fabrics` and `/sources` both.

The public URL rule for a note's links (`allowedHref` in `src/markdown.ts`; the site's own copy of the export's rule
in `packages/schema/src/public-url.ts`, since `apps/web` imports types only): no backslash, whitespace or control
character; an external link is `https://` with a public domain name written in ASCII (two or more labels, the last
not numeric, so no IP literal, bare host name, `localhost` or `.local`, `.invalid`, `.internal` or `.home.arpa`
name, nor `shopifypreview.com` or a subdomain of it), no credentials, no port and no fragment, and no query unless
it is exactly the host's one parameter on
`NOTE_QUERY_PARAMS` (in its exact case, with a value of the listed form: YouTube's `v`, Shopify's `v`, Hyosung's
`type=nylon` and five sites' WordPress `p`); a same-site link is relative, a path with an optional `#anchor` and no
query. A parse or link-check message names the file (or the article's path), the line and the kind of problem, and a
rejected link, name or id only by its length, never its text: the build log is public.

### Figures

The owner's diagrams are SVG files in `content/materials/figures/`, extracted from the mock and minified (shorter
numbers, attributes moved to the group they share, runs of lines and dots merged into one path where none of them
overlap, checked against the originals in Chromium: no pixel differs by more than 18 of 255). An article places one
with a line of its own:

```
!figure dcf-1 | Exploded view of Dyneema Composite Fabric | Composite fabric · no weave | Not to scale
```

The fields are the file's base name, the alternative text, the caption and an optional note; consecutive figure lines
form one row. The text fields are plain text. A name that is a path, a URL or has an extension, an empty or missing
field, or a misspelt keyword stops the parse with the line; `build/notes.ts` then stops the build, naming the article
file and line, on a name with no file, and names the figure file when it fails `cleanFigure` (`build/drawings.ts`:
the drawings' tokenizer and fail-closed rules against the figures' own allow-list, `FIGURE_ALLOWED`, which is the
drawings' list plus what the committed figures use: `<text>`, `<clipPath>` referenced as `url(#id)`, inherited
paint and font attributes on the root and groups, dashes, opacities and `vector-effect`; a `<title>` or `<text>` may
hold a few non-ASCII characters (printable Latin-1 such as `µ` and `·`, dashes, curly quotes, primes, the minus
sign) and nothing else may; so no CSS at all (no `<style>` or `style` attribute), script, event handler, foreign
content, animation, comment or reference to another file; and a non-empty `<title>`, the SVG namespace
(`xmlns="http://www.w3.org/2000/svg"`) and a whole-pixel `width` and `height` on the root). The articles may name at most `MAX_FIGURES` (100) distinct figures between them, checked
before the next file is read, and the figure files read may add up to at most `MAX_TOTAL_FIGURE_BYTES` (10,000,000
bytes), checked before the file that crosses it is cleaned; past either the build stops, naming the article line or
the figure file. There is still no general image
syntax and no raw HTML.

Each figure renders as `<figure>` with an `<img>` (its `width` and `height`, `decoding="async"`, and
`loading="lazy"` unless it is the article's first figure line or row and sits in its first `##` section, which a
large screen may show at once) and a `<figcaption>` (caption, then the note in a `<span>`). Each laminate figure sits
right after the sentence that introduces its layers, before the numbered list its callouts refer to. A row (a run
of figure lines) is a `.figs` flex box whose items start at 14rem and share the width, so a row of two laminates or
the four weaves sits side by side on a desktop and wraps on a phone; no shipped page has a row yet. The files are served from the site's own origin (`img-src 'self'`), never inlined: inline they
would count toward the page's size limit.

The files are drawn in the light theme's colours. In the dark theme the stylesheet inverts them with the sketches'
`--sf` (`invert(1) hue-rotate(180deg) brightness(0.9)`), which follows both the system setting and
`:root[data-theme]`, so the theme switch works on an `<img>` too. Under forced colours (Windows contrast themes) drawing and figure lines follow the contrast palette: dark on light and inverted on dark, independent of the saved site theme. The contrast palette takes precedence over saved site colours. To meet 4.5:1 for text and 3:1 for lines on the
sheet in both themes, the extraction changed two things: the orange label text uses the site's text orange
(`#c2410c`, as `--t`), and the fibre texture strokes and dots are at least 0.6 opaque.
`e2e/figures.spec.ts` checks every text and line colour through the image's computed filter, drawn by the browser.

The six hub figures (denier, the four weaves, the coated woven section) are committed but not placed: with them
`/fabrics` was 14,137 B at edge compression, over the 14,000 B it had then.

## Build

`bun run build` runs `vite build` in `apps/web`, whose `staticSite` plugin first runs the export with Bun, so every
build makes its pages from a fresh export:

- The build inputs are `src/styles.css`, `src/scripts/controls.ts` (for non-unit pages) and `src/scripts/bags.ts`
  (for `/bags`), with `src/scripts/controls-bag.ts` (bag pages and `/bags`) and `src/scripts/controls-listing.ts` (the
  listing, which lazily imports `src/scripts/listing.ts`) emitted as self-contained hashed entries by the plugin below.
  The `staticSite` plugin (`apps/web/build/static-site.ts`) loads
  `src/render.tsx` through a Vite module runner it sets up itself (`createRunnableDevEnvironment`, with nothing
  external), compiled by the Solid plugin for the server in its non-hydratable mode, and renders each page with
  `renderToString(..., { noScripts: true })`: no hydration keys, no Solid script.
- Every file the renderer loaded is passed to `addWatchFile`, so `moduleGraph` (`packages/deploy`) fails the build if
  the page code reached anything private, and lists those files in `dist/client.module-graph.json`. A module the
  runner loads outside the graph (a specifier built at run time, or a `data:` URL) fails the build unless
  `isBuiltin` from `node:module` accepts it as a Node built-in.
- The plugin takes the processed CSS out of the bundle, inlines it into every page, keeps only the allow-listed hashed
  script chunks (`controls`, `bag-controls`, `home-controls`, `listing-controls`, `airlines`, `listing` and `bags`, checking their edge-compressed sizes
  against ADR-0017's 8 KB content and 15 KB listing budgets; `controlsChunkProblem` refuses a `controls` or
  `bag-controls` chunk that imports another chunk or holds the listing's code, return-to-bag state or Vite's preload
  helper), and emits the pages, `_redirects` and `_headers` through the bundle, so the graph report
  lists each with its SHA-256. Any unexpected chunk with code fails the build.
- `build/site.ts` hashes every inline `<script>` and `<style>` of every page, fails unless all pages share one set,
  and writes `_headers` from `public/_headers` with the CSP line replaced. It supports four inline boot snippets
  (each under 1 KB, `src/scripts/boot.ts`, each allowed by its SHA-256 hash: `controls` on non-unit pages,
  `bag-controls` on bag pages and `/bags`, `home-controls` on home, and `listing-controls` on the listing) that load their hashed same-origin
  module script after the first paint (`script-src 'self'` and one `'sha256-…'` per snippet; no page names the module
  in its markup, ADR-0051; the build fails unless each snippet loads the module it is given), and fails if the
  stylesheet is over the 10 KB whole-site CSS budget at Cloudflare's edge compression levels.

## Small scripts (ADR-0015)

The interactive enhancements follow the static-first architecture (no framework runtime in the browser) and the markup
contract shared with the v29 page templates:

- **Inline boot snippet (`apps/web/src/scripts/boot.ts`)**: under 1 KB raw and compressed, runs in `<head>` before
  first paint with `localStorage`, Temporal and `Intl` wrapped in `try/catch`. It reads the time zone as the controls
  do: `Temporal.Now.timeZoneId()`, or `Intl` when Temporal is absent, partial or throws (the first
  `Intl.DateTimeFormat()` in a page costs a parse-time task before the first paint, #78). Applies `:root[data-theme="light"|"dark"]` when
  saved (omitting the attribute so `prefers-color-scheme` wins otherwise) and, when the units are imperial (saved, or
  with no saved choice a United States time zone, [`docs/units.md`](units.md) rule 7), sets
  `:root[data-units="imperial"]` and swaps each `<span data-i="…">` measurement to its imperial
  text (never volume) in every animation frame while the page parses and once more when the ready state changes, as
  parsing ends, just before `DOMContentLoaded` (a deferred module can hold `DOMContentLoaded` past the first paint,
  which showed as a layout shift). Grams per litre become litres per pound, as in v29. Text that is not a measurement
  span is in the markup in both systems, as `.u-m` and `.u-i`, and the stylesheet shows the one for `data-units` (the
  chart keeps both drawn and fades between them): unit labels, conversion notes, the title block's units line, the
  chart's weight ticks and rate-line labels (each unit's own round lines, as the chart section above
  describes). A weight or grams-per-litre range is likewise text in the markup twice, not a measurement span, low to
  high in each system (litres per pound is its inverse, so the imperial copy lists the ends the other way round); a
  volume range is in the markup once, in litres (rule 5). The build writes the controls module's hashed path into the
  snippet (`bootScript`): at the window's load event, or 3 s after the page is parsed if that is held back (a stalled
  image or font), the snippet waits for the next frame and then, after that frame has painted, loads it with
  `import()`, once, so the module is not requested before the first paint (on Slow 4G, after the largest paint; on a
  hidden page, which runs no frames, it is loaded at once; ADR-0051: the listing makes 2 requests before LCP, the page
  and the font; the measured EVERGOODS bag page is text-led too, with the page and font counted). It uses `import()`,
  not an appended
  `<script type="module">` as ADR-0051 describes, because a script element's `src` is a Trusted Types sink the policy
  refuses (see the policy under "Stylesheets" below); the timing is the same
  ([amendment to ADR-0051](adr/amendments/0051-controls-import.md), proposed, pending the owner). The
  home snippet, which `/bags` shares and the longest, is 991 bytes with its script's path (`Buffer.byteLength`, 25 Dec 2026); its last units pass
  shares the controls loader's ready-state handler, and is the last: it disarms the pass, so the change to "complete"
  (or a frame still queued) never swaps a label again and cannot undo a switch to metric made by the controls in the
  meantime. The build stops if any snippet it ships, with its controls path, is not under 1000 bytes
  (`bootSnippetsOverBudget` in `build/static-site.ts`).
- **Footer boot snippet (`footerBootScript`, same file)**: shares the theme and controls loader with the full
  snippet and applies a saved unit choice to the footer before first paint (399 B with the controls path).
  When there is no saved unit choice, the controls apply the time-zone default after first paint.
  `build/site.ts` gives it to pages with only footer units (`usesUnits` finds no `data-i` span, `.u-m` or `.u-i`
  text, or units control). This includes the fabric pages, glossary, Learn, About, Sources and 404. The footer
  snippet loads `controls`. Bag pages use the full snippet with `bag-controls`,
  home and the bag directory use it with `home-controls`,
  and the listing uses the full snippet with `listing-controls` via `hasListingSurface`. The CSP lists a hash
  for each of the four snippets.
- **Controls scripts (four self-contained entries from `apps/web/src/scripts/controls-dom.ts`, zero shared chunks)**:
  - `controls.ts` → `assets/controls-<hash8>.js` (fabric notes, glossary, about, sources, 404): runs
    `initThemeControls` — reveals `[data-controls="prefs"]`, wires theme switching (`[data-theme-cycle]`,
    `[data-theme-set]`), holds `:root.theme-switching` for two animation frames on theme change,
    follows the fabric notes' `.sheet-nav` strip, and keeps scroll boxes (`.table-scroll`, `.table-wrap`, `.chart-wrap`)
    in the tab order only while they scroll (`ResizeObserver`). `keepSourceNumber` notes in the history entry which
    source number (`sup a`) a keyboard reader followed, and focuses it again on Back.
  - `controls-bag.ts` → `assets/bag-controls-<hash8>.js` (bag pages): runs `initBootedBagControls` — theme
    switching, units switching (`[data-units-set]`, `pageshow` bfcache sync), build-switch
    announcements (`[data-bsw-status]`) and scroll-box tab stops — then the gallery, photo viewer and airline fit.
    Carries no fabric-note nav, no return-to-bag state and no listing code.
  - `controls-home.ts` → `assets/home-controls-<hash8>.js` (home and `/bags`): runs `initBootedBagControls`
    and activates the `<template>` holding `/bags`'s directory script, with no gallery, photo viewer or airline fit code.
  - `controls-listing.ts` → `assets/listing-controls-<hash8>.js` (the listing): runs `initBootedListingControls` — bag-page
    controls plus return-to-your-bag scroll restoration (`keepPlace`) and the first-interaction loader that dynamically
    imports the listing island.
- **Listing island (`apps/web/src/scripts/listing.ts` → `assets/listing-<hash8>.js`)** loads on first interaction
  with the comparison table or when filters change its rows. It wires column sorting on `<table data-sortable>` and updates the comparison marks
  after filtering. The comparison table ships its
  sort buttons in the HTML, `hidden`: the controls script reveals them, and until it does (or if it never loads) each
  header shows its plain-text twin at the same size,
  with `aria-sort="ascending"` on Weight at build time and on no other column; a sort moves `aria-sort` to the column
  sorted and says it in the table's own hidden status line (`[data-table-status]`, after `.table-scroll`), never in the
  filter bar's. Focusing or clicking a header button or the scrollable `.table-scroll` starts the import.
  The last header clicked during loading sorts once the island mounts. Both the header cell and its button
  accept clicks. A column
  marked `data-sort-imperial="inverse"` (grams per litre, shown as litres per pound) sorts the other way round in
  imperial, so the order matches the arrow; when the units switch with it active, the rows stay (units rule 3) and
  its arrow and announcement turn round. If the
  import fails (a deploy can remove the hashed chunk an open page expects), the page reloads once, remembered in
  `sessionStorage`; if that fails too, or the reload cannot be remembered, the table sort buttons are hidden.
- **Directory and backpack filters** share `apps/web/src/scripts/directory-dom.ts`. The controls activate a
  `<template>` after the first paint (ADR-0051). Lists of up to 20 bags load `assets/bags-<hash8>.js` and longer backpack
  lists load `assets/large-list-<hash8>.js`. `/bags` in numbered pages loads `assets/numbered-bags-<hash8>.js`, which
  also reads the other pages' rows (`other-pages.ts`) when a reader goes for the panel. On an address with filters an
  inline script of those pages asks for them while the page arrives (`early-rows.ts`). The script works on `.dir` or `[data-facet-list="backpacks"]`.
  Every list, `/bags` included, offers the same filters and sorts: `<FacetControls />` works out from the page's bags what
  the script needs, and takes no choice of filters from the page. A group whose values narrow nothing is not shown, the
  volume buttons too, whose From and To fields stay; the fabric sort needs two fabric labels and the price sort a price.
  Sort comes first in the panel, in the markup too (owner, 26 Dec 2026, D920), and Reset filters last.
  Only a list of several types has Type as well. Reset filters clears every filter, Type included, and keeps the sort.
  The script reuses the build-time volume pills, builds the maker, kind, fabric, style and carry filters and the sort
  from the rows' data, and writes the choice to the address, as
  `?maker=…&build=…&fabric=…&style=…&carry=…&volume=20-24&sort=weight-asc`, a comma between a key's values. `volume` is whole litres,
  both ends included and fractions kept with the litre they start in (`20-24` is 20 up to but not 25; `50-` has no upper
  end). `src/scripts/listing-rules.ts` holds the parsing, matching and sorting. Short lists offer Apply shared filters and sort.
  `/bags` applies the address as it opens ([amendment to ADR-0056](adr/amendments/0056-bags-filter-on-open.md)): the boot
  snippet marks an address with a filter or a sort (`data-q`), `listing.css` keeps everything below the title out of
  sight, and `filtered-open.ts` in the home controls script presses the button once it works and removes the mark. After
  five seconds without that the whole list shows, and scripts that come later leave the button to the reader.
  Numbered backpack lists apply shared choices on arrival. The Volume group has From and To number fields in litres in
  both unit systems: whole numbers from 0 to 999, blank From meaning 0 and blank To open-ended. Change or Enter
  applies the range; invalid bounds leave the last applied list and address intact, with a message described by both
  fields. Typing replaces the pressed volume pills; pressing a pill clears the fields. The ready-made bands are
  Under 10, 10–19, 20–24, 25–29, 30–34, 35–45 and Above 45 L (`46-`), rendered only where a bag matches and counted
  once per bag. Fractions stay in the whole litre they start in. Counts update under the other filters; an occupied
  pill is cleared when its count becomes zero. A single shared range fills the fields, including old bands such as
  `35-39` and `50-`; multiple ranges keep the fields blank and their pills pressed (including custom bands from the
  link). A nonblank valid range replaces those ranges; blank or invalid fields keep the current pill selection.
  Clearing both fields removes a range previously applied through the fields. Only filter pill presses prune
  zero-count pill ranges; sorting preserves them. The fields are always available, including when the count is zero;
  Show all restores the unfiltered list. The live message stays rendered with a reserved line even when empty, and
  initialisation clears restored field values.

Every page carries `<PrefsControls />` in its header. The theme button appears everywhere, and Home, the bag
directory, bag pages and the listing also carry the units switch. The inline boot snippet (full on pages with
measurements, footer elsewhere) loads the page's controls module after the first paint. The directory and backpack lists
render `<FacetControls />` above the results. Opening Filter and sort builds the panel from the list data.
Escape inside the panel closes it and returns to its button.
Filters match `data-t` tokens on cards, rows and versions, including either maker of a collaboration and
the kind of bag (`build` in the address: structured, ultralight or packable). Buttons use `aria-pressed`. Reset filters hides itself, so it moves focus to Filter and sort, and
scrolls only to keep the panel's first line on screen where it was as filters come back above it. The sort includes price, grams per litre
and fabric when fabric labels differ. Lists in one currency sort by exact price. Mixed lists sort by exact USD
prices and the displayed dollar estimates for other currencies, even after filtering. A list's price range, the
comparison table's Price column and its marks use dollars throughout, with the rounded estimate for a price in another
currency; only a bag's card and page show the maker's own currency. A reorder preserves focus on a moved card link. The `[data-count]`
status starts with the total and announces the filtered count and order, including lightest first by default
on every list but `/bags`, which stays by maker. Old `#cj-filter-maker` and `#cj-sort` links open the UHMWPE panel at the requested field.
A link with pending shared choices leads to Apply. Without scripts, the bookmarks reach the full list.
`e2e/scripts.spec.ts` also checks the built scripts against
contract fixture HTML under the same CSP.

### Stylesheets

The inline stylesheets share source files so a rule lives in one place:
`src/styles.css` (the font face, the v29 tokens, sheet, header and nav, the header's controls, page titles and hero,
generic tables where fabric-note tables style `tbody th[scope="row"]` at normal weight and leave `th[scope="rowgroup"]`
bold, and the fabric notes' `notes.css`) is inlined into the fabric notes, compare, glossary, about,
sources and 404 pages; `src/card.css` holds the shared card rules (section titles and sections, the
header's units switch, the small uppercase label, the full card with its switches and drawings, the reference lists, the
builds table and its bold row headers scoped to `.builds-sec tbody th`, the back link, unit labels, and `:root.theme-switching`) and is imported after `styles.css` and `gallery.css` by the bag-only `src/bag.css` entry, with the build switch rules (`src/build-switch.ts`) after it.
The gallery and full-screen viewer rules are absent from every other page.
`src/listing.css` imports `styles.css` and `card.css` and adds the listing's own rules (its tokens, hero facts, page scope, fabric band,
chart, the list of cards, listing controls, comparison table and its bold row headers scoped to
`.table-scroll tbody th`, about section, title block) and is inlined into the listing, with the build switch rules after it.
The directory (`/bags`) draws no card, chart or table: its sheet (`bags.css`) is `src/listing.css` without the blocks
marked `--card` (all of `card.css`, marked where it is imported), `--catalogue` and `--comparison`, or the
rules added for each list's cards. It keeps the blocks marked `--facets` (the jump links, filters and count, which the
lists take too) and `--dir` (its own). The section titles and mark colours all of them share are in `src/titles.css`. The build
fails if `/bags` matches a rule left out. The bag
sheet carries only what bag pages use (site audit P-8, 30 Nov 2026: a bag page had the whole listing sheet, 199 of its
283 rules matching nothing there). Because listing rules follow the shared card rules, a rule both use lives in `card.css`,
and a listing rule that must override a bag rule of the same specificity stays below it. Every fabric note
carries its sheet inline, so a rule only the listing and bag pages use belongs in `card.css` or `listing.css`. `vite.config.ts` turns off Lightning CSS's `light-dark()` fallback (`css.lightningcss`, `exclude`),
which otherwise wrote two unused variables beside every `color-scheme` declaration and one more media rule, about 300
bytes on every page. `_headers` carries one CSP for bag pages and one for every other page (see "Where each policy applies" below), and
each one's `style-src` lists exactly the hashes of the sheets its pages are given.
The shared sheet comes in two forms: the rules only some fabric notes use (the at-a-glance box, figures, code, notes)
sit in one block marked `@supports (--note-extras: 1)` in `src/notes.css`, and `build/site.ts` strips that block
(`withoutNoteExtras`) from the sheet of every page that uses none of them (`needsNoteExtras`): the fabric notes hub,
about, sources and 404 pages, and the bag and listing sheets.
Bag pages share the rules for unscaled panels, solo drawings, missing drawings and unverified figures. Only wide
layouts, photo galleries and multiple versions need the larger optional blocks. Drawings or photos add the fixed
alignment rules. A gallery adds crop and pane rules. Multi-version bags use the largest version count for their switch type
(up to 20) for both switches and photo panes. Switches that cover references and those that only cover the card
have separate maxima. Each extra selector requires a checked radio absent from that page.
A switch also covers references outside the card when a source belongs to only some versions.

#### Where each policy applies

Cloudflare allows 2,000 characters in a `_headers` line and 100 rules, and the deploy gate refuses more. A policy costs
54 characters for each distinct inline stylesheet or script, so the pages have two, and files have a third:

| Addresses | Rule | Policy |
|---|---|---|
| Every page outside `/bags/` | `/*` | The hashes those pages use |
| Bag pages, and the 404 page at an unknown `/bags/` address | `/bags/*` | The hashes bag pages and the 404 page use |
| Files that are not pages, by extension | `/*.svg`, `/*.js` and seven more | Fixed in `public/_headers`: allows nothing, names no hash |

[Cloudflare applies every matching rule](https://developers.cloudflare.com/workers/static-assets/headers/), in byte
order of their patterns, and joins the values. Two policies joined would both have to pass, so each narrower rule first
removes the inherited one with `! Content-Security-Policy` and then sets its own. The deploy gate accepts that line only
in the rules above, in that order, with the files' fixed policy and with the bag pages' equal to `/*`'s apart from its
script and style hashes (`replacesCsp` in `packages/deploy/src/headers.ts`); a new section or file type needs a
change there too. The build fails unless each page's address, and an unknown one in each section, is served exactly the
policy built for it, with the page's inline code allowed in the right directive.

The files' policy stays the same from release to release, so an answer cached at one Cloudflare location before a deploy
still matches. Outside `/bags/`, a mistyped address that ends in one of those extensions gets the 404 page with its styles and script
blocked. A file under `/bags/` would get the bag pages' policy; there are none.

A bag page has no drawing, or its drawings are narrow or wide, upright or at an angle, with photos or without. Each of
those has a sheet for one version, for several, and for several whose references switch too. That is
`3 × (1 + 2 × 2 × 2)`, 27 kinds of bag sheet, however many bags there are. The number of versions, the crops and
the panes add none: their rules are written for the largest count and change nothing on a page that has fewer.

On 24 Dec 2026 the `/*` line is 1,165 characters (14 stylesheets, 3 scripts), so 15 more hashes fit. The `/bags/*` line
is 841 (8 bag stylesheets, the 404 page's, 2 scripts), so 21 more fit; all 27 kinds would bring it to 1,867. More bags
add nothing by themselves: a test site of 500 backpacks had the same two lines as the real site of that day. `bun run size`
prints each line's length and hash counts, and fails when one reaches 1,800 characters, so a pull request hears before a
release is refused: 11 more hashes fit on the `/*` line before that, and 17 on the `/bags/*` line.
`build/site.ts` fails the build if any page has an inline style or script whose hash is not in that set, if the set
holds a hash no page uses, or if a page on a smaller sheet (shared, then bag) has every class, attribute and id of a
selector in a rule only a larger sheet has (it would lose that rule; the check found `.table-wrap`'s overflow rule,
which the notes' tables need, when it first moved; an attribute or id named only inside `:not(…)` is not required; the cards' `#packs .card` rules do not match bag pages,
which have no `#packs`). Against a larger sheet a selector counts only if it names a class: an id alone there names that sheet's own
section (the listing's `#map` chart), which a smaller sheet's page may reuse as an anchor (the fabric hub's `{#map}`
heading). The notes rules stripped from the bag and listing sheets count with an id alone too, so a `#map` rule
misplaced in the notes block fails the listing's build. Fabric pages of up to 20 bags share one sheet
(`fabric-list.css`), and longer ones share `/backpacks`' numbered sheet (`large-list.css`). A combined list such as
`/slings` takes a sheet of its own. Other pages are checked against those sheets too. The CSS budget applies to each
sheet; the listing sheet holds every rule but those only such a list's own sheet needs. (ADR-0018 amendment, "Changed 2026-11-28".) The build also writes each
sheet as pages get it to `dist/client.sheets/` (`listing.css`, `bags.css`, `bag.css` with the longest drawing and photo rules a bag page has, `notes.css`, `home.css`, `fabric-list.css`, `large-list.css`, a combined list's own sheet such as `slings.css`, and `shared.css`, the hub,
about, sources and 404 pages' sheet), beside the site and never served, where `bun run size` measures each against the
10 kB whole-site CSS budget, gzip and Brotli, and again at Cloudflare's edge levels.

On the listing, the cards, the comparison table's scroll box on screens narrower than 700 px, and the `#map` chart
take `content-visibility: auto`, so the browser lays them out and paints them as they near the viewport
(site audit P-7, 30 Nov 2026). Until then, `contain-intrinsic-block-size: auto <height>` reserves their height
(`auto` keeps a box's real height once drawn). The narrow table has a viewport-relative height cap. At wider widths
the table lays out with its natural height from the start, since platform font metrics can move row-wrap thresholds and
change the total height by several lines at the same viewport width. Because `#map` has a scroll box on its edge, it
takes a 6 px gutter (`margin-inline: -0.375rem; padding-inline: 0.375rem`) so paint containment never clips its focus
ring. On phones, `#map` steps its reserved height at the real text-wrap points (`360–363 px` in metric, then `360`,
`377` and `421 px`, with 23 px added on `/backpacks` for its longer heading), tested in Archivo in both unit systems at
360, 375, 384, 390, 393, 402, 412, 414, 428, 430 and 440 px to stay within 3 px of its drawn height. A browser without `content-visibility` draws everything at once (ADR-0027). `#about` is laid out in normal flow.
In Safari a card also takes `overflow-anchor: none`: Safari 27 holds the page to a card in view, and as each card above was
drawn it threw a reader scrolling up back down, over and over (`e2e/evidence/scroll-up.spec.ts`). Chromium moves less with
the hold, so it keeps it.
A card also takes `overflow: hidden`, the clip paint containment already applies, in a form axe
reads: a skipped card taller than its reserved height keeps that height while its contents are measured as if laid out, so its
last links landed on the next card's switches and Lighthouse's axe failed both as overlapping targets (#52). The
reserved card height is the mean card’s, including its pitch, so the comparison table below the cards stays close to
its place as they are drawn; the tallest card's would push it thousands of pixels down. The heights are measured in Archivo: in
the system font text wraps differently, so a measurement must wait for the font. The reserves below are in pixels. At 320, 360, 700 and 900 px the reserve
averages the metric and imperial means. At 1100 px each unit system has its own reserve. With scripts enabled,
measure the default version of every card with its airline bars drawn, counting all of a list's numbered pages together.
The backpacks' and UHMWPE heights are in `listing.css`, the other lists' in `build/card-heights.ts`. Lists without their own
measurement use the backpack values; `e2e/listing-heights.spec.ts` fails when a published list is 15 % or more off at 390 px.

| Cards | 320 | 360 | 700 | 900 | 1100 metric | 1100 imperial |
|---|---:|---:|---:|---:|---:|---:|
| Without scripts | 1728 | 1646 | 1393 | 1147 | 971 | 960 |
| Backpacks | 2131 | 1977 | 1719 | 1472 | 1222 | 1200 |
| UHMWPE backpacks | 2629 | 2421 | 2015 | 1839 | 1490 | 1475 |
| Nylon backpacks | 2104 | 1949 | 1697 | 1451 | 1203 | 1183 |
| Slings, crossbodies and hip packs | 1730 | 1580 | 1417 | 1189 | 1032 | 1022 |
| Pouches | 1328 | 1264 | 1070 | 877 | 767 | 771 |
| Totes | 1795 | 1695 | 1523 | 1237 | 1006 | 1004 |
| Duffels and weekenders | 1762 | 1615 | 1455 | 1212 | 1034 | 1028 |

The last card is always laid out, so a
jump to the table lands on its heading whatever that card's height. In `@media print`, all three revert to `content-visibility:
visible` and `overflow: visible` so every card prints in full.

A reload, or Back without the back/forward cache, forgets the heights of the skipped cards, so the browser's scroll
position is over other content. `keepPlace` (`controls-dom.ts`) keeps the reader's place (the id of the card or section
being read, how far down the screen it starts, and the scroll position) in the history entry's state, as a string that
starts `#place;`. It writes it as each scroll ends (`scrollend`), and again 200 ms after that, a click, a change or a resize, and never at
the top of the page, over another state, or as the page is left (Chromium drops that write on a reload, and it held up the
next page). On a return the boot snippet adds the place to `data-js`, which lays out every card and the chart from the first
frame (not the phone's table, below a card being read). The controls then scroll the card back to where it was, unless
the reader has scrolled, touched, pressed or focused something, and take the place off again. A browser without `scrollend` keeps
the place only after a click, a change or a resize.

A return far down the page paints later than it did without this, most of all on a slow processor. The LCP minus TTFB
budget (under 100 ms) is read unthrottled; at 4x CPU a return is over it. Medians of nine with the range, a local build in
headless Chromium, reading at the 16th card, 11 Dec 2026:

| LCP minus TTFB, ms | Before | Now |
|---|---:|---:|
| Reload, 390 px, unthrottled | 35 (23–47) | 59 (47–71) |
| Reload, 1,280 px, unthrottled | 66 (48–67) | 63 (48–83) |
| Back, 390 px, unthrottled | 28 (24–32) | 40 (32–40) |
| Back, 1,280 px, unthrottled | 32 (24–36) | 44 (40–48) |
| Reload, 390 px, 4x CPU | 72 (59–75) | 120 (95–168) |
| Reload, 1,280 px, 4x CPU | 83 (71–96) | 115 (111–156) |
| Back, 390 px, 4x CPU | 72 (68–103) | 100 (95–120) |
| Back, 1,280 px, 4x CPU | 76 (72–100) | 108 (104–112) |

At the top of the page nothing is laid out early. Nor is it after a drag of the scroll bar past cards that were never
drawn: those keep no place, so the return is the browser's own. Until the controls load, a return after a unit switch or
a resize can show another part of the list.

The fabric notes, the hub, the glossary and the source lists are laid out whole from the start. From 4 to 25 Dec 2026
their sections (`<section class="part">`, `MarkdownView.tsx`) and source lists took `content-visibility: auto` too
(#85, #52), with one guessed height for all. Sections differ in height by thousands of pixels, so a contents or
source-number link landed up to 2,939 px from its target. Turning the setting off only while the page has a `:target`,
as the listing does, lands every link but loses the reader's place on Back (up to 1,609 px), as the skipped sections
take their guessed heights again. Laying everything out costs first paint time, within budget. Medians with the range,
390 px, headless Chromium 159 on a cloud machine, 25 Dec 2026:

| `/fabrics/ultra` | Before | Now | Limit |
|---|---:|---:|---:|
| Layout before first paint, 4x CPU, ms | 29 (25–50) | 57 (49–69) | |
| First paint, 4x CPU, ms | 75 (70–120) | 141 (126–164) | |
| LCP minus TTFB, unthrottled, ms | 35 (31–42) | 47 (43–51) | 100 |
| `bun run speed-check` load score, ms | 34 | 44 to 64 | 85 |

Each page policy (the hashes of the boot snippets and stylesheets its pages are given, the hashed same-origin scripts by `'self'`,
same-origin fonts for the one font file, and Trusted Types with no policy). The unused-hash rule covers the scripts
too: the build fails unless each of the four snippets is carried by some page.

```
default-src 'none'; script-src 'self' 'sha256-…' 'sha256-…' 'sha256-…' 'sha256-…'; style-src 'sha256-…' 'sha256-…' 'sha256-…' 'sha256-…'; img-src 'self'; font-src 'self';
connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'
```

`connect-src 'self'` allows requests to the site's own origin only (Lighthouse's robots.txt fetch, the planned
metrics beacon; owner, 30 Nov 2026). `require-trusted-types-for 'script'` with `trusted-types 'none'` makes the browser refuse a string at every DOM script
sink (`innerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, a script element's `src`, and the rest) and lets no
code create a policy to get round it. The scripts build their DOM from elements and `textContent` only, and the boot
snippet loads the controls module with `import()`, which Trusted Types does not guard, so they use no such sink; a new one fails the end-to-end checks, which record every CSP violation, Trusted Types included.

### Font (ADR-0050)

`src/styles.css` names `src/fonts/archivo-latin.woff2` (Archivo, Latin subset, weight 300 to 900 and width 72 to
125, 62,312 bytes; `src/fonts/README.md` has its source and how it was cut, `OFL.txt` its licence). Vite emits it as
`assets/archivo-latin-<hash8>.woff2`, so the `/assets/*` immutable cache rule covers it; `build/static-site.ts` keeps
that one file in the bundle (a second font file fails the build) and `build/site.ts` adds `font-src 'self'` to the
policy. No page preloads the font ([ADR-0050 amendment](adr/amendments/0050-no-font-preload.md): the preload held
first paint). The face is `font-display: optional`: it is used when it has arrived by first paint and never swapped in
afterwards, so it cannot shift layout; the first page of a visit shows the system font and, once the file is cached,
later pages show Archivo.
The deploy gate's allow-list has a row for it (a hashed `.woff2` under `assets/`, pinned to the reviewed file's SHA-256, `REVIEWED_FONT_SHA256`
in `packages/deploy/src/allow-list.ts`, because the scans cannot read a WOFF2's compressed body; a new font
changes that line),
and `bun run size` fails if the file exceeds 63 kB. No font is requested from another origin.

## Words for versions, packs and construction

Readers never see "build" or "builds" as a noun (owner's ruling, 30 Nov 2026): a model's variants are "versions", the
bags are "packs" or "backpacks", and how a fabric is made is its "construction". The rule and its examples are S-10 in
`docs/writing.md`. Data keys, code identifiers and the docs keep the old word. `apps/web/test/static-site.test.ts`
renders every page and fails on the noun, allowing only the verb phrases it lists.

## Checks

- `bun run size`: every built page against its route type in `packages/deploy/route-budgets.json` (ADR-0017
  amendment of 4 Dec 2026), each page judged on its own in gzip and in Brotli, at the larger of size-limit's levels and
  Cloudflare's edge levels (gzip 8 and 9, Brotli 4 and 11; `packages/checks/src/route-budgets.ts`). The route types:
  home, bag detail pages (`/bags/<slug>`), item (`/gear/<slug>` for anything that is not a bag, ADR-0056), learn notes,
  glossary and hubs, journal, and `/sources`, `/about` and the 404 page, each at most 18,000 B of HTML with CSS and 8 KB
  of JavaScript; the lists, `/bags` included, their comparison tables and collections, at most 39,999 B of HTML with the
  opening portion in 14 KB (through the start of the cards on `/backpacks` and `/backpacks/uhmwpe`), and 15 KB of
  JavaScript before a widget opens. Those are the only two page size limits (ADR-0017 amendment of 29 Dec 2026). A page's JavaScript is its inline
  scripts, the scripts it names (a `src`, a script preload, an import in an inline script, a root-relative `.js` path
  in its markup), each resolved against the page's folder, and their static imports, resolved against their own;
  outside listings and collections every module those files can load with `import()` counts too. Only `listing-controls`
  imports the listing island, so bag and fabric pages never count or load it. A script from another origin, a `data:` script or a
  relative path that leaves the site fails the check rather than counting as 0 B; a root-relative path is clamped at
  the site root, as a browser does. A script with no type, an empty one, `module` or a JavaScript MIME type the HTML
  spec lists counts (trimmed, any case); only `application/json`, `application/ld+json`, `importmap` and
  `speculationrules` are skipped, and any other type fails the check. The import scan fails closed: it reads `import … from`
  and `export … from` across anything but a semicolon, any `import "…"`, any `from "…"` naming a file, and literal
  `import()` calls; each specifier it reads is counted as a file or fails the check, and an `import(` it cannot follow
  fails too. Attributes are read in order as the HTML tokenizer reads them, so a quoted value that mentions `type=` or
  `src=` is not taken for that attribute. The gate fails on a built page that
  matches no route type or more than one, and on a budget file that does not parse, so a new bag needs no new row; a
  new kind of page needs its route type added to the budget file, which never auto-merges. For each listing it prints a
  forecast line: the most one item (its card, table rows and chart points) adds in gzip and Brotli, how many more such
  items fit under the largest size the page may be, and the bytes of the initial front and side drawing pair. Per-file caps in the same file hold each drawing file under 74.5 kB (the largest built drawing, `slite` back at
  64,722 B on 4 Dec 2026, plus 15%, rounded up to 0.5 kB; confirmed when the drawing sets in progress are measured)
  and each fabric note figure under 2.4 kB. The root `package.json` `size-limit` rows keep what is not per page: the
  scripts (controls, the listing island, the directory island, and the listing's scripts together), the five CSS sheets (whole-site CSS under 10 KB) and the
  font file (ADR-0050, at most 63 kB). The build refuses any script chunk other than `controls`, `bag-controls`, `home-controls`, `listing-controls`, `airlines`, `listing` and `bags`
  (`apps/web/test/static-site.test.ts`) and checks the content (8 KB) and listing (15 KB) JavaScript budgets with the
  boot snippet counted. The root `size-limit-each-file` key (read by `packages/checks/src/edge.ts`) still holds each
  front and side view under 28.5 kB and each back and ¾ view under 65 kB, new measures pending the owner's decision
  under the amendment. The back and ¾ files remain `loading="lazy"`; listing cards and bag pages show them without a views switch.
  Drawing-space and network/layout tests retain the lazy
  loading checks and verify reserved geometry as every listing view becomes visible.
- `node packages/checks/src/cli/live-size.ts [site folder]`: every built page against the same budgets, measured as
  `carryjournal.com` serves it, once with Brotli and once with gzip, after waiting for the live body to be the built
  file; it fails on a page over budget, served uncompressed or in another encoding, never the built file with a 200,
  unreachable, or with no single route type. `deploy-public.yml` runs it after every successful deploy (docs/deploy.md).
- `bun run lighthouse` (`packages/checks/src/cli/lighthouse.ts`, budgets in `packages/checks/src/lighthouse.ts`):
  Lighthouse CI, mobile profile, three runs each of the home page, `/learn`, the listing, `/backpacks`, the fabric pages, the directory (`/bags`), `/bags/evergoods-civic-travel-bag-26l` and `/fabrics/ultra`, and the first journal post by address when there is one (all text-led),
  every budget judged on each page's representative run (Lighthouse CI's pick), except server response when given
  both `--warn-speed-budgets live` and a `--base-url` on `https://carryjournal.com` (at least 2 of the 3 runs cached with `cf-cache-status: HIT` and
  at least 2 under 500 ms, warning on a single stall or fewer than 2 loads under 100 ms,
  `docs/adr/amendments/0017-live-server-response-stalls.md`) and blocking time, then judged on the middle value of the
  3 runs (`docs/adr/amendments/0017-live-blocking-middle.md`): Accessibility, Best Practices and SEO 100, Performance 95 or
  more, server response under 100 ms, CLS 0, the blocking-time and LCP minus TTFB budgets, and
  2 or fewer requests before LCP on text-led pages, 3 or fewer on image-led ones. With no argument it serves the
  sealed build on 127.0.0.1:8828 (run `bun run build` first) and fails on every budget.
  The live check first loads each page once from a local copy of the build, never judged (docs/deploy.md, "The local
  warm-up").
  Apart from the live server-response warnings above, including a single stall, `--warn-speed-budgets main|live`
  or `--base-site <file> [--base-root <dir>]` downgrades only text-led LCP minus TTFB (under 100 ms) and content-page total blocking time (under 50 ms) to warnings with GitHub annotations (`docs/adr/amendments/0017-two-speed-budgets-warn.md`; per page from what Chromium actually loaded with `--base-site`, `docs/adr/amendments/0017-speed-budgets-page-by-page.md`; and with `--base-root`, a changed page that fails either budget runs five alternating paired rounds against base on 127.0.0.1:8829 and fails only when its median misses the budget and is more than 20 ms above base, `docs/adr/amendments/0017-speed-budgets-compare-base.md`), while every other check keeps failing. With `--base-url https://<host> --built <folder>` it
  measures that origin, and fails unless the measured pages, the files they name in a `src` and, after the runs, every same-origin file the runs loaded are that built folder's files before and after the runs. CI runs it on the sealed build with `--one-run` (one run of each page, every budget but LCP minus TTFB and total blocking time, which `bun run speed-check` judges in CI's `speed check` job, `docs/adr/amendments/0017-speed-check.md`), and `deploy-public.yml` on
  `carryjournal.com` once each production deploy step has succeeded, with `--warn-speed-budgets live` (docs/deploy.md, "Lighthouse", which also lists the three readings
  the owner accepted on 3 Dec 2026).
- `bun run copy-check` (`bun run copy-voice` is the old name for it): every built page's reader text against three
  rule groups, process voice (F-1), AI idiom (F-6) and the claim-tag allow-list (the hub's six tags), as
  `docs/writing.md` ("How `copy-check` reads a page") sets out. The rules are in `packages/deploy/src/copy-voice.ts` and
  `copy-idiom.ts`, the report in `packages/checks/src/copy-check-report.ts`. A local run prints opaque references and
  rule ids, with the detail in a private temp file; with `CI` set it prints counts only. CI runs it as its own step
  before the gate check, so a copy failure is named by its own step before the gate fails.
- `node packages/deploy/src/bin.ts check apps/web/dist/client`: the deploy gate's schema check, seal and allow-list,
  canary and email scans, headers, and `copy-check`'s three rule groups on the pages (reported by opaque
  reference). It does not run the build-graph check: `deploy` and `triggers` do, and since
  N2 they require `apps/web/dist/client.module-graph.json` for any site with pages or `assets/` files, with every
  page and asset listed at the sealed file's SHA-256.
- `e2e/forced-colors.spec.ts` (forced colours emulated, both site themes): pressed toggles and checked pills differ from
  the others by at least 3:1 and keep AA labels under the pointer; each also carries a two-band inset ring, HighlightText
  at the edge (3:1 on Highlight) and the theme's text colour inside it, which keeps 3:1 when its highlight fill is
  replaced by the page or button colour (a stand-in: Playwright cannot set a theme's palette); their focus rings reach
  3:1 against the page, drawing and figure lines follow the contrast palette, and every chart mark (paint alpha and opacity
  included, range bars as outlines, grid, rays and label leaders in the text colour) and the legend reach 3:1, and all chart text 4.5:1.
- `bun run test:e2e` (`playwright.config.ts`, `e2e/site.spec.ts`): `e2e/serve.ts` seals the build with the gate's own
  `seal` and `PUBLIC_SITE` config into the system temp folder and serves it with `wrangler dev` on 127.0.0.1:8818.
  `e2e/one-page-site.ts` builds and serves a second copy on port 8819 with exactly 20 backpacks in UHMWPE
  (`apps/web/test/one-page-build.ts`): tests of a list that fits on one page use it (`e2e/one-page.ts`), so publishing
  another bag never turns their page into a numbered one.
  Every test runs in light and dark, at desktop and phone sizes (Chromium), unless it carries a setup tag (`@once`
  for desktop light, `@light` for desktop and phone light, `@desktop` for desktop light and dark, or `@phone-light`
  for phone light) approved with its reason and proof in `e2e/once.json`; axe tests always run in all four. The suite checks that every page loads with exactly the boot snippet and the controls module (added by the snippet after the page has loaded and rendered a frame: after the load event, and on Slow 4G after the first and the largest paint; with a sketch held back, before it arrives; on a hidden page, before it is shown), one `h1` and headings
  in order, with no console error or CSP violation; on Slow 4G (cold cache), nothing but the page, the font and the page's own images starts before the largest paint (ADR-0051, each list read from that markup alone: none on the listing, the bag's front and side sketches in its sketch figure, which it loads at once, then its lazy gallery photos and, where they show, its lazy back and ¾ sketches, and the figures in the ULTRA note's text), so any script, stylesheet, other image (an eager badge included) or file of another origin fails; the 404 status and page; the `/` redirect (302) and the trailing-slash redirects; the
  security headers and a CSP of hashes and `'self'` only (`script-src` is `'self'` and the four boot snippets' hashes,
  each page's inline script is allowed by one of them, and each is used), with Trusted Types required (a positive
  control shows a string written to `innerHTML` is refused and recorded as a violation); axe (WCAG 2.2 AA and best
  practices) on each template, with `content-visibility` turned off just before axe runs (axe measures boxes, and the
  browser has not laid out the listing's cards below the fold yet), and again on the listing as loaded, as Lighthouse
  runs it, at the project's screen, 320 and 768 px (#52);
  the keyboard reaches every link and revealed control in order with a visible focus ring, the first stop being a
  "Skip to content" link on every page that is hidden until focused and moves focus to an empty target at the start
  of `main` (on a fabric note, after its repeated sheet menu, so the next Tab is past that menu too), which shows a
  focus ring (`main` itself is not focusable, so a click on its text keeps the tab position); the listing island loads only
  after interaction and only on the listing; no sideways scroll at 320 px, also with the text size at 200%; both
  templates restore from the back/forward cache (in full Chromium launched without Playwright's
  `--disable-back-forward-cache`); the theme follows the system setting; pages are complete with scripts off.
  `e2e/content.spec.ts` covers the content pages: `sitemap.xml` lists exactly the home page, the listing, the bag pages and the 14
  content pages, each served with 200, and `robots.txt` names it; `/.well-known/security.txt` is served as UTF-8 plain
  text (`text/plain; charset=utf-8`, RFC 9116 section 3) with its six fields in order and both contacts, its canonical
  URL and the policy as written; each content page loads with only the shared header's scripts (the boot snippet inline
  and the `controls-*.js` module it adds after the first paint), one `h1`,
  headings in order and its own title; every link the browser resolves to the site's origin loads with 200 and its
  anchor exists, and every other link is `https:`; the fabric notes nav lists every sheet in order and the hub's
  source references point at `/sources`; axe on every content page; keyboard order and focus ring on a note and the
  sources page; no sideways scroll at 320 px, also at 200% text; on a fabric note, which carries the footer boot
  snippet, the system theme holds with no saved choice, the theme button's choice applies and is applied again by
  `DOMContentLoaded` on that note and on the glossary, Auto clears it, and with scripts off the page is complete in
  the system theme. `e2e/figures.spec.ts` covers the figures: each
  article shows its figures in order and the others none, each laminate figure sits right before its layer list, each
  image loads at the size its attributes reserve with no layout shift and a clean console, the right ones load lazily,
  a row (built in the test from two of a page's figures, as none ships yet) sits side by side at desktop width, and text and lines meet 4.5:1 and 3:1 against the
  page in the theme the system sets and in the other one, set by the theme switch.
- Timing and scaling tests measure thread CPU time (`process.threadCpuUsage()`), never wall-clock time, and alternate
  the inputs they compare, so a busy machine cannot fail them; their bounds are unchanged. The copy-voice scaling tests
  count the scan's work instead (`readingSteps`, `findingSteps` and `gateSteps` in `packages/deploy/src/copy-voice.ts`),
  so no timing enters them: four times the page must cost under 4.5 times the work, the reading and the phrase matching
  each held to that bound on its own. The gate's form stops matching at the first block (line of reader text) that holds
  a phrase, and within that block at the first rule that matches, so the blocks after it, and the sentences after a
  first sentence that the first rule matches, add no matching work. The counts bound the scanner's loops on the
  assumption that every rule pattern is linear; a test of `COPY_VOICE_RULES` enforces that by refusing any unbounded
  quantifier (`*`, `+`, `{n,}`) except the trailing `\w*` in `could-not-find` and the `\d+` in `sources-agree`, and one
  generous thread CPU-time ceiling (1,500 ms for each form on each 16,000-sentence page, clean and crowded) catches
  what the counts miss. The volume-units scaling tests count the same way (`findingSteps` and `gateSteps` in
  `packages/deploy/src/volume-units.ts`, reading and matching each under 4.5 times the work for four times the page),
  and the gate's form (`hasCubicInches`) does the same matching work on a page whose first block names cubic inches in
  a spelling the whole-page pass reads (`cu in`, `in³`, `cubic inch`), however many blocks or mentions follow; a page
  with only the looser spellings is read whole first, then searched to its first mention. A test pins every pattern in that file as reviewed and refuses any unbounded quantifier
  it does not list, and the same 1,500 ms ceiling holds each form on a clean and two crowded pages near the seal's 2 MiB
  file limit. A check that covers every
  drawing, bag or content page runs as one test per item (`it.each`, one Playwright test per page), with the item list
  still taken from the same source, so a new drawing or page is covered and each test's timeout covers one item.
- `bun run size` also has rows for the figures: the largest shipped file and all of them together (new measures,
  set just above the first build's numbers, for the owner to confirm).

## Not in this slice

The hub's six figures (no room in `/fabrics`' budget), the compare page's two data charts (weight; tear against
weight), the "ULTRA in the index" and "Graflyte in the index" sections and the fabric notes' sheet headers. Sorting
the bag pages' builds table (it would load the listing island there), the airline widget and the metrics beacon.

Bag pages render the permitted photos carried by the data export in a phone strip and a desktop grid, with a
native full-screen drawing and photo viewer (ADR-0013). Photo rows remain a separate content import.

### Bag-page gallery checks

Bag pages enhance their drawing and photo links with a native full-screen dialog. Modified clicks and links without
JavaScript keep normal browser navigation. Escape and Close return focus to the opening link. Android Chrome's
system Back closes the native dialog; iPhone browser Back leaves the page. Pinch zoom remains the browser's own.
Real Android/iPhone zoom and Back, and assistive technology hand-checks, remain pre-launch acceptance checks.

`apps/web/test/photos.test.tsx`, `apps/web/test/viewer.test.ts` and `e2e/photos.spec.ts` use synthetic photo rows and
images. They cover plain links, credit backlinks, slide order, keyboard navigation, inactive-slide inertness, focus
return, DPR 3 image selection, maximum captions at 200% text, and axe with the viewer open. All 18 live bag pages
keep drawing labels and measurements inside the drawing area at 320, 360, 390 and 430 px. `photos.ts` converts validated per-mille trims to width and position digit classes in 1% steps, read by fixed rules: the `.ga`/`.gb` digits and 19 position rules. Widening after position quantization guarantees neither retained edge moves inward. Caption-fitting minimum widths reserve phone tiles before load without inline style attributes; enlarged text can wrap without ellipsis. Photo rows and maker images are separate
content imports; an empty gallery adds no photo strip.

The live Lighthouse run judges the first bag page with photos by its text: it warns from 100 ms and fails from 300 ms
([ADR-0017 gallery photos amendment](adr/amendments/0017-gallery-photos.md)). A bag's own lazy photos, after both
sketches, may start before the text has painted ([ADR-0051 gallery photos amendment](adr/amendments/0051-gallery-photos.md)).
So may its own lazy back and ¾ drawings, which show from 900 px ([ADR-0051 lazy drawings amendment](adr/amendments/0051-lazy-drawings.md)).

Bag version pills select photo panes through native radios and hashed `:has()` rules, using the same ordered versions
as the spec panes. Shared photos belong to each named version. A version with no photos has drawings alone. Desktop
shows the first four selected photos, with All photos only when that version has more; credits follow the photos
actually shown. With no `:has()`, every photo keeps its version label and the inactive All photos switch is absent.
Where filtering works, tiles show only the approved notes. No script writes display or inline styles.

The bag-only controls synchronize version links and native radios, reset phone strips to their start, return focus
from a hidden photo to its pill, and keep history's version selection on reload/Back. A pre-paint radio lookup handles
version links even when the controls module is delayed; the boot snippet remains under 1000 bytes. The viewer rebuilds
when the version changes and contains the drawings followed by that version's photos. After Front, Side (where
present), Back and ¾ come the open drawings in record order, or one Packed drawing. Each open drawing uses its
own label in the page caption, alt text and viewer. Open and packed drawings stay off lists and sharing images. Photo captions still use `viewer_caption`: the public export lacks a
structured photo view, so its view/version rewrite belongs to the prerequisite photo-serving PR before any photo row.

Viewer Home/End jumps are instant. Quick arrows target the requested slide rather than the last settled slide; only
settled slides announce. Native `scrollend` settles the viewer where supported; other engines use a 120 ms scroll
debounce. Unknown photo-note suffixes stop the build rather than disappearing with the version labels. The photo strip clips vertical overflow with its 44 px switch target inside its bounds. Tests
cover all contrast/saved-theme pairs using clipped page screenshots, checking painted backgrounds before line pixels
(element screenshots can silently drop Chromium's forced-colour paint). `bun run size` holds every real bag page, photos
included, to at most 18,000 bytes (`docs/adr/amendments/0017-two-page-limits.md`).

### Listing drawing columns (D237)

The shared card on `/backpacks` and `/backpacks/uhmwpe` shows every exported view: front, side, back and ¾.
Views form pairs on desktop, with a lone final view centred. The strip keeps room for a height line on its left, and
pairs are centred in what is left, then moved so their bodies share one middle (`stackRows`). The card grows to the taller column; its text stays
at the top, and desktop drawings have no inner scrolling. On phones the same views form one horizontal snap strip
at the top of the card, with no vertical scroll, a soft shade at any edge with more behind it and, with a mouse, a thin
scrollbar. A bag page's drawings do the same. Each strip is a named group with a tab stop. The controls
remove the tab stop when it fits and restore it on overflow. Portrait printing uses desktop pairs
and shows the images even during the wait.

The markup uses lazy images. Empty SVGs reserve space with explicit aspect ratios from the build. On `/backpacks` the first card
starts fetching with the deferred controls import after the initial paint. While the first card loads, the controls
request its outstanding views at high priority even if clipped sideways. Later cards wait until all first-card
images decode, any fails, a later card comes within 160 px of the viewport, or a sort or filter is applied. The original five-second
fallback covers a stalled download, a cancelled navigation or a failed script. During navigation a late decode
does not release later drawings on the departing page. Without scripts there is no wait.

**Backpack lists with more than 20 bags** ([ADR-0056 amendment](adr/amendments/0056-fabric-pages.md)).
`/backpacks` and the fabric pages are each split into numbered pages of 20 full cards from the 21st bag, each page with its
own canonical address and sharing the list's image. A filtered list is split the same way. The whole table is at `/compare`
under the list's address, which stays its canonical address. The build refuses a 21st bag on a list without those
pages. As with any new page, add their addresses to `data/published-addresses.json` when a list first needs them (that amendment approves
later pages and `/compare`): a build of
the real catalogue fails, naming every page it writes that the file does not list (404 aside). Leave them there if the list shrinks: the
build then sends each back to its own list with a 302 until the page returns.

The chart is on the first page only. Later pages keep the `#map` section and its heading, with the link "Chart on page 1". Pages change in place, so a reader who opened page 2 can be at `/backpacks` in
a document without the chart. `src/scripts/numbered.ts` then answers a plain click on the link with a reload and marks the
history entry; the new page clears the mark, moves the focus to the chart's heading and scrolls to it.

**Combined lists with more than 20 bags** ([ADR-0060 amendment](adr/amendments/0060-numbered-pages.md)). `/slings`,
`/pouches`, `/totes` and `/duffels` stay on one page up to 20 bags. From the 21st they use the numbered pages above: 20 full cards a page at
`/slings/page/N`, the chart on the first page, and the whole table at `/slings/compare`. The Type filter, the other filters and the sort work over every page, and the old `#type=` and `#bag-` addresses
open the page they name. `BACKPACK_FALLBACK_FILE` in `packages/deploy/src/fabric-pages.ts` names each list for the deploy
gate and the routes, so a new group needs an entry there. These lists load `large-combined.ts`, the numbered script with Type kept
(`combined-on.ts`). `bun run size` holds it and `listing-controls.ts` to 14,000 B together. When
a list first crosses 20, add its new addresses to `data/published-addresses.json`; if it shrinks, the build sends each page
to the list and the comparison to `#table` with a 302. To see one, run
`bun apps/web/test/large-site/build.ts 23 <empty folder> slings`.

`build/later-cards.ts` turns the markup of the other
cards into `assets/later-index-<hash8>.json` (what the filters read) and `assets/later-data-<hash8>.json` (the elements, as a
tree whose names and addresses `packages/deploy/src/card-tree.ts` lists for the build, the deploy gate and the browser), and
`src/scripts/large-list.ts` takes the place of `bags.ts` on that page. It is the same filters with `later-cards.ts`, which
fetches the files and builds the cards of the page asked for, and `waiting-view.ts`, which holds a sort or filter until they are in. The page,
the files' names and their contents carry the same hash, so a file from another build is never used. The page also has a
stylesheet of its own (`dist/client.sheets/large-list.css`). No sheet has a rule for a single bag's drawings: each card
carries their sizes in its markup. A build without such a list makes none of these files. To see
one, run `bun apps/web/test/large-site/build.ts 21 <empty folder>`, which adds synthetic bags to the published ones.

D232's normal and contrast palettes apply to every view. Captions name the view. Drawings without
measurements are labelled “Sketch”. Measured drawings also name their squares (ADR-0061).
The label sits immediately beneath the drawings. An extra 8 px gap separates the last, perspective view, whose size
follows a rule of its own (Drawings, “Four scales”). On a phone it is at most 1.75 times as tall as the tallest other view.

Lists draw every bag at its class's scale, whichever page it is on. Where the column is too narrow for the widest view
a list allows, one zoom (`--z` in `card.css`) makes every drawing on the page smaller alike, so bags still compare: on
phones under 390 px wide, and beside the text from 900 px at a very small text size. Engines without CSS typed
arithmetic draw at full size, and the phone strip still scrolls.

Tests cover every view/order, a synthetic fifth view, three-view centring, drawing-led height, 1024–1440 px desktop
bounds, 320–430 px scrolling, scale and ruler agreement, axe, zero layout shift over slow 4G, no-script/control-failure
fallbacks, and the full 80-model HTML/CSS size fixture. The existing cross-backpack scale assertions remain.
`e2e/drawing-downloads.spec.ts` holds the updateable full-scroll drawing-byte ceiling: measured SVG payload and
transferred bytes, each plus 5%. It runs once per listing at desktop and phone light sizes under 4× CPU throttling and
Slow 4G, stepping through the page (`desktop-light` `/backpacks` to the bottom) and checking zero layout shift, no
hidden or broken drawings, and that every drawing arrives on a shared Slow-4G connection (150 ms latency, 200 KB/s)
before the fixed-clock scroll step (600 px/s) where it first enters view (slow decoding on a real slow phone is not
timed).
`e2e/first-card.spec.ts` holds the loading order itself, without timing.
