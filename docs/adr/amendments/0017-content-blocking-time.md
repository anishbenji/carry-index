# Amendment to ADR-0017: content pages' lab blocking time is under 50 ms

- **Status:** Proposed (the owner chose this on 2026-12-09). Accepted when the owner merges the pull request that
  carries it.
- **Amends:** [ADR-0017](../0017-budgets.md), for one number: total blocking time in the lab (Lighthouse, mobile, 4x
  CPU) on content pages goes from 0 ms to under 50 ms, the budget the listing already has. That budget is one of the
  two warnable rows of [the two-speed-budgets amendment](0017-two-speed-budgets-warn.md); this changes only its number.
  When it warns instead of failing stays as that amendment and [its per-page amendment](0017-speed-budgets-page-by-page.md)
  say. The listing's budget (under 50 ms, always failing), every other budget, the page list and the run count stay the
  same, and so do the field budgets: INP under 50 ms at p75, LCP under 1.0 s, CLS under 0.01.
- **Source:** work item 134, the owner's choice of option 3 on 9 Dec 2026, after a first step (removing the brand
  font) did not make the readings steady.

## Context

Lighthouse (13.6.0, simulated throttling) multiplies each observed main-thread task by 4, or by 2 when the task does
layout, and adds up the part of each task beyond 50 ms between first contentful paint and the page becoming
interactive. With a budget of 0 ms, one slightly long task on GitHub's shared runner fails the page, and the readings
vary with the runner more than with the page:

- **One commit, measured seven times.** Draft pull request #118 (run 48269232612) removed the brand font entirely and
  ran the check in 7 CI jobs, three runs of each page per job. Jobs 1 to 4: the content pages read 0 ms on every run.
  Jobs 5, 6 and 7: bag page 3, 18, 12 / 0, 0, 11 / 0, 16, 4 ms; fabric note 0, 4, 4 / 0, 0, 0 / 3, 5, 4 ms; the
  listing up to 12 ms. The same commit passed and failed within about 25 minutes (09:17 to 09:42 UTC, 9 Dec 2026).
- **57 CI jobs before that,** on pull requests and `main`, 7 and 8 Dec 2026, three runs each: the bag page read above
  0 ms in 81 of 171 runs and the fabric note in 61 of 171 (`main` alone: 19 of 45 and 15 of 45). The highest
  readings: fabric note 25 ms; bag page 65 ms and 56 ms, both in one job (the branch of pull request #108, 20:23 UTC
  on 8 Dec, when the listing in the same job read 44 ms and every page's LCP was slow), otherwise at most 35 ms; the
  listing 52 ms once.

So the 0 ms budget fails pages on runner variation alone. It blocks merging (#108 is held on it) and invites re-runs.
Under 50 ms could have failed at most one of those 57 jobs on blocking time (the 65 ms and 56 ms one, depending on
which run was the representative one; the log does not say); on blocking time the rest pass.

## Decision

1. Total blocking time at 4x CPU on content pages (the bag page and the fabric note) is under 50 ms, the same budget
   as the listing. The gate (`packages/checks/src/lighthouse.ts`) passes a reading below 50 ms and fails one of 50 ms
   or more, judged on the representative run, and prints readings rounded to whole milliseconds (so 49.6 ms passes and
   prints as "50 ms", as the listing's readings already do).
2. Which budgets can warn does not change. Content-page blocking time still warns instead of failing in the cases the
   two-speed-budgets amendment and its per-page amendment list (a pull request's measured pages unchanged from base,
   pushes to `main`, live deploys), and fails everywhere else. The listing's blocking time never warns.

The decision rests on what the runner can tell apart, not on a date: ADR-0017's budgets are never relaxed to meet one.

**Why content pages still warn where the listing fails.** The warn cases exist because those runs cannot be caused by
the change under test; that holds for content pages as before. The listing never warned, and this change does not widen
what warns, so the split stays as it is.

## Consequences and what this leaves unprotected

- A content page can gain just under 50 ms of simulated blocking time without failing CI. The field INP budget (under
  50 ms at p75) still bounds what readers feel, and every reading stays in the CI log, so a trend can be seen.
- The budget fails only on the representative run (the run nearest the median first contentful paint and time to
  interactive, not the middle blocking-time reading), and only in strict mode (a pull request that changes the page,
  one whose base cannot be compared, or a run with no warn reason). Runs at 50 ms or more pass when the representative
  run is lower (in #118's job 7 the bag page read 0, 16 and 4 ms and was judged on the 0 ms run). On unchanged pages,
  `main` and live it only warns, as before.
- A slow-runner job like the 65 ms one above can still fail the new budget. The standing rule then applies: one
  re-run, and a second failure goes to the owner.
- The 28L bag page's drawings layout (one local reading of 90 ms in 39 runs with the font blocked) is not investigated
  here. If it shows on CI as a representative run of 50 ms or more on a changed page, it fails, and becomes its own
  task.
- Pull requests that change a page can still go red on another runner-sensitive budget. In #118's job 6 the fabric
  note also failed LCP minus TTFB (108 ms against under 100 ms). This amendment does not touch that budget.
- The pull request that carries this amendment changes no served bytes, so its own Lighthouse run checks the new
  number only in warn mode; the unit tests in `packages/checks/test/lighthouse.test.ts` prove the fail path.
