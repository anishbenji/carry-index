# Amendment to ADR-0017: the live server-response check judges caching and stalls, and warns on slow answers

- **Status:** Accepted when the owner merges the pull request that carries this record.
- **Replaced in part by:** [the 18 Dec stall rule](0017-live-server-response-stalls.md). One stall now warns.
- **Amends:** the [9 Dec live server-response amendment](0017-live-server-response.md) to
  [ADR-0017](../0017-budgets.md), for one budget in one place: server response in `deploy-public`'s live check (after a
  deploy and on the daily run). Pull requests, `main`'s local build, every other live budget, the three loads, the
  representative run, the page list and the live size check stay the same.
- **Source:** the owner's decision of 14 Dec 2026.

## What was wrong

After a deploy, and on the daily run, the live check loads each measured page three times from a GitHub runner and
required two of the three answers in under 100 ms. That time includes the trip from the runner to Cloudflare and
Cloudflare's own delay. Three deploys failed on 14 Dec 2026 (#213, #214, #218) from US East runners (one was answered
from Stockholm), while the same static pages answered in about 40 ms elsewhere. Every page of the public site is a
static file; no code runs when it is served. Across the 55 attempts logged from 9 to 14 Dec 2026, 6 failed the old rule.

## Decision

1. **In the live check only** (`--warn-speed-budgets live` with `--base-url https://carryjournal.com`), still three
   loads per page in one run. A page's server response **fails** when any of these holds:
   - Fewer than two of the three loads were served from Cloudflare's cache (`cf-cache-status: HIT`). Any other value, or
     none, counts as not cached, and the failure line prints all three. One miss alone passes, because a load can reach
     a Cloudflare location that has not seen the page yet.
   - Any load took 500 ms or more (unchanged).
   - The page does not have exactly three valid readings (unchanged).
2. **Slow cached answers warn.** When fewer than two loads were under 100 ms, the check prints a **warning** with the
   three times, the cache results and the Cloudflare locations, and passes. The warning uses the check's existing
   warning format and annotation. A warning never hides a failure: a page with an answer of 500 ms or more, or fewer
   than two cache hits, still fails even if it also warns.
3. **What rule 1 proves.** The live check fetches every measured page just before Lighthouse loads them, so a cached
   answer shows that Cloudflare can keep the page and did keep it for that moment. It does not measure the cache hit
   rate for real visitors, but it catches a header or configuration mistake that stops pages being cached.
4. **Everything else stays the same.** Pull requests and `main`'s local build still fail at 100 ms on the representative
   run, where the network plays no part. Every other live budget, the three loads, the representative run, the page list
   and the live size check are unchanged.

## What it would have done

Across the 55 attempts logged from 9 to 14 Dec 2026, 6 failed the old rule and 0 fail the new one (the single cache miss
was one of three loads; the slowest cached answer was 318 ms). Those 6 become warnings. An earlier 2,036 ms answer still
fails.

## What we give up and why a warning is now acceptable

A lasting slowdown of 100 to 499 ms on cached pages no longer fails the check. The 9 Dec amendment turned down a warning
because an always-slow server would pass. For this site, every public page is a small static file (the deploy rules
allow static files only, [ADR-0049](../0049-privacy-wall-seal.md)), and the live size check already fails any page
served uncompressed or oversized. A slowdown of 100 to 499 ms while cached could realistically only come from Cloudflare or the network,
and failing a deploy cannot fix it. Warnings are read after each deploy and on the daily run, and repeated warnings on
the same page (three runs in a row) are brought to the owner. Until real-visitor speed reports exist (retested from
10 Jan 2027), nothing else measures this.
