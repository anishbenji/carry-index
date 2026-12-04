# ADR-0053: Item, listing and collection addresses

- **Status:** Accepted (owner, 4 Dec 2026; restructure questions 1, 2 and 3)
- **Date:** 2026-12-04
- **Supersedes in part:** [ADR-0023](0023-urls.md) (A3): its listing at `/uhmwpe-backpacks` and its bag pages at
  `/bags/<model>`. The rest of A3 stands (decision 10).
- **Source:** the restructure plan of 3 Dec 2026 (section 1) and the director's address memo of 4 Dec 2026, revised
  after one review round; the owner's answers of 4 Dec 2026: R1 (b), R2 (e), R3 (a+)

## Context

A3 fixed `/uhmwpe-backpacks` as the one listing and `/bags/<model>` per bag. The restructure gives every item one
address whatever its category, one listing per category, and saved filters ("collections") such as UHMWPE backpacks
that may span categories. Filter and sort state must survive a shared link without a layout shift: the controls load
after first paint ([ADR-0051](0051-controls-after-paint.md)) and CLS stays 0 in the lab
([ADR-0017](0017-budgets.md)). The listing also approaches its 40 KB HTML budget at about 17 to 18 models on today's
card (measured 4 Dec 2026 at the margin, gzip); see the
[route-type budgets amendment](amendments/0017-route-type-budgets.md).

Today the site is an assets-only Worker (ADR-0046) with `html_handling: "drop-trailing-slash"`; `_redirects` holds
one rule, `/ /uhmwpe-backpacks 302`, which the build writes and `packages/deploy` checks for syntax and Cloudflare's
caps. Cloudflare's `_redirects` does no query matching (Workers static assets docs, read 4 Dec 2026). Google's
site-move guidance asks for permanent redirects without chains, kept at least a year, and a self-canonical and
sitemap entry for each new URL (page updated 2026-08-20, read 4 Dec 2026).

## Decision

1. **Items.** Each model has one page at `/gear/<slug>`, in every category. The slug is today's model id
   (lowercase kebab-case), follows the maker's product name, and contains a category word only when the name does
   (`tortuga-superlite-backpack`). A slug never changes; a renamed model gets a redirect row. Versions stay on the
   model's page, addressed by fragment (`/gear/<slug>#<version-id>`).
2. **Category listings** sit at the top level under the category's plural (`/backpacks` first). A category gets its
   own listing only by the owner's decision in `data/categories.yaml` (`listing: own | other-bags`); the others share
   `/other-bags`. No item count creates or removes a public URL. The build fails if an `own` listing has no items. An
   item's address never moves when its listing changes; withdrawing a listing adds its redirect in the same PR. `/gear`
   is the Gear hub. Unfiltered listings are indexed.
3. **Collections** are pages built from data at `/collections/<slug>`, indexed and in the sitemap: UHMWPE backpacks at
   `/collections/uhmwpe-backpacks`, later `/collections/totes` and `/collections/packable-bags`. `/uhmwpe-backpacks`
   301s to it. Reserved names are generated, not typed: the build reads every first path segment it emits, every
   category plural, `other-bags` and every redirect source from the route list, `data/categories.yaml` and
   `data/redirects.yaml`, and fails if a new listing, top-level page or collection slug collides with that set.
4. **Filter and sort state** goes in the listing's query string (`/backpacks?material=uhmwpe&sort=weight`): keys in a
   fixed order, values sorted. Every query variant gets the same static file, whose canonical is the bare listing.
   Filter controls are buttons, not links, so no filter URL appears in the HTML; filter states are not in the sitemap,
   and `robots.txt` disallows nothing (ADR-0045's gate fails a disallowed public path). A control renders only when
   its values split the listing.
5. **A shared filtered link paints filtered.** A head snippet of at most 1 KB hides the list when the address carries
   filter or sort state. An inline script placed right after the list reorders and filters the cards in the DOM, so
   visual, tab and reading order match, and reveals the list before first paint; it reveals the list even when the
   query cannot be read. Both scripts are hashed into the CSP like the boot snippet (no `unsafe-inline`) and count in
   the listing's JavaScript budget. Without JavaScript the full list shows. Lighthouse and the end-to-end tests run on
   a filtered address as well as the bare one.
6. **Slim listing cards.** The listing keeps every item in the page as a slim card. Each card's full detail (pitch,
   features checklist, For and Against, photos) is fetched as a built HTML fragment when the card nears the viewport
   or is opened. Without JavaScript the slim card links to the item page. Loaded detail goes into space reserved for
   it, so CLS stays 0. The fragments are not indexed and not in the sitemap; their path is fixed in the PR that
   builds them.
7. **No duplicate listing.** When a listing holds exactly the same items as a collection (today `/backpacks` and the
   UHMWPE collection), the listing's canonical points to the collection and the listing stays out of the sitemap. The
   rule switches off by itself once the lists differ.
8. **Redirects** are all 301, and their one source is `data/redirects.yaml` (never auto-merges). The build writes
   `_redirects` from it plus the home rule; a unit test fails on any other source. One static row per former page:
   each `/bags/<slug>` to `/gear/<slug>` (a splat would send an unknown slug to a 404 through a 301) and
   `/uhmwpe-backpacks` to `/collections/uhmwpe-backpacks`. The home rule points straight at the collection until the
   home page ships. Rows are kept at least a year, in practice indefinitely.
9. **Redirect integrity**, checked in the build: it fails if a destination is not a built page, a destination is also
   a source, a source is a built page, or an internal link points at a source. After each deploy the live check
   requests each retired address bare, with a trailing `/`, with `.html` and with a query string; each must reach its
   new address in a single 301. Where Cloudflare does not match a form, the build writes an explicit row for it.
10. **Unchanged from A3:** `/fabrics/<id>`, `/fabrics/compare`, `/glossary`, `/compare`, `/about`, `/sources`,
    `/performance`, `/reviews/<slug>`, `/articles/<slug>` and `/journal/<slug>`. `/learn` is a hub linking to the notes
    where they are.

## Consequences

- Changing these addresses is the owner's decision; this record is it. AGENTS.md's example of a fixed route now points
  here.
- The deploy allow-list gains `gear/` and `collections/` and drops `bags/` once the redirects ship (`packages/deploy`,
  owner merges). The sitemap lists home, hubs, listings, collections, items, notes, about and sources, never filter
  states, redirect sources, card fragments or the 404.
- Moving off `/bags/` and `/uhmwpe-backpacks`: the end-to-end specs, the Lighthouse page list, in-content links and
  unit tests that name them change in the same release as the redirects. An end-to-end test keeps every collection
  model's `#bag-<slug>` anchor on the collection page.
- The card-detail fragments are a new kind of file: the insertion method is chosen in the PR that builds them to work
  under the site's CSP without `unsafe-inline`, and under `trusted-types 'none'` if the pending ADR-0051 amendment is
  accepted. The listing's size is re-measured on the card-content build.
- Any query on any page returns that page with status 200; the canonical covers nonsense filter combinations.
- Edge rendering (a Worker that renders or rewrites HTML per request) would make decisions 5, 6 and 9 simpler. The site
  stays static; the director keeps a watch list of every case a static workaround covers, reviewed at each restructure
  release, and proposes edge rendering to the owner when three or more cases each cost a workaround PR, a case harms
  readers without JavaScript or search indexing, or the catalogue reaches the low thousands of items.
- Search Console should watch the move (an owner action).

## Why

One address per item that never moves, listings created only by decision, and collections in their own namespace keep
the site shallow and every old address one 301 from its new home. The owner chose `/collections/` for the UHMWPE collection, consistent with the collections
to come, filtering before paint over a tap-to-apply control, and in-page slim cards with fetched detail
over pagination or split listings. Rejected: `/gear/<category>/<slug>` (every category move needs a redirect), keeping
`/bags/` beside a new `/edc/` (two item namespaces), filter state in the fragment (clashes with the `#bag-<slug>`
anchors) and redirect sources on each model file (one tracked list instead).

