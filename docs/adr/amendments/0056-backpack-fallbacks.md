# Amendment to ADR-0056 for backpack lists without JavaScript

- **Status** — proposed for acceptance when the owner merges this change.
- **Source** — the owner's decisions on 12 and 15 December 2026.
- **Amends** — [the large-list decision](0056-large-lists.md), rules 6 and 8, and its scope.

The same rules apply to `/backpacks` and `/backpacks/uhmwpe`. Each list counts its own bags.
A list with 21 to 30 bags has two more addresses.

| List | Full cards after the first 20 | Whole comparison table |
| --- | --- | --- |
| All backpacks | `/backpacks/page/2` | `/backpacks/compare` |
| UHMWPE backpacks | `/backpacks/uhmwpe/page/2` | `/backpacks/uhmwpe/compare` |

Without scripts the list links to both pages. Page 2 also has a link to each bag on page 1
under the bag's original fragment, so a shared link still reaches a bag that has moved.
With scripts, page 2 opens the single list at the named bag or, with no fragment, at bag 21.
The query travels with the link. Both pages use the list's canonical address in search.

When a list shrinks to 20 bags or fewer, its published extra addresses lead back to the list
with temporary redirects. A list of more than 30 bags still stops the build. The listing
budgets apply to each page, including the 14 kB limit above the cards or table.
