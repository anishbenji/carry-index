# Amendment to ADR-0017: the two speed budgets are decided per page from what it loaded

- **Status:** Proposed. Accepted when the owner merges the pull request that carries it.
- **Amends:** the pull-request rows of the [two-speed-budgets amendment](0017-two-speed-budgets-warn.md) to
  [ADR-0017](../0017-budgets.md). Which budgets can warn, every budget number, the page list, the run count and the
  `main` and live rows stay the same.
- **Amended by:** [the empty-redirects amendment](0017-empty-redirects.md) (an empty `_redirects` on both sides
  matches) and [the base-comparison amendment](0017-speed-budgets-compare-base.md) (a changed page that fails one of
  the two warnable speed budgets compares against base over five alternating rounds before failing).
- **Source:** work item #96b

## Context

LCP minus TTFB (under 100 ms on text-led pages) and total blocking time (0 ms on content pages) vary with GitHub's
runner speed. Under 96a, those two budgets warned only when the entire built site matched base. Pull request #85
changed one bag's drawings and failed on `/fabrics/ultra`, a page it did not touch.

## Decision

| Case, for each measured page on a pull request | Two budgets |
|---|---|
| Every file the page loaded over all three runs matches base, and serving config, `_redirects` and `_headers` (minus CSP `'sha256-…'` hashes) match base | warn |
| Any loaded file, serving config, `_redirects` or normalized `_headers` differs | fail, as today |
| Any run requested another address, failed, redirected, or could not match a request to one file | fail, as today |
| The record of a run or of the base is incomplete, or `_redirects` is empty (since amended: not when it is empty on both sides) or serves a file at another address (status 200) | fail, as today |
| The base list is missing, empty, oversized, malformed, lists a file twice, or uses the old whole-site format | fail, as today, and say why in the log |

- **Base side.** Before any pull-request code is installed or run, the `lighthouse` job builds `HEAD^1` in its own
  temp folder and records every served file's SHA-256 along with the text of `_headers`, `_redirects` and the emitted
  `wrangler.json` (`PUBLIC_SITE`) as a single-line v2 JSON output, capped at 100,000 bytes.
- **After the runs.** `bun run lighthouse --base-site <file>` checks each measured page over all three runs: every
  request must stay on the site origin, be recorded by Lighthouse as HTTP 200 and finish without redirecting, carry no query string (since 14 Dec 2026, approved by the owner: other than a drawing's own `?v=` version), resolve
  to the same single file on both sides with the same SHA-256 (matching the received body and including the page's own
  HTML), and `_redirects`, `wrangler.json` and `_headers` must match.
- **Shared CSP.** Because one `Content-Security-Policy` carries every page's inline hashes, `_headers` is compared as
  text with `'sha256-…'` tokens stripped from `script-src` and `style-src` in the `/*` rule's policy only (keeping a marker when at least one hash was
  present). An unchanged page's HTML is the same bytes, and dropping a hash it needs already fails the build, browser
  tests and Lighthouse's own Best Practices 100 budget.
- **Rollout.** While `main` still emits 96a's 64-hex whole-site fingerprint, the log names the legacy format and runs
  all pages in strict fail mode; per-page warnings begin once the base commit carries the new producer.

## What this leaves unprotected

- Files loaded only after user interaction (such as a click or toggle) are not fetched during Lighthouse's initial page
  load, so they are not part of the reading (and were not before).
- Everything listed in the [two-speed-budgets amendment](0017-two-speed-budgets-warn.md) still applies: a changed page
  can still hit runner jitter, and every other budget still fails on every page.
