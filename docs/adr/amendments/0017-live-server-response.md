# Amendment to ADR-0017: the live check judges server response on all three runs

- **Status:** Proposed (the owner approved the plan on 2026-12-09). Accepted when the owner merges the pull request
  that carries it.
- **Replaced in part by:** [the 14 Dec live server-response cache amendment](0017-live-server-response-cache.md) (the
  live check now fails on fewer than two cached loads or any answer of 500 ms or more, and warns when fewer than two
  loads are under 100 ms).
- **Amends:** reading 3 of the [Lighthouse readings amendment](0017-lighthouse-readings.md) to
  [ADR-0017](../0017-budgets.md), for one budget in one place: server response (the architecture doc's "Server
  response under 100 ms in Lighthouse") in `deploy-public`'s live check (after a deploy and on the daily run). Every
  budget number, the page list, the run count, every other budget and every other place the gate runs stay the same.
- **Source:** the director's proposal of 8 Dec 2026 (`live-server-response-median`), approved by Codex and Opus after
  five review rounds; the owner's yes of 9 Dec 2026, 07:35 UTC

## Context

After a deploy, and on the daily run, `deploy-public`'s `lighthouse` job measures carryjournal.com
(`bun run lighthouse --warn-speed-budgets live --base-url https://carryjournal.com --built
lighthouse-artifact/public-site`): three runs of each of three pages. Reading 3 judges every
budget of a page, server response included, on one representative run, picked by first contentful paint and time to
interactive. That pick does not look at server response, so one slow answer turns the check red when it falls on the
picked run, and passes when it does not.

Of the 441 live server-response readings logged up to 8 Dec 2026, 22:10 UTC (49 checks, three pages, three runs;
rounded to whole ms as printed): 416 under 100 ms, 24 from 100 to 217 ms, and one of 2,036 ms. 9 of the 49 checks were
red for server response: eight for one answer of 101 to 138 ms, one for the 2,036 ms answer. One check with 112, 53
and 135 ms on one page passed, because its picked run was the 53 ms one.

## Decision

1. **In the live check only**, after a deploy and on the daily run: a page's server response is judged on all three
   runs. It passes when at least two runs answer in under 100 ms and all three in under 500 ms. It fails otherwise,
   when the page has fewer or more than three runs. The check applies this rule only when it is called with both
   `--warn-speed-budgets live` and `--base-url https://carryjournal.com`, as `deploy-public`'s `lighthouse` job calls
   it; `--base-url` alone, another site, or any other call keeps the rule below. A test lists every call in the
   workflows and fails when one is added that it does not name.
2. **Everywhere else, as today.** The check on pull requests and on `main`'s sealed local build judges server
   response on the representative run, under 100 ms.
3. **Every other budget** of the live check is still judged on the representative run, together, as reading 3 says.
4. **What the log shows.** All three values are still printed, and a failure line names the rule that failed: two
   of three under 100 ms, or all three under 500 ms.
5. **Every call**, local and pull request included, refuses a run whose report is a copy of another, also when its
   keys are written in another order: a copy would stand in for a load that never happened.

## Consequences

- **What it catches, always.** A page slow on two or three of its three runs, and any answer of 500 ms or more.
  Under reading 3 both could pass (112, 53, 135 ms did), and a 2-second answer failed only on the picked run.
- **What it no longer catches.** One answer from 100 to 499 ms out of three always passes the live check. Under
  reading 3 it failed only when that run was the picked one. 23 of the 147 live page results so far had exactly one
  slow answer: 9 failed and 14 passed; under this rule 22 pass. A server slow about one time in three can stay green,
  and no other budget covers that time.
- **The safeguard it gives up.** Reading 3 judges every budget on one run "so a page cannot pass on budgets that each
  pass in a different run". For the live server response that no longer holds; the other budgets are still judged
  together on one run.
- **Why 500 ms.** A judgement: more than twice the slowest ordinary answer so far (217 ms), and far below the one of
  2 seconds.
- **On the checks so far.** Of the 9 red ones, 8 would have passed this budget (one of them stays red for layout
  shift). The one with the 2,036 ms answer stays red, and should: its cause is not known. One green check would have
  been red (112, 53, 135 ms).
- **Turned down.** The middle value alone (it passes the 2,036 ms answer); a warning instead of a failure (a server
  that is always slow would pass); more re-runs (three in a row failed on 8 Dec 2026); more runs (longer checks, and
  one run would still decide).
- The gate changes to match in its own pull request, after this record (reading 3's consequences). The owner merges
  both, because something the check refused would now pass.
