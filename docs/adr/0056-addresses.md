# ADR-0056: Public addresses

- **Status:** Proposed (2026-12-08), together with [ADR-0055](0055-bag-types.md). Accepted when the owner merges the pull request
  that carries both
- **Date:** 2026-12-08
- **Supersedes:** [ADR-0053](0053-item-addresses.md) and [ADR-0023](0023-urls.md) in full, and
  [ADR-0054](0054-category-model.md) decisions 2 and 3 (listings and collections)
- **Amends:** the [route-type budgets](amendments/0017-route-type-budgets.md): the same numbers apply to the addresses below.
  Filter pages use the listing budget and checks, each page judged on its own
- **Source:** the owner's answers of 7 and 8 Dec 2026 on routes

## Addresses

**Owner** was decided on 7 Dec 2026, or on the date given. **Kept** is live or was accepted before. **Proposed** needs approval with this record.

| Address | What it is | Basis |
|---|---|---|
| `/bags/<slug>` | Every bag's page, whatever its type | Owner |
| `/bags` | Small types are sections of `/bags`. There is no `/other-bags` | Owner |
| `/totes` and the like | Each type with a live bag has a permanent short address that leads to its section of `/bags` and later becomes its page | Owner |
| Filter links | Fabric, sub-style, carry mode and any other filter the owner adds get shareable links | Owner, 7 and 8 Dec |
| Filter pages | A few filter results have their own address and are rendered as static HTML at build time. The owner picks them, later also by traffic | Owner, 8 Dec |
| `/gear/<item>`, `/edc`, `/travel` | Anything that is not a bag, with `/edc` and `/travel` as lists by use (an item or a bag can be on both), and a type's own page when there are enough. Names reserved; nothing is built until there are such items | Owner |
| `/uhmwpe-backpacks` | Redirects permanently to the UHMWPE backpacks under the new system, once they are live. There are no `/collections/` pages | Owner, 8 Dec |
| `/backpacks/uhmwpe` | The first filter page, and where `/uhmwpe-backpacks` leads | Proposed |
| `/` | Leads to the UHMWPE backpacks, at their address of the day, until the home page ships | Kept |
| `/fabrics`, `/fabrics/<id>`, `/fabrics/compare`, `/glossary`, `/learn`, `/compare`, `/about`, `/sources`, `/performance`, `/reviews/<slug>`, `/articles/<slug>`, `/journal/<slug>` | As before, built or planned | Kept |

**Listing cards** (Owner, 7 Dec 2026, replacing ADR-0053 decision 6): cards show the For, Against, Notes and Maker says
points without source links, at most three For and three Against, then a link with an ellipsis to the bag's page, and a
line saying the sources are there. The bag's page shows the full card with the source links. The review lists at the foot
of the listing move to each bag's own page; Makers stays on the listing. The card's detail is not fetched.

Also proposed:

- **Forms:** `/bags#totes` for a section; `/bags?fabric=x-pac`, `/bags?style=helmet-bag` and `/bags?carry=hand` for filters,
  also on a type's own page (`/backpacks?fabric=x-pac`).
- **Filter pages:** `/backpacks/uhmwpe` first. A later one, such as X-Pac backpacks, needs live bags and the owner's
  approval of its address, which must differ from every other page and redirect. `/bags/<slug>` is always a bag.
- **Names, each used once its type has a live bag:** `/backpacks`, `/slings`, `/crossbodies`, `/hip-packs`, `/messengers`,
  `/satchels`, `/briefcases`, `/totes`, `/duffels`, `/weekenders`, `/garment-bags`, `/rollers`, `/pouches`, `/dopp-kits`,
  `/packing-cubes`, `/laptop-sleeves`.
- **Types with their own page:** `/backpacks` first. At about four live bags of another type, such as slings or pouches,
  the owner is asked.
- **Fabric pages** list the live bags in that fabric.

## What readers can rely on (proposed)

1. `/bags` finds every live bag, also one whose type has its own page.
2. A type gets its short address with its first live bag. After that the address always answers: the type's page, its
   section, or `/bags` if no live bag is left.
3. A published address never just disappears; a changed one redirects for at least a year. A link to a place on a page
   that works today still reaches that content, or a visible link to where it has moved, with or without JavaScript.
   `/uhmwpe-backpacks` redirects only once it and `/uhmwpe-backpacks/` reach the replacement and every existing
   fragment, `#bag-<slug>` included, does the same. A bag's address does not change when its type does. Approving this
   record approves the short addresses above, each with its type's first live bag, and `/backpacks/uhmwpe`; only the
   owner adds any other address, or moves or retires one.
4. A shared listing link keeps the selected filters and sort, also when only a sort is selected; without JavaScript it
   shows that page's full list. A filter page lists the same bags and versions as its filter, with or without
   JavaScript, and adding one never breaks links already shared for that filter. At launch the UHMWPE page and filter
   list the versions `/uhmwpe-backpacks` lists. A reader can also link to one version of a bag.
5. Listings with the same bags in the same versions don't compete in search: one is named as the main one. At launch,
   `/backpacks/uhmwpe` is the main one for listings that show the same bags and versions as that page.
6. No budget number, accessibility check, security header or privacy rule changes.

## For the design of the build

This record does not answer these. The pull requests that build the pages do, in a design reviewed before any code.
ADR-0053's mechanics are input to that design, not rules.

- Which names are reserved, and what counts as a clash?
- How are redirects written, and how are they tested before and after a deploy?
- What does a filtered link show when it also names a section, or goes through a short address?
- Is `/bags` in the sitemap from the start, and when does another listing become the main one?
- In what order do listings show types and bags?
- What does a link to one version of a bag look like?
- Does the fabric filter use only families, such as UHMWPE and X-Pac, or single fabrics as well?
- How do a filter link and the filter page with the same bags point to each other?
- Do filtered links need new inline scripts? If so, the change to the security header is its own decision.
- Which tests, page checks and documents change, `AGENTS.md` included?

## Why

The type is not in a bag's address, so reclassifying a bag moves nothing. One live page moves, `/uhmwpe-backpacks`, so
that every fabric is found the same way; a page built for it keeps it readable without JavaScript and findable in search. ADR-0053 also
fixed how pages would be built before any of them existed. Those choices are better made, and tried, on the real pages.
