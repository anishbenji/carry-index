# 0055: Bag types

**Decision.** Each bag has one type, decided by how it is built, whatever its maker calls it. It has at most two sub-styles, the main one first, and
the second only when the bag meets both definitions. Its ways to carry are those its maker documents.

The definitions and the rules for close calls are in [bag types](../bag-types.md). The values are in `packages/schema/src/bag-types.ts`.

**Why.** Lists, filters and charts compare like with like only when a name can't change where a bag sits. A second sub-style lets readers find a bag
under both ways people use it.
