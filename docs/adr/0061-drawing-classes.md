# ADR-0061: Four drawing scales, set by a bag's longest side

- **Status:** Proposed (the owner agreed to it on 26 Dec 2026). Accepted when the owner merges the pull request that
  carries it.
- **Date:** 2026-12-26
- **Replaces:** the drawing scales of D237 (one per type and volume band), the wide-bag layout of D395, and the
  per-bag size approvals recorded in `LISTING_FIT` and `LISTING_ISO`
- **Amends:** the minimum drawing heights and shared type scales in the ADR-0060 amendments
  [hip packs](amendments/0060-hip-packs.md) (90 px), [totes and duffels](amendments/0060-totes-duffels.md) (75 px) and
  [weekenders](amendments/0060-weekenders.md) (75 px)
- **Source:** the owner's decisions of 26 Dec 2026

## Context

Each type and volume band had its own drawing scale, with exceptions for single bags. The same bag could be drawn at
different sizes on different pages, and "Sketch · to scale" did not say which scale.

## Decision

1. **Classes.** A bag's longest published side, height or width, picks its scale. Straps, tabs and pulls never count.
   Each class's limit is drawn 192 px long on lists. A bag over 80 cm stops the build. A bag that expands takes its
   class from the size its page opens on (owner, 27 Dec 2026). Its expanded drawing has the same scale, so it may pass
   the class's limit, and only the bag's own page shows it.

   | Class | Longest side | Grid square |
   |---|---|---|
   | Small | up to and including 30 cm | 5 cm / 2 in |
   | Medium | over 30, under 40 cm | 5 cm / 2 in |
   | Large | 40 to 60 cm, both included | 10 cm / 4 in |
   | Extra large | over 60, up to and including 80 cm | 10 cm / 4 in |

2. **Size.** The longest side is matched to the drawn body. Bags wider than tall need their body's drawn width, read by
   a person and checked by another model. There is no minimum height: small bags stay true to scale. A bag with no
   published size is drawn 160 px on its longest side, without lines, grid or scale label.
3. **Families.** Sizes of one product share the largest one's scale. One short list names the families that cross a
   limit. The owner may set a family's class there, with the reason. The first exception is the Orbitkey Daily Tote 16L
   and 21L, drawn in the medium class. A second list, by the owner's word only, names a bag drawn at another height than
   its published one, with that height: it sets the bag's class, scale and height line, the specs keep the published
   figure, and the page says how the bag is drawn. Its one bag is the HEIMPLANET Commuter Pack 18L, drawn rolled at
   about 475 mm (measured from the maker's photos) against a published 640 mm, so in the large class.
4. **Lists** use one zoom for every bag, so bags can be compared. It is 1 from 390 px wide up, and smaller only on
   narrower phones.
5. **Bag pages** draw a bag at 1.4 times its list size. Where that would not fit, the drawing is smaller, and its grid
   shrinks with it. On desktop only seven slings with long straps are smaller, at 1.16 to 1.38 times. On phones every
   bag can be: at 390 px an ordinary bag is 1.28 times its list size.
6. **Phone row.** Under 900 px a bag page shows all its views in one row that scrolls sideways, as lists do. Every
   drawing, with its lines and labels, can be seen whole. A soft shade marks an edge with more to see. The view switch
   goes.
7. **Angled view.** Its longest inked side equals the front's. Eight bags keep the size the owner approved, in one short
   table. Where a new bag's straps or handles stand differently in the two views, the bag itself is matched instead: it
   is as long in the angled view as in the front, each along its own long side, straps and handles left out. A second
   short table, `ISO_BODY_LENGTHS`, lists them with the bag's length in the angled view, read from the drawing file and
   checked by another model. A bag not listed there keeps the first rule, so no bag already on the site changes. In a phone row the angled view is at most 1.75 times as tall as the tallest other view; desktop is not
   limited.
8. **Grid.** The background squares are true to the drawing's scale. They become whole inches in imperial units; the
   drawing does not move. Open and packed views stay outside the scale, on plain ground.
9. **Caption.** "Sketch · □ 5 cm", or 10 cm, 2 in or 4 in, replaces "Sketch · to scale". Screen readers hear
   "to scale, 5 cm grid".
10. **Line weight.** Every view's lines, outline and detail together, average about 0.6 px wide at the size a list shows
    it, and never under 0.5 px. A thin drawing is thickened without changing its shapes.

## Consequences

- The scale and layout searches and their tables of exceptions go.
- A drawing's size no longer depends on which other bags are on the page.
- A new bag needs no size approval. One wider than tall needs its body width; a family that crosses a limit needs a row.
- Line weight is part of the drawing files and scales with them, so new drawings are drawn for the list size.
- Drawings whose proportions differ from the published size match its longest side. Their other side is off by as much
  as the drawing is.
- The squares behind an angled view are only a guide, because its size follows a rule.

## Why

One rule lets a reader compare any two bags in a class, and the grid shows the scale where classes differ. The 192 px
limit makes 10 cm exactly 64, 48, 32 or 24 px, so every grid square is whole pixels.
