# Amendment to ADR-0017: an empty `_redirects` can match base

- **Status:** Proposed (the owner approved it on 2026-12-12). Accepted when the owner merges the pull request that
  carries it.
- **Amends:** the [per-page amendment](0017-speed-budgets-page-by-page.md), for one case. Every budget number, which
  budgets can warn, the page list and the run count stay the same.

## Context

On a pull request, the two budgets that vary with the runner's speed only warn for a page that is unchanged from base.
An empty `_redirects` counted as a record that could not be compared. Since the home page shipped (#166) the site has no
redirects, so the build writes that file empty. Every page has been treated as changed since, and pull requests that
change nothing on the site can fail on those two budgets.

## Decision

| `_redirects` on a pull request | Two budgets |
|---|---|
| Empty on both sides | compared like any other matching text: warn when everything else matches |
| Empty on one side only | fail, as today |
| Missing on either side, holding only blank lines, or serving a file at another address (status 200) | fail, as today |

## What this leaves unprotected

Nothing new. The build always writes `_redirects`, so a build that lost it is still refused, and one that lost its
redirects differs from base.
