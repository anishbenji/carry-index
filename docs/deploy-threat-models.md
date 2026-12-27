# Threat models for CI and the deploy gate

The [deployment runbook](deploy.md) covers setup and recovery. The [pre-push model](deploy.md#pre-push-hook-on-the-mac)
covers what leaves the developer's machine before CI can see it.

T2 through T10 refer to the [numbered contract tests](../packages/deploy/test/README.md). The *seal* is the checked
site copy and generated config that Wrangler uses. The *canary* is a synthetic marker for private data that must
stay out of public builds.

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
| CI `static checks`, `build`, `browser tests`, `lighthouse`, `unit tests`, `data validator`, `secret scan`, `dependency audit` | `contents: read`. They check out without persisting credentials and write their outputs on their own runners. The browser shards and Lighthouse build locally. For owner-triggered PRs from this repository to main, only `build` uploads the checked site and graph as `preview-site`. |
| [Preview](../.github/workflows/preview.yml) | Main's workflow accepts successful owner-triggered PR CI only, checks head repository and SHA, and downloads by run ID with `actions: read`. Only main's gate gets the preview-only credential in `public-preview`. A separate runner with `contents: read` loads the site in Chrome. |
| CI `script contract` | `contents: read` and `actions: read`. Its one step gets the run's `github.token` as `GH_TOKEN` to read this attempt's job results. It checks out no code and requires each expected job and leg to succeed exactly once, with no extra matrix legs. |
| `deploy-public` `build` and `lighthouse` | `contents: read`, without a production environment. `build` uploads only the gate-checked site and its sibling module-graph report as `public-site`. `lighthouse` checks the live site against the same run's artifact. |
| `deploy-public` `deploy` and `triggers` | `contents: read`. Only on `main`, at its tip, in `public-production`. `deploy` checks the tip before its first step with the token and again before writing; `triggers` checks it once, right before its only step with the token. `CLOUDFLARE_API_TOKEN` and the variable `CLOUDFLARE_ACCOUNT_ID` reach only `compare`, `deploy` and `triggers` gate steps. `compare` reads Cloudflare. `deploy` and `triggers` can write the public Worker. The `deploy` job passes `deployed` and `same` flags to live Lighthouse. |

- CI uses `pull_request` for PR checks and references no repository secrets or variables. Public workflows omit GitHub
  write permissions and `id-token`, disable shared caches and pin approved actions by full commit SHA. Artifact downloads
  fail on digest mismatch. Validator, gitleaks and gate diagnostics stay in runner temp. Bun uses frozen installs
  with package lifecycle scripts disabled. CI pins the validator's direct Python dependencies and verifies gitleaks'
  release checksum. Dependabot proposes updates for review. [T10](../packages/deploy/test/t10-workflows.test.ts),
  [Dependabot config](../.github/dependabot.yml), [toolchain decision](adr/0047-toolchain.md)
- The secret scan job checks Git history. When a PR's base has a gitleaks policy, the job uses it and fails for
  owner review if the PR changes or deletes it. Separate steps check email and text disguised as images or fonts,
  including blobs added by PR commits. The `build` job also runs the wall and deploy gate's local `check`.
  [CI workflow](../.github/workflows/ci.yml),
  [T10](../packages/deploy/test/t10-workflows.test.ts)
- `deploy-public` runs one at a time per ref and queues pending runs in order. A newer run of that workflow leaves
  the running deploy in place. GitHub shares concurrency groups across workflows, so another workflow can interrupt
  the deploy before its final check. The runbook requires owner approval before a fork's workflow runs.
  [Deploy workflow](../.github/workflows/deploy-public.yml), [T10](../packages/deploy/test/t10-workflows.test.ts),
  [owner setup](deploy.md#setup-only-the-owner-can-do)

**Accepted limits.** A PR runs its own workflows and tests, so it can change the checks that judge it. Owner review
covers `.github/**` and `packages/deploy/**`, including the gate and T10. The model also relies on GitHub's runner
and token isolation, branch protection, fork-run approval and the `public-production` restriction to `main`.
CI sees commits after a push. On `main`, `deploy-public` starts independently of CI, rebuilds the site and runs its
own gate checks. Pins fix which code runs. Review still judges that code, and the validator's indirect Python
dependencies resolve at run time. The required checks are `script contract`, `data validator` and `secret scan`.
`dependency audit` reports advisories separately. An artifact digest verifies transport. The PR controls both the pages and graph, so
the owner checks the source and run before approving publication. Preview checks workers.dev behavior.
Production promotion and the custom domain still need post-merge verification.
[Owner setup](deploy.md#setup-only-the-owner-can-do), [deploy workflow](../.github/workflows/deploy-public.yml),
[dependency updates](deploy.md#dependency-updates), [ADR-0047 amendment](adr/amendments/0047-package-versions.md),
[ADR-0049](adr/0049-privacy-wall-seal.md), [ADR-0045 amendment](adr/amendments/0045-no-edge-previews.md)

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
  local path prefixes. The gate also checks `_headers`, reader copy, volume units and redirects. Public logs use opaque
  references for rejected paths and print the gate's fixed diagnostic names directly.
  [Gate entry point](../packages/deploy/src/cli.ts), [seal](../packages/deploy/src/seal.ts),
  [T8](../packages/deploy/test/t8-check1.test.ts), [T2](../packages/deploy/test/t2-sealed-folder.test.ts),
  [T3](../packages/deploy/test/t3-allow-list.test.ts), [T9](../packages/deploy/test/t9-canary.test.ts),
  [T4](../packages/deploy/test/t4-no-contents.test.ts), [copy tests](../packages/deploy/test/copy-voice-gate.test.ts),
  [volume tests](../packages/deploy/test/volume-units-gate.test.ts)
- **Build handoff and Wrangler.** For `compare`, `deploy` and `triggers`, the module-graph report must list every
  page, `assets/` file, drawing and fabric figure with the sealed file's hash. The gate requires the report's graph
  checks to be enabled and checks its module list for private paths and Worker imports. It invokes the pinned
  Wrangler with fixed commands and the emitted config, in the sealed directory with an allow-listed environment and
  a fresh home. Check 3 requires a clean dry run before upload. The gate then verifies that the sealed files and
  configuration stay intact after the dry run ([tests](../packages/deploy/test/sealed-intact.test.ts)). [Graph check](../packages/deploy/src/graph-check.ts),
  [graph test](../packages/deploy/test/sol-r2-graph.test.ts), [runner](../packages/deploy/src/runner.ts),
  [T5](../packages/deploy/test/t5-runner.test.ts), [T7 dry-run tests](../packages/deploy/test/t7-check3.test.ts)
- **Before and after promotion.** With preview URLs off, the gate uploads a version with no traffic. It checks that
  version's bindings and the script's tail consumers, Logpush and observability exports. After a fresh deployment-ID
  read it promotes to 100% and confirms the active version, bindings and export settings. A failed pre-promotion
  check stops the gate before it changes traffic. The gate rolls back only for an unexpected live binding, to a
  checked previous version while the promoted deployment is still current. It confirms the rollback the same way.
  If another deployment takes over, API errors alone prevent confirmation, the convergence window expires or the
  mismatch is confined to script settings, the gate stops for operator inspection.
  [Gate entry point](../packages/deploy/src/cli.ts), [API checks](../packages/deploy/src/check3.ts),
  [T7 promotion tests](../packages/deploy/test/t7-promote.test.ts), [convergence tests](../packages/deploy/test/neon-propagation.test.ts),
  [observability tests](../packages/deploy/test/sol-r5-observability.test.ts),
  [recovery runbook](deploy.md#when-a-deploy-fails)
- **Skipping a deploy and opening workers.dev.** `compare` can skip a deploy and `triggers` can open workers.dev
  only after verifying one active version at 100%, its tag and bindings, and the script's live bindings and export
  settings. Both re-read the deployment ID. The tag comes from sealed files, serving config and Wrangler's version.
  `compare` also requires preview URLs off. A failed Cloudflare read leaves the deploy step eligible. A rejected
  schema, seal, scan or graph fails `compare` before live reads. After writing, `triggers` checks live settings and
  confirms workers.dev on and preview URLs off. [Gate entry point](../packages/deploy/src/cli.ts),
  [compare tests](../packages/deploy/test/compare.test.ts), [first-deploy tests](../packages/deploy/test/sol-r5-first-deploy.test.ts),
  [ADR-0049 amendment](adr/amendments/0049-no-empty-deploys.md)
- **Redirects and new routes.** Cloudflare applies `_redirects` before headers or asset delivery. The seal checks
  syntax, rule limits and same-site destinations. Every gate command then checks each rule against the sealed files:
  it must say 301 or 302, its source must not be a file, a page in any spelling or the path the live size check expects
  to be missing, and its target must be the exact address of a page other than a 404 page. So no rule hides a page,
  chains, loops or leads nowhere. A new page must match a seal row and exactly one route type in CI's `size` check. The live size check requires the expected status and build bytes for each built page, so a
  persistent redirect response at a checked page URL fails the run after promotion. The live size
  check still does not request redirect-only addresses, so review covers how those answer after a deploy until the
  design ADR-0056 asks for settles it. [Redirect checks](../packages/deploy/src/redirects.ts),
  [syntax tests](../packages/deploy/test/sol-r3-redirects.test.ts),
  [source and target tests](../packages/deploy/test/redirect-pages.test.ts), [allow-list](../packages/deploy/src/allow-list.ts),
  [route-budget tests](../packages/checks/test/route-budgets.test.ts), [live size check](../packages/checks/src/live-size.ts),
  [live size tests](../packages/checks/test/live-size.test.ts), [ADR-0056](adr/0056-addresses.md#for-the-design-of-the-build)
- **Lost pages.** `data/published-addresses.json` lists every page's address. A unit test in CI, not the gate, builds
  the site and compares the list with the HTML files, so a renamed slug or route cannot drop a page unnoticed.
  Withdrawing a page means deleting its line, and that needs the owner's written yes.
  [Address test](../packages/deploy/test/web-build.slow.test.ts)

**Accepted limits.** Check 2 matches patterns. Data and copy review protect private facts in prose. The gate trusts
the reviewed build and pinned Wrangler to upload the sealed site, and Cloudflare to keep a new upload off traffic and
serve the version it reports. Tag checks rely on the gate being the only uploader. Live Lighthouse compares the
headers received during its three page measurements with the built `_headers` rules. Live size and Lighthouse are
read-only checks that can fail the run after promotion. In one Cloudflare account, ADR-0049
relies on who can run code with the token and the gate's pre-upload and live checks. A dashboard write between the
last read and the gate write is an accepted single-operator risk. Kit Watch and the beacon are outside this model.
[ADR-0049](adr/0049-privacy-wall-seal.md#accepted-risk), [ADR-0046](adr/0046-public-site-delivery.md),
[Lighthouse implementation](../packages/checks/src/lighthouse.ts), [Lighthouse tests](../packages/checks/test/lighthouse.test.ts),
[concurrent deployments](../packages/deploy/README.md#concurrent-deployments), [deploy workflow](../.github/workflows/deploy-public.yml)

**Reviewer questions.** Which new bytes, paths or settings cross the seal? Does the graph report cover them? Which
reads authorize each write, and what happens if a read fails or the active version changes? Can a redirect shadow a
page, bypass its expected headers, chain or land on a missing route? Which check proves the new URL works at the edge?
