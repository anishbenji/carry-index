# Threat models for CI and the deploy gate

The [deployment runbook](deploy.md) covers setup and recovery. The [pre-push model](deploy.md#pre-push-hook-on-the-mac)
covers what leaves the developer's machine before CI can see it.

## CI and workflows

**What is protected.** Private data and credentials, the integrity of the checks used to merge, and the handoff to
production. An owner or agent can accidentally commit private material or weaken a check. A Dependabot update can
bring changed code into a job or the build. Code and workflow changes from any pull request, including a fork,
are untrusted at this boundary.

**What stops it.** The checked-in jobs use the following permissions and handoffs. T10 tests the workflow contracts.
[CI workflow](../.github/workflows/ci.yml), [deploy workflow](../.github/workflows/deploy-public.yml),
[T10](../packages/deploy/test/t10-workflows.test.ts)

| Jobs | Reads and writes |
| --- | --- |
| CI `static checks`, `build`, `browser tests`, `lighthouse`, `unit tests`, `data validator`, `secret scan`, `dependency audit` | `contents: read`. They check out without persisting credentials and write their outputs on their own runners. The browser shards and Lighthouse build locally. No CI job uploads or downloads an artifact. |
| CI `script contract` | `contents: read` and `actions: read`. Its one step gets the run's `github.token` as `GH_TOKEN` to read this attempt's job results. It checks out no code and requires each expected job and leg to succeed exactly once, with no extra matrix legs. |
| `deploy-public` `build` and `lighthouse` | `contents: read`, without a production environment. `build` uploads only the gate-checked site and its sibling module-graph report as `public-site`. `lighthouse` checks the live site against the same run's artifact. |
| `deploy-public` `deploy` and `triggers` | `contents: read`. Only on `main`, at its checked tip before writing, in `public-production`. `CLOUDFLARE_API_TOKEN` and the variable `CLOUDFLARE_ACCOUNT_ID` reach only `compare`, `deploy` and `triggers` gate steps. `compare` reads Cloudflare. `deploy` and `triggers` can write the public Worker. The `deploy` job passes `deployed` and `same` flags to live Lighthouse. |

- CI uses `pull_request` for PR checks and references no repository secrets or variables. Public workflows omit GitHub
  write permissions and `id-token`, disable shared caches and pin approved actions by full commit SHA. Artifact downloads
  fail on digest mismatch. Validator, gitleaks and gate diagnostics stay in runner temp. Bun uses frozen installs
  with package lifecycle scripts disabled. CI pins the validator's direct Python dependencies and verifies gitleaks'
  release checksum. Dependabot proposes updates for review. [T10](../packages/deploy/test/t10-workflows.test.ts),
  [Dependabot config](../.github/dependabot.yml), [toolchain decision](adr/0047-toolchain.md)
- The secret job checks Git history with the PR base's gitleaks policy when it exists and flags policy edits for
  owner review. Separate steps check email and text disguised as images or fonts, including blobs added by PR
  commits. The `build` job also runs the wall and deploy gate's local `check`. [CI workflow](../.github/workflows/ci.yml),
  [T10](../packages/deploy/test/t10-workflows.test.ts)

**Accepted limits.** The PR runs its own workflow and test code. The model relies on GitHub's runner and permission
isolation, owner review of `.github/**`, branch protection, fork-run approval and the environment branch restriction.
CI acts after a push. Dependency pins identify the code being reviewed, and `dependency audit` reports advisories
without being a required check. Release 1 checks PRs without deploying them to an edge preview. [Owner setup](deploy.md#setup-only-the-owner-can-do),
  [dependency updates](deploy.md#dependency-updates), [ADR-0047 amendment](adr/amendments/0047-package-versions.md),
  [ADR-0049](adr/0049-privacy-wall-seal.md),
[ADR-0045 amendment](adr/amendments/0045-no-edge-previews.md)

**Reviewer questions.** Can the PR change the check that judges it? Does any job gain a credential, permission,
trigger or role in the deploy queue? Who produces and consumes each artifact, report or output, and can a failure
publish private diagnostics? What changed in the action or package and its dependencies?

## Deploy gate

**What is protected.** Only reviewed public data and assets should reach the assets-only Carry Journal Worker.
Readers should get the intended version and stay on site when they follow a redirect. Threats include accidental
private inputs, incorrect build output or serving config, and Cloudflare drift or a competing deployment.

**What stops it.**

- **Seal and scan.** Check 1 compares catalogue schemas with the committed public surface and refuses never-public
  fields and open shapes. The gate copies bounded, allow-listed files to a fresh `site/` with a generated assets-only
  `wrangler.json` beside it. Links and special files fail the seal. Check 2 looks for the canary, email shapes and
  local path prefixes. The gate also checks headers and reader-copy rules. Rejected file names use opaque references
  in public logs.
  [Gate entry point](../packages/deploy/src/cli.ts), [seal](../packages/deploy/src/seal.ts),
  [T8](../packages/deploy/test/t8-check1.test.ts), [T2](../packages/deploy/test/t2-sealed-folder.test.ts),
  [T3](../packages/deploy/test/t3-allow-list.test.ts), [T9](../packages/deploy/test/t9-canary.test.ts),
  [T4](../packages/deploy/test/t4-no-contents.test.ts)
- **Build handoff and Wrangler.** For `compare`, `deploy` and `triggers`, the report for built outputs must match
  the sealed hashes and show that graph checks ran and found no private or Worker imports. The gate invokes the
  pinned Wrangler with fixed commands and the emitted config, in the sealed directory with an allow-listed
  environment and a fresh home. Check 3 requires a clean dry run before upload. [Graph check](../packages/deploy/src/graph-check.ts),
  [graph test](../packages/deploy/test/sol-r2-graph.test.ts), [runner](../packages/deploy/src/runner.ts),
  [T5](../packages/deploy/test/t5-runner.test.ts), [T7 dry-run tests](../packages/deploy/test/t7-check3.test.ts)
- **Before and after promotion.** With preview URLs off, the gate uploads a version with no traffic. It checks that
  version's bindings and the script's tail consumers, Logpush and observability exports. After a fresh deployment-ID
  read it promotes to 100% and confirms the active version, bindings and export settings. Before promotion, failure
  leaves traffic on the current deployment. After promotion, a definite version mismatch can roll back only to a checked previous version while
  the promoted deployment is still current. A read failure, convergence timeout or script-setting-only mismatch
  calls for operator inspection. [Gate entry point](../packages/deploy/src/cli.ts), [API checks](../packages/deploy/src/check3.ts),
  [T7 promotion tests](../packages/deploy/test/t7-promote.test.ts), [observability tests](../packages/deploy/test/sol-r5-observability.test.ts),
  [recovery runbook](deploy.md#when-a-deploy-fails)
- **Redirects and new routes.** `_redirects` affects routing before headers or asset delivery. The seal requires
  bounded rules with same-site destinations. A new page must fit a seal row and the route budgets. Review the built
  page, its headers and the old and new URLs together. ADR-0053 specifies the route migration's additional checks
  for collisions, chains, internal links and live URL variants. [Redirect validator](../packages/deploy/src/redirects.ts),
  [redirect tests](../packages/deploy/test/sol-r3-redirects.test.ts), [allow-list](../packages/deploy/src/allow-list.ts),
  [route-budget tests](../packages/checks/test/route-budgets.test.ts), [ADR-0053](adr/0053-item-addresses.md)

**Accepted limits.** The gate trusts the reviewed build and pinned Wrangler to upload the sealed site, and Cloudflare
to keep a new upload off traffic and serve the version it reports. `compare` can skip a deploy and `triggers` can open
workers.dev only for a clean sole active version with the expected tag. `triggers` checks the live settings again
after it writes. The tag comes from the sealed files, serving config and Wrangler's version. This relies on only the
gate uploading versions. Live size and Lighthouse checks can fail the run after promotion. One Cloudflare account
relies on the process controls in ADR-0049, and a dashboard write between the last
read and gate write is an accepted single-operator risk. Kit Watch and the beacon have their own serving boundaries.
[ADR-0049](adr/0049-privacy-wall-seal.md#accepted-risk),
[ADR-0049 amendment](adr/amendments/0049-no-empty-deploys.md), [ADR-0046](adr/0046-public-site-delivery.md),
[compare tests](../packages/deploy/test/compare.test.ts), [first-deploy tests](../packages/deploy/test/sol-r5-first-deploy.test.ts),
[concurrent deployments](../packages/deploy/README.md#concurrent-deployments), [deploy workflow](../.github/workflows/deploy-public.yml)

**Reviewer questions.** Which new bytes, paths or settings cross the seal? Does the graph report cover them? Which
reads authorize each write, and what happens if a read fails or the active version changes? Can a redirect shadow a
page, bypass its expected headers, chain or land on a missing route? Which check proves the new URL works at the edge?
