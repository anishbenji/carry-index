# Amendment to ADR-0056: X-Pac by maker, ULTRA by maker, Polyester by maker

- **Status:** Accepted when the owner merges the pull request that carries this record
- **Amends:** [ADR-0056](../0056-addresses.md), table **Addresses**: three rows added. Nothing else in that record changes
- **Source:** the owner's decisions of 26 Dec 2026

## Decision

| Address | What it is | Basis |
|---|---|---|
| `/fabrics/x-pac-makers` | "X-Pac by maker": each maker's exact X-Pac fabrics and the bags they are on | Owner, 26 Dec |
| `/fabrics/ultra-makers` | "ULTRA by maker": the same for ULTRA | Owner, 26 Dec |
| `/fabrics/polyester-makers` | "Polyester by maker": the same for polyester, with the written notes on makers' own polyesters and their sources, as `/fabrics/nylon-makers` has. Added 29 Dec 2026 | Owner, 26 Dec (any fabric whose bags no longer fit its note, below) |

Each page belongs to its fabric's note, which links to each maker's section, as `/fabrics/nylon-makers` does for nylon.
The X-Pac and ULTRA pages are made from the catalogue, so they have no sources or date of their own.

Any other fabric whose bags no longer fit its note gets `/fabrics/<id>-makers` the same way, without a new decision. Each
one is a line in `MAKER_PAGES` and in `data/published-addresses.json`, never a switch by measured size.
