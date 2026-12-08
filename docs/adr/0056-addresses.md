# ADR-0056: Public addresses

- **Status:** Proposed (2026-12-08), together with [ADR-0055](0055-bag-types.md). Accepted when the owner merges the pull request
  that carries both
- **Date:** 2026-12-08
- **Supersedes:** [ADR-0053](0053-item-addresses.md) and [ADR-0023](0023-urls.md) in full, and
  [ADR-0054](0054-category-model.md) decisions 2 and 3 (listings and collections)
- **Amends:** the [route-type budgets](amendments/0017-route-type-budgets.md): the same numbers apply to the addresses below
- **Source:** the owner's answers of 7 Dec 2026 on routes

## Addresses

**Owner** was decided on 7 Dec 2026. **Kept** is live or was accepted before. **Proposed** needs approval with this record.

| Address | What it is | Basis |
|---|---|---|
| `/bags/<slug>` | Every bag's page, whatever its type | Owner |
| `/bags` | Small types are sections of `/bags`. There is no `/other-bags` | Owner |
| `/totes` and the like | Each type with a live bag has a permanent short address that leads to its section of `/bags` and later becomes its page | Owner |
| Filter links | Sub-styles and carry modes get shareable filter links | Owner |
| `/gear/<item>`, `/edc`, `/travel` | Anything that is not a bag, with `/edc` and `/travel` as lists by use (an item or a bag can be on both), and a type's own page when there are enough. Names reserved; nothing is built until there are such items | Owner |
| `/uhmwpe-backpacks` | Stays where it is, with its links to single bags (`#bag-<slug>`). There are no `/collections/` pages | Proposed |
| `/` | Leads to `/uhmwpe-backpacks` until the home page ships | Kept |
| `/fabrics`, `/fabrics/<id>`, `/fabrics/compare`, `/glossary`, `/learn`, `/compare`, `/about`, `/sources`, `/performance`, `/reviews/<slug>`, `/articles/<slug>`, `/journal/<slug>` | As before, built or planned | Kept |

**Listing cards** (Owner, 7 Dec 2026, replacing ADR-0053 decision 6): cards show the For, Against, Notes and Maker says
points without source links, at most three For and three Against, then a link with an ellipsis to the bag's page, and a
line saying the sources are there. The bag's page shows the full card with the source links. The review lists at the foot
of the listing move to each bag's own page; Makers stays on the listing. The card's detail is not fetched.

Also proposed:

- **Forms:** `/bags#totes` for a section; `/bags?style=helmet-bag` and `/bags?carry=hand` for filters.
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
   that works today still reaches that content, or a link to where it has moved. A bag's address does not change when its
   type does. Approving this record approves the short addresses above, each with its type's first live bag; only the
   owner adds any other address, or moves or retires one.
4. Sub-styles and carry modes are filter links, not pages. A shared listing link keeps the selected filters and
   sort, also when only a sort is selected; without JavaScript it shows the full list. A reader can also link to one version of a bag.
5. Listings with the same bags in the same versions don't compete in search: one is named as the main one.
6. No budget number, accessibility check, security header or privacy rule changes.

## For the design of the build

This record does not answer these. The pull requests that build the pages do, in a design reviewed before any code.
ADR-0053's mechanics are input to that design, not rules.

- Which names are reserved, and what counts as a clash?
- How are redirects written, and how are they tested before and after a deploy?
- What does a filtered link show when it also names a section, or goes through a short address?
- Is `/bags` in the sitemap from the start, and which listing is the main one while several hold the same bags?
- In what order do listings show types and bags?
- What does a link to one version of a bag look like?
- Do filtered links need new inline scripts? If so, the change to the security header is its own decision.
- Which tests, page checks and documents change, `AGENTS.md` included?

## Why

The type is not in a bag's address, so reclassifying a bag moves nothing, and no live page has to move now. ADR-0053 also
fixed how pages would be built before any of them existed. Those choices are better made, and tried, on the real pages.
