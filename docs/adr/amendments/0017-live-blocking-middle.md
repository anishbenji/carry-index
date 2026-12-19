# Amendment to ADR-0017: live blocking time is judged on the middle load

- **Status:** Owner approved on 19 December 2026.
- **Amends:** the live check in [ADR-0017](../0017-budgets.md), whose budget is set by
  [the content blocking-time amendment](0017-content-blocking-time.md).

After a deploy and on the daily run, Lighthouse loads each live page three times. Total blocking time was judged on
the representative run, which is picked by paint and interactive times, not by blocking time. `deploy-public` run
50452363475 failed `/backpacks` on readings of 77, 0 and 0 ms because the representative run was the 77 ms one.

The live check now judges total blocking time on the middle value of the three loads, on every page. The budget stays
under 50 ms. Over budget, listing pages still fail and content pages still warn. The output prints all three values.

This lets through one slow load of three, however slow. Two slow loads still fail, or warn on content pages.

Every other measure is judged as before. Pull requests and pushes to `main` are unchanged: the speed check there
already judges the middle of its three blocking scores.
