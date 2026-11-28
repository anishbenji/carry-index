# The public site build (milestone 2, first slice)

`apps/web` builds Carry Journal as static HTML with no script (ADR-0015, static first), using the approach spike
PR 8 measured (`docs/spike/static-csp.md` on branch `spike/08-static-csp`): a plain Vite build plus a prerender
step, no Solid start mode, the stylesheet inlined (ADR-0018), one CSP hash set for every page.

## Pages

| Route | File in `apps/web/dist/client` | Shows |
| --- | --- | --- |
| `/uhmwpe-backpacks` | `uhmwpe-backpacks.html` | The UHMWPE section, laid out as the approved v29 mock: hero with counts and "What's on this page", the two fabric families, the weight-against-volume chart, one spec-sheet card per model (sketches, spec grid, builds), the full comparison table of every listed build, and the makers |
| `/` | `_redirects`: `/ /uhmwpe-backpacks 302` | A temporary redirect to the listing until there is a home page |
| `/bags/<slug>` | `bags/<slug>.html` | One bag: maker, name, its spec sheet (sketches and spec grid) and a table of its builds (weight, capacity, fabric) |
| `/drawings/<code>/sketch/<code>-sketch-{front,side}.svg` | same path | The committed line drawings the cards show, cleaned by the build |
| any other path | `404.html` | "Page not found", with a link to the listing |

The deployed Worker serves assets with `html_handling: "drop-trailing-slash"` and `not_found_handling: "404-page"`
(`packages/deploy/src/workers.ts`), so `uhmwpe-backpacks.html` and `bags/<slug>.html` are served at
`/uhmwpe-backpacks` and `/bags/<slug>` (ADR-0023), the forms with a trailing slash redirect there, and an unknown path
gets `404.html` with status 404. These are the only page names the gate's allow-list
accepts (`packages/deploy/src/allow-list.ts`).

## Data

Pages show only the public surface (`packages/deploy/public-surface.json`): a build is a `Bag` (`slug`, `name`,
`brand`, `weightGrams`, `capacityLitres`, `fabric`), and a bag page is a model's slug, name and maker plus its
builds.

1. `packages/pipeline/src/cli/export.ts` reads `data/brands.yaml`, `data/materials.yaml` and every
   `data/bags/<maker>/*.yaml` (`readCatalogue` in `src/catalogue.ts`). Stripping shapes read only the keys a `Bag`
   is made from; every build is then checked against the strict `bagSchema`, and the build stops on the first file
   that fails, naming it. A build's fabric is the listed fabric its shell materials belong to (a UHMWPE fibre is
   `uhmwpe`; otherwise the material's family). Builds marked `record: comparison` are left out, as README-data
   says they are listed nowhere.
2. It applies the section rule in `data/sections/uhmwpe-backpacks.yaml` for the listing (G2): a build is listed
   when its model's category is the rule's and every shell material has `in_uhmwpe_section.decision: in`. The rule
   text is matched as written, so a changed rule stops the build until the code applies it. Bag pages keep every
   build. The decision only filters; no page shows it, so the public surface is unchanged.
3. It writes the export atomically beside the build's output folder, `<outDir>.catalogue.json`
   (`apps/web/dist/client.catalogue.json` for the normal build), which the build reads once and removes (types
   `CatalogueExport` and `CatalogueModel` in `packages/schema`).
   `apps/web` reads that file; it imports schema and pipeline types only (the import ban, `bun run lint`).

## Layout (v29)

The pages follow `design/carry-journal-v29.html`, the local mock the owner approved (never committed: it mixes in
private records). Its layout, colours, type scale and section order are carried over; its photos, prices, owner
notes and scripts are not. Everything a page shows comes from the export; fixed copy (headings, short intros, the
fabric family notes) is in `src/pages.tsx`.

- `src/view.ts` works out the figures: counts and ranges for the hero, each model's ranges (weight, volume, grams per
  litre to one decimal), the card order (by each model's lightest build), and the comparison table's rows (every
  listed build, lightest first) with the lowest and highest weight and grams per litre marked `best` and `worst`.
  Weights show as whole grams (`formatGrams`, "1 150 g"), as v29 does.
- `src/chart.ts` lays out the chart at build time as inline SVG: axes rounded out to 5 L and 200 g steps, lines of
  equal grams per litre clipped to the plot, and v29's label rule (a label that would hit the edge, a model's main
  dot or an earlier label is cut with "…", the full name kept in a `<title>`), with text widths estimated at 7 px a
  character.
- Measurements carry the scripts slice's markup contract: `data-unit` (`g`, `l`, and `gpl` for grams per litre)
  and `data-v`; cards carry `data-build`, `data-weight-g`, `data-capacity-l`, `data-maker`, `data-fabric` (and
  `data-model`) inside `data-list="builds"`; the comparison table has `data-sortable`, `data-sort-key` and
  `data-sort-value`. The stylesheet follows the system theme and honours `:root[data-theme="light"|"dark"]`.
- Nav links to pages not built yet use planned ADR-0023 routes (`/fabrics/ultra`, `/fabrics/graflyte`); v29's
  "Fabric notes", "Compare fabrics" and "Glossary" have no fixed route and are left out.

## Drawings

`src/drawings.ts` maps each model slug to its drawing set under `drawings/` (git-tracked files only). At build start
`build/drawings.ts` reads the front and side views, drops the `<metadata>` element (a C2PA manifest in most) and its
namespace, refuses any file with a script, event handler, foreign content or a reference outside itself, and reads
the viewBox so each `<img>` has its size (no layout shift). The cleaned files ship at their repository paths, which
the gate's drawing row accepts. In dark mode the sketches are inverted with a CSS filter on the `<img>` (an HTML
element, so WebKit applies it).

## Build

`bun run build` runs `vite build` in `apps/web`, whose `staticSite` plugin first runs the export with Bun, so every
build makes its pages from a fresh export:

- The build inputs are `src/styles.css` and `src/scripts/controls.ts` (which dynamically imports `src/scripts/listing.ts`
  as a separate hashed island chunk). The `staticSite` plugin (`apps/web/build/static-site.ts`) loads
  `src/render.tsx` through a Vite module runner it sets up itself (`createRunnableDevEnvironment`, with nothing
  external), compiled by the Solid plugin for the server in its non-hydratable mode, and renders each page with
  `renderToString(..., { noScripts: true })`: no hydration keys, no Solid script.
- Every file the renderer loaded is passed to `addWatchFile`, so `moduleGraph` (`packages/deploy`) fails the build if
  the page code reached anything private, and lists those files in `dist/client.module-graph.json`. A module the
  runner loads outside the graph (a specifier built at run time, or a `data:` URL) fails the build unless
  `isBuiltin` from `node:module` accepts it as a Node built-in.
- The plugin takes the processed CSS out of the bundle, inlines it into every page, keeps only the allow-listed hashed
  script chunks (`controls` and `listing`, checking their edge-compressed sizes against ADR-0017's 8 KB content and
  15 KB listing budgets), and emits the pages, `_redirects` and `_headers` through the bundle, so the graph report
  lists each with its SHA-256. Any unexpected chunk with code fails the build.
- `build/site.ts` hashes every inline `<script>` and `<style>` of every page, fails unless all pages share one set,
  and writes `_headers` from `public/_headers` with the CSP line replaced. It supports an optional inline boot snippet
  (under 1 KB, `src/scripts/boot.ts`, allowed by SHA-256 hash) and an optional hashed same-origin module script
  (`script-src 'self' 'sha256-…'`), and fails if the stylesheet is over the 10 KB whole-site CSS budget at Cloudflare's
  edge compression levels.

## Small scripts (ADR-0015)

The interactive enhancements follow the static-first architecture (no framework runtime in the browser) and the markup
contract shared with the v29 page templates:

- **Inline boot snippet (`apps/web/src/scripts/boot.ts`)**: under 1 KB raw and compressed, runs in `<head>` before
  first paint with `localStorage` wrapped in `try/catch`. Applies `:root[data-theme="light"|"dark"]` when saved
  (omitting the attribute so `prefers-color-scheme` wins otherwise) and converts `<span data-unit="g|l|mm" data-v="…">`
  measurements when imperial units are saved.
- **Controls script (`apps/web/src/scripts/controls.ts` → `assets/controls-<hash8>.js`)**: reveals `[data-controls="prefs"]`
  (rendered with `hidden` in `apps/web/src/Controls.tsx` so pages with scripts off show no dead controls), wires theme
  and units toggles with `aria-pressed` state and `pageshow` bfcache sync, and schedules the listing island only on
  pages that contain `[data-list="builds"]` or `table[data-sortable]`.
- **Listing island (`apps/web/src/scripts/listing.ts` → `assets/listing-<hash8>.js`)**: loaded lazily on idle or first
  interaction. Reorders real DOM elements in `[data-list="builds"]`, filters by `data-maker` and `data-fabric`,
  announces result counts via `role="status"` (`aria-live="polite"`), and adds keyboard-accessible column sorting with
  `aria-sort` to `<table data-sortable>`.

Built HTML pages on `main` keep zero `<script>` tags until the v29 markup slice lands and wires `<PrefsControls />`,
`<ListingControls />`, `BOOT_SCRIPT` and `controls-*.js` into the page templates; `e2e/scripts.spec.ts` verifies the
built scripts against contract-compliant fixture HTML under the strict hash + `'self'` CSP.

The policy (today one style hash, no script):

```
default-src 'none'; script-src 'none'; style-src 'sha256-…'; img-src 'self'; base-uri 'none';
form-action 'none'; frame-ancestors 'none'
```

## Checks

- `bun run size`: two size-limit targets per built page, one gzip and one Brotli (the listing under 40 kB, each bag
  page and the 404 page under 14 kB, CSS included), measured again at Cloudflare's edge levels. The gate fails on a
  built page with no target, and `packages/checks/test/repo.test.ts` fails unless every page has both rows, so a new
  bag needs two rows in the root `package.json`. The JavaScript budgets have no file to measure: the build refuses
  any script chunk (`apps/web/test/static-site.test.ts`) and the e2e test asserts no page has a `<script>`.
- `node packages/deploy/src/bin.ts check apps/web/dist/client`: the deploy gate's schema check, seal and allow-list,
  canary and email scans, and headers. It does not run the build-graph check: `deploy` and `triggers` do, and since
  N2 they require `apps/web/dist/client.module-graph.json` for any site with pages or `assets/` files, with every
  page and asset listed at the sealed file's SHA-256.
- `bun run test:e2e` (`playwright.config.ts`, `e2e/site.spec.ts`): `e2e/serve.ts` seals the build with the gate's own
  `seal` and `PUBLIC_SITE` config into the system temp folder and serves it with `wrangler dev` on 127.0.0.1:8818.
  In light and dark, at desktop and phone sizes (Chromium): every page loads with no script, one `h1` and headings
  in order, with no console error or CSP violation; the 404 status and page; the `/` redirect (302) and the trailing-slash redirects; the
  security headers and a hash-only CSP; axe (WCAG 2.2 AA and best practices) on each template; the keyboard reaches
  every link in order with a visible focus ring; no sideways scroll at 320 px, also with the text size at 200%; both
  templates restore from the back/forward cache (in full Chromium launched without Playwright's
  `--disable-back-forward-cache`); the theme follows the system setting; pages are complete with scripts off.

## Not in this slice

The theme and units switches, sort and filter (slice C, against the markup contract above), the back and
three-quarter sketch views, the airline widget, the metrics beacon, a home page, fabric pages, about, sources,
sitemap and robots.txt. Theme follows the system setting only until slice C adds the switch.

v29 shows several things the public surface does not hold, so the pages leave them out: product photos, prices,
dimensions (and so v29's one-scale drawing sizes), each build's fabric name (such as ULTRA 200X), the structured,
ultralight and packable classes the chart colours by, laptop size, opening, country of manufacture, source links and
check dates, reviews and owner posts, launch coverage, and the makers' links.
