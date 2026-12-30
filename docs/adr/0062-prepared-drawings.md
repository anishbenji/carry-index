# ADR-0062: The site serves the committed drawing unchanged

- **Status:** Proposed (the owner chose this on 27 Dec 2026). Accepted when the owner merges the pull request that
  carries it.
- **Date:** 2026-12-27
- **Source:** the owner's decision of 27 Dec 2026

## Context

Every build turned each committed drawing into the smaller file the site serves: rounded to a grid where that
downloads smaller, its paths written as short relative steps, its frame trimmed to its ink. A browser test then painted
every served drawing beside its committed one, in twelve parts, on every pull request. Nearly all of that work repeated
the result of the day before.

## Decision

1. **Prepared once.** The import tool (`tools/drawings/prepare-cli.ts`) does that work when a drawing is imported. It
   paints the result beside the raw drawing and writes nothing if they differ by more than the old test allowed.
2. **Served unchanged.** This repository holds only the prepared file, and the build publishes its exact bytes.
3. **A row for each file.** `drawings/<set>/sketch/prepared.json` records what the prepared file no longer shows: the
   raw drawing's SHA-256 and frame, the grid, and the prepared file's own SHA-256. It is not published.
4. **Raw drawings are private.** They live in the raw store, a private repository, at `<set>/<same file name>`. A new raw
   drawing is pushed there before its pull request opens here.
5. **One way to prepare, and what runs when.**
   - *At import:* the tool picks the grid, compares every point, line width and size with the raw drawing, and paints
     the two. It writes a whole set or nothing.
   - *On every pull request, in public CI:* files and rows match one to one, each file is the one in its row, and it is
     fully prepared. CI cannot read the raw drawings, so it cannot see a drawing that was damaged and given a new row.
   - *Before a merge:* the director's merge check imports each changed set again, in full, from the raw store
     with the import tool on `main`, and refuses the pull request unless every file of the set is the same, byte for
     byte.
   - *Daily:* the director runs the same import over every set in a clean checkout. Any change git shows is a fault.
6. **Sharing pictures stay.** Those drawn from raw drawings keep their files until their card changes.
   `apps/web/build/sharing-from-raw.json` lists them, and entries are only removed.

## Consequences

- Drawings already on the site do not change: the switch must publish the same files, byte for byte. The one exception
  is the open view of the Allpa 42L, which browsers drew up to 0.07 of a unit off, where a drawing may be 0.05 off.
- **A merge made directly on GitHub skips the merge check.** Nothing on GitHub compares a drawing with its raw one, so a
  wrong drawing merged that way can be on the site until the next daily check finds it.
- Which grid downloads smaller can depend on the compressor in Bun, so a new Bun version may prepare an old drawing
  another way. The daily check shows it, and the drawing is prepared again.
- A pull request that changes the import tool, or a file it runs, is not checked by `main`'s copy of it. Its reviewers
  check every drawing with the new tool, and the owner merges it.
- The painted comparison is weaker on a drawing where even its smallest nudge, 0.003 of a unit, turns a pixel fully from
  white to black. No difference can be stronger than that, so there only the number of changed pixels decides, and a
  small, concentrated fault could pass. The open view of the Civic Access Pouch 0.5L is the one such drawing today. What
  remains there is the comparison of every point, line width and size, and the merge check's exact import.
- The raw drawings committed so far stay in this repository's public history.
- A change of line weight starts from the raw drawing and prepares it again.

## Rejected

- **Compare only changed drawings in the browser test.** The build would still prepare every drawing each time.
- **Keep them in the photos repository.** Every merge there publishes photos.
