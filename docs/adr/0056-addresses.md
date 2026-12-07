# ADR-0056: Public addresses and listings

- **Status:** Proposed (2026-12-08; for the owner's approval together with [ADR-0055](0055-bag-types.md)). No route,
  redirect or budget change before that.
- **Date:** 2026-12-08
- **Supersedes:** [ADR-0053](0053-item-addresses.md) and [ADR-0023](0023-urls.md) in full, and
  [ADR-0054](0054-category-model.md) decisions 2 and 3 (listings and collections). Every rule of theirs that stays is
  repeated here, so none of them needs to be read beside this record.
- **Amends:**
  - the [ADR-0015 amendment](amendments/0015-spike-results.md), as ADR-0053 did: the two filter scripts of rule 11 join
    the two boot snippets in `script-src`. It stays one hash set for the whole site
    ([ADR-0018 amendment](amendments/0018-spike-results.md)), and the build fails on an inline script outside it or a
    hash no page uses;
  - the [route-type budgets](amendments/0017-route-type-budgets.md): which addresses its rows cover (rule 13). No number
    changes.
- **Source:** the owner's answers of 7 Dec 2026 on routes, and of 4 Dec 2026 (R1 to R3) for the rules marked Kept

## Context

ADR-0053 planned to move every bag to `/gear/<slug>`, small categories to `/other-bags` and the UHMWPE listing to
`/collections/`. None of that is built. With the types of ADR-0055 the owner chose to keep bags where they are and to make
`/bags` the main page.

The site is static files on Cloudflare. Every query string gets the same file, so a filter can only find cards that are
in that file. `_redirects` matches exact paths: `/totes`, `/totes/` and `/totes.html` each need a row, and a query is
carried over to the destination (checked on 8 Dec 2026 with the pinned Wrangler, 4.168.0, running locally).

## Addresses

**Owner** is the owner's decision of 7 Dec 2026. **Kept** was accepted earlier, in ADR-0023 or ADR-0053. **Proposed** is
new here and needs approval.

| Address | What it is | Basis |
|---|---|---|
| `/bags/<slug>` | One page per bag, whatever its type. Live today | Owner |
| `/bags` | The main listing, with a section per type (`/bags#totes`). There is no `/other-bags` | Owner |
| A short address per type, such as `/totes` | Leads to the type's section of `/bags`; later becomes the type's own page. Permanent | Owner |
| `/bags?style=helmet-bag`, `/bags?carry=backpack_straps` | Shareable filter links for sub-styles and carry modes; not separate pages | Owner; the key names are proposed |
| `/gear/<slug>`, `/edc`, `/travel` | For things that are not bags: one page per item, and two lists by use, where an item or a bag can be on both. A kind of item can get its own page when there are enough. Names reserved; nothing is built until there are such items | Owner |
| `/uhmwpe-backpacks` | The UHMWPE backpack listing stays at its live address. There are no `/collections/` pages | Proposed |
| `/` | A temporary redirect to `/uhmwpe-backpacks` until the home page ships | Kept |
| `/fabrics`, `/fabrics/<id>`, `/fabrics/compare`, `/glossary`, `/learn`, `/compare`, `/about`, `/sources`, `/performance`, `/reviews/<slug>`, `/articles/<slug>`, `/journal/<slug>` | As before. `/learn` is a hub that links to the notes where they are | Kept |

Proposed short addresses: `/backpacks`, `/slings`, `/crossbodies`, `/hip-packs`, `/messengers`, `/satchels`,
`/briefcases`, `/totes`, `/duffels`, `/weekenders`, `/garment-bags`, `/rollers`, `/pouches`, `/dopp-kits`,
`/packing-cubes`, `/laptop-sleeves`.

## Rules

**Listings**

1. **`/bags` always holds every live bag** (Proposed). Each has one card in its type's section, also when the type has its
   own page; the section then links to that page too. So filters on `/bags` find every bag, and a link to a section keeps
   working. Sections follow the order of `docs/bag-types.md`; a type with no live bag has none.
2. **Only the owner opens or closes a type's page** (Proposed). `data/categories.yaml` has a row for each type with its
   short address and `listing: section | own`. `backpack` starts as `own`, the rest as `section`. At about four live bags
   the owner is asked; no count changes a page by itself. The build fails if an `own` type has no live bag.
3. **Every short address always answers** (Proposed). The build derives it from today's data: the type's page if it is
   `own`; otherwise a 302 to its section; otherwise, with no live bag, a 302 to `/bags`. It is a 302 because the address
   may become a page.
4. **`/uhmwpe-backpacks` is built as today** (Proposed) from `data/sections/uhmwpe-backpacks.yaml`: type `backpack`, every
   shell material in the UHMWPE section. The export keeps its `section`, and `#bag-<slug>` links keep working. UHMWPE bags
   of other types are found through the fabric pages, each of which lists the live bags with that fabric in the shell.

**Slugs, names and redirects**

5. **A bag's slug is its model id** (Kept): lowercase kebab-case, following the maker's product name, with a type word only
   when the name has one. It changes only with a row in `data/redirects.yaml`, or the build fails. Versions stay on the
   bag's page, at `/bags/<slug>#<version-id>`.
6. **Every first path segment in the table above is reserved**, built or not (Proposed, simpler than ADR-0053's three
   sets). The build fails if two routes or types claim the same one.
7. **`_redirects` has three sources and no other** (Proposed; a test enforces it): `data/redirects.yaml` for retired
   addresses, all 301, kept at least a year and never auto-merged; the home rule, 302; and the types of rule 3, 302. This
   record retires no address. Each source except `/` gets three rows: bare, with a trailing `/` and with `.html`.
8. **Redirects are checked** (Kept, extended to fragments and 302s). The build fails if a destination is not a built page,
   its fragment is not an id on that page, a destination is also a source, a source is a built page or appears twice, or
   an internal link points at a source. After each deploy the live check requests every source in each of its forms, and
   with a query; each must reach its destination in one redirect with the expected status.

**Search engines**

9. **One canonical page per set of bags** (Kept, extended to `/bags`). Listings are compared by the model and version ids
   they show, in this order: `/uhmwpe-backpacks`, `/bags`, the type pages. A listing that shows the same set as an earlier
   one names the first such listing as its canonical and stays out of the sitemap. Any other is its own canonical. While
   every live bag is a UHMWPE backpack, `/bags` and `/backpacks` both name `/uhmwpe-backpacks`; this ends by itself when
   the sets differ. The sitemap lists every page that is its own canonical, and never a redirect, query, fragment,
   card-detail file or the 404 page.

**Filters and cards**

10. **Filter and sort state is in the query string** (Kept): keys in a fixed order, values sorted. Every variant is the
    same file with the same canonical. Controls are buttons, not links, so no filter address is in the HTML. `robots.txt`
    disallows nothing. A control shows only when its values split the listing. On a page with sections, filters hide empty
    sections and sorting works within each section (Proposed).
11. **A shared filtered link paints filtered** (Kept). When the address has filter or sort state, a head snippet of at most
    1 KB hides the list and everything after it. An inline script right after the list filters and reorders the cards in
    the DOM and then reveals them, also when it cannot read the query, so nothing already painted moves and CLS stays 0.
    Both scripts are hashed into the CSP and count in the listing's JavaScript budget. Without JavaScript the full list
    shows. The deferred controls ([ADR-0051](0051-controls-after-paint.md)) start from the same parsed state, through one
    shared parser. If the address also has a fragment, the page ends up at it when its target is still shown (Proposed).
    - Tests: Lighthouse and the end-to-end tests also run on a filtered address; one test pauses the response just before
      the script after the list and asserts that nothing below the list has painted and CLS is 0; one opens a filtered
      link, uses a control and asserts that the filter and sort are kept; one opens `/totes?carry=hand` and checks where
      it lands (Proposed).
12. **Listings use slim cards** (Kept). Every item stays in the page as a slim card. Its full detail (pitch, features, For
    and Against, photos) is fetched when the card nears the viewport or is opened, into reserved space, so CLS stays 0.
    Trusted Types `'none'` is enforced, so detail is never inserted through a string sink such as `innerHTML`: the script
    builds elements, or uses a method that is not a sink. Without JavaScript the card links to the bag's page. The
    detail files are not indexed; the pull request that builds them fixes their path and format.

**Budgets**

13. **The listing budget covers `/bags`, each type's page and `/uhmwpe-backpacks`; the item budget covers `/bags/<slug>`**,
    and `/gear/<slug>` once there is one (Proposed). The numbers stay. A page that matches no row still fails the build.
    `/bags` holds the most cards, so it ships with slim cards and its size is measured then.

## What changes after approval

This record changes documents only. ADR-0055's classification ships first. Then:

- `apps/web`: `/bags` and the type pages, filters, the bags on fabric pages, generated redirects and their checks, and one
  canonical decision that both the page head and the sitemap read (today every page is its own canonical, and the sitemap
  lists every page but the 404).
- `data/categories.yaml` and `data/redirects.yaml`, new, each with a schema.
- `packages/deploy/route-budgets.json` (owner merges): `bags.html` and the type pages become listings; `other-bags.html`,
  `collections/*.html` and the `/gear` hub go. Its fold marker is today's listing's, so `/bags` needs one that fits. The
  deploy allow-list already accepts `bags.html`, `bags/` and the type pages; `gear/` joins it with the first such item.
- The live check, and the end-to-end and Lighthouse page lists.
- `AGENTS.md` (its example of a fixed route is `/gear/<slug>`, ADR-0053), `docs/public-site.md`, the route table in
  `docs/brief/architecture.md`, and the status of the records this one supersedes.

A Worker that renders HTML per request would make rules 8, 11 and 12 simpler. The site stays static. As under ADR-0053,
the director keeps a list of the workarounds and proposes edge rendering when three or more each cost a pull request, when
one harms readers without JavaScript or search indexing, or when the catalogue reaches the low thousands.

## Why

An address without the type in it survives a reclassification, and keeping `/bags/<slug>` and `/uhmwpe-backpacks` moves no
live page. Sections of `/bags` let a reader compare a small type without a leftover page that bags keep leaving. Short
addresses derived from today's data need no record of which types once had a bag, and cannot break when the last one goes.

Rejected: showing only a type's first bags on `/bags` once it has its own page (filters would miss the rest); folding the
rest into a closed `<details>` (same bytes, and more states to test); a flag marking types that once had a bag (state that
someone must remember to set); `/gear/<slug>` for bags (moves every live page for no gain to readers); the type in the
address (every reclassification needs a redirect).
