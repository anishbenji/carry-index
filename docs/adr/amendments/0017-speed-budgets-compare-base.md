# Amendment to ADR-0017: changed pages compare with main before failing the two speed budgets

- **Status:** Proposed (the owner approved this approach on 2026-12-13). Accepted when the owner merges the pull request
  that carries it.
- **Amends:** the changed-page pull-request row of the [per-page amendment](0017-speed-budgets-page-by-page.md) to
  [ADR-0017](../0017-budgets.md). Which budgets can warn, every budget number, the page list, the first-pass run count,
  the `main` and live rows, and every other budget stay the same.

## Context

Under the per-page amendment, an unchanged page warns on LCP minus TTFB (under 100 ms on text-led pages) and
content-page total blocking time (under 50 ms), while a changed page fails on the first pass. On slow GitHub Azure
runners, unchanged and changed pages alike cross 100 ms on the same run (for example, pull requests #188 and #191 failed
on Azure at 107 to 134 ms and passed at 78 ms on AWS).

## Decision

Only `pull_request` runs change.

| Case, for a changed page that fails a warnable speed budget on the first pass | Two budgets |
|---|---|
| Five-round comparison succeeds and PR median passes the budget (`< 100 ms` or `< 50 ms`) | pass (both medians and all ten values printed) |
| Five-round comparison succeeds, PR median does not pass (`>= 100 ms` or `>= 50 ms`), and PR median is at most 20 ms above base median | warn with GitHub annotation (both medians and all ten values printed) |
| Five-round comparison succeeds, PR median does not pass, and PR median is more than 20 ms above base median | fail (both medians and all ten values printed) |
| Base folder unavailable, page is new (not in base), server/collection/validation error, wrong run count, or 15-minute deadline exceeded | fail, first-pass failure stands |

- **Base folder retention.** When `ci.yml`'s `lighthouse` job builds and records the pull request's base commit
  (`HEAD^1`) in its temporary folder, it keeps that folder on success, passes it beside `--base-site <file>` as
  `--base-root <dir>`, and removes it afterwards (`if: always()`). On any base-record failure or skip, the folder is
  removed immediately and the job runs in fail mode.
- **First pass unchanged.** If every check passes on the first pass (or only unchanged pages warn), nothing more runs.
- **Paired comparison.** When a changed page fails a warnable budget (`check.warnable(value)`: text-led LCP minus TTFB,
  or content-page total blocking time), the PR server stays running on port 8828 and the base folder's own
  `e2e/serve.ts` starts on port 8829. One `lhci collect` with `--numberOfRuns=1` and an explicit URL list runs five
  rounds per failed page: each round loads the base page and the PR page once, swapping order every round, into its own
  report folder with the same Lighthouse config and Chromium flags allowing only those two local origins.
- **Verification.** Each side's five reports are read with `readRun` and checked with `receivedBodyProblems` against
  that side's own built site and catalogue. Any mismatch, unexpected URL, or count other than five per side fails the
  comparison and leaves the first-pass failure standing.
- **Every other budget still fails on the first pass.** Scores, CLS, server response, requests before LCP, image-led LCP
  minus TTFB, image-led LCP image presence, and the listing's blocking time never enter the comparison; a non-timing
  failure on the same page still fails even if the timing comparison passes or warns.
- **Timeouts.** The comparison has a single 15-minute deadline covering server start, collection and validation. In
  `ci.yml`, the Lighthouse step limit rises from 10 to 22 minutes and the job limit from 20 to 32 minutes.

## What this leaves unprotected

- Repeated slowdowns of up to 20 ms each can pass individual pull requests. Because pushes to `main` and live deploys
  only warn on these two budgets, an accumulated slowdown above the absolute limit is caught only by a later pull
  request that changes the page on a fast runner, or by the trial speed check ([0017-speed-check.md](0017-speed-check.md))
  which prints each page against its absolute limit on every pull request and on `main` until it replaces this gate.
- Pull request code runs on the same runner as the base folder; pull requests in this repository come from the owner's
  agents and are merged by the owner.
