# Fabric notes: research and sources

Research behind the fabric reference pages in `design/materials/v1/` (written 23 Oct 2026).

- `<page>.md`: one file per page. Each lists the research files it draws on, the editorial decisions and corrections, the open questions, and every source, numbered as on the page.
- `research/`: the full research notes, one file per area. Every fact in them has a source URL, opened on 23 Oct 2026.
  - `hub-tests.md`: denier, weaves, coatings, laminates, test methods, glossary terms.
  - `nylon-polyester.md`: nylon (A), polyester (B), coatings and PFAS rules (C).
  - `laminates.md`: X-Pac (A), ECOPAK (B), delamination (C).
  - `uhmwpe-ultra.md`: the UHMWPE fibre and Challenge ULTRA.
  - `uhmwpe-others.md`: Graflyte (A), Dyneema composites (B), woven UHMWPE, gridstops and ALPAKA's fabrics (C).
  - `BRIEF.md`: the rules every research thread followed.
  - `series-credit.md`: credit and links for u/strandedvariable's deep-dive series.
- `factcheck/`: the independent fact-check of the built pages, with the brief it followed.

The deep-dive posts guided which topics to cover. Nothing was copied from them: no text, no tables, no images.

## On the public site

The fabric notes pages are built from two files per sheet (`apps/web/build/notes.ts`):

- `articles/<id>.md`: the page's prose, ported on 28 Nov 2026 from the local mock pages in `design/materials/v1/` (`index`, the eight fabrics, `compare`, `glossary`). Format: `# Title`, a one-line subtitle, the lede, an optional at-a-glance list of `**Term:** value` items, then `## Heading {#anchor}` sections. Figures cite sources as `[^n]`.
- `<id>.md` (this folder): the research note. The site takes its numbered "Sources" list (what `[^n]` points at), its "Topic outline started from" credit and the date on its `Page:` line. Nothing else in it is published.

Pages: `index` at `/fabrics`, each fabric at `/fabrics/<id>`, `compare` at `/fabrics/compare`, `glossary` at `/glossary`. The hub's 107 sources are listed on `/sources`, because with them on the page it is over its 14 kB budget. Only these files are read, by name: `factcheck/`, `research/` and this README are never published. The Markdown subset the build accepts is described in `apps/web/src/markdown.ts`; any other construct (raw HTML, an image, a link that is not `https:` or same-origin relative), a reference past the last source, or a same-site link to a page or anchor the site does not build stops the build.
