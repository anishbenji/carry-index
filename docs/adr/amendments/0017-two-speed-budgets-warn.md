# Amendment to ADR-0017: two speed budgets warn when they cannot tell us anything

- **Status:** Proposed. Accepted when the owner merges the pull request that carries it.
- **Amends:** [ADR-0017](../0017-budgets.md), for two rows only: LCP minus TTFB under 100 ms on text-led pages, and
  total blocking time of 0 ms on content pages. It changes when those two budgets fail versus warn. No budget number
  changes.
- **Source:** work item #96a, owner decisions of 7 Dec 2026
- **Amended by:** [the per-page loaded-files amendment](0017-speed-budgets-page-by-page.md) (proposed, #96b), which
  replaces the pull-request rows below with a per-page comparison of the files each page actually loaded; and
  [the content blocking-time amendment](0017-content-blocking-time.md) (proposed, #134), which changes the
  content-page blocking-time budget from 0 ms to under 50 ms and leaves when it warns as it is.

## Context

ADR-0017 says every budget must fail the build. Two of them also measure how fast GitHub's runner is on a given day:
LCP minus TTFB (under 100 ms on text-led pages, measured unthrottled) and total blocking time (0 ms on content pages).
From 1 to 6 Dec 2026 those two budgets caused 29 failed CI runs; 26 of the 29 had nothing to do with a page change in
a pull request (15 on pull requests whose site did not change, and 11 on `main` or live runs). The same commit could
pass and fail minutes apart, turning the check into noise that gets re-run until it passes.

## Decision

The same Lighthouse run happens in every case. Only the verdict on those two budgets changes:

| Case | Two budgets |
|---|---|
| Pull request, built site and serving config identical to its base | warn |
| Pull request, anything in them differs | fail, as today |
| Pull request, the base can't be built or compared | fail, as today, and say why in the log |
| Push to `main` | warn |
| Live site after a deploy (`deploy-public.yml`) | warn |

- **Base and order.** On a pull request, the `lighthouse` job takes the first parent of GitHub's two-parent merge
  commit (`HEAD^1`), builds it in its own temporary folder and records its SHA-256 fingerprint as a step output before
  any pull-request code is installed or run. If `HEAD` is not a two-parent merge or the base cannot be installed, built
  or fingerprinted, the job logs why and runs in strict fail mode.
- **Fingerprint.** Each side is fingerprinted from its own checkout by sealing the built site (`apps/web/dist/client`,
  including `_headers`, `_redirects`, `robots.txt` and every page, asset and drawing) with its validated `PUBLIC_SITE`
  serving config (`wrangler.json`). A missing, empty or malformed fingerprint fails closed (strict fail mode).
- **Warnings.** When a warnable budget is exceeded in warn mode, the run prints the reading, the budget and the reason
  it only warns, and emits a GitHub Actions warning annotation.
- **Everything else still fails everywhere:** Performance, Accessibility, Best Practices and SEO scores, CLS, server
  response time, requests before LCP, image-led LCP minus TTFB (under 300 ms), image-led LCP image presence, the
  listing's total blocking time (under 50 ms), and any build, serve, verification or measurement error.

## Consequences and what this leaves unprotected

- Pull requests that do not change the built site or serving config (changelog, docs, workflows, tooling) no longer
  fail on runner-speed jitter, while pull requests that change any served byte or config stay under the exact same
  failing budgets.
- **Left unprotected:**
  - Pull requests that do change the site can still suffer occasional false failures on slow GitHub runners (3 of the
    29 failures in the 1 to 6 Dec audit). Paired comparisons against `main` are deferred to a later step if those
    remaining failures justify the complexity.
  - A push to `main` or a live deploy can exceed either of the two budgets without turning red; warnings appear in logs
    and annotations instead.
  - External changes that affect speed without changing built bytes or `PUBLIC_SITE` (for example, a Cloudflare edge
    change or a browser update in the runner image) will only warn on `main` and live runs until a site-changing pull
    request triggers a failure.
