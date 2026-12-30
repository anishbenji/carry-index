# 0017: Speed and size limits

**Decision.** Speed and size limits fail the build. **They never move to fit content or a date.** The numbers are in one place,
[the public site](../public-site.md#size-and-speed).

- **Two page limits:** 39,999 bytes compressed for a list and 18,000 for every other page. Each page is judged on its own, so a heavy
  one can't hide behind light ones.
- **One run decides** on a pull request; nothing is run again until it passes.
- **Loading and blocking time on a pull request** come from the speed check, which counts processor time. It scales the result by a test page
  measured in the same run, because GitHub's machines differ in speed. It takes the middle of three loads, and fails when it can't
  measure. The scales in `packages/checks/src/speed-check.ts` are measured again when the test machine changes.
- **Lighthouse on a pull request** checks everything else. Its performance limit of 95 applies to the score without its blocking-time part.
- **On the live site** each page is loaded three times. The server must answer from cache and under 500 ms in at least two of them. Blocking time is judged on the middle load.
- **Requests before the main content** are only those that content needs.
- No page asks another company's server for anything.

**Why.** Page size and speed decide how soon a reader on a slow phone sees a bag. Raw timings on shared machines failed pages that had
not changed.
