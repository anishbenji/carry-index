# Amendment to ADR-0049: no deploy when nothing changed

- **Status:** Proposed. The owner approved the plan on 7 Dec 2026; accepted when the owner merges the pull request that
  carries it.
- **Amends:** [ADR-0049](../0049-privacy-wall-seal.md), "Credentials" (the token is usable "on the gate step only") and
  "Accepted risk" ("one step"). With it, the daily run of the [ADR-0026 amendment](0026-scheduled-rebuild.md) still
  rebuilds every day but deploys only when something differs.
- **Source:** work item #118

## Context

Every push to `main` and every daily run deployed, whether or not the site had changed. Each deploy is a release, so
merging a changelog pull request made another release to write up.

## Decision

- **One comparison before the deploy.** On a push and on the daily run, the gate's `compare` command checks the build
  as `deploy` does, then reads the live Worker. Only when the live version is this build's, alone at 100%, in order and
  unchanged at the last read is the deploy step skipped. Any difference, and any read that fails, deploys as before.
- **The token reaches two steps of the `deploy` job instead of one.** Both run the same program, in the same job and
  environment, on `main` only. `compare` sends only GET requests, runs no Wrangler and prints no reply and no tag. The
  `triggers` job keeps its own gate step.
- **What counts as a change:** the site's files with their headers and redirects, the serving config, and Wrangler's
  version. The tag an uploaded version carries is made from these via the sealed whole-site fingerprint
  (`siteFingerprintFromManifest`, introduced with the [ADR-0017 two-speed-budgets amendment](0017-two-speed-budgets-warn.md);
  pull-request speed warnings now compare each page's loaded files per the
  [per-page amendment](0017-speed-budgets-page-by-page.md)).
- **What does not:** a change only to the gate's scripts or the workflow. It takes full effect with the next deploy.
- **A manual run never compares.** With `apply_triggers` off, it tries to deploy whatever is live.
- **Live Lighthouse** runs after every deploy step that succeeds, and on a daily run that deployed nothing.

## Consequences and what this leaves unprotected

- Merging a pull request that leaves the build as it is, such as a changelog one, deploys nothing and makes no release.
- The first run after this merges deploys once, because the tag is made differently.
- If a deploy goes live but its step then fails, the next push or daily run sees the same build and skips, so that
  release has no changelog entry until a manual run deploys again.
- The comparison trusts the live version's tag, as `triggers` does: only the gate uploads versions.
- It cannot see what Cloudflare serves around the Worker. If something there removes the security headers, the daily
  Lighthouse run is what notices, which can take a day or more. Whether workers.dev is on is not compared.
