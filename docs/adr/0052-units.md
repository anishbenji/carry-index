# ADR-0052: Units: volume, laptop size and prices are never switched

- **Status:** Accepted (owner, 13 Nov 2026; F-3 and F-5, 30 Nov 2026); recorded in the repository 30 Nov 2026
- **Date:** 2026-11-30
- **Source:** the owner's units rules, agreed 13 Nov 2026 in the project document `claude/units.md` (rule 5, quoted
  below; rules 1 to 7 and the rounding table copied into `docs/units.md` word for word on 30 Nov 2026), and the
  owner's site-audit rulings of 30 Nov 2026: F-5 (site audit row 0.19, volume) and F-3 (chart reference values)

## Context

The site has a metric and an imperial view. The owner agreed seven units rules and a rounding table on 13 Nov 2026,
and the v29 mock followed them. The rules lived only in a project document outside the repository, so nothing an
agent reads or CI runs could hold the production port to them. The port added a cubic-inch conversion for volume,
against rule 5: in imperial the listing read "Twelve backpacks from seven brands, 1343 cu in to 2075 cu in", and
every card, the comparison table and the bag pages showed cubic inches, while the chart's volume axis stayed in
litres.

## Decision

1. The reader-facing units rules live in [`docs/units.md`](../units.md), linked from `AGENTS.md`. The site follows
   them; a change to a rule needs a new record the owner accepts.
2. Rule 5, in the owner's words: *"Not switched: volume (litres), laptop size (inches), prices."* Volume reads in
   litres in both unit systems, wherever it appears: hero sentences, cards, tables, bag pages, sort labels and the
   chart.
3. Rules 1 to 4, 6 and 7 and the rounding table are in `docs/units.md`, copied word for word from the owner's
   document on 30 Nov 2026, beside a table of what the site does for each measure.
4. F-3, in the owner's words of 30 Nov 2026: chart reference values are round in the unit shown. It is applied by
   the chart branch (site audit row 0.18, with F-4), which draws the imperial view's own lines at the owner's list of
   whole litres per pound; this record does not change the chart, whose imperial view labels the gram lines in
   litres per pound (7.6 to 30.2 L/lb) until then.

## Consequences

- The scripts have no volume unit: `formatImperial` and the boot snippet carry no litre conversion, and volume spans
  carry no `data-unit`. Dropping in-browser conversions makes room for rule 7's United States time-zone pattern while
  keeping the full snippet under its 1 KB budget (996 bytes with the controls path, against ADR-0051's 994 bytes).
- The title block's imperial units line reads "litres · pounds".
- The units audit of 30 Nov 2026 against all seven rules is in the pull request that copied them; its fixes: the
  publish export carries the maker's own imperial figures (rule 1), each conversion note shows only in the system
  where the figure is ours (rule 2), a units switch never reorders the comparison table (rule 3), the default is
  imperial in a United States time zone and a choice of metric is saved too (rule 7). F-3 is applied by the
  chart branch (0.18).
- Enforced by unit tests (no volume case; every volume reads the same in both units), an end-to-end test on the
  built listing and a bag page in imperial, and a built-page rule (`findCubicInches` in `packages/checks`, run over
  every built page by `bun run size` after the build) that fails `cu in`, `cu. in`, `in³` or `cubic inch` anywhere in
  a built page.

## Why

The bag community gives pack volume in litres whichever system it uses; a cubic-inch figure is one nobody compares
against. Writing the rules into the repository, with tests that fail when a rule is broken, stops the next port or
refactor from losing them again.
