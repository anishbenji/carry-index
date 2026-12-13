# Amendment to ADR-0017: trace-based speed check on pull requests and `main`

- **Status:** Proposed (the owner approved options 1a, 2a, 3a and 4a on 2026-12-13). Accepted when the owner merges the
  pull request that carries it. **Nothing in this amendment is enforced yet:** pull request 1 runs the new speed check
  in shadow (warnings-only) mode beside today's 3-run Lighthouse check, which keeps deciding until pull request 2 lands.
- **Amends:** [ADR-0017](../0017-budgets.md), [its Lighthouse readings amendment](0017-lighthouse-readings.md)
  (Readings 2 and 3), [its two-speed-budgets amendment](0017-two-speed-budgets-warn.md),
  [its per-page amendment](0017-speed-budgets-page-by-page.md), and
  [its content blocking time amendment](0017-content-blocking-time.md), once pull request 2 switches enforcement over.
  Live deploys (`deploy-public.yml`) and every field budget (INP under 50 ms at p75, LCP under 1.0 s, CLS under 0.01)
  are unchanged.
- **Source:** `proposals/speed-check-neon-v2.md` (50-job frozen GitHub trial, run `49072272562`: 11 AWS jobs on one
  processor model and 39 Azure jobs across six models), approved by the owner on 13 Dec 2026 (1a, 2a, 3a, 4a).

## Context

Pull requests currently run Lighthouse three times on seven pages (~243 s) and fail when `LCP - TTFB` reaches `100 ms`.
Because GitHub assigns slower Azure virtual machines alongside AWS machines, 1-run Lighthouse failed an unchanged page
on timing in 34 of 50 trial jobs.

The new speed check (`packages/checks/src/speed-check.ts`) measures main-thread processor time in Chromium traces,
calibrates layout/style work and script work separately against a local test page (`/__cal__`) scaled to fixed AWS
reference medians (`24.01` ms Blink, `16.72` ms JS), adds idle waits, never scores below the longest pre-paint script
timer, and takes the middle of three loads per page. In the 50-job frozen trial (`49072272562`), unchanged pages failed
0 of 450 checks (highest score 77.6 of 85; one-sided 95% upper bound of 5.8% per job for comparable runs), planned
50-bag listings passed 50 of 50, and planted regressions (150 ms timer, heavy blur/shadow, +55 ms script, 80 ms
multi-task, late 800 ms block) were caught 50 of 50. The guard requiring a recorded largest contentful paint was added
after that trial; earlier code fell back to first paint when none was recorded.

## Decisions approved by the owner (2026-12-13)

1. **Pull request and `main` load and blocking budgets (option 1a):** Adopt scaled load limits of under `85` for
   text-led pages and under `300` for image-led pages, plus under `50 ms` scaled total blocking time at `4×` mobile
   speed across a `1,000 ms` post-load quiet window, plus zero forced layout recalculations before paint, zero
   render-blocking requests, zero font preloads, zero `font-display: block` rules, HTTP 200 with no redirect, and a
   recorded largest contentful paint (any measurement error fails). Middle load and middle blocking scores are taken
   separately across three loads. On `main`, text-page load time and content-page blocking time will move from warning
   to failing when pull request 2 lands. Live checks in `deploy-public.yml` remain unchanged (raw elapsed `< 300 ms`
   and image-as-LCP on photo pages; text-page load and content-page blocking warn as today; listing blocking fails).
2. **Pull request and `main` Lighthouse run count (option 2a):** Move Lighthouse on pull requests and pushes to `main`
   from 3 runs to 1 run (~107 s combined with the new speed check, down from ~243 s) once pull request 2 lands, keeping
   all non-timing checks (Lighthouse scores `100` / `>= 95`, CLS `0`, permitted request types `<= 2` / `3`, local
   server `< 100 ms`, security headers, response hashes, `robots.txt`, outside requests, and measurement-error failure).
   Live deploys keep 3 runs.
3. **Unchanged-page warn-only rule (option 3a):** Retire the base-branch comparison in
   [0017-speed-budgets-page-by-page.md](0017-speed-budgets-page-by-page.md) in pull request 2 after zero false failures
   on unchanged pages during the shadow period, dropping the base-branch build from the Lighthouse job.
4. **Blocking-time mobile multiplier (option 4a):** Keep `4×` phone speed for scaled blocking time (`~11 ms`
   multi-task passes, `>= 56 ms` fails).

## Reference governance

The calibration reference numbers (`24.01` ms Blink and `16.72` ms JS) stay fixed in `packages/checks/src/speed-check.ts`.
**Only the owner may update them**, through a new amendment to ADR-0017, and only when a change to the local test page,
Chromium's major version, or GitHub's AWS hardware shifts the 10-run AWS median by more than `5%` — never to pass a
pull request.

Every run logs cloud name, processor model, both reference timings, and percent deltas, warning immediately only when a
single AWS run shifts by more than `12%`. Each shadow run uploads a 90-day JSON artifact (`speed-check-shadow-a<attempt>`).
Before switch-over, all workflow runs, attempts, and saved artifacts are reconciled from GitHub to check every mark
including the 10-run AWS median against `24.01` and `16.72`.

## Two-step rollout and switch-over marks

### What pull request 1 does (this change — nothing enforced yet)

Pull request 1 adds `packages/checks/src/speed-check.ts`, `packages/checks/src/shadow.ts`,
`packages/checks/src/cli/speed-check.ts`, and `.github/workflows/speed-check-shadow.yml`. It runs on every pull
request and every push to `main` in its own workflow, after building and gate-checking the site, beside today's 3-run
Lighthouse check in `ci.yml`.

- **Shadow runner (warnings only):** Runs the 3-load trace speed check followed by 1-run Lighthouse (reusing
  `packages/checks/src/lighthouse.ts` for all non-timing checks) on the same local server, and saves the measured
  commit (`HEAD`), base commit (`HEAD^1`), sealed site file-hash snapshot (`siteSnapshot`), per-page loaded files,
  speed-check scores, and 1-run Lighthouse non-timing results in one 90-day artifact. Inside the shadow runner, a missed
  limit, a missing controls-script match, a 1-run Lighthouse non-timing failure, a measurement error, a watchdog timeout
  (8 minutes, well under the 15-minute job limit), or a crash prints a warning, saves the artifact, and exits `0`.
- **Setup failures and GitHub reconciliation:** An install, build, deploy-gate, or Chromium-install failure before the
  shadow runner starts may leave a red shadow run (never failing `ci.yml` or any required check). Switch-over readiness
  is checked directly from GitHub's workflow runs, attempts, PR numbers, commits, fork status, conclusions, and saved
  artifacts; any red, timed-out, in-progress, artifact-less, unreadable, or unknown-base run blocks switch-over, while
  fork runs are ignored and cancelled attempts are not counted. A run that failed because of the pull request's own
  change (a build error, or a real fault the check caught on a changed page) stops blocking once its cause is written
  down, and never counts as a pass. Pull request 2 will present the full table of runs proving every mark, those
  included.
- **How pushes to `main` count:** Pushes to `main` do not count toward the 25 distinct pull requests mark. Valid pushes
  to `main` on AWS count toward the 10 distinct AWS runs and the 10-run AWS median (counted by distinct GitHub run ID),
  and every clean push to `main` supplies the base-commit `siteSnapshot` used to classify each pull-request page as
  `unchanged`, `changed`, or `unknown` without running a second build in the pull-request job.
- **Missing-paint single repeat (added after the first shadow run; accepted by the owner when merging this pull
  request):** After pull request #179's first GitHub run (`49095907703`) recorded no largest contentful paint on one
  load, the runner was updated to measure a single missing-paint load again at most once per run and save it in
  `replacedLoads`. A load with a recorded largest paint is never repeated, and a second missing paint in the same run
  remains a measurement error. At most **3** replaced missing-paint loads are allowed across the whole trial; the
  trial's count starts at the first run carrying this fix, and the earlier run (`49095907703`) is listed in pull
  request 2's table with its reason.
- **Today's enforcement is untouched:** `ci.yml`, `deploy-public.yml`, `packages/checks/src/lighthouse.ts`, its limits,
  its 3-run count, and its base-branch comparison stay exactly as before.

### Switch-over marks required before pull request 2

Pull request 2 may be opened only once saved shadow runs reach all of the following marks (and pull request 2 will
include the full table of runs proving each mark):

- At least **25 distinct pull requests** and at least **10 AWS runs** beside today's 3-run Lighthouse check.
- **0 false failures** on unchanged pages.
- **0 non-timing failures** in 1-run Lighthouse.
- **0 unhandled measurement errors** (trial count starts at the first run carrying the single-repeat fix; run
  `49095907703` is listed in the table with its reason; at most **3** replaced missing-paint loads across the trial,
  accepted by the owner at merge).
- **10-run AWS median** within `5%` of `24.01` ms (Blink) and `16.72` ms (JS), checked from the saved results.

### If the marks are missed

Do not open pull request 2. Remove `.github/workflows/speed-check-shadow.yml` and the shadow runner; today's 3-run
Lighthouse check stays as it is. Any other approach is a new decision for the owner.

### Exactly what pull request 2 will change (not yet applied)

Once the marks above are met and accepted, pull request 2 will:

1. Move the speed check into `ci.yml` as a required failing check (removing `--warn-only`) on pull requests and pushes
   to `main`, and remove the separate `.github/workflows/speed-check-shadow.yml` workflow.
2. Switch `ci.yml`'s `lighthouse` job from 3 runs to 1 run on pull requests and pushes to `main`, keeping all
   non-timing Lighthouse checks failing (scores, CLS, request types, server response, headers, hashes, `robots.txt`,
   outside requests, and measurement errors) while handing load-time and blocking-time enforcement on PRs and `main` to
   the new speed check.
3. Retire the base-branch build and unchanged-page warn-only comparison from `ci.yml`'s `lighthouse` job (option 3a),
   and enforce text-page load time (`< 85` scaled) and content-page blocking time (`< 50 ms` scaled) as failing on both
   pull requests and `main`.
4. Leave `deploy-public.yml`'s live 3-run Lighthouse job untouched. Reverting pull request 2 restores 3-run Lighthouse in
   one commit.

## Known scoring gaps and measurement boundaries

To keep the 50-job frozen trial valid, these boundaries stay documented rather than silently altered:

1. **Controls script starting within `35 ms` of first commit:** If the controls script starts before largest contentful
   paint and largest contentful paint lands within `35 ms` of first commit, main-thread work from that script's start
   until largest contentful paint is excluded from the load score (up to about `35 ms`). That work still counts towards
   blocking time, though small or split-up work can pass below `50 ms`. The Playwright end-to-end suite separately
   checks controls-after-paint order on a throttled phone for the listing, one bag page, and one fabric note.
2. **Blocked non-computing main-thread time inside a single task:** Time when the main thread is blocked inside one
   task without using CPU (such as a synchronous network request) counts as neither processor time nor idle wait,
   because Chromium's trace cannot separate it from host hypervisor pauses. Asynchronous waits sit between tasks and
   are counted.
3. **Forced layout recalculations after the controls script starts:** The `0` forced-reflow limit applies only before
   paint and before the controls script begins evaluating (`e.ts < controlsEvalTs`). Forced layout work triggered after
   the controls script starts is not counted in `forcedReflowPrePaint`; large post-controls layout stalls are bounded
   instead by scaled total blocking time (`< 50 ms` at `4×`).
4. **Controls script filename match:** The controls script start time is located by a hard-coded filename pattern
   (`CONTROLS_SCRIPT_RE`). Every one of the seven measured pages loads a matching script, and the script must match in
   all three loads (`3/3`); otherwise the check fails loudly (`controls script did not match filename pattern`; emitted
   as a warning during the shadow period) rather than silently falling back.
