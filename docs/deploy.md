# Deploying the public site

How the public site gets from `main` to Cloudflare, and the setup only the owner can do. The design is
privacy-wall design v2 (ADR-0049); the gate itself is `packages/deploy` (see `packages/deploy/test/README.md`).
`packages/deploy/test/t10-workflows.test.ts` (T10) checks the structure described here on every test run, so a
workflow change that breaks it fails `bun run test`.

For review, see the [CI and workflow threat model](deploy-threat-models.md#ci-and-workflows), the
[deploy gate threat model](deploy-threat-models.md#deploy-gate) and the [pre-push threat model](#pre-push-hook-on-the-mac).

## Workflows

### `.github/workflows/ci.yml`: checks, no credentials

Runs on every pull request and every push to `main`. It has no secrets, no variables and no environment, so it
cannot deploy. Each job is a check name; `script contract`, `data validator` and `secret scan` are the ones to require
in branch protection:

| Job | What it runs |
|---|---|
| `script contract` | Nothing of its own: it passes only when every job below it in this table passed: `static checks`, `build`, each `browser tests` shard, each `lighthouse` shard, `speed check` and every `unit tests` leg. It runs even when one of them failed, was cancelled or was skipped (`if: always()`), because a required check that is skipped counts as passed. It reads each needed job's result (`NEEDS: ${{ toJSON(needs) }}`), and because a matrix's own result can read `success` when a leg was cancelled before any runner picked it up (GitHub community discussion 211624), it also reads this run attempt's jobs (`gh api …/actions/runs/<id>/attempts/<n>/jobs`) and fails unless each expected job and leg is listed once and concluded `success`, with no other `unit tests (…)`, `browser tests (…)` or `lighthouse (…)` job. That list includes the jobs a re-run of failed jobs carried over from an earlier attempt. For that, and only in this job, it has `actions: read` beside `contents: read`, and its one step gets the run's own token (`GH_TOKEN: ${{ github.token }}`); it checks out no code. T10 fails if a job is added to `ci.yml` without being added to its `needs`, unless it is one of the three below it that are deliberately separate |
| `static checks` | The frozen install, then `typecheck` and `lint` |
| `build` | The frozen install, then `build`, `wall`, `size`, `copy-check` (counts only) and the gate's `check` on the build (`node packages/deploy/src/bin.ts check apps/web/dist/client`), and, when bag rows, `data/brands.yaml` or the check itself changed (or the change cannot be read), the photo check (`bun run photo-check`, under "`deploy`" below). For owner-triggered same-repository PRs to `main`, it uploads the site and graph for preview |
| `browser tests (<i>/<n>)` | One Playwright shard per runner (`1/8` to `8/8`). `PWTEST_SHARD_WEIGHTS` on its end-to-end step sets each shard's share of the tests, so the eight take about equal time; every test still runs in exactly one shard. Checks out with `fetch-depth: 2` and skips the remaining steps on a pull request whose merge diff changes only documents (`docs/` and the seven root documentation files; `main` and any diff error fail closed and run everything). Otherwise runs the frozen install, its own `build` and the gate's `check` on it, Playwright Chromium (`bun x playwright install chromium`, no apt packages), then `bun run test:e2e --shard=<i>/<n>` on the site it just built. `test:e2e` takes no other argument, and at most 16 shards (`1 <= i <= n <= 16`). Together the shards run the whole suite once. When a step fails, the job keeps the `error-context.md` Playwright wrote for each failed test (its error, the page's text outline and the lines around the failure, nothing else) for 7 days, as the run's artifact `browser-test-errors-<job index, from 0>-<attempt>` |
| `lighthouse (<i>/<n>)` | Two Lighthouse shards (`1/2` to `2/2`). Checks out with `fetch-depth: 2` and uses the same fail-closed document-only pull-request skip as `browser tests`. Otherwise runs the frozen install, its own `build`, the gate's `check`, installs Playwright Chromium (`bun x playwright install chromium`), then `lighthouse --one-run --shard=<i>/<n>` on the sealed build served locally: one run of each page, every budget judged on it except LCP minus TTFB and total blocking time, which `speed check` judges instead (on pull requests and pushes to `main` alike; see "Lighthouse" below). Together the two shards measure every page once |
| `speed check` | The trace-based page speed check ([ADR-0017 speed-check amendment](adr/amendments/0017-speed-check.md)). Checks out with `fetch-depth: 2` and uses the same fail-closed document-only pull-request skip as `browser tests`. Otherwise runs the frozen install, its own `build`, the gate's `check`, installs Playwright Chromium with its system packages and without Microsoft's package server (as the shadow trial ran it, since the fixed references were measured under it), then `bun run speed-check`: scaled load time and blocking time on every page Lighthouse measures locally (the built site's first journal post included once there is one), judged on the middle of three loads, and any measurement error fails. Each run prints the cloud, processor and both reference timings with their percent deltas, warning when one AWS run is more than 12% off; the 10-run AWS median is worked out from these logs. Before the verdicts, pass or fail, it prints the calibration samples and one `speed-check: loads <page>` line a page with each load's figures: when the commit, the controls script and the paints came, how the counting ended, and the work counted with and without that cut. No verdict reads them; they are there to try another way of counting on real loads |
| `unit tests (<workspace>)` | One leg each for `apps/web` and `packages/checks`, each on its own runner and all at once: the frozen install, the pinned gitleaks (below; the `packages/checks` leg only, whose pre-push tests run it), then `bun run --cwd "$WORKSPACE" test --testTimeout=15000`. See "Unit tests in CI" below |
| `unit tests (packages/deploy, packages/pipeline, packages/schema)` | The other workspaces with a `test` script, one after another on one runner: the frozen install, then a step for each with the same 15-second test limit and its own 15 minutes. A suite that fails or runs out of time fails the job, and the later ones still run |
| `data validator` | `tools/validate.py` (with `--today "$(TZ=Asia/Kolkata date +%F)"` so dates recorded in Indian time do not fail between 00:00 and 05:30 IST; without the argument the validator takes India's date itself, as its tests do) and the `tools/test_validate_*.py` tests (run in parallel through `tools/run_validator_tests.py`) use a shared Python 3.12 virtual environment. CI verifies the package hashes in `tools/validate-requirements.txt` during installation. The private `data/my-notes.yaml` is never in the repository, so the validator skips the `my_note` links, as it does on any machine without that file. The log shows only `data validator: N error(s), exit status S, W warning(s)` (warnings never fail the job): the validator's messages can quote a rejected value, which may be private, so they and its report stay in the runner's temp folder, which nothing uploads. To read them, run `uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python tools/validate.py` locally. **Needs PR #4 on `main` first:** the skip and the `tools/test_validate_*.py` tests arrive with it. Before that, the job fails on every clean checkout (two `my_note` errors, and discovery that finds no tests exits 5). That is intended: Python is pinned to 3.12 or later so "no tests" fails, and no step masks a failure (T10) |
| `secret scan` | gitleaks 8.30.1 over the whole history, downloaded from its GitHub release and checked against the release's SHA-256. Inline `gitleaks:allow` comments are ignored (`--ignore-gitleaks-allow`), and the job fails if the checkout holds a `.gitleaksignore` or `.gitleaks.toml`, so a change cannot quiet the scan. It reads every ref, merge commits against their first parent (so a key added while resolving a merge is seen), file type changes (a symlink replaced by a file) and files Git attributes mark as binary (`--log-opts="--full-history --all --diff-filter=uxdb --text --diff-merges=first-parent"`). gitleaks' own output names each finding's file, commit, author and email, so it and its report stay in the runner's temp folder, which nothing uploads; the log shows only `secret scan: gitleaks found N finding(s), exit status S`, and you read the findings by running the same command locally. gitleaks 8.30.1 logs a Git read error and carries on, so the job refuses an incomplete read: every reachable object must list without error first (`git rev-list --all --objects`), `git log` must produce every patch with the scan's own options (`-p`) without an error, and afterwards the commits gitleaks reports scanned must equal the commits `git log` lists for the same options, or the job fails with `gitleaks scanned … commits, but the history has …`. Its rules come from `.github/gitleaks.toml`. On a pull request the job uses the base commit's copy of that file, not the pull request's, so a pull request cannot loosen the scan that checks it: a pull request that changes or deletes the policy fails with `policy changed: owner review` (merge such a change only after reading it; the next pull request is then scanned with it). Only the first pull request, whose base has no policy yet, uses its own, and the log says which policy ran. A pull request still runs its own `ci.yml`, so it could edit the job itself; every `.github/**` change is owner-reviewed and never auto-merged for that reason. The policy is gitleaks' own default config, copied unchanged except that the global allowlist no longer skips files by name: text formats (SVG, lockfiles, glTF and the like), document and binary extensions (`.pdf`, `.docx`, `.bin`, `.exe`, `.gem` and the like) and the `vendor/` and `bower_components/` folders are all scanned. Only images and fonts stay skipped (the scan reads Git history, where installed packages never appear, so skipping `node_modules` or Python library folders protected nothing); the header of that file says how to refresh it. GitHub's own secret scanning skips that one file (`.github/secret_scanning.yml`), because its allowlist holds gitleaks' 16 public sample Google keys; gitleaks still scans it. Because images and fonts are skipped by extension, the job also fails if a tracked file with an image or font extension is text (it has no NUL byte; each blob is read as Git stores it, so `.gitattributes` cannot mark it binary), printing only how many and their blob ids, never a name. On a pull request it also reads every image- or font-named blob the pull request's own commits add, so a text file under such a name that a later commit removed still fails: gitleaks skips those names, and the email check looks only for addresses. The same job then fails if any tracked file holds an email address outside the noreply and example domains, in its content or in its name; the one other address allowed is the site's public contact alias, hello@carryjournal.com (ADR-0033), and only written exactly so, in lower case, standing alone: another address at that domain, a subdomain, or a longer address containing it still fails, whether the local part goes on before it with any character the email standard allows there (o'hello, bounce=hello, x!hello, a backtick, so the alias is never written in a Markdown code span, or any non-ASCII character, as in an internationalised mailbox such as éhello) or the domain goes on after it (.com1, .com-x, .com.a.b, or any non-ASCII character straight after it or after a dot, as in .com.рф), or an at sign comes straight after it (a second domain), or the next unescaped quote after it on its line is followed by an at sign (a quoted local part that holds the alias, with more text or not), so the alias is allowed only as the complete mailbox. So copy must not glue non-ASCII punctuation to the address: a curly quote, an em dash or a no-break space straight after it fails, while ASCII punctuation (`.`, `,`, `)`) or a space is fine. The step reads bytes (`LC_ALL=C`), matches a local part with every such character (and any byte of 0x80 or above) before the character next to the @, and matches the alias with a continuing domain (a byte of 0x80 or above, an at sign, or text up to a quote followed by an at sign) as a second `-e` pattern of the same `grep -o`, which prints the longer match, more than the alias. (Joined into one `a|b` expression, macOS grep, which the T10 tests run, prints a later match for `hello@…@…`.) It prints only how many files and their blob ids, never a path or an address, because a file's name can hold the address itself; find a file from its id with `git ls-files -s | grep <blob id>`, or any blob with `git log --all --find-object=<blob id>`. On a pull request it also reads every blob the pull request's own commits add (from the base commit to the head; for a merge commit, the files that differ from every parent, so a conflict resolution is read too), so an address committed and then removed in a later commit still fails, and so does an image- or font-named text file that a later commit removed; that can only be fixed by rewriting those commits before merging. History before the base is not read. It ignores case, reads every file as text whatever `.gitattributes` says, allows package versions (`name@1.2.3`) and image density suffixes (`logo@2x.png`), and reads images and fonts too, binary or not, because their metadata (a PNG `tEXt` chunk, XMP) can hold a creator's address; only `bun.lock`'s content is skipped, and every file's name is checked. **Needs PR #4 on `main` first:** until then it reports two files, `data/brands.yaml` and `tools/migrate/migrate.py` (blob ids `84d97096…` and `baa151df…` today), whose brand addresses PR #4 removes. The binary is used rather than `gitleaks/gitleaks-action`: the action's README (github.com/gitleaks/gitleaks-action) has it read the repository token on pull requests and asks organisation accounts for a licence key, and since v2 the action is not under an open-source licence. The binary needs no token and no key |
| `dependency audit` | Reports a result on every pull request and push to `main`. It runs the frozen install and `bun audit` with the pinned Bun 1.4.2 when the diff touches any `package.json`, the root `bun.lock` or `bunfig.toml`, or either workflow that runs the audit. It compares the pull request's base or the push's previous tip with the checked-out commit. An unavailable base or failed diff runs the audit too. A clean diff skips Bun setup, install and audit. The check is advisory so a newly published advisory can be fixed without blocking merges |

Node comes from `.node-version`; Bun is pinned to 1.4.2.

### Re-running part of CI

Each part of the site contract is its own job (task 89), so **Re-run failed jobs** re-runs only the part that
failed, plus `script contract`, which needs it: a Lighthouse failure re-runs `lighthouse` alone, not the type check
or the browser tests. Nothing passes between jobs: each browser-tests shard and `lighthouse` builds the site and runs
the gate's `check` on it, then tests what it just built, as the single job did before the split. The build takes a
few seconds, so building three more times costs less than sharing one build through an artifact, which would be
public and leave a gap between the check and the upload. None of these jobs needs another, so they all start at once.

Re-run only the newest run for a branch. Every run of `ci.yml` on a ref shares one concurrency group with
`cancel-in-progress`, so re-running an older run after a newer push cancels the newer run's jobs, and the re-run tests
the older commit.

### Unit tests in CI

No two workspaces' Vitests share a runner's cores (task 86): two have a runner each, and the three short ones take turns
on a third. `bun run test` at the root starts every workspace's
Vitest at once, each with its own pool of workers (Vitest's default is one fewer than the cores): on a 4-vCPU runner
that was five processes and 15 workers on four cores, and the heaviest tests, 1 to 2 seconds alone, missed Vitest's
5-second timeout in 15 of 42 failed CI attempts from 2 to 5 Dec 2026. CI never runs the root `bun run test`. T10 holds the
`unit-tests` job's steps to a fixed list, the leg's own command the only one that runs tests, and every other job's
`bun`, `node` and `vitest` command lines to fixed lists, so a test run added with one of those commands fails. It is a
guard against the root run coming back by accident, not a boundary: `npm test`, a wrapper script or a custom `shell:`
is not caught. It
also fails if the legs and the short job are not exactly the workspaces with a `test` script, so a new workspace's tests cannot be left
out.

CI's test-timeout policy is 15 seconds per test (`--testTimeout=15000`), three times Vitest's default of 5, which
local runs keep. It is a backstop for a slow runner, not the fix for load. A test that sets its own limit keeps it:
the 30-second limits on the site build, renderer, catalogue export and pre-push hook tests stay, because the local root
`bun run test` still runs every workspace at once (on a 10-core Mac, five pools of nine workers). To run it locally
without that contention, cap each pool: `VITEST_MAX_WORKERS=2 bun run test`.

`bun run test` includes the privacy wall's import ban (T8, `packages/deploy/src/imports.ts`): no public source may
import a private module. Private means the private folders and files, installed private packages, and anything that
resolves outside the repository (Neon N16). An import path starting with `/` is resolved as Vite resolves it: from
the public workspace's root, or, when no such file exists there, as a file-system path; both places are checked. For Vite's glob imports (`import.meta.glob`), every pattern, negated ones included, must
start with `./`, `../` or `/` (an unanchored `**` or a bare package name could match anywhere, Neon N2), and must
be a literal string. A pattern fails if its fixed folder (the path before the first wildcard) is a private folder
or resolves to the repository root or above it, if it has a `..` segment anywhere after the first wildcard (Vite
collapses `*/..`, so the fixed folder would not say where it lands), or if it has a `node_modules` segment
anywhere (Neon N10). An import's `?raw`, `?url` or `#…` suffix is stripped before these checks, so it names the
same file (N11). Its options
may only be `eager`, `import` and `query`, each a plain property with a literal string or boolean value: `base`
would move where patterns resolve, `exhaustive` would walk into `node_modules` and dot folders, and any other,
computed, shorthand or spread property is refused.

`bun run test` also builds the app: `packages/deploy/test/web-build.slow.test.ts` runs the real `apps/web` Vite
build into a temp folder, puts it through the gate's `check` and compares its pages with
`data/published-addresses.json`. On this machine, run the suite under the heavy-job lock (`bin/heavy-run.sh` in the director's reports folder), like any other whole-app build.

### `.github/workflows/dependency-audit.yml` — daily dependency audit

Runs the frozen install and `bun audit` on the default branch at 05:41 UTC daily. This catches advisories
published since the last dependency change. Its own workflow runs only the audit and lets pull request and
push CI keep their existing jobs and cancellation rules.

### `.github/workflows/deploy-public.yml`: build, then deploy

Runs on every push to `main`, once a day at 04:17 UTC (so `/performance` stays current, decision #17), and by hand
(**Actions → deploy-public → Run workflow**, on `main`). A push or a daily run whose build already is the live site
deploys nothing (see "When nothing changed" below).

**Waiting for CI.** Both `deploy` and `triggers` run `node packages/deploy/src/wait-for-ci.ts` after the artifact
download, before any Cloudflare step. Each attempt checks for one successful `ci.yml` **push** run on `main`
for the exact `GITHUB_SHA`. A pull request check cannot qualify. Scheduled runs, manual runs and re-runs can use
a completed push run, even if it finished before the deploy started. Only the wait step in each job receives
`GH_TOKEN` from the job token, with `actions: read` for the lookup.

The script polls every 15 seconds for up to 15 minutes. Of the 20 main push runs through `73c2d902`, the 17
successful runs took 3m01s to 5m26s from creation to final update. The limit leaves room for queueing and slower
checks. Each request has at most 30 seconds and the step stops after 16 minutes. A missing or unfinished run
at the deadline, an API error, an ambiguous result or any conclusion except success stops the job. This includes
CI cancelled by a newer push, before the stale commit check can run. Check the push run in Actions. Once CI
passes, re-run the failed job if the commit is still the tip of `main`. Otherwise check the newer push.

The workflow has five jobs.

1. **`build`** has no environment and no credentials. It installs with `--ignore-scripts` and runs
   `bun run build`. The build's Vite config writes a build-graph report beside the output folder
   (`apps/web/dist/client.module-graph.json`: every module the build resolved, and every output file's SHA-256;
   the build itself fails on a private module). The job renames the folder and its report together to
   `apps/web/dist/public-site` and `apps/web/dist/public-site.module-graph.json`, runs the gate's `check` on the
   folder (check 1 on the schemas, then seal and scan; it spawns nothing), and uploads exactly those two paths as
   the artifact `public-site`. It never uploads the run temp folder, where a failing gate writes its private
   diagnostics (T10 checks this).
2. **`deploy`** needs `build` and runs only when the ref is `main`, in the environment `public-production`. It
   checks out the same commit, installs with `--ignore-scripts`, downloads `public-site` into the run temp folder
   (the folder and its report side by side; the download fails if the artifact's digest does not match what was
   uploaded) and waits for CI. It then reads the tip of `main` with `git ls-remote` (`id: tip-first`), compares the build
   with the live site (`id: compare`, skipped on manual runs), and reads the tip again with the same script (`id: tip`).
   The first check comes before any step that receives the Cloudflare token, the second right before the gate step.
   In either, an unreadable, empty or malformed tip, or a malformed run commit ID, fails the step and the job.
   A valid tip that differs from the run's commit sets that step's `stale=true`: the first skips the comparison, the
   second skips the gate, live size and photo checks and is the job's `stale` output. At the
   tip, the gate step (`id: deploy`) runs unless the comparison said "same". The job uses the artifact built by
   `build`.

   ```sh
   node packages/deploy/src/bin.ts deploy "$RUNNER_TEMP/public-site"
   ```

   with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in that step's and the compare step's `env:` only. The gate seals and scans
   the folder again, then checks the build-graph report beside it (`public-site.module-graph.json`): it must be
   there, list every bundled `assets/` file, page, drawing (`drawings/`) and fabric figure (`fabrics/figures/`) with
   the same SHA-256 as the sealed copy, so a raw SVG copied into the site outside the build's cleaner is refused,
   and name no private module.
   The airline files are sealed as a set (`airline-files` otherwise): the one summary names exactly the rules and size
   files that are there, by their digests, and each bag it lists is in the size file the page reads for it and no other,
   with the same versions measured. The build lists none there: each bag page and card carries its own numbers, and the
   build stops if a bag's counts and sizes do not cover the same versions.
   The allow-list accepts sharing images at `assets/og-<hash>.png`, with 12 lowercase hexadecimal digits.
   Each must be an opaque 1200 × 630 RGB PNG with only IHDR, IDAT and IEND chunks. The build names these
   files from the PNG bytes. The gate checks their format and the build graph without pinning individual images.
   If the build reports a missing or unexpected sharing image, run `bun apps/web/build/make-sharing.ts`
   and commit the changes under `apps/web/build/sharing/`.
   It then runs the dry run (`wrangler deploy --dry-run` must print exactly "No bindings found.").
   After the dry run it verifies that the sealed files and configuration are intact (`file-changed` otherwise). It then
   **uploads, verifies, then promotes**, so an unchecked version never serves traffic:
   1. reads the active deployment (the version to return to), and stops unless preview URLs are off
      (`live-subdomain`: they would serve even a version the gate then refuses). workers.dev may be off, as on the
      first deploy, or on;
   2. `wrangler versions upload --tag <deploy tag>`: a new version with no traffic. The tag is the first 12
      hexadecimal characters of a SHA-256 over the site's fingerprint (every sealed file's path, size and hash, and
      the emitted `wrangler.json`; the same one CI's `lighthouse` job compares) and Wrangler's installed version, so
      the version records exactly which sealed build it is; `triggers` and `compare` rely on it;
   3. checks that exact version's bindings, and the script's settings, through the API: no tail consumers
      (`tail_consumers` or `streaming_tail_consumers`), logpush off and no observability export (no
      `observability.logs` or `observability.traces` destinations);
   4. reads the active deployment again, immediately before the write, and stops with `deployment-changed` if
      anything else deployed in the meantime (compare and swap on the deployment id);
   5. `wrangler versions deploy <id>@100%`;
   6. confirms the new version is the active one, alone at 100%, and the live settings match. Cloudflare can take
      a moment to show a write, so while the deployments endpoint still shows the earlier deployment the gate reads
      again: up to 4 more reads while it has not converged, waiting 2, 4, 6 and 8 seconds, and, on a separate
      count, up to 2 more on an API error, waiting 2 and 4 seconds (Neon N5, N12). One confirmation is therefore at
      most 7 reads and 26 seconds of waits. If the new version is still not the active one after the 5th
      convergence read, the run fails with `deployment-changed` and **never rolls back** (N5a): a slow
      endpoint is not a check-3 failure, and the version may be live a moment later.

   Only if step 6 finds a definite mismatch (a check-3 failure of the promoted version) does the gate roll back by id to the previous version, only if that version
   itself checks clean and the new version is still the active one (one read), and only if the active deployment,
   read once more immediately before the rollback, has not changed; otherwise it stops with `deployment-changed`
   and never rolls back over someone else's deployment. After the rollback it confirms the previous version the
   same way (at most 7 reads), and fails with `live-after-rollback` if it is not the active one by then, after
   printing each problem it found with the reply's HTTP status where there was one.

   **Live size check.** When the gate step succeeds, or was skipped because the build is live already, the step after it runs
   `node packages/checks/src/cli/live-size.ts live-size-artifact/public-site` (no token, no environment variables;
   site audit P-2). That folder is a second copy of the run's artifact, downloaded with the same digest check before the
   gate step. The check fetches every HTML page in it from `https://carryjournal.com`, twice: once asking for
   Brotli alone (`Accept-Encoding: br`) and once for gzip alone. The not-found page is fetched as readers get it, at a
   path no page has (`/carry-journal-live-size-missing-page`), and must answer 404 (ADR-0046), not 200.

   - **Budgets and coverage.** Each page's budget comes from its route type in `packages/deploy/route-budgets.json`
     (ADR-0017 amendments of 4 Dec and 20 Dec 2026), the same largest passing size `bun run size` holds it to (a listing
     or collection passes up to 39,999 B and fails at 40,000 B; bag detail pages pass up to 16 KB;
     every other non-listing page passes up to 14 KB), so the two checks can never disagree on a number
     (`apps/web/dist/client/fabrics/ultra.html` is
     `/fabrics/ultra`). Each built page gets one gzip and one Brotli target. Before any request, the check refuses the
     configuration if the budget file does not parse, a built page matches no route type or more than one, or the
     folder has pages but no `404.html`, whose probe below ADR-0046 requires.
   - **Freshness.** A deploy takes a while to reach every edge location, so a reply is measured only when it answers
     200 (404 for the not-found page) and its decoded body is byte for byte the built file. Pages that do not are asked for again every 5 seconds
     (`LIVE_RETRY_DELAY_MS`), with no new round starting after 90 seconds (`LIVE_FRESH_WINDOW_MS`); a page that still
     differs fails as `not the deployed build after 90 s`, with the reason. A change at the edge that rewrote the
     HTML would show the same way.
   - **Verdict.** It counts the bytes as they arrive, still encoded, and fails the job, printing one line per page and
     encoding, if a page is over its budget, arrives with no `content-encoding` (the edge's compression rule stopped
     applying) or in another encoding, never serves the built file, or cannot be fetched. A timed-out request is
     treated as a stale page: asked again while the 90 seconds allow another round, then failed as `not the deployed
     build after 90 s`. A request that fails any other way, with no complete reply, fails at once.
   - **Time.** `LIVE_CONCURRENCY` requests run at once, each with 6 seconds to finish
     (`LIVE_REQUEST_TIMEOUT_MS`), and lines print in row order. The step stops after 4 minutes.

   It does not roll back: a red run is the signal, and the build stays live. `bun run size` measures the built files at
   the edge's levels; this measures what the edge actually served, which can differ by some tens of bytes from run to
   run. To run it from a machine, with read-only GETs, build the commit that is live, then run
   `node packages/checks/src/cli/live-size.ts` (the folder defaults to `apps/web/dist/client`).

   **The photo check**, the job's last step, then runs `bun run photo-check`: every photo file the bag rows list
   (`model.photos` in `data/bags/`) must answer at `https://carryjournal.com/photos/…` with a 200 and no redirect, its
   own content type, at most its size cap (small AVIF/WebP: 56,000/103,500 bytes; large: 120,000/180,000 bytes) and the listed SHA-256. What fails is
   asked for again for up to 90 seconds, and the check stops after 150. It uses no credential, runs even when the live
   size check failed, and is skipped on a stale run or after a failed gate step. A missing or different photo turns the
   run red and leaves the deploy in place; a pull request removing the affected rows clears it. With no photo listed
   it passes. Photos served beyond the listed ones are not looked for. Lighthouse on the live site runs in its own job,
   `lighthouse`, below.

   The reads that guard a write (step 1, step 4, and the two reads before a rollback) are single reads: if one
   fails, the gate changes nothing and stops, printing `live-api-error` with the reply's HTTP status when there
   was one. The confirmations (the preview-URL check, step 3, step 6, the rollback target and the check after a
   rollback) retry an API error up to 3 reads in all, waiting 2 and 4 seconds (step 6 and the check after a
   rollback also wait for convergence, as above), and an API error never triggers a change.
3. **`overtaken`** runs when `deploy` reports `stale=true`. The job checks out the run's commit and runs a Node
   script with no package install or production environment. It uses the job token with `contents: read` and
   `actions: read`. On the first attempt it reads the tip of `main` again and checks GitHub for a `deploy-public.yml`
   push run for that commit on `main`. A run in `pending`, `requested`, `queued` or `waiting` counts. If the API has
   yet to list one, the script checks again after 2, 4 and 8 seconds. It logs the waiting run's ID on success and
   fails if none appears. The script rejects stale re-runs before reading Git or GitHub, including a re-run of
   `overtaken` alone. A stale run makes no release.
4. **`lighthouse`** (Lighthouse on the live site) needs `deploy` and runs once the gate step (`id: deploy`) has
   succeeded, so the build is live and the run is a release, even when the live size check after it failed: the deploy
   job's `deployed` output is `true` only on that step's success. It also runs on a daily run whose compare step said
   "same" (the job's `same` output), because it notices missing security headers and outdated files on the live site,
   which the comparison cannot see. The job's condition is `!cancelled() && needs.deploy.outputs.stale != 'true' &&
   (needs.deploy.outputs.deployed == 'true' || (github.event_name == 'schedule' && needs.deploy.outputs.same == 'true'))`.
   A live size failure still fails the deploy job and the run. Lighthouse skips stale or cancelled runs, pushes
   that deployed nothing, runs where the gate step failed, and runs that skipped `deploy` (`apply_triggers` or a branch
   other than `main`). It has no environment and no
   credential, read-only `contents` permission, and runs nothing beside the gate's token: it checks out the same
   commit (`persist-credentials: false`), sets up Node from `.node-version` and Bun 1.4.2 (no cache), installs with
   `--frozen-lockfile --ignore-scripts`, downloads this run's `public-site` artifact to `lighthouse-artifact`
   (with a digest check), and runs in 8 matrix legs (`1/8` to `8/8`, one page per leg)
   `bun run lighthouse --warn-speed-budgets live --base-url https://carryjournal.com --built lighthouse-artifact/public-site --shard="$SHARD"` in the
   runner image's Google Chrome (`CHROME_PATH=/usr/bin/google-chrome`; nothing more is installed): the same budgets
   as the pull-request check, on the live listing, `/bags`, bag page and `/fabrics/ultra` (P-4), and the first bag page
   with photos once there is one, with the two runner-sensitive
   speed budgets (text-led LCP minus TTFB under 100 ms and content-page total blocking time under 50 ms) warning instead of
   failing ([ADR-0017 two-speed-budgets amendment](adr/amendments/0017-two-speed-budgets-warn.md)), except that the
   page with photos fails from 300 ms ([gallery photos amendment](adr/amendments/0017-gallery-photos.md)), total
   blocking time judged on the middle of the three runs
   ([live blocking-time amendment](adr/amendments/0017-live-blocking-middle.md)), and server response judged on all three runs, failing on fewer than two cached loads (`cf-cache-status: HIT`) or fewer than two
   loads under 500 ms. One load of 500 ms or more triggers a warning with its probe number and time.
   Fewer than two loads under 100 ms also trigger a warning
   ([live server-response amendment](adr/amendments/0017-live-server-response-stalls.md)). Every other
   budget and build-identity check still fails on a violation. Just before and just after
   the runs, each of those four live pages and each file their built HTML names in a `src` (the bag page's
   drawings), and after the runs every same-origin request the runs made, before or after the largest paint (the
   deferred controls script among them), must answer 200 with its built file from that artifact, or the step fails
   without a verdict; each of those requests must also have got a 200 and the built file's size in the run itself,
   and carry no query string but a drawing's own version (`?v=` and the first six characters of its file's SHA-256;
   the bytes any other query selects need not be the bare path's), and the body Chromium received for it in each run must hash (SHA-256) to its built file's, since a
   drawing one digit off is the same size: GitHub's "Re-run failed jobs"
   re-runs this job without `deploy`, and by then a newer release may be live, whose pages can be byte for byte the
   same while a drawing at the same URL is not, so a pass is only ever this run's build's. Before the runs the check
   also asks for the icons, font and other files those pages name, compares every answer's headers with the ones
   that build sends, and starts the runs only after one pass over the whole list with nothing wrong
   ([below](#the-check-before-the-live-runs)). A failure prints a line
   naming the page and the metric with its three runs, and fails the run; the deploy has already happened and
   stands, so fix the page in a pull request. The step stops after 10 minutes and the job after 15.
5. **`triggers`** runs only on a manual run on `main` with **apply_triggers** ticked, in `public-production`, and
   on that run it replaces `deploy` (which is skipped). It is needed once, **after** the first deploy, on the same
   commit: `wrangler versions deploy` applies none of the config's triggers, so the first deploy leaves workers.dev
   as it was (off, per setup step 1), and this job turns it on. Its tip-of-`main` check fails if the commit is stale.
   When the commit is still at the tip, it runs `node packages/deploy/src/bin.ts triggers "$RUNNER_TEMP/public-site"`:
   the same check 1, seal, scan,
   build-graph check and dry run. Turning workers.dev on serves whatever the Worker already runs, so the gate then
   checks the live Worker first, and changes nothing if any check fails:
   - the active deployment must be readable, and the script settings and every version it serves must show
     exactly the expected bindings, no tail consumer, logpush off and no observability export;
   - it must be one version at 100% (`live-version-not-sole`);
   - that version's `workers/tag` must equal the deploy tag of the build this run sealed: a version with no tag,
     such as the dashboard placeholder, is `live-version-untagged`, and another build's is
     `live-version-not-sealed`. There is no fallback, so workers.dev only ever goes on for a build the gate
     sealed, checked and promoted;
   - the active deployment is read again just before the write (`deployment-changed` if it moved).

   Only then does it run `wrangler triggers deploy --config <sealed>/wrangler.json`, which sets them as the
   definition says:
   **workers.dev on** and **preview URLs off** (`workers.ts`). It uploads and promotes nothing, then checks the live Worker's bindings and its
   workers.dev and preview-URL settings. The config has
   no routes, so routes and custom domains attached in the dashboard are left as they are (Wrangler 4.168 publishes
   routes and domains only when the config lists some).

#### When nothing changed

On a push and on the daily run, if the commit is still the tip of `main`, the compare step runs `node packages/deploy/src/bin.ts compare
"$RUNNER_TEMP/public-site"`: check 1, the seal, the scan and the build-graph check (a failure fails the job, as it would
in the gate step), then up to seven single reads from Cloudflare. It runs no Wrangler and changes nothing. It writes
`same=true`, the only thing that skips the gate step, when all of this holds:

- the active deployment is one version at 100%, and its `workers/tag` is this build's deploy tag;
- that version and the script settings show no binding, tail consumer, logpush or observability export, and preview
  URLs are off;
- the active deployment, read again last, has not changed.

Anything else, a failed, slow or malformed read included, prints its rule and passes without `same=true`, and the gate
step runs as it always did.

- **What counts as a change:** the site's files with `_headers` and `_redirects`, the settings in the emitted
  `wrangler.json`, and Wrangler's version.
- **What does not:** a change only to the gate's scripts or the workflow. The new scripts still check every build, and
  the next deploy uses them in full. To use them sooner, run the workflow by hand.
- **A manual run never compares.** With **apply_triggers** off, one that reaches the gate step at the tip of `main`
  tries to deploy, whatever is live. With it on, the `triggers` job runs instead and uploads nothing.
- **Rolled back or replaced by hand:** the next push or daily run that gets that far finds the difference and deploys
  `main` again. Whether workers.dev is on is not compared.
- **Releases:** a run that skips the gate step is not a release, so merging a changelog pull request creates none. A
  gate step that succeeds is one, even when nothing changed, as on a manual run.

Two things stay open. If a deploy goes live but its gate step then fails (the confirmation ran out, or Wrangler exited
non-zero), later pushes and daily runs of the same build say "same", so that release gets no changelog entry, and until a
daily run no live Lighthouse check either: run the workflow by hand with **apply_triggers** off, which deploys the current
`main` again. And if something at Cloudflare removes the security headers, the daily Lighthouse run is what notices,
which can take a day or more.

One deploy runs at a time and a running deploy is never cancelled (`concurrency: deploy-public-<ref>`,
`cancel-in-progress: false`). Both jobs that write to the Worker, `deploy` and `triggers`, run only on `main`, so
every gate run against `carry-journal` shares the one group `deploy-public-refs/heads/main`. If more runs arrive
while one is deploying, they wait in the order they arrived (`queue: max`, up to 100 waiting runs; GitHub's default
would keep only the newest waiting run, so a re-run of an old run could evict a newer one). Each runs in turn, and
the tip-of-`main` checks keep stale commits out of the compare and gate steps. A stale deploy run passes only if `overtaken` finds a
push run for the current tip still waiting in GitHub. Runs on other branches have their own group, so a manual run
there cannot displace a waiting `main` deploy. The group
serialises the gate's own runs only: a promotion from the dashboard while a run is checking makes that run stop
with `deployment-changed` (see `packages/deploy/README.md`, "Concurrent deployments"). Do not promote by hand
while `deploy-public` runs.

Every action in these workflows is pinned by its full commit SHA with the version in a comment, and only the approved
actions are used (`actions/checkout`, `actions/setup-node`, `oven-sh/setup-bun`, `astral-sh/setup-uv`,
`actions/upload-artifact`, `actions/download-artifact`). Jobs have `contents: read`, with `actions: read` for run or artifact lookups. Checkout never
keeps the repository token in the working copy. To update an action, change the SHA and the comment together.

### `.github/workflows/preview.yml` and owner setup

The shared `carry-journal-preview` Worker serves one PR at a time. Anyone with its workers.dev URL can
read it. Only approve public material. This workflow starts after it lands on `main`.

1. Create `carry-journal-preview` in Cloudflare with a harmless placeholder, no bindings, routes or custom
   domains. Enable workers.dev, disable Preview URLs and leave production alone. Create a separate account
   API token with Workers Editor scoped to this Worker alone.
2. Keep preview in a separate Cloudflare account or verify isolation before adding the token to GitHub.
   In the same account, confirm that a read of `GET /accounts/{account_id}/workers/scripts/carry-journal/subdomain`
   with the preview token returns **403**. Stop on any other response and correct the scope or move preview
   to a separate account. Never put the token in a log or the repository.
3. Create the GitHub environment `public-preview`. Restrict deployments to the branch `main` and require
   owner review. Set its secret `PREVIEW_API_TOKEN` and variables `PREVIEW_ACCOUNT_ID` (32 hex characters)
   and `PREVIEW_SUBDOMAIN` (just the account label between the Worker name and `.workers.dev`).
   The gate step alone gets the first two as `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Before approval, compare the PR number, head SHA, CI run link and artifact digest in the run summary
   with the intended public content. The summary job builds main's redirect rules and identifies one
   unexpired artifact through the public GitHub API. It has no environment or deployment credentials. The
   `workflow_run` job requires successful owner-triggered PR CI from this repository targeting `main`.
   It checks out the event's main commit, installs from main's frozen lockfile and downloads only that
   run's `preview-site` by the summarized artifact ID into runner temp. Immediately before the gate, it
   checks the PR is still open against main at the approved head. The site and graph are inputs. Main's
   `bin.ts preview` seals and scans the site, emits its own `wrangler.jsonc`, checks the graph and requires
   exactly one `X-Robots-Tag: noindex` for each previewed page in `builtPages` (`/`, `/bags`, `/backpacks`,
   the fabric backpack pages, `/bags/aer-city-pack-2`, `/fabrics/ultra`, any built combined listing, and every
   numbered or comparison fallback page) before starting Wrangler.
   Both Workers use the same dry run, upload, verification, promotion and rollback checks.
5. The credential-free smoke step compares every page in `builtPages` byte for byte and checks all seven security
   headers, exact `X-Robots-Tag: noindex`, every redirect with a query, `/bags#backpacks` and a past-end 404 on
   `/bags`, `/backpacks` and each built combined listing.
   Every short-address rule from main must still be present, with two exceptions: a type may move to another page of
   `/bags`, and a type that gets a page of its own or joins a shared list may leave `/bags`. The summary says when main
   has none. A PR that deliberately changes a short-address redirect in any other way fails the preview smoke check until
   main carries the change.
   A separate runner collects one Lighthouse run on `/backpacks`, prints scores in the summary and keeps
   the JSON report as `preview-lighthouse` for three days. Collection errors and missing reports fail the job.
   Review the preview result before merging.
   A smoke failure leaves the preview in place. If noindex fails, disable its workers.dev address and
   refer the failure to the owner (ADR-0045).

Locally run `bun run build`, then `bun e2e/serve.ts 8912` and, in another shell,
`node packages/deploy/src/preview-smoke.ts apps/web/dist/client 8912`. The port selects loopback with
a workers.dev Host header. No Cloudflare credentials are needed.

## Pre-push hook (on the Mac)

CI's checks run after a push has reached the public repository. The pre-push hook runs the privacy ones on the Mac
first, on what the push would send, and refuses the push if any fails.

**Threat model.** The hook guards against accidental leaks by the owner and by agents: a private address, a token or
a local-only file in what a push sends. The names it scans are exactly these. For addresses (CI's email rule): the
name of every file the new commits add, the author, committer and tagger names and the messages of the new commits
and pushed annotated tags, and the name of every pushed branch or tag. For secrets (`origin/main`'s gitleaks policy):
the same file names, names and messages, and the same branch and tag names. Author, committer and tagger emails are
read whole against the allow-list. The local ref a push starts from is not sent, so it is not scanned. It is hardened
against code and policy chosen
by the branch being pushed, the branch or working tree checked out, or another remote, and against these local Git
settings: replace refs, grafts, text-conversion and external diff drivers, and coloured output. The clone's other
local Git config, the Mac's tools on `PATH`, and anyone who can write into the clone's Git folder are trusted. It is a
first line, not the authority: CI's checks run on every pull request and on `main` whatever the hook did.

**Install once per clone** with `bun run hooks:install`. It writes a small fixed launcher into the Git folder that every
worktree of the clone shares (`$(git rev-parse --git-common-dir)/hooks/pre-push`), so one install covers the main
checkout and every worktree, and pins a reviewed copy of the checks beside it (`carry-index-checks/` in that folder):
`origin/main`'s, or, while `origin/main` has none, the local `main` branch's, only when asked with
`--from-local-main`, never a checkout's or another branch's. It edits no Git config and moves no hook. It refuses, and
changes nothing, while any `core.hooksPath` is set (in any worktree of the clone, from any config file, included files
and the global config too; `git config --show-origin --get-all core.hooksPath` lists them), while any config has an
`includeIf "onbranch:…"` section (it applies only on its branch, so it could set `core.hooksPath` after a checkout no
check sees), or while a pre-push hook it did not write is in the Git folder's `hooks/`, a symbolic link included even
when its target is missing; it lists each one and the file that sets it, so the owner removes them and runs
it again. A clone that still has the old tracked `.githooks` setting needs `git config --unset-all core.hooksPath`
first. It writes the launcher to a staged file and renames it into place, then checks that Git runs it: in every
worktree, `git rev-parse --git-path hooks/pre-push` must name the launcher, and the file there must be the launcher and
executable; otherwise it fails. Run from a branch whose installer differs from `origin/main`'s, it says so. Nothing
installs it automatically; `bun install` runs no hook setup. A change to the launcher reaches a clone only when
`bun run hooks:install` runs again.

**Where the checks come from.** The launcher takes them from origin's main branch, whatever remote the push goes to:
it extracts `packages/checks` from `refs/remotes/origin/main` into a private temporary folder and runs
`packages/checks/src/cli/pre-push.ts` from there with `node`. While `origin/main` has no checks at that path (before
they merge, or if they move), it runs the pinned copy, with one note naming the commit it came from; with no pinned
copy either, it refuses. It never runs the checkout's own copy. With no fetched `origin/main` it refuses the push until
`git fetch origin`. The gitleaks policy (`.github/gitleaks.toml`) also comes from `origin/main`, so a branch cannot
loosen the scan or change the code that checks it; the hook notes when the pushed commits change the policy. No step is
read out of a workflow file and run. The launcher sets `GIT_NO_REPLACE_OBJECTS=1` for itself and everything it runs,
so replace refs cannot show the checks other objects than the ones the push sends, and the checks refuse a clone with
an `info/grafts` file.

**What is checked.** For each pushed ref, the new commits are those that neither `origin/main` nor the remote's copy of
that ref already has (`git rev-list <pushed> --not <origin/main> <remote's commit>`). Nothing in the working tree is
read.

- gitleaks with `origin/main`'s policy and the `secret scan` job's history options (without `--all`: the range is the
  new commits), plus `--no-textconv`, `--no-ext-diff` and `--no-color`, `--ignore-gitleaks-allow`, an empty folder as
  its ignore path and, as its source, an empty folder with `GIT_DIR` naming the clone's Git folder, so no
  `.gitleaksignore` in a checkout reaches it; plus CI's checks that every patch can be read and that gitleaks scanned
  every commit. A tracked `.gitleaksignore` or `.gitleaks.toml` in the pushed tree is refused.
- The same gitleaks policy over the message and the author, committer and tagger names of every new commit and every
  pushed annotated tag. Every scan of text the hook builds (this one and the two below) writes each item, one
  commit's or tag's text or one name, to its own file and runs one `gitleaks dir` over them, so no scanner fragment
  and no match spans two items. gitleaks skips a file whose first bytes are a binary's magic number and still reports
  no leaks, so each file starts with one newline, keeping every item off byte 0. It still skips some files (a tar
  header further in), so a clean result counts only when gitleaks reports it scanned exactly the bytes written;
  otherwise the push is refused.
- CI's email rule, over the content and name of every blob the new commits add, merges included, so an address one
  commit adds and a later one removes still fails. The hook and CI's "No email addresses in tracked files" step
  both run `packages/checks/src/email-scan.sh`. Pull request CI runs the base commit's copy, and a pull request
  that changes the program fails that step for owner review.
  The rule reads plain addresses and addresses with an encoded `@`.
  The email program requires `perl` and fails closed when it is unavailable.
- The same rule over the message of every new commit and pushed annotated tag, and its headers other than ids (a merged
  tag's text in a `mergetag` header); the author, committer and tagger lines are read without their email and date
  (checked below), so an address in a name is refused. The one address it lets through there is Anthropic's noreply
  address in the Co-Authored-By trailer agents add.
- The same rule over the name of every pushed branch or tag (each remote ref a push does not delete).
- The same gitleaks policy over those branch and tag names (one scan per push, even one that sends no new commit) and
  over the name of every file the new commits add (one more scan per push): gitleaks' history scan reads a patch's
  text, not the path it adds.
- The author and committer email of every new commit, and the tagger email of every pushed annotated tag, each read
  whole against the same allow-list (a noreply address, one at example.com, example.org or example.net, or the public
  contact alias).
- CI's "No text files named as images or fonts" rule, over every blob the new commits add under an image or font name:
  one with no NUL byte in its first 8000 bytes (where git looks to call a file binary) is refused. CI's `grep -I` test
  reads more than that before it calls a file binary, so this refuses everything CI refuses; real images and fonts,
  which have a NUL in their header, pass.
- A refusal of any local-only path in the pushed tree or added by a new commit: `handoffs/`, `research/`, `design/`,
  `reports/`, `_backup-*/`, `drawings/raw source images/`, `drawings/gemini-inputs/`, `drawings/svg-inputs/`,
  `.claude/`, a top-level `_backup-archive-*.tar.xz`, `data/my-bags.yaml`, `data/my-notes.yaml` and
  `data/airlines/willmybagfit-seed.psv` (any case).
- The wall's Wrangler-config rule (`isWranglerConfig` in `packages/checks/src/wall.ts`, which `bun run wall` also
  uses), on the pushed tree and on every path a new commit adds. The rest of `bun run wall` (configs on disk, the
  build's Zod check) reads the checkout and stays in CI.

**What it prints.** A refusal names objects, never what they hold: the rule and the commit, tag or blob id, and for a
secret the line. A pushed ref is named with control characters escaped, or as `pushed ref N` (its place in what Git
passes the hook) when its name holds an address or a secret, or when its name could not be scanned. A file name that
holds a secret is named as `added file N of commit <id>`. It never prints an address, a token, message text, an
author, committer or tagger name, the remote's name or URL (which can hold credentials), or a file name. The one
exception is a fixed local-only folder or file a refusal is about (`handoffs/`, `data/my-bags.yaml`). A backup is
named by its family (`_backup-*/`, `_backup-archive-*.tar.xz`) and blob id, since its name is free text. gitleaks' raw reports stay in the hook's private temporary folder, which the launcher
deletes however the checks end, an interrupted push included.

A push that only deletes refs sends nothing and runs no check. A missing `gitleaks` refuses every other push with the
install command (`brew install gitleaks`; CI pins 8.30.1, and the hook notes a different local version). The hook needs
`git`, `node` and `bash` on `PATH`, not `bun install`. CI's `unit tests (packages/checks)` leg installs the same
pinned, checksum-verified gitleaks before its tests, which run the hook end to end and fail, never skip, without it. The hook
matches patterns, so private facts in prose pass, and pull request text and screenshots never go through it. Never
push with `--no-verify`.

## Lighthouse

`bun run lighthouse` (`packages/checks/src/cli/lighthouse.ts`, budgets in `packages/checks/src/lighthouse.ts`)
runs Lighthouse CI (`@lhci/cli`, Lighthouse 13) with its default mobile profile: a phone screen, simulated slow 4G
(150 ms round trip, 1.6 Mbps) and 4x CPU slowdown. It measures the home page, Learn, the backpack listings (including the UHMWPE page
`/backpacks/uhmwpe`, text-led), the directory (`/bags`, text-led), one bag page (`/bags/evergoods-civic-travel-bag-26l`, text-led) and one fabric note
(`/fabrics/ultra`, text-led) three times each, and judges every measure of a page on one run of its three, the representative run
Lighthouse CI picks: the run nearest the median first contentful paint and the median time to interactive (gate
reading 3, below). The other runs' values are printed beside it. `deploy-public`'s live check (after a deploy and on
the daily run) judges server response on all three runs and total blocking time on the middle value of the three
instead: the command applies those rules only when given `--warn-speed-budgets live` and
`--base-url https://carryjournal.com` together
([live server-response amendment](adr/amendments/0017-live-server-response-stalls.md),
[live blocking-time amendment](adr/amendments/0017-live-blocking-middle.md)). Every call, local and pull request
included, refuses a run whose report is a copy of another, also when its keys are written in another order.

**The local warm-up.** Before it asks the live site for anything, the live check serves the `--built` folder on
127.0.0.1:8828 (`e2e/serve.ts`) and loads each of the shard's pages from there once, in the same Chrome with the same
Lighthouse settings. So the live loads are judged on a runner that has already drawn the page. In 54 live checks to
24 December 2026, the first load on a runner had a blocking time of 50 ms or more in 298 of 426 shards, against 9 of 852
for the two loads after it, which left the middle of three as, in effect, the worse of two.

A probe on 24 December 2026 (run 51637660966) tried the idea on 20 fresh runners of one image, with a stand-in script and
one page, `/backpacks/x-pac`. The first live load was slow on 0 of 8 runners that had loaded a local copy first, on 8 of 8
that went straight to the live site, and on 3 of 4 that had loaded `https://example.com` first. The local copy's own load
was slow on all 8. It did not try other pages, and how slow a first load is differs by kind of page.

What this gives up: a first live load can now be faster than a reader's first visit in a browser they have just started,
in load time as well as blocking time. All three live loads are still judged, under the same limits.

The warm-up's Chrome can reach only 127.0.0.1, so it cannot fill Cloudflare's cache. Its blocking time is printed as "not
judged" and counts for nothing. If the warm-up fails, the log says so and the judged loads go ahead, on a runner that may
be cold, or warmed by some of its pages. Each stage has a limit: 60 s for the server to answer, 2 minutes and 10 s for the
loads and ending them, and 10 s for the server to stop before its process group is killed. Runs of a locally served build,
pull requests included, have no warm-up.

On pull requests and pushes to `main`, CI's `lighthouse` job passes `--one-run`: each page runs once, every budget
below is judged on that run except LCP minus TTFB and total blocking time, and those two are printed as "not judged
here" because the `speed check` job judges load and blocking time instead
([speed-check amendment](adr/amendments/0017-speed-check.md), options 1a, 2a and 3a). The Performance budget is judged
there on the score without its blocking-time part, and the full score is printed
([one-run score amendment](adr/amendments/0017-one-run-score.md)). The speed check judges the median of three CPU-scaled
traces, not Lighthouse's own blocking score, so the two can disagree. `--one-run` is taken alone, with
at most `--shard`. The live check keeps three runs and both budgets.

Just after a deploy, one Cloudflare location can briefly serve an unchanged page with another Content-Security-Policy,
most likely the previous release's. Files that are not pages have a policy that does not change between releases
([Where each policy applies](public-site.md#where-each-policy-applies)). The check before the live runs waits for that to pass, but one clean pass cannot
promise the browser the same answers later. If the live check fails only on that during a run, re-run the failed job
once, and look into it if it fails again.

### The check before the live runs

Before the runs, the live check asks for each measured page and each same-site file the page's built HTML names: in a
`src`, in a `<link href>` that loads a file (stylesheet, icon, touch icon, preload, module preload or manifest) and in
a `url()` of its own CSS, version strings kept. Each must answer 200 with its built file's body and with the headers
the built `_headers` sets, or the photo Worker's for a photo; these are the same header rules that judge the runs.
If any answer is wrong, it waits 5 seconds (`LIVE_RETRY_DELAY_MS`) and asks for the whole list again. The runs start
after one pass with nothing wrong.

A pass asks for `LIVE_CONCURRENCY` files at a time. All of this ends 90 seconds after the first request
(`LIVE_FRESH_WINDOW_MS`). A request waits at most 6 seconds, or what
is left of the 90 if that is less, and none starts later. Every line below fails the check, and says what was seen, not
why:

| The line ends with | What was seen |
|---|---|
| `never matched within 90 s` | The file was wrong every time it was asked for |
| `matched on 3 of 7 probes` | The file was right in some passes only |
| `was not checked before the 90 s limit` | The last pass did not get the file's whole answer in time |

A file that cannot be fetched fails after that pass, without another. A header in `_headers` that the check does not
record fails before any request. A Content-Security-Policy line gives the first 12 characters of the SHA-256 of the received and the
built policy, never the policy. When the received one equals an earlier release's, that release's policy was served;
it does not show from where.

The live job prints one diagnostic line per measured navigation, in collection order for each page. It includes
the unrounded `server-response-time` reading, the request start and deploy confirmation times in UTC, negotiated
protocol, connection reuse, connect and TLS durations, and the wait from send completion to response headers.
TLS can overlap connect. The wait covers network transit and time spent serving the request. The same line shows
the document's cache status, Cloudflare location suffix and content encoding from a diagnostics-only allowlist.
Missing, repeated or malformed header values and unavailable phases are marked `unavailable`, including connection
setup on a reused connection. A scheduled check of an already-live build has no new deploy confirmation time.
The live server-response rule reads `cacheStatus` (and prints `edgeLocation` on slow-response warnings); diagnostics
have no effect on build verification or pull-request and `main` verdicts, and collection adds no page requests.

When a response of a measured load came with another Content-Security-Policy than the build's, a `wrong policy` line
follows, for each page, run and address: a short hash of the received and the built policy, never their text, and the
Cloudflare location and cache status that answered. It tells an old release's policy at one location from a wrong one
everywhere.

When a load's total blocking time is 50 ms or more, the job also prints what that load's report says kept the main
thread busy, and the same for one faster load of the page, if there is one: the benchmark index (Lighthouse's measure of
the machine's speed, taken just before the page loads), main-thread work by kind, the time from first contentful paint
to the end of the last long task, and up to ten long tasks with their start, length and source. Durations are at 4x CPU
and starts are on Lighthouse's simulated timeline. A field the report lacks prints as "not available".

| Measure | Budget | Source |
|---|---|---|
| Accessibility, Best Practices, SEO | 100 | architecture doc, "Quality gates" |
| Performance | 95 or more (100 stays the target); with `--one-run`, of the score without blocking time | architecture doc, "Quality gates"; ADR-0017; [one-run score amendment](adr/amendments/0017-one-run-score.md) |
| Server response | under 100 ms (Lighthouse's `server-response-time`, as observed); in the live check, at least 2 of the 3 runs cached (`cf-cache-status: HIT`) and at least 2 under 500 ms, warning on a single stall or fewer than 2 loads under 100 ms | architecture doc, "Time to first byte": "Server response under 100 ms in Lighthouse", kept by ADR-0017; the live rule by the [live server-response amendment](adr/amendments/0017-live-server-response-stalls.md) |
| Cumulative layout shift | 0 | ADR-0017: "CLS 0 in the lab on every template" |
| Total blocking time | under 50 ms on content pages and on the listing; in the live check, the middle value of the 3 runs | ADR-0017: "total blocking time at 4x CPU 0 ms on content pages and under 50 ms on the listing", the content-page number changed to under 50 ms by the [content blocking-time amendment](adr/amendments/0017-content-blocking-time.md); on pull requests and pushes to `main` the `speed check` judges blocking time instead ([speed-check amendment](adr/amendments/0017-speed-check.md)); the live check's middle value by the [live blocking-time amendment](adr/amendments/0017-live-blocking-middle.md); content-page blocking time warns on live deploys ([amendment](adr/amendments/0017-two-speed-budgets-warn.md), [per-page amendment](adr/amendments/0017-speed-budgets-page-by-page.md), [base-comparison amendment](adr/amendments/0017-speed-budgets-compare-base.md)) |
| LCP minus TTFB | under 100 ms on text-led pages, under 300 ms on image-led pages | ADR-0017: "LCP minus TTFB under 100 ms on text-led and 300 ms on image-led pages"; measured unthrottled (gate reading 2, below); on pull requests and pushes to `main` the `speed check` judges load time instead ([speed-check amendment](adr/amendments/0017-speed-check.md)); text-led 100 ms warns on live deploys ([amendment](adr/amendments/0017-two-speed-budgets-warn.md), [per-page amendment](adr/amendments/0017-speed-budgets-page-by-page.md), [base-comparison amendment](adr/amendments/0017-speed-budgets-compare-base.md)) |
| Requests before LCP | 2 or fewer on text-led pages (the page, the font), 3 or fewer on image-led pages (the page, the font, the LCP image), and no other kind; on an image-led page every run's largest paint must be an image requested before it | ADR-0050 (amended 1 Dec 2026); ADR-0051 (D-4, 30 Nov 2026); counted as the requests the largest paint needs (gate reading 1, below) |

The documents set LCP itself only as a field figure (ADR-0017: "field LCP (p75) under 1.0 s"), and the spike found
Lighthouse's simulated LCP "not comparable" with it, so the check asserts LCP minus TTFB. It reads that from
Lighthouse's LCP breakdown (`lcp-breakdown-insight`): the sum of the subparts after "time to first byte" (resource
load delay, load time and render delay), as measured in the page load. In the simulated profile Lighthouse loads the
page without throttling and applies slow 4G and 4x CPU in its model afterwards, so this figure is an unthrottled
one and depends on the machine. Lighthouse's simulated TTFB is an estimate built from the throttling's 150 ms round
trip, not a measurement, so the simulated LCP and TTFB are printed for reference only.

Three of these readings are set by [the Lighthouse readings amendment](adr/amendments/0017-lighthouse-readings.md)
(accepted by the owner on 3 Dec 2026, Option A): (1) requests before LCP are counted as the requests the largest
paint needs, (2) LCP minus TTFB is the unthrottled observed breakdown, and (3) the architecture doc's "median run" is
Lighthouse CI's representative run. ADR-0051's rule that nothing else starts before LCP is asserted by
`e2e/site.spec.ts` on the throttled Slow 4G profile, not by this gate.

Lighthouse has no audit for the requests a largest paint needs, so the check builds the list from three it has:
the document, every render-blocking request (`render-blocking-insight`), every font requested before the observed
LCP, and, when the LCP element is an image, that image (named by the breakdown's element). Requests that merely
start before LCP (the favicon, the deferred controls script, other images) are not needed by it; the check prints
them for each run without a budget. Of the documents, only the page's own (its requested URL) is allowed: another
document needed before LCP, an eager iframe's, counts against the "other than the page" budget, so it cannot take the
font's place. The Slow 4G test in `e2e/site.spec.ts` likewise leaves out only the main frame's navigation request,
never a subframe's. A request counts as started before LCP when it started before the observed largest
paint on the trace's own clock (`networkStartTimeTs` plus the request's start, against
`observedLargestContentfulPaintTs`). A result the check cannot read fails it rather than passing: an audit it reads
that reported an error or has no details (`server-response-time` among them), a run that ended on another page than
the one requested (`mainDocumentUrl` or `finalDisplayedUrl` differs, as after a redirect), a request table with no
`Document` row for the page measured, an LCP breakdown that is not whole (no first byte or render delay, either twice,
a load delay without its load time, or neither for an image), or a missing field.

With no argument the check serves the build sealed by the deploy gate on 127.0.0.1:8828 (`e2e/serve.ts`, so run
`bun run build` first) with Playwright's Chromium, and fails on every budget. Any mode accepts an optional trailing `--shard=<i>/<n>` (round-robin partition of `pagesToMeasure`; empty or invalid shards exit 2 before serving or loading Playwright). Optional leading
`--warn-speed-budgets main|live` or `--base-site <file> [--base-root <dir>]` downgrades only the two runner-sensitive
budgets (LCP minus TTFB under 100 ms on text-led pages, and total blocking time under 50 ms on content pages) to
warnings, printing the reading, budget and reason and emitting a GitHub Actions warning annotation in CI
([two-speed-budgets amendment](adr/amendments/0017-two-speed-budgets-warn.md); [per-page amendment](adr/amendments/0017-speed-budgets-page-by-page.md); [base-comparison amendment](adr/amendments/0017-speed-budgets-compare-base.md)). Every other check still fails: scores, CLS, server response, requests before LCP, image-led LCP minus TTFB, image-led LCP image presence, the listing's blocking time, and any build, serve, verification or measurement error. CI's `lighthouse` job no longer passes either flag or builds the pull request's base: the [speed-check amendment](adr/amendments/0017-speed-check.md) (option 3a) retired that comparison, and the job passes `--one-run` (above). With `--base-site`, after the first pass finishes, the two budgets warn for any measured page whose loaded files across all three runs, `_redirects`, serving config and `_headers` (minus CSP `'sha256-…'` hashes) match base (or on pushes to `main`). If a changed page fails either warnable budget and `--base-root` is given, the runner keeps the pull request server on 127.0.0.1:8828, starts the base folder's `e2e/serve.ts` on 127.0.0.1:8829, and runs one `lhci collect --numberOfRuns=1` across five alternating rounds (base and PR once per round, order swapped every round) into its own report folder with Chromium restricted to those two local origins, all within a single 15-minute deadline. Each side's five reports are read with `readRun` and checked with `receivedBodyProblems` against that side's build and catalogue. The budget then fails only if the PR median misses the budget and is more than 20 ms above the base median; otherwise it passes (if under budget) or warns, printing both medians and all ten values. A missing base folder, a new page, a server/collection/validation error, a count other than five per side, or the deadline leaves the first-pass failure standing (the step stops after 22 minutes and the job after 32). It stops at once if port 8828 is already in use, and as soon as the server
exits; it waits at most 60 seconds in all for the server's first answer, however long each try stalls. With
`--base-url https://<host> --built <folder>` it measures that live origin, and fails unless each measured page and
each file its built HTML names in a `src` is that built folder's file just before (with its headers, and with more
files: [the check before the live runs](#the-check-before-the-live-runs)) and just after the runs, and every
same-origin request the runs made, before or after the largest paint, is just after (each fetched at exactly the URL
Chromium asked for: a same-origin request with a query string fails the check, and so does one that got other than
200, or other than its built file's size, in the run). Those fetches, each stopped after 6 seconds, are its only wait for
the live site: before the runs, a list with a wrong answer in it (an edge can serve the previous release's copy for a
few seconds after a deploy) is asked for again as a whole until 90 seconds after the first request; after the
runs a file that differs fails at once (to run it from a machine, build the commit that is live and pass `--built apps/web/dist/client`); `--base-url` without `--built`, or any other argument, exits
with 2 before anything starts, printing the rule a refused `--base-url` breaks but never the value, which may hold
credentials or a token. In both modes every Lighthouse run uses `packages/checks/src/lighthouse-config.ts`: only the
Performance, Accessibility, Best Practices and SEO categories run (Lighthouse 13's Agentic Browsing category, which
the gate does not read, would fetch manifests a robots.txt points at, possibly on another origin), and a gatherer
hashes every response body Chromium received in the measured load. After the runs, each same-origin body in every run
must be its built file's, byte for byte (the `--built` folder, or locally `apps/web/dist/client`, which the sealed
build is copied from), and a request whose body the run did not keep or could not read fails too; a result that did
not run with that config is refused. Every line the check prints has its control characters escaped as `\uXXXX`,
since it names URLs and decoded paths the measured site controls and a raw line break could forge a GitHub Actions
workflow command. `CHROME_PATH`, when set and not blank, names the browser. Chromium's sandbox stays on, a Linux
workstation included, except on a GitHub-hosted Linux runner (`GITHUB_ACTIONS=true` and
`RUNNER_ENVIRONMENT=github-hosted`): Ubuntu 24.04's AppArmor restricts the unprivileged user namespaces the sandbox
needs, and that runner is a disposable VM loading only this site's pages, so there alone the check passes
`--no-sandbox` (`chromeFlags`). Reports go to a temp folder that is removed when
every check passes; when one fails, its path is printed. Lighthouse CI's own output goes to `lhci.log` inside that
folder (never printed in CI; only its escaped, redacted tail locally). When `lhci collect` exits non-zero in CI, the
runner prints a fixed reason matched against known Lighthouse runtime error codes and launcher/CLI messages (never raw
log text; `unrecognised` if none match), the measured page if it matches one, and how many loads had finished. Lighthouse CI runs in a process group of its own: Ctrl-C or
SIGTERM sends SIGINT to that whole group (the signal on which each Lighthouse closes the Chromium it started, which
runs in a group of its own), and kills whatever of the group still runs 10 seconds later. Run it under the heavy-job lock
on this machine.

To smoke-test diagnostic collection with Chrome against the locally sealed build, run `bun run build`, then run
`LIGHTHOUSE_DIAGNOSTICS_SMOKE=1 CHROME_PATH=/path/to/chrome bun run --cwd packages/checks test test/lighthouse.test.ts -t "logs one diagnostic line"`
under the heavy-job lock. The smoke test uses the Lighthouse CLI and checks three ordered navigation lines per page.

## Dependency updates

`.github/dependabot.yml` asks Dependabot for version updates every Monday, for the workflows' actions
(`github-actions`) and for the Bun workspace (`bun`, read from the repository root: the root `package.json` and
`bun.lock`, which list every workspace under `apps/`, `packages/` and `workers/`). Each ecosystem's updates come as one
grouped pull request, except that TypeScript and Biome each get their own (ADR-0047), with at most two open per
ecosystem, and only for a release at least 7 days old (`cooldown`). T10
(`packages/deploy/test/t10-workflows.test.ts`) holds the file's shape: version 2, the two ecosystems, the root
directory, the pull-request limit, the groups and the packages left to move by hand.

Security updates for actions are separate, are not held back, and follow the repository's Dependabot security setting.
For Bun, Dependabot offers version updates only, no security updates
([supported ecosystems](https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories),
read 8 Dec 2026). CI's `dependency audit` job (`bun audit`) is what reports an advisory in a locked package; fix it by
hand, in its own pull request.

Dependabot does not update these pins; change them by hand, in their own pull request, with the tests that hold them:

| Pin | Where | Held by |
|---|---|---|
| Bun (`bun-version: 1.4.2`) | every `oven-sh/setup-bun` step, and `.github/fetch-bun.sh` with the zip's SHA-256 from that release's `SHASUMS256.txt` | T10, "every setup-bun step pins the same Bun" and "the pinned Bun is downloaded right before every setup-bun step, whenever that step runs" (`BUN`) |
| uv (`version: 0.13.6`) | `ci.yml`, `data` job, `astral-sh/setup-uv` | |
| `pyyaml==6.0.4`, `jsonschema==4.26.0` | `tools/validate-requirements.txt` | T10, "the validator requirements lock pins every package and supplies SHA-256 hashes" and "validation and unittest discovery use a shared hash-checked virtual environment" |
| `GITLEAKS_VERSION` and `GITLEAKS_SHA256` | `ci.yml`, `secret-scan` job; change both together, the hash from the release's checksums file | the job's `sha256sum --check --strict` |
| `wrangler` (`4.168.0`) | root `package.json`. It is the tool that deploys the site, so it moves on its own, with the steps in "Moving Wrangler" below. Move it for an advisory or a feature the site needs | T6, the version it expects; T10, the `ignore` rules |
| `vite` (`8.3.8`) | `apps/web` and `apps/kit` `package.json`, the same version in both. It builds the site, and 8.4.0 changes the bundler and adds a package. Move it for an advisory or a feature the site needs, and compare the built site before and after | T10, the `ignore` rules |
| `@types/bun` (`1.4.2`) | root `package.json`. The types describe the Bun that CI runs, so they match `bun-version`. Move them with a new Bun, in the same pull request | T10, the `ignore` rules |
| `overrides.ws` | root `package.json` | `bun.lock` (`bun install --frozen-lockfile`) |
| Node | `.node-version` (every `actions/setup-node` step reads it) | T10, "Node comes from .node-version wherever it is set up" |
| Playwright for the airline checker | `tools/airline-checker/package.json`, outside the workspace; it runs daily from the main checkout (ADR-0032), so update it there by hand | |

Every Dependabot pull request still needs the owner's OK before it merges: AGENTS.md allows no new dependency
without it and keeps every version an exact pin, and `.github/**` never auto-merges. Before approving one, check
that each version in `package.json` is still exact (no `^` or `~`), that an action stays pinned by its full commit
SHA with the version in the comment, that a package new to the repository is one the owner has approved, and that CI
is green. Close a pull request that fails any of these.

### Moving Wrangler

Wrangler's version is part of the deploy tag, so merging a new one deploys the site even when no page changed. Its pull
request holds nothing else, and needs:

1. **T6's version.** Change the version T6 (`packages/deploy/test/t6-decoys.slow.test.ts`) expects, run it against the
   new release and read its output again.
2. **The sealed folder before and after.** List and hash `wrangler.json` and every file under `site/` before Wrangler
   runs and again after its dry run, before the folder is removed. The two lists must be the same. Put both in the pull
   request.
3. **The live version, noted before merging.** Write down the ID of the version that is live and known to be good, and
   the Worker's routes and custom domains.
4. **A revert, ready before merging.** If the site can wait, merging the revert brings back the earlier
   Wrangler's build. For an immediate [rollback by hand](#rolling-the-public-worker-back-by-hand), keep
   `deploy-public` disabled through the merge and follow the restart steps below. Check script settings, routes
   and domains separately and correct any changes by hand.
5. **A last look.** Afterwards, the expected version serves 100% of the traffic, the routes and domains are as noted,
   and preview URLs are off.

Merge it when no other merge or manual run is due until the live site has been checked.

## Setup only the owner can do

About 20 minutes, once, before the first deploy. **Create and restrict the `public-production` environment
(step 2) before merging the PR that adds these workflows.** Otherwise every push to `main` and the daily run
start `deploy` and fail for lack of a token, emailing you each time, and GitHub creates `public-production` on
first use with no branch rule.

1. **Create the Cloudflare API token, scoped to the one Worker.** Since 15 Sep 2026 an account-owned API token
   can be limited to individual Workers ([changelog](https://developers.cloudflare.com/changelog/post/2026-09-15-granular-worker-permissions/),
   [roles and permissions](https://developers.cloudflare.com/workers/authorization/)). "Editor" on one Worker
   can update and deploy it, but cannot create or delete Workers or touch any other Worker. It also cannot
   create the Worker, so do this in two steps:
   1. **Make `carry-journal` exist once, with both public hostnames off.** Dashboard → Workers & Pages → Create →
      start from the Hello World template, name it `carry-journal`, deploy. Then, in its Settings → Domains &
      Routes, turn **workers.dev off** and **Preview URLs off**: a Worker created in the dashboard starts with
      workers.dev on, which would serve the placeholder, a page the gate never sealed. `wrangler versions upload`
      cannot create a Worker, so without this step the gate stops with `worker-missing`. The placeholder has no
      bindings; the first gate deploy replaces it.
   2. **Create the CI token:** dashboard → Manage Account → Account API Tokens → Create. Permission: Workers,
      role **Editor**, scope **Specified Workers** → `carry-journal`. Nothing else (no zone, DNS, D1, KV or R2
      permissions, and no route permissions: routes are attached by hand in step 4).

   The gate itself calls only that Worker's `settings`, `subdomain`, `deployments` and `versions` endpoints. Whether
   Wrangler 4.168 needs anything more for an assets-only deploy is proven only by the first deploy. An
   authorisation failure shows in the log as `live-api-error: 401 "carry-journal"` (or 403), or as a
   `wrangler-auth-error` line after a Wrangler run
   (see "When a deploy fails"). **Fallback, only then:** a user token with Account → **Workers Scripts → Edit** on this
   account only (design section 7, the Release 1 token). It can change any Worker in the account, Kit Watch
   included, so replace it with the scoped token as soon as the cause is fixed, and record the error.
2. **Create the environment `public-production`.** GitHub → the repository → Settings → Environments → New
   environment → `public-production`.
   - **Deployment branches and tags:** Selected branches and tags → add the branch rule `main`.
   - **Allow administrators to bypass configured protection rules:** off.
   - **Required reviewers:** optional. With it on, each deploy waits for your approval; with it off, a merge to
     `main` deploys on its own.
   - **Environment secret** `CLOUDFLARE_API_TOKEN`: the token from step 1.
   - **Environment variable** `CLOUDFLARE_ACCOUNT_ID`: the account id, 32 lowercase hexadecimal characters
     (dashboard → Workers & Pages → Account details). It is not secret, so it is a variable; the gate refuses
     anything else.

   Do not add either as a repository secret or variable. No repository-level secrets should exist.
3. **Protect `main`** (U6): require pull requests and the three `ci` checks (`script contract`, `data validator`,
   `secret scan`). They appear in the list once `ci.yml` has run once. Do not require `dependency audit`: it is
   meant to show a new advisory, not to block merges (see the table above).

   In the same place, **require approval before any fork's workflow runs:** GitHub → the repository → Settings →
   Actions → General → "Approval for running fork pull request workflows from contributors" → **Require approval
   for all external contributors**, then Save. A pull request from a fork runs its own copy of the workflow files,
   and concurrency groups are shared across workflows, so a changed `ci.yml` could join `deploy-public`'s group
   and cancel a running deploy; after the promotion that would leave a version live without the gate's final
   check (Sol security re-run, C5-1). With the setting on, nothing from a fork runs until you approve it: read the
   pull request's `.github/` changes before you click **Approve and run**.
4. **First deploy, from GitHub, in two runs on the same commit** (sol security r3, S5-5). The token stays in the
   environment; nothing runs from the Mac. With step 1.1 done, nothing is public until the second run.
   1. **Deploy first:** merge to `main` (which starts `deploy-public`), or Actions → deploy-public → Run workflow
      → branch `main`, **apply_triggers** left off. This run does `build` then `deploy`: it uploads the site as a
      version tagged with its deploy tag, checks it and promotes it to 100%, replacing the placeholder. With
      workers.dev and Preview URLs off, the site is not reachable yet.
   2. **Then triggers, on the same commit:** Actions → deploy-public → Run workflow → branch `main`, tick
      **apply_triggers**, Run, before anything else is merged to `main`. This run does `build` then `triggers` and
      skips `deploy`. It rebuilds the same commit, which must seal to the same deploy tag, and turns workers.dev
      on (and keeps Preview URLs off) only if the live Worker is that build's version alone at 100%. Check
      afterwards: dashboard → Workers & Pages → `carry-journal` → Settings → Domains & Routes shows workers.dev
      **enabled** and Preview URLs **disabled**.
   3. Attach `carryjournal.com` and the `/api/*` route in the dashboard (design section 6).

   After that, only `deploy-public` is needed: later runs leave **apply_triggers** off. Tick it again only when the
   definition's `workers_dev`, `preview_urls` or routes change, and then on the commit that is live, right after
   its own deploy. If a merge lands between the two runs, run 4.1 again for the new `main`, then 4.2.

5. **Keep the two security contacts working.** `/.well-known/security.txt` and `SECURITY.md` name two ways to
   report a problem, and each depends on a setting outside the repository:
   - GitHub private vulnerability reporting on `anishbenji/carry-index` (repository → Settings → Code security →
     Private vulnerability reporting): verified enabled on 2026-12-02 (`gh api repos/anishbenji/carry-index/private-vulnerability-reporting`
     returned `{"enabled": true}`). The first `Contact:` line, `/security/advisories/new`, works only while it is on.
   - The Cloudflare Email Routing rule that forwards hello@carryjournal.com (ADR-0033) to the owner's inbox: the
     second `Contact:` line. Check it on the carryjournal.com zone's Email Routing page in the Cloudflare
     dashboard, and with a test message, after any change to the zone's mail settings.

Scheduled workflows run only from the default branch, and GitHub turns them off in a public repository after 60
days with no activity; re-enable it on the Actions tab if that happens.

## Rolling the public Worker back by hand

**Owner only. This procedure has not been exercised yet.** Use an authenticated Wrangler sign-in to the
Cloudflare account that owns `carry-journal`, with permission to deploy it. Run these commands from the repo
root with the pinned Wrangler (4.168.0). Keep the output private. Disable `deploy-public` in Actions and
wait for any running or queued deploys to finish before changing traffic. A new run could put the bad build back.

1. Record the current version and list the last ten deployments.

   ```sh
   ./node_modules/.bin/wrangler deployments status --name carry-journal
   ./node_modules/.bin/wrangler deployments list --name carry-journal
   ```

2. Under `Version(s)`, take the UUID beside `(100%)` for the last known good deployment. Match it to the
   `gate: version … is live and shows the expected bindings` line in that release's successful `deploy-public`
   log and note the commit SHA. Use the version UUID, never the deployment ID or tag. Replace the placeholder
   below and check the version's tag and bindings. Stop if the target is uncertain, an unexpected binding
   appears or the active deployment changed.

   ```sh
   version_id='<verified version UUID>'
   ./node_modules/.bin/wrangler versions view "$version_id" --name carry-journal
   ./node_modules/.bin/wrangler deployments status --name carry-journal
   ```

3. Roll back to the verified UUID and confirm the prompt for `carry-journal`. Use `rollback` because
   `versions deploy` can also sync script settings from a local config. Confirm the status shows only the
   restored UUID at 100%. Check routes, custom domains and script settings separately, including preview URLs off.

   ```sh
   ./node_modules/.bin/wrangler rollback "$version_id" --name carry-journal
   ./node_modules/.bin/wrangler deployments status --name carry-journal
   ```

4. Use the original `public-site` artifact from the restored release's `deploy-public` run (kept for three
   days). An old build can fail the `security.txt` expiry check. In a clean checkout of the restored commit,
   with GitHub CLI signed in, substitute the run ID from the Actions URL. Before running Lighthouse, set
   `CHROME_PATH` to the Chrome executable or install Playwright's Chromium with `bunx playwright install chromium`.
   Lighthouse does not discover system Chrome automatically. Check each command succeeds.

   ```sh
   run_id='<restored release run ID>'
   artifact=$(mktemp -d)
   gh run download "$run_id" --name public-site --dir "$artifact"
   bun install --frozen-lockfile --ignore-scripts
   node packages/checks/src/cli/live-size.ts "$artifact/public-site"
   bun run photo-check
   bun run lighthouse --warn-speed-budgets live --base-url https://carryjournal.com --built "$artifact/public-site"
   ```

   If the artifact has expired, repeat `deployments status` and confirm the verified UUID alone has 100%.
   On carryjournal.com, check the pages affected by the bad release against the restored commit. Look for
   specific text or images unique to that release and confirm the regression is gone. This is a spot check.
   If the UUID, page content or any live check disagrees, keep deploys disabled and investigate.

Keep `deploy-public` disabled until the fix or revert **is at the tip of main** and its push CI has passed.
A scheduled run could otherwise restore the bad commit, which already passed CI. Re-enable the workflow, then
choose **Actions → deploy-public → Run workflow** on `main` with **apply_triggers** off. Confirm the run uses
the corrected SHA and passes the gate and live checks.

## When a deploy fails

The gate prints one line per problem, naming a rule and where it applies (never a file's contents or a
secret), then a summary line. A `live-api-error` line carries the reply's HTTP status when the reply had one other
than 200 (`live-api-error: 403 "carry-journal"`): 401 or 403 means the token, whichever row it appears in. A line
with no status means there was no usable reply: a timeout, a network error, or a 200 reply whose body was
malformed or said `success: false` (Neon N13). GitHub emails you when the job fails.

A problem with a file in the site (from the seal, the bundle scan or the build-graph check) is printed without its
name, as `<rule>: #<n> <ref8>` (for example `no-matching-row: #1 3f9a02c1`): a file's name can itself be private,
and Actions logs of a public repository are public. `<ref8>` is a keyed hash under a key made fresh for each run,
so it cannot be matched by hashing guessed names. The next line says where the full paths are: `diagnostics.txt`
in a new `cj-gate-diagnostics-*` folder inside the runner's temp folder. That folder stays on the runner and is
deleted with it at the end of the job: no workflow uploads, caches or prints it (T10 checks this). To see the
paths, build and run the same `check` on your own machine (`bun run build`, then
`node packages/deploy/src/bin.ts check apps/web/dist/client`); there the file is in the system temp folder.
Only `_headers`, `_redirects` and the site folder itself (`.`) are printed by name.

**Cloudflare API error 10013 during promotion (#246).** The cause is unconfirmed. Before any retry, check
[Cloudflare Status](https://www.cloudflarestatus.com/) for Workers incidents. Use `deployments status` and
`versions view` as [above](#rolling-the-public-worker-back-by-hand) to check traffic and inspect the uploaded
UUID from the gate's `wrangler versions deploy` line, including its tag and bindings.

- If the previous good version still serves 100% and the upload checks out, re-run the current `main` deploy
  once Cloudflare is healthy. If the error recurs or the state is unclear, stop and investigate.
- If the new version may be serving traffic despite the promotion error, manually run the live size, photo
  and Lighthouse checks in [step 4 above](#rolling-the-public-worker-back-by-hand) using the failed run's
  commit and `public-site` artifact. Leave it live only if it serves 100% and all three checks pass.
  For a confirmed regression, [roll back](#rolling-the-public-worker-back-by-hand).

**Re-running.** Where a row below says re-run: re-run only the newest `deploy-public` run; otherwise run the
workflow again from `main` (**Actions → deploy-public → Run workflow**, on `main`). A re-run keeps its run's
commit. A stale re-run fails through `overtaken` or through the `triggers` guard. In either case the gate is skipped.
If the failed run's version did go live, a re-run of a push or daily run finds the build live and skips the gate step,
so it makes no release: run the workflow by hand with **apply_triggers** off instead ("When nothing changed", above).

| Summary line | What happened | What to do |
|---|---|---|
| `deploy-public: push run … is waiting for the tip of main` (`overtaken`) | The run's commit fell behind `main` and a push run for the current tip is waiting | Follow the waiting run by its ID |
| `deploy-public: no waiting push run …`, `deploy-public: a stale re-run cannot deploy …` (`overtaken`), or `deploy-public: this run is for …, but main is now at …; run the workflow again from main` (`triggers`) | The run's commit fell behind `main`. A first deploy attempt passes only when `overtaken` finds a waiting push run | Run the workflow again from `main` |
| `deploy-public: main tip is not a commit id` or `git ls-remote` error | The tip of `main` was empty, malformed or unreadable | Check that `main` is readable on GitHub, then re-run from `main` |
| Any rule line, then `the live site is not confirmed to be this build; the deploy step decides what happens` (compare step) | Not a failure. The live site is another build (`live-version-not-sealed`), was replaced by hand (`live-version-untagged`, `live-version-not-sole`, `deployment-changed`), has a setting out of order, or could not be read (`live-api-error`) | Nothing here: read the gate step, which runs next |
| `check 1 failed`, `seal failed` or `bundle scan failed` | The build broke a wall rule. Nothing was uploaded | Fix the cause the problem lines name, in a pull request |
| `copy-check` lines (as `#<n> <ref8>`), with `bundle scan failed` | Not a wall rule: a built page breaks one of `copy-check`'s three rule groups (`docs/writing.md`, "How `copy-check` reads a page"): it narrates the research or the selection (a phrase in `COPY_VOICE_PATTERNS` in `packages/deploy/src/copy-voice.ts`, such as "I couldn't find" or "my call"), uses an AI idiom (`IDIOM_RULES` in `packages/deploy/src/copy-idiom.ts`, a doubled word or an em dash in prose, in text not marked as sourced), or carries a claim tag that is not one of the hub's six; or a page could not be read whole (it ends inside a tag, a comment or declaration, a script, style or template, or a citation link, or a quotation or other sourced element never closes; the reader reads forward once and stops there), so it went unchecked. For process voice only the text of a link marked `data-cite` (a quoted citation title) is exempt; ordinary link text and attributes are read. The AI idiom group and the claim-tag check also skip quotations, `data-quoted` elements, "Maker says" lines and reference and source lists, and the AI idiom group skips words inside a pair of double quotation marks within a sentence. The gate logs only the reference. Nothing was uploaded | Run `bun run build && bun run copy-check` on that commit on your own machine: it prints each failing page as `FAIL #<n> <ref8>: copy-check/<rule id>` (`copy-check/unread` for a page it could not read), never the page's name or words, and names a `diagnostics.txt` in a fresh owner-only folder under the system temp folder that holds each reference's file, phrase and sentence, with control characters escaped. Read it there; never paste or upload it. With `CI` set it prints counts only, as Actions logs are public, and a scan that fails outright prints one fixed line and exits 1. Reword the copy to state what the source says, without the idiom, or with one of the six tags, or fix the markup, in a pull request |
| `volume-units` lines (as `#<n> <ref8>`), with `bundle scan failed` | Not a wall rule: a built page names cubic inches (units rule 5, ADR-0052: volume reads in litres in both unit systems), found by `findCubicInches` in `packages/deploy/src/volume-units.ts`, or a page could not be read (a link, a special file or over the size caps), so it went unchecked. The gate logs only the reference. Nothing was uploaded | Run `bun run build && bun run size` on that commit on your own machine: it prints each failing page by an opaque reference and writes its name, line, phrase and the text around it to an owner-only file under the temp folder, named on the last line (with `CI` set, counts only). Write the volume in litres, in a pull request |
| `schema-rewrite` lines, with `check 1 failed` | A public catalogue schema can change a value after parsing, so the published JSON Schema would not describe the output: `.overwrite()` (such as `.trim()`), `.transform()`, `z.preprocess()`, a pipe into a transform, a codec, `z.custom()`, a `refine`, `superRefine` or `.check()` callback (any check kind that is not validation only), a function-valued `.catch()`, or **any `.default()` or `.prefault()`**, constant or function: Zod returns a default without validating it, and a function default can return one value when inspected and another later. Nothing was uploaded | Remove the rewrite, default or prefault from the schema in `packages/schema`, in a pull request; supply missing values where the data is written instead |
| `hard-link`, `file-changed`, `fit-data-invalid` or `redirects-invalid` lines (as `#<n> <ref8>`, or `"_redirects"` by name), with `seal failed` | `hard-link`: a file in the build has more than one link, so it may be a private file under another name. `file-changed`: a file's size changed between the seal's walk and its read. `fit-data-invalid`: a `data/fit/*.json` file does not match the closed `fitSchema` in `@cj/schema`. `redirects-invalid`: a `_redirects` rule leaves the site or breaks the rule limits. Nothing was uploaded | Reproduce locally with `check` to see the paths (above), then fix the build or the data in a pull request. `file-changed` alone on CI with no change: re-run |
| `redirects-invalid: "_redirects"`, with `bundle scan failed` | One line for each `_redirects` rule that does not fit the sealed pages (`redirectProblems` in `packages/deploy/src/redirects.ts`): no status, or one other than 301 or 302; a splat or placeholder; a source that has a query, fragment, `%` or `//`, repeats an earlier one, or is a served file, any spelling of a page (`/x`, `/x/`, `/x.html`, `/x/index`, `/x/index.html`; a 404 page too) or the live size check's missing path; a target that is not the exact address of a page, or is a 404 page. Nothing was uploaded | Compare the build's `_redirects` with its pages, then fix the rule in a pull request |
| `module-graph-missing: "."`, `module-graph-mismatch` or `private-module` lines, then `the build-graph check failed` | `deploy` or `triggers` found no valid build-graph report beside the site (`missing`), a bundled file the report does not vouch for with the same SHA-256 (`mismatch`), or a private module in the report (`private-module`). Nothing was uploaded | `missing` or `mismatch` on CI means the artifact no longer carries `public-site.module-graph.json` from the same build: check the build job's rename and upload steps. `private-module`: the public build reached Kit Watch, the private Worker or private data; remove the import, in a pull request |
| `worker-import` lines (as `#<n> <ref8>`), or `graph-checks-disabled: "."`, then `the build-graph check failed` | `worker-import`: the report lists a `?worker` or `?sharedworker` import. Vite builds a worker in a separate run the build-graph check cannot see, so the public build may not have one. `graph-checks-disabled`: the report says the build ran with one of its checks turned off (a switch that only tests use), or it does not record them. Nothing was uploaded | `worker-import`: remove the worker import from the public app, in a pull request. `graph-checks-disabled` on CI means the report did not come from the normal `bun run build`: check the build job, and never deploy a report made by a test |
| The **Build** step fails with `cj-module-graph: worker-import: the public build imports …` or `cj-module-graph: the public build reached … private file(s): …` | The build itself refused: a worker import, or a private file reached as a module, as a watched file (CSS `@import` or `url()`, or `new URL(…, import.meta.url)`) or as an emitted asset. No report was written and nothing was uploaded. These lines name repository paths | Remove the import or the reference, in a pull request |
| The **Build** step fails with `cj-module-graph: the public folder holds … problem(s): …` | `apps/web/public` (copied into the site as it is) is itself a symbolic link, or holds one (`symlink`; the folder is checked with `lstat` before anything resolves it, final gate G4), a file with more than one hard link (`hard-link`), a device, socket or pipe (`special-file`), a path under a private root (`private`), or more than 10,000 entries (`too-many-files`). Vite's copy would follow a link and deploy its target as an ordinary file. Nothing was uploaded | Replace the link with a real file, or remove the entry, in a pull request. No workflow step writes into `apps/web/public` or makes links (T10 checks this) |
| `headers-missing: "_headers"` or `headers-weak: "_headers"` (with `bundle scan failed`) | The build has no `_headers` file or lacks a required security header (`headers-missing`), or a block weakens one: `'unsafe-inline'` in the CSP, a script source other than `'self'`, `'none'` or a `'sha256-…'`, `'sha384-…'` or `'sha512-…'` hash in the directives that govern scripts (`script-src`, or `default-src` when there is none, plus `script-src-elem` and `script-src-attr`; an origin could serve any script, sol security r4 S6-5), Strict-Transport-Security under a year or without exactly one valid `max-age`, COOP or CORP looser than same-origin, or a `! Name` line removing a required header (`headers-weak`), except a `! Content-Security-Policy` in a rule that sorts and stands after `/*` and sets one that is no looser apart from its own hashes. Nothing was uploaded | Fix `_headers` in `apps/web`, in a pull request. The required list is `REQUIRED_HEADERS` in `packages/deploy/src/headers.ts` |
| `headers-invalid: "_headers"` (with `bundle scan failed`) | A line in `_headers` that Cloudflare would not apply as written (sol security r4 S6-2, Neon N14 and N17): a header name that is not an RFC 9110 token (letters, digits and ``!#$%&'*+.^_`|~-``, no spaces); an empty value, or one with a character outside printable ASCII and tab; a `! Name` removal line whose name is not a token, including any extra whitespace after `! ` (Wrangler keeps it as part of the name); a header line before any path; a Content-Security-Policy that is repeated in one block, lists policies with a comma, or names one directive twice (browsers keep the first, so the policy would say two things); or a required header whose value holds a placeholder Cloudflare would fill in (`:name`, `:splat`). Nothing was uploaded | Fix the line in `apps/web/public/_headers`, in a pull request |
| `canary` or `email` lines (as `#<n> <ref8>`), with `bundle scan failed` | A file in the site holds the private canary marker or an email address other than the public contact alias, hello@carryjournal.com (ADR-0033; `PUBLIC_CONTACT_ALIAS` in `packages/deploy/src/canary.ts`), which is allowed only written exactly so, in lower case, standing alone: the character before it is absent or not one the email standard allows in a local part, nor any non-ASCII character (`mailto:` before it is fine; o'hello, bounce=hello, x!hello and éhello are other addresses), and the domain does not go on after it (no letter, digit, `-` or non-ASCII character, and no `.` before a letter, digit or non-ASCII character, as in carryjournal.com.рф). Nor may a character reference stand straight before or after it (`&nbsp;`, `&#46`, `&eacute`, `&lt;…&gt;`, with its `;` or without: it may stand for a character that continues the address), nor an at sign, or a quote and an at sign, straight after it (a second domain), nor may it sit in a complete quoted mailbox: a quote before it and a quote after it, each at most 40 characters away (a local part holds at most 64, RFC 5321), the closing one followed by an at sign and either a domain (a label, a dot and the start of the next) or a bracketed SMTP address literal (`@[127.0.0.1]`, `@[IPv6:…]`, up to 128 characters), tags skipped and a character reference read as any character, `&quot;` included (a quoted local part that holds the alias, with more text or not), so it is allowed only as the complete mailbox. In plain text the quoted-mailbox search stops at line breaks; in markup, where browsers fold line breaks to spaces, it crosses them. Copy that names the alias and later quotes a handle with no domain (`"@handle"`) is fine. The CI step reads the same rule on each line. The alias is blanked in the reading with the white space between tags dropped only where it stands alone in that reading too, so an SVG label before it on the line above (`<text>owner</text>`) that joins it into another mailbox fails. The alias written with character references (`&#64;`, `&#64`, `&#x40;`, `&#x40`, `&commat;`; numeric references also without `;` when not followed by another digit of the same radix) is checked and blanked as the plain one is, and a tag name runs to white space, `/` or `>`, so `<p-x>` is not `<p>` and `<svg-icon>` is not `<svg>`. Copy must therefore not glue non-ASCII punctuation or a character reference to the address on either side (a page cannot show it in angle brackets), while ASCII punctuation written as itself (`.`, `,`, `)`, `"`), a space or a tag is fine. In a page or drawing, each alias that stands alone as a browser shows it is replaced by a space before the tag-stripped readings are made, so a label in the element before it (`<h2>Contact</h2><p>…`) is never joined to it. That check looks through the tags and comments next to the alias, and only the start or end of the file or a bare (attribute-free) tag that starts a new line separates it from the text beside it. Before the alias that is an attribute-free start tag of a block element or a line break (`p`, `li`, `dd`, `dt`, `div`, `h1` to `h6`, `br`, `ul`, `ol`, `dl`, `section`, `header`, `footer`, `address` and other block elements; `BLOCK_START` in `canary.ts`); after it, such a start tag, `</p>` or `</br>`. Any tag with attributes (`hidden`, `style`, `class`, `id`) and every other tag is walked past, failing closed: an inline tag (`<a>`, `<span>`, `<wbr>`, `<b>`), a comment, an end tag a browser may drop as stray (owner.`</div>`hello), and every table part (`table`, `tr`, `td`, `th`: a stray `<td>` is dropped, and text inside a `<table>` is moved out before it), so the alias in a table cell beside a label fails. So o'`<wbr>`hello, x`<b></b>`hello, owner.`<!---->`hello and hello@…`<wbr>`.example.org still fail as the longer address a browser shows. It also fails closed where a browser may still join the text: no element is a boundary in an SVG drawing or, in a page, after the first inline `<svg>` or `<math>` start tag (so a page that shows the alias after an inline drawing fails until the drawing moves after it or into a file), `title`, `html`, `head` and `body` are never boundaries, and the alias is never blanked beside a CDATA section. Next to a tag of an element whose content a browser does not show (`script`, `style`, `template`, `noscript`, `textarea`, `title` and the like; `HIDDEN_CONTENT`), the alias is never blanked. The scan reads markup, not CSS: an element hidden by `hidden` or a style, and the content of a `<template>`, are read as shown, so text in them can still sit between the alias and a longer address without failing it. The scan reads each file's content, each HTML page and SVG drawing also with its tags removed and the text around them joined (so `<wbr>` or `<span>` inside an address cannot hide it, sol security r4 S6-6; read in one linear pass, a `<` that meets another `<` before its `>` kept as text, 35 r15; and read again in one linear pass as a browser would, a `<` that does not open a tag kept as text, a `<` or a bare quote inside a tag part of it, a quoted value read to its closing quote, 35 r15 Claude) and once more with the white space between tags dropped, so an address or marker split across adjacent SVG labels is read whole (35 r14), and each file's path, which is its public URL (S6-7). Nothing was uploaded | Reproduce locally with `check` to see the paths (above), then remove the marker or address from the content or the file name, in a pull request |
| `check 3 failed before upload; nothing was uploaded` | The dry run printed something other than "No bindings found." (a binding appeared, or Wrangler's output changed) | Nothing is live from this run. Find what changed; a Wrangler upgrade needs T6 and the recorded dry-run fixture re-checked |
| `worker-missing: "carry-journal"`, then `the carry-journal Worker does not exist yet …` | The Worker has not been created; `wrangler versions upload` cannot create one. Nothing was uploaded | Do setup step 1.1 (create it in the dashboard, with workers.dev and Preview URLs off), then step 4: a normal run, then a run with **apply_triggers** on the same commit |
| `live-api-error: 403 "carry-journal"` (or 401), then `could not read the active deployment; nothing was uploaded` | The deployments API refused or failed before the upload. The number is the reply's HTTP status; with no number there was no usable reply (a timeout, a network error or a malformed body) | **401 or 403:** the token is wrong, expired or lacks access to `carry-journal`; fix it in the environment (setup step 1, then the fallback token only if the scoped one is refused). **Other statuses or none:** re-run once Cloudflare answers again |
| `wrangler-error: code …` lines, with `wrangler-auth-error` after them | A Wrangler run failed. The codes are Cloudflare's error codes from its output (nothing else of it is printed); `wrangler-auth-error` means one of them, or Wrangler's wording, is an authentication error (codes 10000 or 9109) | As 401 or 403 above: fix the token, then re-run. Without `wrangler-auth-error`, look the code up in Cloudflare's API error list |
| `live-subdomain: "carry-journal"`, then `preview URLs are on (they must be off); turn them off in the dashboard, or, once this build is live, run deploy-public with apply_triggers` (deploy job) | Preview URLs are on (a new Worker has them on, or the setting was changed in the dashboard); they would serve even a version the gate then refuses. workers.dev may be on or off here. Nothing was uploaded | Turn Preview URLs off in the dashboard (Settings → Domains & Routes), then re-run. `apply_triggers` does not help here: it acts only when the live version is this build's, and this run uploaded nothing |
| `could not read the workers.dev and preview-URL settings; nothing was uploaded` | The subdomain API failed three times before the upload | Re-run once Cloudflare answers again |
| `wrangler versions upload exited with …`, then `no uploaded version to check; nothing was promoted` | The upload failed, or printed no version id (exit 124 means it timed out after 10 minutes) | Nothing changed live. A version may exist with no traffic; it is harmless. Re-run |
| `could not confirm version … ; it was not promoted` | The uploaded version could not be read through the API, three times | Nothing changed live; the version has no traffic. Re-run |
| `version … failed check 3; it was not promoted` | The uploaded version has a binding, or the script has a tail consumer, logpush or an observability export, that the definition does not allow | Nothing changed live. Find the cause (a tail consumer, logpush or observability destination added in the dashboard, or a changed definition or Wrangler) and fix it before re-running |
| `live-tail-consumers: "carry-journal"` | The Worker's script settings list a tail consumer, in `tail_consumers` or `streaming_tail_consumers`. Either would send every request's logs to another Worker. Seen before promotion, nothing was promoted; seen after it, see the row below | Remove the tail consumer from `carry-journal`'s settings (dashboard → Workers & Pages → `carry-journal` → Settings), then re-run |
| `live-logpush: "carry-journal"` | Logpush is on for the Worker. No log destination is approved for Release 1, so the gate refuses it; an absent setting counts as off | Turn Logpush off in `carry-journal`'s settings (dashboard → Workers & Pages → `carry-journal` → Settings), then re-run |
| `live-observability-export: "carry-journal"` | The Worker's observability settings send invocation logs or traces to an outside destination (`observability.logs.destinations` or `observability.traces.destinations` not empty, and that export not turned off). A section's own `enabled` flag always decides; when `observability.logs.enabled` is not set, the top-level `observability.enabled` decides for logs only (it is shorthand for logs), and traces export unless `observability.traces.enabled` is false (sol security r4 S6-4, Neon N15). No log destination is approved for Release 1. Seen before promotion, nothing was promoted; seen after it, see the no-rollback row below | Remove the destination, or turn that export off, in `carry-journal`'s settings (dashboard → Workers & Pages → `carry-journal` → Settings), then re-run |
| `a tail consumer, logpush or an observability export is set on the live Worker; not rolling back (it would not remove it). Remove it now` | After promotion, the only problems are script settings (`live-tail-consumers`, `live-logpush` or `live-observability-export`). They belong to the script, not to a version, so a rollback would revert good content and leave them in place | The new version is live and its content is fine. Remove the tail consumer, turn Logpush off or remove the observability destination now, then re-run to confirm |
| `deployment-changed: "carry-journal"`, then `the active deployment changed while version … was checked; it was not promoted` | Something else deployed `carry-journal` between the gate's first read and its write (the dashboard, or another tool; never another `deploy-public` run, which waits for this one) | Nothing was promoted. Find out what deployed and check which version is live, then re-run |
| `could not re-read the active deployment; version … was not promoted` | The single compare-and-swap read just before the promotion failed (`live-api-error`, with the reply's HTTP status when there was one) | Nothing was promoted; the new version has no traffic. Re-run once Cloudflare answers again |
| `version … is live and shows the expected bindings` but the job failed | `wrangler versions deploy` exited non-zero, yet the new version is live and correct | Nothing to undo. Read the Wrangler exit line; re-run if needed |
| `could not confirm the live Worker after promotion; not rolling back. Check it by hand now` | After promotion the API failed on every confirmation read (up to 3 reads on errors); the `live-api-error` line before it carries the last reply's HTTP status. The gate cannot tell whether the live Worker is right | Check now: dashboard → Workers & Pages → `carry-journal` → Settings → Bindings must be empty, and the active version must be the one in the log. If not, roll back by hand (Deployments → the last good version) |
| `deployment-changed: "carry-journal"`, then `the active deployment did not show version … within 5 reads; not rolling back. Check the live Worker now` | After promotion, the deployments endpoint still did not show the new version alone at 100% after 5 convergence reads (20 seconds of waits, plus up to two retries of API errors): Cloudflare was slow to show the write, the promotion did not take, or something else deployed. The gate does not roll back (N5a) | Check in the dashboard (Workers & Pages → `carry-journal` → Deployments) which version is active and whether its bindings are empty. If it is the version in the log, nothing is wrong; otherwise find out what deployed, then re-run |
| `deployment-changed: "carry-journal"`, then `version … is not the active one; not rolling back. Check the live Worker now` | After promotion, check 3 found a definite problem on the live Worker, and the single read before rolling back showed another version active: something else deployed in the meantime. Nothing was rolled back | Check what is active in the dashboard and whether it is clean, then re-run |
| `deployment-changed: "carry-journal"`, then `another deployment was made while the rollback target was checked; not rolling back over it` | The gate was about to roll back, but someone deployed in the meantime; their deployment wins | Check what is active in the dashboard and whether it is clean, then re-run |
| `could not read the active deployment; not rolling back` or `could not re-read the active deployment; not rolling back` | One of the two single reads before a rollback failed (`live-api-error`, with the reply's HTTP status when there was one); nothing was rolled back | Check the live Worker in the dashboard now, as in the row above |
| `wrangler rollback to … exited with 0`, then `rollback confirmed: version … is live and shows the expected bindings` | The promoted version showed a binding that its checked version did not (a change after promotion). The gate went back to the verified previous version | Nothing is wrong live. Remove the extra binding in the dashboard, then re-run |
| `live-after-rollback`, with `no verified previous version to return to` or `the live Worker still does not match after the rollback` | The live Worker is wrong and the gate could not fix it: there was no previous version (the first deploy), the previous one is not clean itself, or the rollback did not take: after the rollback, the previous version was not the active one alone at 100% with clean settings within the confirmation's reads (5 while converging, at most 7 in all). The lines before `live-after-rollback` give each problem found, `live-api-error` ones with the reply's HTTP status (N5b) | [Roll back to the last good version](#rolling-the-public-worker-back-by-hand) now, or remove the extra binding and re-run |
| `could not read the active deployment; workers.dev was not changed` (triggers job) | The deployments API failed before the triggers deploy (`live-api-error`, with its status) | As `live-api-error` above. Nothing changed |
| `live-version-not-sole: "carry-journal"`, then `the active deployment is not one version at 100%; workers.dev was not changed. Run deploy-public first, then apply_triggers` (triggers job) | The active deployment splits traffic between versions (a gradual deployment made in the dashboard), so there is no single sealed build to turn workers.dev on for. Nothing changed | Run `deploy-public` (it promotes this build to 100%), then **apply_triggers** on the same commit |
| `live-version-untagged: "carry-journal"`, then `version … has no workers/tag, so it was not uploaded by deploy-public (a dashboard placeholder?); workers.dev was not changed` (triggers job) | The live version carries no tag, so the gate did not upload it: usually the dashboard placeholder, because **apply_triggers** ran before the first deploy, or a version uploaded by hand. Never upload a version by hand: only `deploy-public` uploads, so that every live version passed the gate. Nothing changed | Run `deploy-public` first, then **apply_triggers** on the same commit (setup step 4) |
| `live-version-not-sealed: "carry-journal"`, then `version … is not the site this build sealed (its tag is not …); workers.dev was not changed` (triggers job) | The live version's tag is not this build's deploy tag, which is printed; the live tag itself never is, since anyone with access can set it to anything, and a tag that is not 12 lower-case hexadecimal characters is treated the same way (sol security r4, S6-3). The version was uploaded for a different build: **apply_triggers** ran on another commit than the last deploy, `main` moved in between, or the build is not reproducible (the same commit sealed to a different deploy tag). Nothing changed | Run `deploy-public` for the current `main`, then **apply_triggers** right after, before anything else merges. If it fails again on the same commit, the build is not reproducible: report it |
| `could not read version …'s tag; workers.dev was not changed` (triggers job) | The versions API failed reading the live version's tag (`live-api-error`, with its status) | As `live-api-error` above. Nothing changed |
| `deployment-changed: "carry-journal"`, then `the active deployment changed while it was checked; workers.dev was not changed` (triggers job) | Something deployed `carry-journal` between the gate's checks and its write | Nothing changed. Check what is live, then run `deploy-public` and **apply_triggers** again in order |
| `could not confirm the live Worker; workers.dev was not changed` or `the live Worker does not match its definition; workers.dev was not changed` (triggers job) | Before turning workers.dev on, the gate could not read the live Worker, or it found a binding, tail consumer or logpush the definition does not allow, in the script settings or in a version the active deployment serves (also `live-observability-export`) | Nothing changed. Re-run once Cloudflare answers, or remove the binding, tail consumer or observability destination, or turn Logpush off, in the dashboard first |
| `wrangler triggers deploy exited with …` non-zero (triggers job) | Wrangler could not apply the workers.dev or preview-URL settings. With `wrangler-auth-error` beside it, the token's scope is the cause | Nothing else changed. Fix the token (or set workers.dev **on** and Preview URLs **off** in the dashboard by hand), then re-run with **apply_triggers** |
| `the live Worker does not match its definition; nothing was rolled back. Check it by hand now` (triggers job) | After `triggers deploy`, the live Worker shows a binding (`live-bindings`, which triggers cannot change, so it was already wrong), or workers.dev or preview URLs differ from the definition (`live-subdomain`) | Fix what the rule names in the dashboard (remove the binding, or set workers.dev **on** and Preview URLs **off**), then run with **apply_triggers** again |
| `the carry-journal Worker does not exist yet …` (triggers job) | As `worker-missing` above | Do setup step 1.1, then step 4 in order: a normal run first, then **apply_triggers** |
| any `wrangler … exited with 124` | That Wrangler run was still going after 10 minutes and was killed with its process group | Read the next line as in the rows above. If it recurs, check Cloudflare's status page before re-running |

The gate changes the live Worker only by promoting a version it has just checked, or by rolling back to a
previous version it has checked; an API error never leads to a change. Every API read stops after 60 seconds
(30 for the reply, 30 for its body) and every Wrangler run after 10 minutes. The deploy and triggers jobs each reserve
16 minutes for the CI wait. The deploy job's 116-minute limit also covers the compare step's seven reads (420 seconds), then the rollback path: four Wrangler runs (dry run, upload, promote, rollback), the single
reads, the confirmations with their retries, and up to 7 reads after each of the two writes (626 seconds each at
worst), about 4,810 seconds (80 minutes), then 4 minutes for live sizes, 3 for photos and 5 for setup.
The triggers job's 61-minute limit also covers its worst case with one active
version: about 1,584 seconds of reads and `wrangler triggers deploy`, two more single reads for S5-5 (the live
version's tag and the compare-and-swap read, 120 seconds) and the 10-minute dry run, about 2,304 seconds
(38 minutes), plus five minutes for setup. T10 computes both sums from the gate's limits and fails if a job's
limit does not cover them.

## Not yet covered

- The beacon Worker (`carry-journal-beacon`) is defined in `packages/deploy` but the gate's command line deploys
  only the site; it joins this workflow when the gate supports it.
- T13, the edge smoke test after each deploy, is not written yet.
- The Kit Watch workflow (`deploy-kit.yml`, environment `kit-production`) is separate and not part of Release 1's
  public pipeline. T10 already fails if any other workflow names `kit-production`.

### Larger photo data (task 113)

The data and export support four files per photo at 640 and 641–1600 pixels, each named by its own SHA-256 prefix and width. The photo check rejects conflicting full-hash expectations before deduplication, then verifies every expected file. CI also runs it when `packages/pipeline/src/catalogue.ts` or `packages/checks/src/live-size.ts` changes. The encoder measures near-white (every channel at least 246) blank columns and retains a 5% margin. `trim: { left, right }` records whole per-mille removed from each edge, bounded 0–450 each with a total below 700. Very narrow subjects retain extra background to meet that bound; wholly blank images have zero trim. Files remain square and untrimmed. The data validator and public export enforce the combined bound. Listed photo responses are checked against the photo Worker’s fixed headers rather than the page build’s policy. Public gallery export includes this trim, validated credits and listed-version labels, with no private source metadata. No photos are rendered by this data change. The gallery pull request must complete local Lighthouse serving and rendered lead selection before adding requests to bag pages.
