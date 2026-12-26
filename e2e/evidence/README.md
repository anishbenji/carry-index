# Large-list evidence

Run `bun run build` and then `bun run evidence:large-list`. Record the tested commit, command,
passes and failures for each of the four projects, and 21-bag HTML and CSS sizes from real bags (below) in the PR body.
Report gzip levels 8 and 9 and Brotli qualities 4 and 11. HTML must be at most 39,999 bytes
and CSS must be under 10,000 bytes.

## When fresh evidence is required

Reviewers should require a fresh run for changes to any of these paths or conditions.

- Pagination and listing scripts in `apps/web/build/later-cards.ts`, `apps/web/src/scripts/**`,
  `packages/deploy/src/card-tree.ts` or `apps/web/test/large-site/**`.
- Rendering and routes in `apps/web/build/site.ts`, `apps/web/build/static-site.ts`,
  `apps/web/src/BackpacksPage.tsx`, `apps/web/src/Card.tsx` or `apps/web/src/routes.ts`.
- Styles and drawings in `apps/web/src/styles.css`, `apps/web/build/drawings.ts`,
  `apps/web/src/drawings.ts`, `apps/web/src/drawing-scale.ts` or `drawings/**`.
- Build settings or dependencies in `apps/web/vite.config.ts`, `package.json` or `bun.lock`.
- Catalogue and pipeline inputs in `packages/pipeline/**`, `packages/schema/**`,
  `data/bags/**` or `data/materials.yaml`. The synthetic site uses real data and drawings.
- Any other change under `apps/web/src/` or `apps/web/build/` unless the reviewer can rule out
  an effect on listing pages. When in doubt, require evidence.

The numbered-page evidence builds 21, 40, 41 and 61 backpacks once each. It prints the larger gzip
and Brotli measurements for both lists, every page and each comparison, and counts the header
rules. The bags it adds are made up and have one version each, so its pages are smaller than a real
list of the same length: read it as evidence of how the pages work. For sizes, build with real bags
moved into the list (`apps/web/test/uhmwpe-export.ts`, checked by `apps/web/test/fabrics-budget.test.ts`).
Keep these builds in this on-demand suite. The default suite checks the published lists themselves,
at whatever size they are (`e2e/published-lists.spec.ts`).
`combined.spec.ts` builds a combined list of 23 and of 40 synthetic bags and checks the same limits, the Type filter, the
sort, old links, failed downloads, printing and pages without scripts.
`scroll-up.spec.ts` scrolls up from the chart of two published lists in WebKit, where the page once sent the reader back down.

`chart-link.spec.ts` follows the "Chart on page 1" link on the published list in Chromium and WebKit.
