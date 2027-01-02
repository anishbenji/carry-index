# The public site

How Carry Journal's pages work, and the rules they keep. The code and its tests are the detail. What this page says is
decided by the owner, and only the owner merges a change to it.

## Pages and addresses

`bun run build` turns the records in `data/` and the text in `content/` into static HTML files in `apps/web/dist/client`.
**Pages load in full and show their content without scripts.** There is no server code, no accounts, no client
router and no service worker. Reasons: [static pages](adr/0015-static-first.md), [files only](adr/0046-public-site-delivery.md).

| Address | What it is |
|---|---|
| `/` | Home. The owner chooses its bags by hand |
| `/bags`, `/bags/page/N` | The full directory in short rows, 200 a page |
| `/bags/<slug>` | One bag, whatever its type |
| `/backpacks`, `/backpacks/<fabric>`, `/slings`, `/pouches`, `/totes`, `/duffels`, `/messengers` | List pages, with `/page/N` and `/compare` under each |
| `/fabrics`, `/fabrics/<id>`, `/fabrics/<id>-makers` with `/page/N`, `/fabrics/compare`, `/glossary` | Fabric notes |
| `/journal`, `/journal/<slug>` | The owner's posts |
| `/learn`, `/about`, `/sources`, `/sources/makers` | The rest |
| `/gear/<item>`, `/edc`, `/travel` | Kept for things that are not bags. Not built |

**What readers can rely on** ([addresses](adr/0056-addresses.md)):

- **A published address never stops working.** A retired one forwards. Every address is a line in
  `data/published-addresses.json`, and the build stops on one that is missing there or no longer answers. The one exception is an address that was new in a merge
  that an undo takes back.
- A link to a bag or a section of a page still reaches it, or a visible link to where it went, with or without scripts.
- A bag's address doesn't change when its type does.
- A shared list link keeps its filters and sort.
- Two lists that show the same bags name one of them as the main one for search engines.

**When a new address appears.** Every type of bag has its short address from its first live bag, which leads to its
section of `/bags`. It gets a list page from its fourth; similar types may share one. A fabric with 10 or
more backpacks gets a list page. Page numbers, on lists and on [makers' pages](#makers-pages), follow the bag count. **Any other new list or address needs the owner's yes.**
There is no page per airline.

## What a bag's page shows

- **Only approved facts, each with its source link.** Figures follow [units.md](units.md), words follow
  [writing.md](writing.md) and types follow [bag-types.md](bag-types.md).
- **The version it opens on:** one still on sale before a discontinued one, then a regular one before a limited one, then
  one with a photo that shows it, then the lightest. Lists, charts and the bag's own page use the same order
  ([a bag's record](adr/0054-category-model.md)).
- **Price.** The maker's normal price, from its US store where it has one, with a link. A price in another
  currency also gets a rounded US figure. We don't track stock, fabric prices or complete colour lists.
- A card on a list shows at most three For and three Against points and links to the bag's page for the rest. The bag's page shows
  every point with its sources.
- A point about one version shows only with that version. A review of an earlier version says so.
- **Photos** show on the bag's page only, for the chosen version, with their credit ([photos](adr/0059-photo-storage.md)). A bag never waits
  for photos.
- A correction is an email to the public contact address. The site has no forms.

The export (`packages/pipeline`) reads `data/`, checks every record against its schema and passes on only the fields in
`packages/deploy/public-surface.json`. It stops on anything malformed, and leaves out a sentence that reads
as a private note. An error names the file and field, never the value.

## Links

**A link is secure and public, never a private preview.** The rule is one piece of code for sources, products and notes:

- `https://` and a public host name in plain letters, with no sign-in details, port or preview host;
- after the `?`, only a setting listed in `data/link-settings.json`, with a plain value, such as the size, colour or video.
  Anything else stops the build;
- the part after `#` is dropped from an outside link.

A maker's link goes to the brand's main site. An archived copy must be a Wayback Machine snapshot of that same page. Airline links keep
their own check. A link's name makes sense on its own, and outside links open with `rel="noopener"`.

## Lists

Every list page works the same: 20 bags a page, the same filters, sorts, chart and comparison table, and a link from Home and
the footer ([lists and charts](adr/0060-combined-types.md)).

- **A new list of bag types** is a row in `TYPE_GROUPS` (`packages/deploy/src/type-pages.ts`). Its name, address, redirects, links from Home
  and the footer, sitemap and most checks follow. These stay apart on purpose, and each stops a build or a check until it agrees:
  - `APPROVED_TYPE_LISTS` (`packages/deploy/test/approved-lists.ts`);
  - `data/published-addresses.json`, for the list's address and any numbered or comparison pages. A type that already has a live bag
    may have its address there;
  - its rows in `packages/deploy/route-budgets.json`, and its stylesheet in `package.json`;
  - its sharing image: run `bun apps/web/build/make-sharing.ts` and commit what it writes;
  - its new test names in `e2e/once.json`;
  - its card heights in `apps/web/build/card-heights.ts`, when its cards are not the height those already there give (below).

  The preview runs the check and gate from `main`, which don't know the new list. It fails when `main` has a redirect for the list's
  address, or when the list has numbered or comparison pages. Otherwise it passes without opening the new page. Teach the check on
  `main` first ([preview](deploy.md#preview)).
- The filters come from the bags on the list. A group that would narrow nothing isn't shown. Sort comes first, Reset
  last, and Reset keeps the sort.
- Filters and sorts work over every page of the list and are written to the address.
- Lists open lightest first; `/bags` opens by maker. Prices sort in US dollars.
- A bag's place in the ranking comes from its lightest version on sale.
- Without scripts, a shared link shows the whole list, page by page.
- Later cards load only when needed. They respect the reader's data-saver setting, stop after 10 seconds with a "try
  again", and the whole list prints.
- If a list shrinks, its extra addresses forward to the list. Leave them in `published-addresses.json`.
- **After adding bags, run `bun apps/web/build/add-further-pages.ts`.** It writes the address line for each further page of a list or
  makers' page that is already approved, and names any other new address, which needs the owner's yes.
- **The build checks every bag** against the finished pages and stops when they disagree: each bag once in each list it belongs to, every
  link and version link leading somewhere real, and the counts right (`apps/web/build/every-bag.ts`).
- Space is kept for cards before they are drawn, so the page doesn't jump. When card content changes, measure the mean card height
  in Archivo at each width, over all of a list's pages, in both unit systems, and update `apps/web/build/card-heights.ts`, or `listing.css` for backpacks.
  `e2e/listing-heights.spec.ts` fails at 15% out.

To see a list at another length: `bun apps/web/test/large-site/build.ts <number of bags> <empty folder> [list]`.

**Fabric pages** are all built the same way from the records: bags by maker, and an introduction or grade cards where
the fabric has them. If the bags don't fit, they move to `/fabrics/<id>-makers`. See
[adding a fabric](adding-a-fabric.md).

### Makers' pages

- **Up to 150 bags a page,** makers in A to Z order. A bag counts once under each of its makers, however many of its versions are
  linked. The build does the cutting, so nobody moves a maker by hand.
- **A maker stays whole.** One that would take a page past 150 starts the next page. Only a maker with more than 150 bags of its
  own runs on to another.
- **The first page is the index:** it names every maker once, and keeps each maker's old link name. Every link to a maker on the
  site opens the page that maker is on, and a bag's link opens the page that lists the bag.
- Each page lists only the sources it cites, and a source keeps its link name on every page. Later pages use the first
  page's sharing picture.
- **A further number needs no yes.** The software director adds its line to the published addresses, in the change that
  adds the bags that caused it. A change to the 150, to the form of the address or to the size limit is the owner's.

## The chart

- It names as many bags as fit. **No name covers another bag's mark**, and every bag can still be selected, with a pointer,
  by touch or from the picker.
- Gaps, gridlines and height come from the bags on the list, never from a typed list. A list of 13 bags or fewer has a
  half-height chart.
- **A chart has at most one break, in its longest empty stretch of litres,** and only where that makes every other litre at
  least 18% wider and costs no density line its caption at the three widths the build checks. It starts and ends at whole
  or half litres. The strip says what it omits, unless bars cross it all the way down, and nothing crosses those words.
- Density guides account for the ends of expansion bars. The lightest available guides are 5 g/L and 90 L/lb.
- The smaller size sets a bag's mark. A level bar leads to the size it expands to, and the axis always runs that far.
- Every value shown is a round number in the unit shown, never converted from the other unit. A break can start or end at a
  half litre, and the two figures beside it are bags' own volumes.
- The chart's data has its names' places at one phone width and the full desktop width, in grams. The code that places them
  loads for any other first view, or once the reader uses the chart or opens the filters. A view doesn't
  wait for it on a slow connection: the chart changes at once with the names it has.
- A still picture shows first. The live chart loads as the reader nears it, one finger always scrolls the page, and everything
  a pointer does the keyboard does too.

## Drawings

[Why drawings are to scale](adr/0061-drawing-classes.md). How to draw a bag is not covered here.

**Scale.** A bag's longest published side, without handles or straps, puts it in one of four classes. The class's limit is
drawn 192 px long on lists.

| Class | Longest side | Squares behind it |
|---|---|---|
| Small | up to 30 cm | 5 cm or 2 in |
| Medium | over 30, under 40 cm | 5 cm or 2 in |
| Large | 40 to 60 cm | 10 cm or 4 in |
| Extra large | over 60, up to 80 cm | 10 cm or 4 in |

- Sizes of one product share the largest one's class. Where their own sizes would put them in different classes, each has the same
  `"product": "Example Duffel"` in the `measures.json` of its own set, and the build works out the class from their published sizes. The build stops on
  a product that only one bag of its maker has, as a misspelt one would, and a test stops on sizes left without one. The owner may choose
  another class instead (`class`).
- A bag that expands uses the size its page opens on. Its larger size is drawn at the same scale, on its own page
  only.
- The angled view's longest side is as long as the front's. Where straps or handles stand differently in the two views, the
  bodies match instead, each measured along its own long side without straps and handles (`length` in `measures.json`).
  In a phone's row the angled view is at most 1.75 times as tall as the tallest other view.
- The owner may have a bag drawn at another height than published (`length`), and its page says so. That height
  sets its class, scale and height line; the specs keep the published size.
- **A choice is in the `measures.json` of the bag's own set,** the one all its versions and its larger size follow: `"chosen": { "class": 400, "reason": "…" }`,
  or `length` in millimetres instead of `class`. It has one of the two, always with the reason. A state's set has only its own `length`. The build
  stops on a choice anywhere else, one for a bag that publishes no size, a state without one, and a `class` on a bag
  with a `product`. [Who may merge one](deploy.md#who-merges-what).
- A bag's own page draws it up to 1.4 times larger. A list uses one zoom for every bag, smaller only on phones under 390 px
  wide. Under 900 px the views stand in one row that scrolls sideways.
- The build stops on a view wider than 305 px on a list. On a bag's own page it draws all the views at scale
  smaller, by the same amount, until the widest is at most 343 px. Open and packed views have boxes of their own.
- The squares follow the drawing's scale, and the caption gives their size. Behind an angled view they are only a guide,
  since a phone may draw that view smaller. Open and packed views have no scale or squares.
- A bag with no published size has a front view 160 px on its longest side at list size, without lines, squares or a
  scale.
- Lines average about 0.6 px wide at list size and never under 0.5 px.

**Which sets a bag has.** One, except:

- a version that looks different may have its own set, shown only for that version;
- a bag with one version may also be drawn **at the size it expands to**, when that size has a source. Then both sizes have a front, side,
  back, three-quarter and open view. The smaller size still sets sorting, ranks, charts and cards;
- a bag with one version may also be drawn **in another state**, such as worn as a backpack or at a volume in between. Its caption is a volume or a word on
  the schema's short list: "Backpack", "Partly rolled" where the maker gives no volume for it, or "Expanded" (below). States show in the order of the bag's file. The bag needs a published volume and size. The set may be a three-quarter view alone, or a front alone. Its length is `chosen` in its `measures.json`: the maker's, or measured against the
  published size, with a reason that says which. It is drawn at the opening set's scale, so the two compare by eye. It shows only on the bag's own page, after the other sets, with no size printed;
- a bag with one version whose zips open to a larger volume may show **its side alone at each larger volume**, as a state. The smallest comes first. None may
  repeat a size already drawn with a full set. The bag needs an approved side of its own. Each expanded side is drawn as tall as that one, because the zips add
  depth and no height: its `length` is the height the bag's own side is drawn at, never the expanded depth. The build stops where one of these is broken. The two
  sides may face opposite ways, and neither is mirrored. The caption is "Expanded" where the maker publishes one larger volume. Where it publishes several, each
  side has its own volume, such as "46 L", even if only one is drawn. A volume that is missing or shared needs a new word on the schema's list, approved by the
  owner.

Beside a state, the bag's own set is captioned with the volume sorting uses. Where its drawings show the bag fuller than that, its `measures.json` says so in
litres, as in `"volume": 62`, and the caption reads "62 L". Sorting, ranks, charts and cards keep the bag's own volume. The build stops on a volume outside the
bag's published range, on one another of its drawings has, on a bag with no state drawn, and on a bag with several versions or with full sets at two sizes.

**Measuring.** `drawings/<set>/sketch/measures.json` records where the body sits in each front, side and back view, in the raw drawing's units from the top left
corner of its frame: its `top`, `bottom` and `middle`. The front of a bag wider than tall also has `left` and `right`. Side pockets count as body. Handles, straps, buckles,
zip pulls, cords and hip belts don't. Where the front of a bag wider than tall is more than 12 % off a version's published proportions, compare it with
its photo, then record the version and the reason: `"proportions": { "versions": ["<version's slug>"], "reason": "…" }`. A test stops on a version left out and on one
that doesn't need it. `packages/schema/src/drawing-measures.ts` says what each figure is. The file is written by hand and isn't published.
Some duffels have their shoulder straps on the base or the top, so their back is drawn lying down. Its `back` then also has `"upright": "depth"`, `left` and `right`,
and the front has its `left` and `right` too. That back is drawn as wide as the front, and its upright line is as long as the bag is deep and says so, as in
"31 cm deep". Each version shows its own depth. The build stops where a version has no published size, and where the depth is too
short for its label on a phone 320 px wide: leave that back out.
Each view's `of` marks the raw drawing and frame that were measured; `prepare-cli.ts` prints it. After a redraw or a new frame, the build stops until the
view is measured again. It also stops on an approved front, side or back with no figures, a body or an edge outside its frame, a body upside down, a set without a
`measures.json`, and one in a folder no record names. The width, depth and height lines are as long as the sizes they state.

**Files.** Each bag has a set in `drawings/<set>/sketch/`. The bag's record names its drawings, and so says which set is its own. A set in two folders, or a
folder two sets name, stops the build. Raw drawings stay in the private store. The site holds only the prepared files, and serves them
unchanged:

1. If the set leaves out a view on purpose, start `measures.json` with `none`, from the table below. The tools read it.
2. `bun tools/drawings/optimise-cli.ts <set> <store> <finished folder>` makes a finished set small enough and puts it in the store. Until the owner
   has approved the sheet, `<store>` in steps 2 to 4 is a staging folder outside the raw store.
3. `bun tools/drawings/compare-cli.ts <set> <store> <finished folder> <sheet.png> [<replaced folder>]` draws both side by side at a fixed height, to
   check the smaller file still looks the same. It isn't the approval sheet. Keep the picture outside the repository. For a redraw, `drawings/<set>/sketch` as the last folder adds today's drawings, so run this before step 4 replaces them.
4. `bun tools/drawings/prepare-cli.ts --store <store> <set>` writes the final files, compares each with its raw one and records both in
   `prepared.json`. It refuses a drawing that looks different or is cut off, and prints each view's `of`.
5. Measure the views and write or complete `measures.json`.
6. Build the site, which stops on a file that isn't the recorded one, and make the approval sheet from that build: each drawing at its size on the
   site, with its scale and labels, beside the bag's photo.
7. After the owner's yes, copy the staging folder's `<set>`, unchanged, to the raw store in place of any older one, and commit it there. Don't copy the
   prepared files from `drawings/`, and leave no old drawing behind. **The store is pushed before the pull request merges:** the merge check compares
   with the pushed copy.

| `none` | Drawings the tools need | Measured |
|---|---|---|
| not given | front, side, back, three-quarter | front, side, back |
| `["back"]` | front, side, three-quarter | front, side |
| `["side"]` | front, back, three-quarter | front, back |
| `["side", "iso"]` | front, back | front, back |
| `["side", "back"]` | front, three-quarter | front |
| `["side", "back", "iso"]` | front | front |
| `["front", "side", "back"]`, only for a state | three-quarter | nothing |
| `["front", "back", "iso"]`, only for an expanded side | side | side |

A set with a side goes on the site once its front and side are approved; its back and three-quarter show where approved. A view that isn't approved is never read.

A bag may be shown by its front alone, as the owner decided, but only where its own set's `none` is `["side", "back", "iso"]`. The browser tests refuse any other
bag with a single drawing on its page or its card, so one that is merely unfinished can't pass.

No other list is allowed. A view in `none` can't also be in the import folder, approved or measured. To add it later,
take it out of `none`, import it, have it approved and measure it. A set may also have up to three open views, each with a label.

A drawing may use only the shapes and attributes on the tools' list: no styles, scripts, outside links, comments or white shapes. The limits
are 28.5 kB for a front or side and 65 kB for a back or angled view. **A drawing over its limit is redrawn; the limit
never moves.** A changed drawing gets a new `?v=` in its address, so no reader sees an old one.

## Fabric notes, figures and sharing images

`content/materials/README.md` has the format of a note and its figures, and `content/journal/README.md` that of a post. The build stops
on a missing source, a broken link or anything it can't read. Old footnote numbers on the nylon and
polyester notes stay, because saved links use them.

After a content change, run `bun apps/web/build/make-sharing.ts` and commit what changes in
`apps/web/build/sharing/`. It draws the image people see when a page is shared. The build stops when one is missing.

A page shows an "Updated" date only when its data has one, and the sitemap uses that same date, never the time of the
build.

## Size and speed

**The text of a list page is at most 39,999 bytes compressed, and of every other page 18,000.** These are ceilings, not
targets. A deep size or speed task sets a much lower target before it starts. **Limits never move to fit content.**

All limits are in `packages/deploy/route-budgets.json` and the `size-limit` rows of `package.json`:

- scripts: 8 KB on a page, 15 KB on a list before the reader opens anything; the chart, its data, the code that
  places its names and its popup have limits of their own;
- styles: 10 KB for each sheet; one font file of at most 63 kB;
- the first screen of a list in its first 14 KB.

`bun run size` checks every page at the largest size Cloudflare could send. It already adds room for Cloudflare's
slightly bigger copy, so nobody keeps spare bytes by hand. Measure with the project's own Bun; another version reads low. A new kind of page
needs a row in the table.

**Speed**, on a slow phone ([why these numbers](adr/0017-budgets.md)):

| Measure | Limit |
|---|---|
| Lighthouse accessibility, best practices, SEO | 100 |
| Lighthouse performance | 95 |
| Server response | 100 ms. Live, at least two of three loads from cache and under 500 ms |
| Layout shift | 0 |
| Blocking time | 50 ms. Live, the middle of three loads |
| Main content after the first byte | 100 ms for text, 300 ms for a picture |
| Requests before the main content | 2 for text, 3 for a picture |
| Requests to other companies | 0 |

`bun run lighthouse` and `bun run speed-check` measure them on one page of each kind. For bags and
fabric notes those pages are named in `data/speed-pages.json`. On the live site two limits only warn: blocking time on bag pages and fabric
notes, and the main content of a page where that is text.

**Light by design.** No script loads before the first paint, except one inline snippet under 1 KB that sets the theme and units. Page
data never goes into an inline script. Text never waits for the font: Archivo, the only one. Pages come back at once with the Back button. **No speed gain may make a page worse for a reader.**

## Accessibility and browsers

Pages meet WCAG 2.2 AA and work in browsers up to 30 months old; anything newer is an extra. These checks all stay:

- one `h1`, headings in order, a "Skip to content" link, and a visible focus ring on everything the keyboard reaches;
- text contrast of 4.5:1, lines and controls 3:1, in light, dark and forced colours;
- controls 44 px high to the touch;
- no sideways scrolling at 320 px, or with text at 200%;
- state said in words, never by colour alone;
- changes to a list are announced, and focus moves only when the reader moves it;
- with scripts off, every page is complete. A control that can't work isn't shown.

## Privacy and security headers

The site sets no cookies, loads nothing from other companies and has no trackers
([no tracking](adr/0033-no-submissions.md)). `robots.txt` allows search and AI answers, and refuses AI training.

`_headers` allows only the site's own files and the exact inline styles and scripts the build made, by hash. No code may
write HTML from a string: Trusted Types refuses it. The build stops when a page's code isn't in its policy.

### Where each policy applies

Cloudflare allows 2,000 characters on a header line, and each inline sheet or script takes 54. So there are three policies: `/bags/*`, every other
page (`/*`), and files that aren't pages, whose policy never changes. `bun run size` prints each line's length and fails at
1,800. Share a sheet before adding one. A new first part of an address, such as `/gear/`, or a new kind of
file also needs a change in `packages/deploy/src/headers.ts`.

## Tests to run for a change

GitHub runs them all. On the Mac, run types, lint and the tests for what you changed.

| You changed | Run |
|---|---|
| A record or a drawing | `bun run build`, `bun run size`, and the data validator |
| Words | `bun run copy-check` |
| A list or a filter | `apps/web/test/directory.test.tsx`, `e2e/listing-*.spec.ts`, `e2e/numbered-bags.spec.ts`, and the page's own: `e2e/slings.spec.ts`, `e2e/type-pages.spec.ts`, `e2e/fabric-pages.spec.ts` or `e2e/bags.spec.ts` |
| A makers' page | `apps/web/test/makers-pages.test.tsx`, `e2e/makers-pages.spec.ts` |
| A new list page | The list's tests above, and `e2e/landing.spec.ts`: the home page links to it |
| The chart | `e2e/weight-chart.spec.ts`, `e2e/chart-break.spec.ts`, `e2e/volume-bars.spec.ts` |
| Drawing scale or layout | `e2e/drawings-scale.spec.ts`, `e2e/drawing-grid.spec.ts` |
| Photos | `e2e/photos.spec.ts` |
| An inline script or a header | `e2e/site.spec.ts` |

**Tests check rules**, with made-up bags or the bag files. They never retype real bags, counts or wording. Timing tests
count work or processor time, never the clock.
