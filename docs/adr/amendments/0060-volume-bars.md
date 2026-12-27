# Amendment to ADR-0060: Volume bars

- **Status:** Accepted when the owner merges the pull request that carries this record
- **Amends:** [ADR-0060](../0060-combined-types.md), the charts of the lists it covers and of the fabric lists
- **Source:** The owner's request for "a horizontal bar (like the vertical bar for diff materials/weights) for expandable
  backpacks showing each available volume for that model", and their approval of the pictures on 27 Dec 2026

## Decision

1. On every weight chart, a bag that changes size has a level bar with a small mark at each of its other volumes. Its
   main mark, name, rank and weight per litre stay at the volume they use today.
2. A bag has one level bar, at the weight of its first version that changes size. The bar and its marks are part of the
   bag's one target. The build stops where another version of the bag has a different main volume, or the same weight
   with different other volumes: one bar could not be right for both.
3. The axes come from the main volumes only, so a large volume never squeezes the other bags. A bar that goes past the
   end of the axis stops at the plot's edge.
4. The omitted part of an axis starts no earlier than the last such volume before it. On `/backpacks` it is 45 to 65 L,
   which was 44 to 65 L.
5. No bag's name sits on a bar. The marks that newly touch another bag's marks were approved with the pictures, and the
   tests list each pair.
6. A build can hold a smaller stated volume, `compresses_to_l` ([units](../../units.md)). Only the chart shows it.
