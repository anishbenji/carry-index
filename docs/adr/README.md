# Architecture decision records

One record per entry in [`docs/brief/decisions.md`](../brief/decisions.md), in the same order, plus two records
from the 25 Nov setup interview (0044, 0045) whose entries in the log are pending. A decision
changes only by a new record that supersedes the old one, never by editing it. Records marked provisional are
confirmed or reversed with measured numbers: at the spike's Thursday gate (26 Nov 2026), or, for ADR-0020, with
the build's JPEG XL measurement.

| ADR | Decision | Entry | Status |
|---|---|---|---|
| [0001](0001-no-airline-pages.md) | No page per airline | A4 | Accepted |
| [0002](0002-effect-pipeline.md) | Effect deferred for v1 | A13 | Deferred |
| [0003](0003-private-app-name.md) | The private app is called Kit Watch | B4 | Accepted |
| [0004](0004-combined-system.md) | One system: private side, public side, one reviewed publish step | Combined system | Accepted |
| [0005](0005-solid-2.md) | Solid 2 for both apps, built with a director thread in T3 Code | Stack | Accepted |
| [0006](0006-public-name-domain.md) | Public name Carry Journal on carryjournal.com | N12 | Accepted |
| [0007](0007-one-public-repo.md) | One public repository for both apps | B1 / A1 | Accepted |
| [0008](0008-byline.md) | Reviews and articles carry the owner's real name | B8a | Accepted |
| [0009](0009-no-affiliate-links.md) | No affiliate links at launch | B8b | Accepted |
| [0010](0010-launch-order.md) | Launch the UHMWPE backpack section first | A9 | Accepted |
| [0011](0011-release-1.md) | Release 1 scope and date: Saturday 28 Nov 2026 | N10 | Accepted |
| [0012](0012-go-live-saturday.md) | Go live on Saturday with unchecked airlines marked | N11 | Accepted |
| [0013](0013-photos-at-launch.md) | Photos only with the brand's permission | A6 | Accepted |
| [Amends 0013](amendments/0013-own-photos.md) | Photos the owner took need no maker permission | A6 | Accepted (owner, 2026-12-19) |
| [0014](0014-free-tier.md) | Stay on Cloudflare free tiers | B10 / A8 | Accepted |
| [0015](0015-static-first.md) | Static first: no framework script on content pages | N1 | Accepted, provisional |
| [0016](0016-navigation.md) | Document navigation only on the public site | A10 | Accepted |
| [0017](0017-budgets.md) | Performance budgets are failing CI checks | N2 | Accepted |
| [0018](0018-inline-css.md) | Inline the site stylesheet while it stays small | N3 | Accepted, provisional |
| [0019](0019-system-fonts.md) | System fonts only at launch | N4 | Superseded by [0050](0050-brand-font.md) |
| [0020](0020-jpeg-xl.md) | Test JPEG XL against AVIF | N5 | Accepted, provisional |
| [0021](0021-no-view-transitions.md) | No animated page transitions in Release 1 | N6 | Accepted |
| [0022](0022-no-public-service-worker.md) | No service worker on the public site | N7 | Accepted |
| [0023](0023-urls.md) | Public URL scheme | A3 | Superseded in part by [0053](0053-item-addresses.md), then in full by [0056](0056-addresses.md) |
| [0024](0024-compare-page.md) | Compare page ships after Release 1 | Compare page | Accepted |
| [0025](0025-no-public-search.md) | No search on the public site at launch | N8 | Accepted |
| [0026](0026-performance-page.md) | Public performance page from day one | A5 | Accepted |
| [0027](0027-browser-floor.md) | Browser floor: Baseline Widely available | N9 | Accepted |
| [0028](0028-router.md) | Solid Router 2.0 for the private app | A2 | Accepted |
| [0029](0029-source-maps.md) | Source maps stay private | A7 | Accepted |
| [0030](0030-uptime-monitor.md) | One free external uptime monitor | A11 | Accepted |
| [0031](0031-no-web-analytics.md) | Cloudflare Web Analytics stays off | A12 | Accepted |
| [0032](0032-airline-checker-format.md) | The airline checker keeps its own format | A14 | Accepted |
| [0033](0033-no-submissions.md) | No user submissions; corrections by issue or email alias | A15 | Accepted |
| [Amends 0033](amendments/0033-corrections-by-email.md) | A correction opens an email to the public alias, not a GitHub issue | D202 | Proposed |
| [0034](0034-stale-data.md) | Stale-data flags: 60 days for airlines, 180 for bag specs | Stale-data flag | Accepted |
| [0035](0035-metrics-beacon.md) | First-party metrics beacon from launch day | Metrics beacon timing | Accepted |
| [0036](0036-private-hostname.md) | Kit Watch at kit.carryjournal.com behind Access | B2 | Accepted |
| [0037](0037-sign-in.md) | Sign-in through Cloudflare Access | B3 | Accepted |
| [0038](0038-medicine-data.md) | Medicine data stays out of the new app | B5 | Accepted |
| [0039](0039-people-as-roles.md) | Other people are stored as roles, never names | B6 | Accepted |
| [0040](0040-debrief-private.md) | Debrief answers start private | B7 | Accepted |
| [0041](0041-launch-without-review.md) | The public index launches without a first review | B9 | Accepted |
| [0042](0042-offline-logging-later.md) | Offline carry logging follows the first journal release | B11 | Accepted |
| [0043](0043-media-storage.md) | Only chosen photos and videos are uploaded | B12 | Accepted |
| [0044](0044-licences.md) | Licences for code, data, drawings and writing | setup 2026-11-25 | Accepted |
| [0045](0045-pre-launch-deploys.md) | Merges deploy to workers.dev before go-live, not indexed | setup 2026-11-25 | Accepted |

## Accepted at the spike gate (2026-11-28)

The owner accepted each at the spike gate on 2026-11-28. ADR-0048, first accepted by the director overnight under
the user's instruction, was confirmed by the owner on 2026-11-28 with an amendment (owner devices only; Claude's
published addresses only); the evidence is
in [`docs/spike/results.md`](../spike/results.md). Each amendment now applies to the ADR it amends.

| Record | Proposal | Status |
|---|---|---|
| [0046](0046-public-site-delivery.md) | The public Worker is assets-only; the beacon is its own Worker | Accepted (owner, spike gate, 2026-11-28) |
| [0047](0047-toolchain.md) | Toolchain: TypeScript 7, Biome, Vitest, Bun workspaces | Accepted (owner, spike gate, 2026-11-28) |
| [0048](0048-mcp-authorization.md) | MCP authorization for Kit Watch | Accepted (owner, 2026-11-28, with the device-only and Anthropic-addresses amendment) |
| [Amends 0014](amendments/0014-spike-results.md) | R2 card question: not confirmed; the dashboard look settles it | Accepted (owner, spike gate, 2026-11-28) |
| [Amends 0015](amendments/0015-spike-results.md) | Confirm static first, built with the fallback; page data never in an inline script | Accepted (owner, spike gate, 2026-11-28) |
| [Amends 0015](amendments/0015-page-scripts.md) | Each kind of page loads its own small script, so the CSP allows a third inline boot snippet | Accepted (owner, 2026-12-11) |
| [Amends 0015](amendments/0015-home-script.md) | Home loads its own small script, so the CSP allows a fourth inline boot snippet | Accepted (owner, 2026-12-19) |
| [Amends 0017](amendments/0017-spike-results.md) | The size gate counts inline scripts per page; budgets unchanged | Accepted (owner, spike gate, 2026-11-28) |
| [Amends 0018](amendments/0018-spike-results.md) | Confirm inlined CSS; one build-time CSP hash set for the whole site | Accepted (owner, spike gate, 2026-11-28) |
| [Amends 0020](amendments/0020-spike-results.md) | No JPEG XL numbers from the spike; nothing to decide at the gate | Accepted (owner, spike gate, 2026-11-28) |
| [Amends 0029](amendments/0029-spike-results.md) | Source maps: CI artifacts stay the fallback | Accepted (owner, spike gate, 2026-11-28) |
| [Amends 0036](amendments/0036-spike-results.md) | One Kit Watch Worker for the app host and the MCP host | Accepted (owner, spike gate, 2026-11-28) |
| [Amends 0037](amendments/0037-spike-results.md) | How the Worker verifies the Access token; one owner-only policy | Accepted (owner, spike gate, 2026-11-28) |
| [Amends 0045](amendments/0045-spike-results.md) | Host-scoped `noindex` works locally; confirm at the edge | Accepted (owner, spike gate, 2026-11-28) |

## Accepted by the user, 26 Nov 2026 (privacy wall and deploy design)

| Record | Decision | Status |
|---|---|---|
| [0049](0049-privacy-wall-seal.md) | Privacy wall: seal, not scan | Accepted (user, 2026-11-26) |
| [0050](0050-brand-font.md) | Brand font: Archivo, one self-hosted file (supersedes 0019, amends 0017's "0 KB of web fonts"; its font preload amended below) | Accepted (owner, 2026-11-29) |
| [0051](0051-controls-after-paint.md) | The controls script loads after first paint; image-led pages count only the LCP image before LCP (amends the reading of 0017's row) | Accepted (owner, decision D-4, 2026-11-30) |
| [Amends 0045](amendments/0045-github-actions-deploys.md) | Deploys run in GitHub Actions, not Workers Builds | Accepted (user, 2026-11-26) |
| [Amends 0045](amendments/0045-no-edge-previews.md) | No edge previews before merge on Saturday; previews in 1.1 on a separate Worker | Accepted (user, 2026-11-26) |
| [Amends 0026](amendments/0026-scheduled-rebuild.md) | `/performance` rebuilt by a daily scheduled deploy run | Accepted (user, 2026-11-26) |
| [Amends 0011](amendments/0011-kit-import.md) | Kit Watch's real import waits for the Kit minimum; may move to 1.1 | Accepted (user, 2026-11-26) |
| [Amends 0004](amendments/0004-publish-review.md) | A publish is reviewed inside Kit Watch before push; the PR is a second look | Accepted (user, 2026-11-26) |

## Accepted by the owner, 1 Dec 2026

| Record | Decision | Status |
|---|---|---|
| [Amends 0050](amendments/0050-no-font-preload.md) | No page preloads the brand font; budgets unchanged | Accepted (owner, 2026-12-01) |

## Accepted by the owner, 3 Dec 2026

| Record | Decision | Status |
|---|---|---|
| [Amends 0017](amendments/0017-lighthouse-readings.md) | How the Lighthouse gate reads three budgets: requests before LCP as those the largest paint needs, LCP minus TTFB unthrottled, the median run as Lighthouse CI's representative run; no number changes; ADR-0051's "nothing else before LCP" asserted by the end-to-end tests on Slow 4G | Accepted (owner, Option A, 2026-12-03) |

## Proposed, pending the owner

| Record | Proposal | Status |
|---|---|---|
| [Amends 0051](amendments/0051-controls-import.md) | The boot snippet loads the controls module with `import()`, so the CSP can enforce `trusted-types 'none'`; timing and request counts unchanged | Proposed (2026-12-02, pending owner acceptance with #49) |
| [Amends 0018](amendments/0018-policy-by-section.md) | One CSP hash set for bag pages, one for every other page, and a fixed policy with no hash for files, in place of one hash set for the whole site | Accepted (owner, 2026-12-24) |
| [Amends 0017](amendments/0017-two-speed-budgets-warn.md) | LCP minus TTFB under 100 ms on text-led pages and 0 ms total blocking time on content pages warn on pull requests whose built site and serving config match base, on pushes to `main` and on live deploys, and fail as today whenever the site or serving config differs or base cannot be compared (the pull-request part is amended by the next row); no number changes and every other check still fails everywhere | Proposed (2026-12-07; accepted when the owner merges the PR that carries it) |
| [Amends 0017](amendments/0017-speed-budgets-page-by-page.md) | On a pull request, those two budgets warn only for a measured page whose loaded files across all three runs, `_redirects`, serving config and `_headers` (apart from shared CSP `'sha256-…'` hashes) match base, and fail as today for any changed page or when base cannot be compared | Proposed (2026-12-08; accepted when the owner merges the PR that carries it) |
| [Amends 0017](amendments/0017-empty-redirects.md) | In that comparison, a `_redirects` file that is empty on both sides matches; a missing one still fails as today, and no budget number changes | Proposed (owner approved, 2026-12-12; accepted when the owner merges the PR that carries it) |
| [Amends 0017](amendments/0017-speed-budgets-compare-base.md) | On a pull request, a changed page that fails a warnable speed budget (text-led LCP minus TTFB or content-page blocking time) runs five alternating paired rounds against the built base commit within a 15-minute deadline and fails only if the PR median misses the budget and is more than 20 ms above base; errors, new pages and every other budget still fail from the first pass | Proposed (owner approved, 2026-12-13; accepted when the owner merges the PR that carries it) |
| [Amends 0017](amendments/0017-live-server-response.md) | In `deploy-public`'s live check only (after a deploy and on the daily run), a page's server response passes when at least two of its three runs answer in under 100 ms and all three in under 500 ms; every other budget is still judged on the representative run, and pull requests and `main`'s local build are unchanged | Proposed (owner approved the plan, 2026-12-09; accepted when the owner merges the PR that carries it); replaced in part by [0017-live-server-response-cache.md](amendments/0017-live-server-response-cache.md) |
| [Amends 0017](amendments/0017-live-server-response-cache.md) | In `deploy-public`'s live check only (after a deploy and on the daily run), a page's server response fails on fewer than two cached loads (`cf-cache-status: HIT`), any load of 500 ms or more, or other than three valid readings, and warns when fewer than two loads are under 100 ms; pull requests and `main`'s local build still fail at 100 ms on the representative run | Accepted when the owner merges the pull request that carries this record. Replaced in part by [the stall rule](amendments/0017-live-server-response-stalls.md) |
| [Amends 0017](amendments/0017-live-blocking-middle.md) | The live check judges total blocking time on the middle value of a page's three loads. One slow load passes; two still fail, or warn on content pages. The 50 ms budget stays the same. | Owner approved (2026-12-19) |
| [Amends 0017](amendments/0017-live-server-response-stalls.md) | The live check requires at least two of three loads under 500 ms. One stall warns. The cache and 100 ms rules stay the same. | Owner approved (2026-12-18) |
| [Amends 0017](amendments/0017-content-blocking-time.md) | Lab total blocking time on content pages is under 50 ms, the listing's budget, instead of 0 ms; when it warns instead of failing, the listing's budget and every other budget are unchanged | Proposed (owner chose it, 2026-12-09; accepted when the owner merges the PR that carries it) |
| [Amends 0017](amendments/0017-speed-check.md) | Trace-based speed check (`< 85` text, `< 300` photo, `< 50 ms` blocking at 4×) and 1-run PR Lighthouse, rolled out in two pull requests: shadow run with warnings only first, then the switch-over once 25 PRs and 10 AWS runs met every mark (checked 15 Dec 2026): the speed check fails pull requests and `main`, Lighthouse runs once there, and the base-branch build is gone | Accepted (owner approved 1a, 2a, 3a, 4a on 2026-12-13; enforced from pull request 2) |
| [Amends 0017](amendments/0017-one-run-score.md) | On pull requests and `main`, the Performance budget of 95 applies to Lighthouse's score without its blocking-time part, which the speed check judges; the live check keeps the full score | Proposed (2026-12-21) |
| [Amends 0035, 0011, 0026 and 0017](amendments/0035-launch-without-beacon.md) | The site launches without the metrics beacon; it is measured again from 10 January 2027 and built only if no page gets slower to load or to use | Proposed (owner approved, 2026-12-13; accepted when the owner merges the PR that carries it) |
| [Amends 0017](amendments/0017-gallery-photos.md) | The live speed check judges the first bag page with photos by its text: LCP minus TTFB warns from 100 ms and fails from 300 ms | Accepted (owner, 2026-12-13) |
| [Amends 0051](amendments/0051-gallery-photos.md) | A bag's own lazy gallery photos, placed after both sketches, may start before the largest paint | Accepted (owner, 2026-12-13) |
| [Amends 0051](amendments/0051-lazy-drawings.md) | A bag's own lazy back and ¾ drawings, placed after the front and side ones, may start before the largest paint | Accepted (owner, 2026-12-14) |
| [Amends 0049](amendments/0049-no-empty-deploys.md) | A push or daily run whose build already is the live site deploys nothing; the public deploy token also reaches one read-only compare step of the gate | Proposed (owner approved the plan, 2026-12-07; accepted when the owner merges it) |
| [Amends 0047](amendments/0047-package-versions.md) | Vitest 5.1.2; one installed Wrangler, 4.168.0; `wrangler`, `vite` and `@types/bun` moved by hand | Proposed; accepted when the owner merges the pull request that carries it |
| [Amends 0047](amendments/0047-unused-packages.md) | Nine package entries nothing uses are removed; `wrangler` is declared once, at the root | Proposed; accepted when the owner merges the pull request that carries it |

## Recorded from the owner's earlier decisions

| Record | Decision | Status |
|---|---|---|
| [0052](0052-units.md) | Units: volume, laptop size and prices are never switched; the rules live in `docs/units.md`; chart reference values are round in the unit shown | Accepted (owner, 2026-11-13 and 2026-11-30); recorded 2026-11-30 |
| [Amends 0052](amendments/0052-makers-figure.md) | Where a maker's two figures are too far apart, the page also says what the maker prints | Accepted (owner, 2026-12-30) |

## Accepted by the owner, 4 Dec 2026 (the restructure)

| Record | Decision | Status |
|---|---|---|
| [0053](0053-item-addresses.md) | Items at `/gear/<slug>`, listings at the top level, collections at `/collections/<slug>`; 301s from one tracked list; filtered links painted filtered; slim listing cards with fetched detail (supersedes 0023 in part) | Superseded in full by [0056](0056-addresses.md) on 2026-12-08 (was: Accepted, owner, R1 b, R2 e, R3 a+, 2026-12-04) |
| [0054](0054-category-model.md) | One category per model with style and carry-mode tags; collections replace sections; declared depth of record; volume forms, the smallest driving sort and fit; Zod 4 stays | Accepted (owner, R4 a, R5 a, R6, 2026-12-04); decision 1 superseded by [0055](0055-bag-types.md), 2 and 3 by [0056](0056-addresses.md) |
| [Amends 0054](amendments/0054-coverage-levels.md) | A short description at every depth of record; drawings stand in where a maker does not permit photos | Proposed |
| [Amends 0054](amendments/0054-mixed-status.md) | A limited or discontinued status belongs to the version it is true of; ranges, weight ranks and best marks cover the versions on sale | Accepted (owner, 2026-12-23) |
| [Amends 0054](amendments/0054-opening-version.md) | A bag opens on a regular version still on sale before a limited edition or a discontinued one | Accepted (owner, 2026-12-27) |
| [Amends 0054](amendments/0054-home-line-up.md) | The home page shows nine bags on sale from nine makers; the EDX leaves it | Accepted (owner, 2026-12-25) |
| [Amends 0054](amendments/0054-drawings-per-version.md) | A version that looks different, or the larger size of an expanding bag, may have its own drawings; both sizes at one scale | Accepted (owner, 2026-12-25) |
| [Amends 0054](amendments/0054-drawing-states.md) | A bag with one version may also be drawn in other states, such as worn as a backpack; only its own page shows them, with no size printed | Proposed |
| [Amends 0017](amendments/0017-route-type-budgets.md) | Size budgets by route type, judged per page; combined rows retired; per-file drawing cap; table in `packages/deploy/route-budgets.json` | Accepted (owner, R7 a, 2026-12-04); its addresses amended by [0056](0056-addresses.md); bag detail HTML amended by [bag-page-limit](amendments/0017-bag-page-limit.md); listing HTML amended by [list-page-limit](amendments/0017-list-page-limit.md) |
| [Amends 0017](amendments/0017-chart-data-per-page.md) | Weight chart data is limited to 14,000 bytes for each page, no longer added up across charts; each chart page has one data file, checked | Accepted (owner, 2026-12-24) |
| [Amends 0017](amendments/0017-bag-page-limit.md) | Bag detail pages (`/bags/<slug>`) move to their own `bag` route type with a 16,000-byte compressed HTML limit; every other route keeps its limit | Accepted (owner, 2026-12-20); replaced by [two-page-limits](amendments/0017-two-page-limits.md) |
| [Amends 0017](amendments/0017-list-page-limit.md) | The five listing route types drop the 90% early stop and hold each page to 39,999 compressed bytes (still under 40 KB), keeping 20 full cards in HTML | Accepted (owner, 2026-12-20) |
| [Amends 0017](amendments/0017-nylon-makers-limit.md) | `/fabrics/nylon-makers` gets its own route type with an 18,000-byte compressed HTML limit; every other fabric page keeps 14,000 | Proposed (28 Dec 2026); accepted when the owner merges it; replaced by [two-page-limits](amendments/0017-two-page-limits.md) |
| [Amends 0017](amendments/0017-two-page-limits.md) | Two page size limits: 39,999 bytes for list pages, `/bags` included, and 18,000 bytes for every other page | Decided by the owner, 2026-12-29; accepted when the owner merges it |

## Accepted by the owner, 8 Dec 2026 (bag types and addresses)

| Record | Decision | Status |
|---|---|---|
| [0055](0055-bag-types.md) | Bag types by construction: sixteen types, at most one sub-style and carry modes the maker documents (decided by the owner, 7 Dec); `waist`, what counts as `hand`, empty modes for organisers and the sub-style definitions (accepted with the record). Supersedes 0054 decision 1 | Accepted (owner, 2026-12-08, by merging #88; with 0056); decision 2 and part of 10 superseded by [0057](0057-two-sub-styles.md) |
| [0056](0056-addresses.md) | Public addresses: `/bags/<slug>`, small types as sections of `/bags`, a short address for each type with a live bag, links for every filter, a few filter results rendered as static pages, `/uhmwpe-backpacks` redirected, no `/collections/` pages, `/gear/<item>`, `/edc` and `/travel` reserved (decided by the owner, 7 and 8 Dec); `/backpacks/uhmwpe` and what readers can rely on (accepted with the record). Supersedes 0023 and 0053 in full, and 0054 decisions 2 and 3 | Accepted (owner, 2026-12-08, by merging #88; with 0055) |
| [Amends 0056](amendments/0056-large-lists.md) | `/backpacks` with more than 20 bags holds 20 full cards in its HTML and builds the others, up to 30, from data files of the same build; the build refuses a 21st published bag until readers without JavaScript have a second page and a comparison page | Proposed |
| [Amends 0056](amendments/0056-bags-filter-on-open.md) | `/bags` applies the filters and sort in its address as it opens: everything below the title stays out of sight until they are applied, for at most five seconds, and the button remains only when the scripts come later | Proposed (decided by the owner, 2026-12-25; accepted by merging its pull request) |
| [Amends 0056](amendments/0056-bags-numbered-pages.md) | `/bags` lists up to 200 bags a page, at `/bags/page/<n>` after the first; its filters and sorts still cover every bag, and each page may be 39,999 B (36,000 B until [two-page-limits](amendments/0017-two-page-limits.md)) | Proposed (decided by the owner, 2026-12-28; accepted by merging its pull request) |
| [Amends 0056](amendments/0056-backpack-fallbacks.md) | Each backpack list with 21 to 30 bags has a second page of cards and a full comparison for readers without JavaScript | Proposed |
| [Amends 0056](amendments/0056-journal-list.md) | `/journal` lists every journal post, newest first, from the first post on | Accepted when the owner merges the pull request that carries it |
| [0057](0057-two-sub-styles.md) | One or two sub-styles per bag, the main one first; a second needs published evidence or the owner's decision. Supersedes 0055 decision 2 and part of 10 | Accepted when the owner merges the pull request that carries it |
| [0059](0059-photo-storage.md) | Photos live in a private repository and their own assets-only Worker at `/photos/*`; this repository holds only names, credits and hashes; no real Kit Watch data in the account until it is kept apart from the deploy tokens | Proposed |
| [Amends 0059](amendments/0059-own-photos.md) | Approval, upload and withdrawal of the owner’s photos | Accepted (owner, 2026-12-19) |
| [0060](0060-combined-types.md) | Slings and crossbodies share `/slings`. Amends 0056 | Accepted when the owner merges the pull request that carries it |
| [0061](0061-drawing-classes.md) | Four drawing scales, set by a bag's longest side, over squares true to scale. Amends 0060 | Accepted when the owner merges the pull request that carries it |
| [Amends 0061](amendments/0061-opening-size.md) | A bag that expands is classed by the size its page opens on; its expanded drawing keeps that scale | Accepted when the owner merges the pull request that carries it |
| [0062](0062-prepared-drawings.md) | The site serves the committed drawing unchanged; raw drawings are kept in a private repository | Accepted when the owner merges the pull request that carries it |
| [Amends 0062](amendments/0062-drawing-measures.md) | What a person measured in a set's drawings is in a file beside them; decisions stay in code | Accepted when the owner merges the pull request that carries it |
| [Amends 0056](amendments/0056-fabric-pages.md) | Fabric backpack pages come from one table, and every list has 20 bags a page | Draft, owner approved |
| [Amends 0060](amendments/0060-numbered-pages.md) | A combined list of more than 20 bags has numbered pages of 20 and a comparison page | Proposed |
| [Amends 0060](amendments/0060-pouches.md) | `/pouches` lists pouches from the first live pouch | Accepted when the owner merges the pull request that carries it |
| [Amends 0056](amendments/0056-wash-bags.md) | The wash bags' short address is `/wash-bags`, in place of `/dopp-kits` | Accepted when the owner merges the pull request that carries it |
| [Amends 0056](amendments/0056-fabrics-by-maker.md) | `/fabrics/x-pac-makers`, `/fabrics/ultra-makers` and `/fabrics/polyester-makers` list each maker's exact fabrics and the bags on them; any fabric whose bags outgrow its note gets the same | Accepted when the owner merges the pull request that carries it |
| [Amends 0056](amendments/0056-nylon-by-maker.md) | `/fabrics/nylon-makers` lists the nylons each maker uses; links to the 28 sources that moved there open the top of `/fabrics/nylon` | Accepted when the owner merges the pull request that carries it |
| [Amends 0060](amendments/0060-totes-duffels.md) | `/totes` lists totes and `/duffels` duffels, each with a weight chart; duffel drawings may be 75 px high; the Crossbodies heading on `/bags` leads to `/slings` | Accepted when the owner merges the pull request that carries it |
| [Amends 0060](amendments/0060-pouches-chart.md) | `/pouches` has the interactive weight chart, with the axes and guides of `/slings`; the still chart is retired | Accepted when the owner merges the pull request that carries it |
| [Amends 0060](amendments/0060-home-counts.md) | The home page counts totes and duffels too; the footer stays as it is | Accepted when the owner merges the pull request that carries it |
| [Amends 0060](amendments/0060-hip-packs.md) | Hip packs are listed on `/slings` with a Type choice; their drawings may be 90 px high | Accepted when the owner merges the pull request that carries it |
| [Amends 0060](amendments/0060-weekenders.md) | Weekenders are listed on `/duffels` with a Type choice; their drawings may be 75 px high; a half-height graph holds up to 13 bags | Accepted when the owner merges the pull request that carries it |
| [Amends 0060](amendments/0060-volume-bars.md) | Weight charts show each volume of a bag that changes size, joined by a level bar | Accepted when the owner merges the pull request that carries it |
| [Amends 0056](amendments/0056-volume-range.md) | A bag that changes size shows its whole volume range, and the volume filter finds it anywhere in that range | Accepted when the owner merges the pull request that carries it |
| [Amends 0056 and 0060](amendments/0056-polyester-and-footer.md) | `/backpacks/polyester` lists the backpacks in polyester; the footer links every type's list | Accepted when the owner merges the pull request that carries it |
| [Amends 0046](amendments/0046-undated-airlines.md) | Airlines with no check date get the same verdicts and counts as dated ones | Accepted (owner, 2026-12-21) |
