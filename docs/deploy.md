# Checking, merging and deploying

How a change reaches carryjournal.com: who may merge it, what must pass, and what to do when a deploy fails.
The workflows in `.github/workflows/` and the gate in `packages/deploy` are the detail, and the test
`packages/deploy/test/t10-workflows.test.ts` (T10) holds their structure.

## Who merges what

**Every path or choice not named here is the owner's to merge.** Every merge needs an up-to-date branch, every CI check
and the local check (types, lint, build, data, privacy wall, security) passing on that commit, and approval from two models of different families, neither its author. A page change also needs
its preview logs (below). Tests must check no less than before. One merge at a time, and only while no deploy is running and the last
`deploy-public` run on the current `main` has succeeded, whether it deployed or found the same build already live. A pull request that fixes a failed deploy skips only that last condition.

The merge script applies this page, and runs the script that checks the preview logs. Only the owner may change this page or either script.

**The software director may merge** a pull request whose every file is in `apps/web/src`, `apps/web/build`,
`apps/web/test`, `e2e`, `content` or `docs`, or is `CHANGELOG.md` in a release. Inside those folders these stay the
owner's:

- `apps/web/src/routes.ts`, `apps/web/src/content-routes.ts` and `apps/web/build/csp.ts`;
- a change to the general size rules for drawings ([Scale](public-site.md#drawings)): the classes, one class for all sizes of a product, and how one view
  follows another;
- `docs/adr`, `docs/writing.md`, `docs/units.md`, `docs/bag-types.md`, `docs/adding-a-fabric.md`,
  `docs/public-site.md`, `docs/deploy*.md`, `docs/changes/README.md` and any instruction file for agents;
- a budget, check or lint rule that would let through what it used to refuse;
- any choice that is the owner's, unless the pull request links their written yes.

**Content pull requests.** The director may also merge a batch of bags or drawings once the owner has said yes to the list of
bags and to the batch sheet. Besides the files above it may change only:

- `drawings/<set>/sketch/*.svg`, their rows in `prepared.json`, and `measures.json` beside it;
- `data/bags/**`, the rows a new bag adds to `data/sources.yaml`, `data/brands.yaml` and `data/materials.yaml`, and its lines in
  `data/published-addresses.json`. A further page number of an existing makers' page is one of those lines, and needs no yes of its own.
  **A change to an existing row in those four files is the owner's to merge;**
- a `product` in those `measures.json` files, which groups new bags with each other or with live sizes of the same product. **One that changes the scale
  of a bag already live needs its own yes,** even where no file of that bag changes.

The merge script prepares every changed drawing again from the raw store with the tool on `main`, and refuses a file that differs.

**The yes on the sheet is the only one a drawing needs.** The director may merge a drawing, a chosen scale or a chosen height exactly as the owner approved it
there. A visible change to a live drawing gets a sheet too. A drawing that differs from its sheet isn't merged.

The yes also covers the rest of what the sheet shows: new addresses, makers and fabric lines, a type or class, and the words.
Anything a reader would see that is not on the sheet needs its own yes. The owner has said yes in advance to batches of For and
Against lines for bags already live, once another model has checked them line by line. These always need a yes, linked in the pull request:

- taking away a bag, a version or a published address;
- a type or sub-style not in `docs/bag-types.md`.

Only the owner merges a pull request that adds, changes or removes a `carry-journal/` photo row, one of their own photos,
even when they have already approved the photo in writing.

**Airline pull requests.** The director may merge edits to `data/airlines/airlines.json`,
`data/airlines/verified/zz-checker.json`, `data/airlines/verified/zz-manual.json` and `data/airline-comments.json`, with one
new change note and nothing else. They follow `data/airlines/README.md`, run a shorter set of checks and have no preview: the director cancels the
waiting preview run. The branch must be up to date and green, with no deploy running. Routine ones need no model review. A changed limit, fare or route needs the owner's recorded yes.

**An exact undo** of a merge that broke a page needs only the passing checks, if the director could have merged the
original. It waits for the owner if that merge was theirs, or if undoing it would loosen a limit, check or safety rule. A page that
is only too slow or too big stays live; merging stops and it goes to the owner.

## What runs on a pull request

GitHub runs the full checks (`ci.yml`). It has no secrets and cannot deploy.

| Check | What it does |
|---|---|
| `script contract` | Passes only when every check below except the last three passed. **Required** |
| `static checks`, `build` | Types and lint; the build with `wall`, `size`, `copy-check` and the gate's `check`, and the photo check when bag rows change |
| `browser tests`, `unit tests` | Playwright in ten parts, each stopped after 30 minutes; each workspace's tests, 15 seconds a test |
| `lighthouse`, `speed check` | Budgets in [public-site.md](public-site.md#size-and-speed), one run each |
| `data validator` | `tools/validate.py` and its tests. **Required** |
| `secret scan` | Secrets in the whole history, email addresses, and text disguised as images or fonts. **Required** |
| `dependency audit` | Reports advisories; doesn't block |

- **A change to documents only** (`docs/` and the seven root documents) skips the browser, Lighthouse and speed checks. The
  unit tests still run. Three of them read a document: `copy-check.test.ts` (`writing.md`), `classification-parity.test.ts`
  (`bag-types.md`) and T10 (this page).
- **`script contract` warns when a job takes over 16 minutes.** It shows on the run's page in GitHub, sends no message and blocks nothing.
- **One run decides.** Two things may be repeated, once each: a Lighthouse check that crashed without a result, and the live
  speed check after a deploy, which counts as one run although it measures three times. If either fails again, it goes to the owner.
  Any other check that fails twice the same way: stop and find the cause.
- Re-run only a branch's newest run. Re-running an older one cancels the newer.
- **The Mac runs only quick checks** and the tests for what changed. Whole-app builds take turns.
- The data validator's log shows only counts, because its messages can quote a private value. To read them:
  `uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python tools/validate.py`.

## Preview

Every page change runs on the preview site before it merges, as the exact version that will merge. One pull request has
it at a time. Its address is public, so approve only public material. Photos don't show there: check them before the
merge and on the live pages after it.

1. Check the pull request number and commit against the run's summary, then approve the run.
2. `preview.yml` takes the site that pull request's CI built. The gate from `main` seals and checks it, deploys it to the separate preview Worker with a
   credential that can touch nothing else, and compares every page byte for byte.
3. Each previewed page must say `noindex`. If one doesn't, turn off the preview Worker's address and tell the owner.
4. A pull request that changes a short address in a way the check on `main` doesn't know fails here. Teach the check
   first, in a small pull request the owner merges.

To try it locally: `bun run build`, `bun e2e/serve.ts 8912`, then in another shell
`node packages/deploy/src/preview-smoke.ts apps/web/dist/client 8912`.

## Deploy

`deploy-public.yml` runs on every push to `main`, daily at 04:17 UTC, and by hand. Nothing else deploys, and nobody uploads or
promotes a version by hand. It runs one at a time, in order.

1. **Build** without credentials, then the gate's `check`: schemas against the public surface, the seal, the allow-list, planted private
   records, emails, headers, redirects and reader copy.
2. **Wait for CI** to pass on that exact commit, and stop if `main` has moved on.
3. **Deploy.** The gate seals and scans again, checks the build-graph report, requires a dry run that prints "No bindings found.", uploads
   a version with no traffic and checks it. It reads the live deployment again just before promoting, and stops if anything else was deployed
   meanwhile. Then it promotes, and confirms that version alone has all the traffic.
4. **Live checks:** every page's size and content, every listed photo, then Lighthouse on the live site. A failure here
   turns the run red and leaves the site up.

**When the gate rolls back by itself.** Only when the version it promoted definitely has a binding or setting it should not have, the previous
version checks clean, and nothing else was deployed since. It does not roll back on an API error, a slow answer, a deployment that
moved, or logs being sent elsewhere, which is a setting of the whole Worker that no version changes. Then the run fails and a person looks
([what each message means](#when-a-deploy-fails)).

**Not one of these steps is skipped or weakened to get something out.**

### When nothing changed

A push or daily run whose build is already live deploys nothing and is not a release. A run by hand with
`apply_triggers` off always deploys. A change to the gate alone doesn't count as a change to the site.

### The local warm-up

Before the live Lighthouse runs, the check loads each page once from a local copy, never judged, so a
cold machine doesn't decide the result. All three live loads are judged.

## Push checks on the Mac

The pre-push hook stops a leak before it reaches the public repository. Install it once per clone with
`bun run hooks:install`; it covers every worktree. **Never push with `--no-verify`.**

It takes its checks and secret policy from `origin/main`, or from the copy pinned at install while `origin/main` has
none, never from the branch being pushed. On the commits being pushed it checks:

- secrets, in content, commit and tag messages, names, and branch, tag and added file names;
- email addresses in the same places, with CI's rule, and the author, committer and tagger emails;
- text files named as images or fonts;
- local-only paths: `handoffs/`, `research/`, `design/`, `reports/`, `_backup-*/`, `drawings/raw source images/`,
  `drawings/gemini-inputs/`, `drawings/svg-inputs/`, `.claude/`, backup archives, `data/my-bags.yaml`,
  `data/my-notes.yaml` and `data/airlines/willmybagfit-seed.psv`;
- Wrangler configuration files.

It needs `gitleaks` (`brew install gitleaks`), refuses to push without it, and never prints what it found. It matches patterns, so private facts in
plain sentences pass: read your own diff, pull request text and screenshots.

**Email addresses.** Tests use `example.com`, `example.org` or `example.net`. The one real address allowed is hello@carryjournal.com,
in lower case and standing alone: no letter, curly quote or dash may touch it.

## When a deploy fails

The gate prints one line per problem. A file is shown as `#<n> <ref>`, because its name can be private and the log is public.
For the names, run `bun run build`, then `node packages/deploy/src/bin.ts check apps/web/dist/client` on the
Mac and open the `diagnostics.txt` it points to. Never paste or upload that file.

**Before you run anything again, check which version is live.** Re-run only the newest run; otherwise start the
workflow from `main`.

| What the log says | What it means and what to do |
|---|---|
| `overtaken`, `stale re-run`, `main is now at` | The commit is no longer the tip of `main`. Follow the newer run, or start one from `main` |
| `check 1 failed`, `seal failed`, `bundle scan failed`, `the build-graph check failed`, `cj-module-graph` | Nothing was uploaded. Reproduce it with `check` and fix the cause in a pull request |
| `copy-check`, `volume-units` | A page breaks [writing.md](writing.md), or names cubic inches. `bun run copy-check` or `bun run size` on the Mac gives the sentence |
| `schema-rewrite` | A public schema changes a value or has a default. Supply the value where the data is written |
| `headers-*`, `redirects-invalid` | Fix `apps/web/public/_headers`, or the redirect rule. A redirect is 301 or 302, to the exact address of a page |
| `canary`, `email` | A private marker or an address is in the site. Remove it. If it is real, tell the owner at once |
| `live-api-error` with 401 or 403, `wrangler-auth-error` | The token is wrong or expired. The owner fixes it in `public-production` |
| `live-api-error` otherwise, `exited with 124` | Cloudflare didn't answer. Check its status page, then re-run |
| `live-subdomain` | Preview URLs are on. The owner turns them off in the dashboard |
| `live-tail-consumers`, `live-logpush`, `live-observability-export` | Requests or logs are being sent elsewhere. The owner removes that setting now, then re-run. No rollback removes it |
| `check 3 failed`, `failed check 3` | The Worker has a binding or setting it shouldn't. Find what added it before re-running |
| `it was not promoted`, `nothing was promoted` | The live site is unchanged. Re-run |
| `deployment-changed` | Something else deployed. Find out what, check what is live, then re-run |
| `not rolling back`, `could not confirm`, `live-after-rollback` | The gate can't tell or can't repair. **Look at the live Worker now:** one version at 100%, no bindings. If it's wrong, roll back by hand |
| `live-version-*` in the `triggers` job | The live version isn't this build. Run `deploy-public`, then `apply_triggers` on the same commit |
| A live check says `not the deployed build` or `never matched within 90 s` | An old copy was still being served. Re-run once, then find the cause |
| A live check says `path not in the sealed build` | A page asked our address for something the build doesn't have. The log's `unknown address` lines give its kind, never its name. If this is the only failure, re-run that one job once. If it fails again, stop and find the cause |

If an error comes in the middle of promotion and the new version may be serving, run the live size, photo and
Lighthouse checks against it. Leave it live only if it has all the traffic and passes all three.

## Rolling back by hand

**Owner only.** First try the exact undo above. By hand: turn off `deploy-public` in Actions and wait until every running and
queued deploy has finished, or one of them puts the bad build back.

1. List recent deployments: `./node_modules/.bin/wrangler deployments list --name carry-journal`.
   Note the version that is live now.
2. Take the **version** UUID of the last good one, not the deployment ID. Match it to the
   `gate: version … is live` line in that release's log, and check its bindings with
   `./node_modules/.bin/wrangler versions view <uuid> --name carry-journal`.
   **Stop if you are not sure of the version, it has any unexpected binding, or the live deployment has changed since step 1.**
3. `./node_modules/.bin/wrangler rollback <uuid> --name carry-journal`. Use `rollback`, not `versions deploy`, which can
   change settings too. Confirm it alone has 100%, and check routes, domains and preview URLs.
4. Run the live checks against that release's `public-site` artifact (kept three days):
   `node packages/checks/src/cli/live-size.ts <folder>`, `bun run photo-check`, and
   `bun run lighthouse --warn-speed-budgets live --base-url https://carryjournal.com --built <folder>`.
5. Turn `deploy-public` on again only when the fix is at the tip of `main` and its CI has passed, then run it by hand.

## Settings only the owner changes

- **Cloudflare:** the CI token is Editor on `carry-journal` alone. The preview has its own token, which must get a 403 on
  `carry-journal`. Preview URLs are off. No bindings, tail consumers, Logpush or outside log destinations.
- **GitHub:** `public-production` and `public-preview` run only from `main`, administrators can't bypass them, and they hold the only secrets. `main` needs a pull request and the three
  required checks. Workflows from forks need approval: read their `.github/` changes first.
- **`apply_triggers`** is for a change to the Worker's own address settings or routes only. That run uploads no version and is not a release.
- **Security contacts:** GitHub private reporting is on, and hello@carryjournal.com forwards to the owner.
  `security.txt` has an expiry date. The build fails 60 days before it; move the date forward by less than a year.
- **The test address** at `workers.dev` stays hidden from search. A free outside monitor watches the home page.
- GitHub stops scheduled runs after 60 quiet days; turn them on again in Actions.

## Updating tools

Versions are exact ([the rule](adr/0047-toolchain.md)). A tool that isn't a package, such as Bun, gitleaks or a GitHub action, is still pinned in the
workflow or script that fetches it, and T10 checks those pins. A new package needs the
owner's yes. Dependabot proposes updates on Mondays, for releases at least 7 days old. Before approving
one, check the version is exact, an action is pinned by its full commit, and CI is green.

By hand, each in its own pull request: Bun (with its types and `.github/fetch-bun.sh`), Node, uv, the Python packages, gitleaks with its
checksum, `vite` (compare the built site before and after), the `ws` override, and Playwright for the airline checker.

**Wrangler** is part of the deploy's fingerprint, so a new version deploys the site. Change it alone, with T6's expected version
and proof that the sealed folder is the same before and after a dry run. Note the live version first, have the revert ready, and check
traffic, routes and preview URLs afterwards.

## What we guard against

| Risk | What stops it | What we accept |
|---|---|---|
| Private data in the repository | The push checks, then CI over history | Patterns miss private facts in plain words, so review reads for them |
| A pull request that weakens its own checks | The owner merges `.github/**` and `packages/deploy/**`; the secret policy comes from `main` | A pull request does run its own workflow files |
| Private or altered files in the site | The seal, the allow-list, the build-graph report and hashes at every handoff | |
| A stolen credential | It reaches only the gate's steps, on `main`, for one Worker | We rely on GitHub's isolation |
| A changed live Worker | Checks before and after promotion, and daily | Lost security headers can go unseen for a day |
| Changed packages | Exact pins, no install scripts, a daily audit, a 7-day wait | The validator's indirect Python packages, whose hashes are locked, are not reviewed one by one |

When you review a change here, ask: can it change the check that judges it? Does a job gain a credential, a permission or a
place in the deploy queue? Can a failure print something private?
