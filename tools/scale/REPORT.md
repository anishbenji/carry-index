# 1,000 bags: what it takes, measured on today's main

Branch `proto/scale-1000-v2`: a prototype, not for merging. "Main" is commit 1b75175 (22 Dec 2026); "branch" is the prototype on
top of it. Both were built and measured on the same machine. Bags past the real 78 are invented copies of the real ones, made by
`tools/scale/generate.ts`. None of them is in `data/`.

## (a) The answer in five lines

1. **`/backpacks` can hold 1,000 bags within every limit it has today.** Its largest page is 37,436 B against 39,999. The first
   prototype was at 41,930 and main would be at 55,049. The other lists fit too; their comparison tables are line 5.
2. **At 1,000 bags a reader who opens `/backpacks` and touches nothing downloads 145 KB, not 491,** with 17 KB of list data, not
   352. The page blocks for 113 ms, not 710, and uses 3.6 MB of memory, not 21.
3. **Today's readers gain a little:** 139 KB, not 161. Returning readers gain more: one new bag now changes 5 bag pages, not all of them.
4. **Main hits its first limit between 120 and 150 bags:** a `/backpacks` page passes 39,999 B. That is the date that matters.
5. **Four things still need the owner**, because one page cannot hold 1,000 bags: `/sources` at about 200 bags, `/bags` and the
   ULTRA fabric note at about 250, and the backpack comparison table at about 550.

## (b) The tables

### Sizes against each limit

The largest file of each kind in bytes, at the larger of Brotli and gzip, as `bun run size` measures. "78" is the real site.

| Bytes | 78 main | 78 branch | 300 main | 300 branch | 1,000 main | 1,000 branch | 2,000 main | 2,000 branch |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| home (≤ 14000) | 10,662 | 10,662 | 10,600 | 10,600 | 10,616 | 10,616 | 10,608 | 10,608 |
| bag page (≤ 16000) | 15,545 | 15,673 | 15,467 | 15,596 | 15,456 | 15,585 | 15,457 | 15,586 |
| backpacks, page 1 (≤ 39999) | 34,270 | 33,067 | 32,170 | 27,693 | 40,216 **over** | 25,146 | 57,816 **over** | 26,630 |
| backpacks, later pages (≤ 39999) | 36,299 | 34,283 | 41,239 **over** | 34,886 | 55,049 **over** | 37,436 | 72,828 **over** | 40,327 **over** |
| UHMWPE backpacks (≤ 39999) | 33,291 | 33,677 | 31,987 | 29,974 | 39,103 | 32,535 | 45,105 **over** | 32,528 |
| slings (≤ 39999) | 27,156 | 25,664 | 29,091 | 25,573 | 36,098 | 26,490 | 44,606 **over** | 26,913 |
| pouches (≤ 39999) | 21,145 | 21,146 | 36,835 | 36,836 | 29,497 | 26,734 | 32,204 | 28,316 |
| backpacks/compare (≤ 39999) | 13,740 | 13,740 | 26,180 | 26,180 | 62,956 **over** | 62,956 **over** | 114,063 **over** | 114,063 **over** |
| slings/compare (≤ 39999) | 10,513 | 10,513 | 16,662 | 16,662 | 33,565 | 33,565 | 54,931 **over** | 54,931 **over** |
| /bags (≤ 39999) | 21,796 | 21,797 | 45,261 **over** | 45,261 **over** | 119,529 **over** | 119,530 **over** | 222,799 **over** | 222,801 **over** |
| /sources (≤ 14000) | 12,082 | 12,082 | 15,424 **over** | 15,424 **over** | 24,615 **over** | 24,615 **over** | 37,440 **over** | 37,440 **over** |
| fabric notes (≤ 14000) | 13,925 | 13,925 | 14,017 **over** | 14,017 **over** | 14,306 **over** | 14,306 **over** | 14,630 **over** | 14,630 **over** |
| airline summary (40 a bag, 3,000 to 10,000) | 2,943 | 1,021 | 7,793 | 1,021 | 21,488 **over** | 1,021 | 40,212 **over** | 1,021 |
| airline rules | 14,401 | 12,434 | 19,885 | 12,434 | 35,805 | 12,434 | 58,169 | 12,434 |
| chart data (≤ 14000) | 2,769 | 2,419 | 7,415 | 4,841 | 19,610 **over** | 10,294 | 35,770 **over** | 17,390 **over** |
| chart picture | 4,702 | 3,460 | 11,488 | 8,109 | 30,094 | 18,512 | 59,508 | 31,792 |
| list index | 1,668 | 2,469 | 5,219 | 6,265 | 16,700 | 17,256 | 32,792 | 31,629 |
| other cards in one file (main only) | 42,430 | – | 156,165 | – | 533,281 | – | 1,073,068 | – |
| one card file (branch only) | – | 3,760 | – | 4,051 | – | 4,037 | – | 4,050 |
| sitemap | 1,113 | 1,113 | 3,012 | 3,012 | 8,120 | 8,120 | 15,352 | 15,352 |
| list scripts (≤ 15000) | 13,984 | 14,129 | 13,984 | 14,129 | 13,984 | 14,129 | 13,984 | 14,129 |
| sling scripts (≤ 15000) | 14,114 | 14,239 | 14,114 | 14,239 | 14,114 | 14,239 | 14,114 | 14,239 |
| /bags scripts (≤ 15000) | 9,259 | 9,372 | 9,259 | 9,372 | 9,259 | 9,372 | 9,259 | 9,372 |
| largest stylesheet (≤ 10000) | 8,988 | 8,988 | 8,902 | 8,902 | 8,513 | 8,513 | 8,513 | 8,513 |
| files (gate ≤ 10000, free plan ≤ 20000) | 588 | 654 | 1686 | 1981 | 5464 | 6510 | 10854 **over** | 12946 **over** |
| size, MB (gate ≤ 209.7) | 23.9 | 24.0 | 69.3 | 54.0 | 419.3 **over** | 180.3 | 1379.2 **over** | 361.4 **over** |

At 300, 1,000 and 2,000 bags the sizes come from copies in which the build's limits were lifted so that it could finish. The real
site stops at the first one passed.

### A visit to `/backpacks`

Five runs each, copies taking turns: middle value (lowest–highest). Phone screen, Slow 4G (1.6 Mbit/s, 150 ms), processor slowed
four times. "Early" means the reader opens the filters at once and taps 1.5 s later.

| | 78 main | 78 branch | 300 main | 300 branch | 1,000 main | 1,000 branch | 2,000 main | 2,000 branch |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| requests, nothing touched | 11 (11–11) | 11 (11–11) | 11 (11–11) | 11 (11–11) | 11 (11–11) | 11 (11–11) | 11 (11–11) | 9 (9–9) |
| KB, nothing touched | 161 (161–161) | 139 (139–139) | 243 (243–243) | 137 (137–137) | 491 (491–491) | 145 (145–145) | 845 (845–845) | 125 (125–125) |
| of which data files, KB | 27.6 (27.6–27.6) | 2.45 (2.43–4.26) | 111 (111–111) | 6.23 (6.23–8.05) | 352 (352–352) | 17.3 (17.2–19.1) | 688 (688–688) | 0 (0–0) |
| blocking time on load, ms | 30 (0–187) | 23 (0–27) | 112 (90–133) | 14 (1–114) | 710 (666–837) | 113 (15–160) | 1423 (1364–2106) | 38 (1–60) |
| memory after load, MB | 3.61 (3.53–3.61) | 2.84 (2.84–2.84) | 7.64 (7.64–7.64) | 2.97 (2.95–2.97) | 21.1 (21.1–21.2) | 3.64 (3.64–3.73) | 40.4 (40.3–40.4) | 2.57 (2.50–2.57) |
| first paint, ms | 376 (296–516) | 376 (296–504) | 368 (296–528) | 384 (336–448) | 396 (360–464) | 404 (344–600) | 396 (296–456) | 376 (344–540) |
| LCP, ms | 396 (376–516) | 376 (296–504) | 368 (296–528) | 384 (336–448) | 396 (360–464) | 404 (344–600) | 396 (296–456) | 376 (344–540) |
| layout shift | 0 (0–0) | 0 (0–0) | 0 (0–0) | 0 (0–0) | 0 (0–0) | 0 (0–0) | 0 (0–0) | 0 (0–0) |
| open the filters to all groups shown, ms | 6.50 (4.50–11.4) | 8.80 (3.50–14.6) | 14.1 (8.10–15.6) | 16.9 (12.6–21.3) | 11.6 (9–19.5) | 21.8 (14.3–43.9) | 19 (15.3–20.3) | 583 (500–726) |
| tap a fabric to result, ms | 246 (198–582) | 178 (125–191) | 381 (295–466) | 256 (214–367) | 333 (305–468) | 520 (423–603) | 428 (398–535) | 235 (206–371) |
| tap a fabric to every card in, ms | 253 (209–591) | 189 (139–204) | 395 (306–486) | 837 (802–955) | 349 (317–489) | 1114 (984–1272) | 443 (416–551) | 768 (753–982) |
| change the sort to result, ms | 266 (204–324) | 206 (185–251) | 300 (270–635) | 191 (174–362) | 538 (437–741) | 422 (263–1009) | 488 (485–637) | 391 (319–429) |
| early: tap a fabric 1.5 s later to result, ms | 265 (181–371) | 174 (165–185) | 311 (244–373) | 246 (187–286) | 1273 (292–1740) | 520 (375–762) | 3316 (3122–3731) | 244 (199–278) |
| early: filters open to groups, ms | 86 (59.6–202) | 76.6 (63.1–143) | 112 (91.1–147) | 81.5 (67.5–203) | 292 (241–368) | 204 (160–429) | 356 (261–493) | 620 (594–635) |
| early: longest task, ms | 206 (139–298) | 129 (122–137) | 244 (204–293) | 86 (80–104) | 651 (336–932) | 184 (140–268) | 1158 (1083–1286) | 204 (190–235) |
| KB for the filter and the sort | 79.8 (79.8–79.8) | 106 (106–106) | 79.8 (79.8–79.8) | 169 (169–169) | 79.8 (79.8–79.8) | 220 (220–220) | 79.8 (79.8–79.8) | 265 (265–265) |
| KB, read to the end | 773 (773–773) | 767 (767–767) | 784 (784–784) | 683 (683–683) | 956 (956–956) | 583 (583–583) | 1385 (1385–1385) | 633 (633–633) |
| of which data files, read to the end, KB | 33.2 (33.2–33.3) | 25.9 (25.9–27.7) | 126 (126–126) | 29.4 (29.4–31.3) | 391 (391–393) | 43 (41.2–44.8) | 764 (764–764) | 59.6 (59.6–59.6) |
| memory after both, MB | 3.47 (3.39–3.47) | 3.16 (3.16–3.17) | 6.92 (6.90–6.93) | 3.34 (3.29–3.34) | 20 (20–20.1) | 4.04 (3.97–4.12) | 39.3 (39.2–39.3) | 5.09 (4.92–5.13) |
| airline result, ms | 376 (263–403) | 290 (217–341) | 417 (322–492) | 319 (278–364) | 467 (450–516) | 394 (333–432) | 575 (562–606) | 306 (253–379) |
| chart in view to ready, ms | 792 (720–851) | 755 (728–779) | 1011 (960–1038) | 972 (894–1027) | 1403 (1388–1802) | 1542 (1308–1668) | 1787 (1674–2037) | 1629 (1478–2879) |
| chart, KB with nearby drawings | 16.6 (16.6–16.6) | 15.1 (15.1–15.2) | 26.5 (26.5–26.5) | 20.7 (20.7–20.7) | 54.4 (54.3–54.4) | 35.9 (35.9–36) | 93.9 (93.9–93.9) | 56.6 (56.6–56.6) |
| chart, longest task, ms | 78 (69–110) | 93 (71–130) | 103 (93–146) | 113 (99–138) | 253 (217–278) | 255 (221–428) | 367 (348–643) | 369 (344–696) |

How to read it:

- **Requests do not drop (9 to 11).** The saving is in what they carry.
- **First paint does not change.** It is about 0.3 to 0.4 s everywhere, and the runs overlap.
- **Tapping a fabric is mixed at 1,000 bags.** A reader who taps early waits 520 ms, not 1,273. One who has waited for main's 352 KB
  to arrive waits 520 ms, not 333, because the first four cards now have to come. A second set of three runs gave 356 against 411
  for that reader. "Filtering…" shows at once in both.
- **The rest of a result comes later.** At 300 bags or more, cards 5 to 20 arrive about 0.6 s after the first four. Main shows all 20
  together. See (d) for what readers see of that.
- **A reader who filters and sorts downloads more after the first tap** (220 KB against 80 at 1,000 bags), and less in all: 365 KB
  against 571. At today's size the totals are 245 and 241 KB, the same within 2%.
- **At 2,000 bags the index waits until the reader opens the filters,** so the fabric, maker and style groups take about 0.6 s to
  appear. Below about 1,200 bags the index comes on its own and they show at once.
- **The layout shift "filters included" is the same on both.** The tool's taps are not counted as a person's, so it is overstated.

### One more bag, at 300 bags: what a returning reader downloads again

| | main | branch |
|---|--:|--:|
| Bag pages that change | 301 of 301 | 5 of 301 |
| Card data | 917 KB in 11 files | 19 KB in 4 files |
| Airline summary and rules | 27.5 KB | 0 |

### When main passes each limit

| What | Limit | Bags on main | Bags on the branch |
|---|--:|--:|--:|
| A `/backpacks` page | 39,999 B | 120 to 150 | over 1,000 (one page is 328 B over at 2,000) |
| `/sources` | 14,000 B | about 200 | about 200, owner's choice |
| `/bags` | 39,999 B | about 250 | about 250, owner's choice |
| ULTRA fabric note | 14,000 B | about 250, or 8 more makers using ULTRA | the same, owner's choice |
| Airline summary | 10,000 B | about 410 | never: it no longer grows |
| A single file over 2 MiB | gate | between 300 and 500 | never |
| `/backpacks/compare` | 39,999 B | about 550 | about 550, owner's choice |
| Whole site, 209.7 MB | gate | about 630 | about 1,160 |
| Chart data | 14,000 B | about 680 | about 1,500 |
| Files, 10,000 | gate | about 1,850 | about 1,540 |
| Files, 20,000 | Cloudflare free plan | not reached at 2,000 | about 3,100 |

Counts were measured at 78, 100, 120, 150, 200, 250, 300, 500, 1,000 and 2,000 bags on main, and at 78, 300, 1,000 and 2,000 on the
branch. The rest is read off between or past those points.

Four limits in the export stop the build whatever the pages weigh: 1,000,000 B for `data/sources.yaml` (about 550 bags), 500 bags,
200 makers (about 1,480 bags in this data) and 2,000 reviews. Raising them loosens a check, so it is the owner's call.

## (c) What "10x" means here

Improves about ten times or more:

- Data fetched without being asked for, at 1,000 bags: 352 to 17 KB, **20 times**.
- Bag pages a new bag changes, at 300 bags: 301 to 5, **60 times**.
- At 2,000 bags: blocking time 1,423 to 38 ms (**37 times**), memory 40 to 2.6 MB (**16 times**), an early tap on a filter 3,316 to
  244 ms (**14 times**).

Improves, but less than ten times:

- At 1,000 bags: blocking time 6 times (710 to 113 ms), memory 6 times (21.1 to 3.6 MB), the whole untouched visit 3.4 times
  (491 to 145 KB), an early tap 2.4 times. What is left of the visit is mostly the page, its scripts, the font and the drawings of the first card.

Cannot improve ten times, because there is almost nothing left:

- First paint (about 0.35 s on Slow 4G, most of it the network), layout shift on load (0) and requests (11).
- **Every measure at today's 78 bags.** Blocking is 0 to 30 ms, memory 3.6 MB and data 28 KB. Today's reader saves 22 KB of 161.

So the honest claim is: **the page stays as fast at 1,000 bags as it is today.** It does not get ten times faster today.

## (d) The design, and why the others lost

**What happens now.** Every visit to a list of over 20 bags fetches every other card on the list, in case the reader filters.

**What the branch does.**

- **One index per list** holds only what the filters and the sort read, in columns: 2.5 KB today, 17 KB at 1,000 bags. Up to 20 KB it
  comes in the background; above that, when the reader turns to the filters.
- **Cards come when they are needed,** from one file per card, or one file per page of 20 when most of a page is wanted.
- **Some come early.** Page 2's cards come as the reader nears the page links from above. A filter's first four come when the finger goes down. Each
  sort order's first four come when the sort menu opens. With data saver on, nothing comes early.
- **Airline results** sit on each bag's own card and page. The shared files hold only what is the same for every bag.
- **Chart data** is in columns, and the still picture leaves out marks no one can point at.

**Why a list page still passed its limit, and the fix.** On main the largest page grows by 18,750 B from 78 to 1,000 bags:

| What grows | Bytes at 1,000 bags | Fix |
|---|--:|---|
| Links to every bag on other pages | about 10,000 | Only today's bags, only on pages an old address can name |
| Bag names in the fabric lines | about 5,000 | Past 60 bags: this page's bags, then "and 51 more", linked to the fabric's filter |
| Figures the filters read | about 3,000 | In the index |
| Makers for the filters | about 700 | In the index |
| Page links | about 230 | Kept |

What then decides the size is not the number of bags but **how many versions share a page**: about 310 B a version. More pages mean a
fuller fullest page: 57 versions on 20 cards today, 66 at 1,000 bags. Most of it is "At a glance", where a bag of 7 versions prints 42
comparison lines. The branch keeps every line. It leaves out end tags that HTML supplies by itself (`</dt>`, `</dd>`, some `</p>`), so
the browser builds the same page.

The first prototype's 41,930 B was also partly a fault in the test data. The generator marked every weight in pounds as converted, so
one page said "converted from the maker's grams" 378 times. Today's real page says it 19 times. The generator now copies each original.

**The options that lost**, at 1,000 bags (562 backpacks):

| Option | Cost | Why not |
|---|---|---|
| Keep today's way | 307 KB per visit, 29 files of all the cards | The problem itself |
| Index in packed numbers | 15.2 KB, not 17.2 | Saves 2 KB and is harder to check at the gate |
| Index split by filter value | Largest part 32 KB, all of them 293 KB | The counts beside the filters need every part |
| Ready-made result files | 2,624 files | Only for one filter at a time |
| A server that filters | – | Ruled out: no server-side Worker |

### What a reader could lose

Checked in Chromium, main against branch:

- **Words and links:** all 107 pages are identical today. At 1,000 bags all 1,084 are, apart from the two listed changes (fabric
  lines and links to other pages).
- **25 filter, sort and link choices, card by card:** no difference, at 78 and at 1,000 bags.
- **9 journeys** with filters, sorts, page turns, Back, Forward, reload and the keyboard, on desktop and phone: same text, focus and
  addresses. Only the scroll place differed, so it has its own test: Back lands within 0.1 screen of where main lands, or nearer.
- **Without scripts and in print,** 7 pages: identical today.
- **Airline results and charts:** identical.
- **Pop-in.** With flicks of about 25,000 px a second on Slow 4G, no run showed an empty place: four cards are about ten phone
  screens. **One case does:** a reader at 1,000 bags who filters and at once drags the scroll bar to the end sees one empty place for
  about 0.45 s. It has the usual reserved height. A screen reader meets an empty list item for as long.
- **Page 2 tapped at once** after jumping to the page links takes 610 ms, not 370, today and 775 ms, not 253, at 1,000 bags. A reader
  who scrolls there, or looks for a second first, waits no longer than on main (273 ms against 288).
- **A card file fails:** one failed card is asked for again without a tap. If none come, the list stays as it was and says "20 backpacks
  didn't load" with "Try again", which works.
- **Data saver:** nothing is fetched until a choice, as before. The "Load 24 more cards" button is gone, as cards no longer come in bulk.

**Found on main, not caused or fixed here:** after a filter, Back from the 8th card's bag lands 9 screens away, and from a filtered page
2 about 4 screens away, on both versions. It was seen on `/backpacks` in the test browser, which reloads the page on Back. A phone short of memory does the same. It deserves its own fix.

## (e) The pull requests

In this order. Each can ship alone unless it says otherwise. Every one adds a change note. "Needed by" is the bag count at which main breaks without it.

**1. Airline results on each bag's own markup.** Helps today.
- *Changes:* counts move from the shared summary to each card and bag page. *Files:* `build/fit.ts`, `scripts/{fit,card-fit,airlines}.ts`, the gate's
  `allow-list.ts`.
- *Gain:* today the summary goes from 2.9 to 1.0 KB, and a new bag stops changing every bag page. At 300 bags: 301 changed pages become 5. At 1,000: 57 KB of
  shared files become 13. *Needed by:* 410 bags.
- *Risk:* medium-low. The fullest bag page grows by 128 B to 15,673 of 16,000, and the UHMWPE list by 386 B.
- *Tests:* 2 in `airline-fit.test.ts` and 2 in `airline-assets.test.ts` pin the old shape; pin the counts on the markup, with the same totals. *Touches:* the
  ADR-0017 airline-summary amendment, whose limit could then go down.

**2. The list index and card files.** Helps today; the main gain.
- *Files:* `build/{list-index,later-cards,site,static-site}.ts`, `scripts/{later-cards,list-data,list-index,numbered,waiting-view,directory-dom}.ts`,
  `BackpacksPage.tsx`, `linked-bags.ts`, `allow-list.ts`, `package.json`.
- *Gain:* an untouched visit goes from 161 to 139 KB today, 243 to 137 at 300 bags, 491 to 145 at 1,000. *Needed by:* 120 to 150 bags, with 3.
- *Risk:* the highest here: it replaces how every long list loads. Review it on real phones, Safari included.
- *Tests:* see below. New: `list-index.test.ts` (7 tests, in this branch). *Touches:* points 2 to 5 of ADR-0056's large-lists amendment, which describe two data
  files fetched in the background, and points 6 and 7 of ADR-0060's numbered pages. It adds a size check for a new script and needs a limit for the index. No address changes.

**3. List pages that stop growing.** Needs 2.
- *Changes:* no optional end tags in cards, old-address links only where needed, short fabric lines past 60 bags. *Files:* `list-index.ts`, `site.ts`,
  `listing-view.ts`, `BackpacksPage.tsx`.
- *Gain:* with 2, the largest page goes from 36,299 to 34,283 B today, 41,239 to 34,886 at 300 bags and 55,049 to 37,436 at 1,000. *Needed by:* 120 to 150 bags.
- *Risk:* low. *Tests:* one browser test looks for `</dt><dd>`. *Touches:* the lists-without-JavaScript amendment (links to moved bags), and reader copy in the fabric lines, so
  the owner should approve that wording.

**4. Chart data in columns, lighter pictures.**
- *Files:* `build/weight-chart.ts`, `weight/pack.ts`, `scripts/weight-chart.ts`, `packages/schema/src/weight-chart.ts`, `allow-list.ts`.
- *Gain:* data 2.8 to 2.4 KB and picture 4.7 to 3.5 KB today; 7.4 to 4.8 and 11.5 to 8.1 at 300; 19.6 to 10.3 and 30.1 to 18.5 at 1,000. *Needed by:* 680 bags.
- *Risk:* low: the build refuses a file that does not unpack to the original. It **conflicts with the chart zoom (#468)**, which reached main while this was measured, and
  must be redone on it. *Tests:* 6 in `fabric-chart.test.tsx` and 4 in `static-site.test.ts` read the old file; read it through `unpackChart`.

**5. Remember drawings between builds.** No reader sees it.
- *Files:* `build/drawings.ts`. *Gain:* only repeat builds. The copies here built in 71 s, not 203, at 1,000 bags, but their drawings repeat; real new ones would gain only on
  the second build. *Risk:* low: the gate checks every drawing again. *Needed by:* never.

**6. The export's own ceilings.** Owner first: sources file size, 500 bags, 200 makers, 2,000 reviews. *Needed by:* about 500 bags. *Risk:* low. Splitting `sources.yaml` by
maker would avoid raising its limit.

**7 to 10. The owner's choices in (f),** one pull request each.

**Existing tests that pin the old format.** None was changed or removed. On the branch 29 unit tests and one whole file fail for this reason and pass on main. 16 more fail in
this sandbox on main as well.

The branch's build at today's size passes the size check, the deploy gate's check, the privacy wall, the copy check and the linter. The type check
reports 11 errors, all in test files that import the old format's functions.

| Test | Pins now | Would pin instead |
|---|---|---|
| `large-list.test.ts` (whole file), `later-cards.test.ts` (8), 2 of `static-site.test.ts`, `site.test.ts` (1) | The `later-index` and `later-data` files | The same promises on the index and card files |
| `combined-pages.test.ts` (3) | The script loads at once, on a stopped clock | The same, once the data script is in: all 19 pass then |
| `t3-allow-list.test.ts` (still passes) | The gate accepts the two old files | The gate accepts only the new ones |
| `e2e-once.test.ts` (1), `e2e/evidence/card-drawings-size.spec.ts` | An import that is gone | `listData` |
| Browser tests: `published-lists` (7), `first-card` (1), `controls-steady` (1), `listing-return` (1), `page-in-pieces` (1) | Old file names, a `</dt><dd>` marker, a volume in the HTML, the data-saver button | The new names. 9 of the 11 were rerun that way and pass |

## (f) What needs the owner

Nothing below is built. Every address in use today stays.

**1. `/sources`: the list of makers and their bags. Choose by about 200 bags.**
- **A. Names only, no new address (recommended).** Each maker once, with its number of bags, linked to `/bags?maker=aer`. `/bags` needs a maker filter first. Without
  scripts the link opens all of `/bags`. It lasts past 2,000 bags.
- B. A page per maker: `/makers/aer`. Useful pages, but about 150 new addresses at 1,000 bags.
- C. The list on its own pages: `/sources/makers`, `/sources/makers/page/2`. The least change, and the least useful page.

**2. `/bags`: every bag on one page. Choose by about 250 bags.**
- **A. A front page by type (recommended).** `/bags` keeps every type's heading, its count and its first 20 bags, then "All 562 backpacks" to `/backpacks`. Types without a list get the page
  ADR-0056 already foresees: `/totes`, `/duffels` and so on. With scripts the filters still search every bag. ADR-0056's rule 1 says `/bags` finds every bag, so its no-scripts case needs an amendment.
- B. Numbered pages: `/bags`, `/bags/page/2`, about 100 bags each. Keeps rule 1, but page 1 would be all backpacks.
- C. By maker: `/bags/makers/a-f`, `/bags/makers/g-m`. Stable, but few readers look for a bag that way.

**3. Comparison tables: choose by about 550 bags for backpacks, 1,300 for slings and just under 2,000 for UHMWPE backpacks.** Each bag costs about 95 B.
- **A. By size (recommended).** `/backpacks/compare` stays, with links to `/backpacks/compare/20-24-litres` and so on, in the filter's own bands. People compare bags of one size. A bag with
  versions in two bands is in both.
- B. Numbered: `/backpacks/compare/page/2`, 200 bags each. Simple, but sorting by price then needs data for the other pages.
- C. The reader's own picks: `/backpacks/compare?bags=aer-city-pack-2,ula-dragonfly-30l`. The most useful, but a new feature that needs scripts, so A or B is needed too.

**4. Fabric notes: the ULTRA note has 75 B left, about 8 more makers. It could be needed at any time.**
- **A. Name eight makers, then "and 44 more" (recommended),** linked to `/bags?fabric=ultra` as today. No new address.
- B. A backpack list for the fabric, `/backpacks/ultra`, as UHMWPE has. The note then links there and names no makers.
- C. Move the makers to `/fabrics/ultra/makers`. A thin page.

**5. Also yours:** the wording "Used by … and 51 more" past 60 bags; the export's ceilings (pull request 6); and at about 1,160 bags the gate's 209.7 MB for the whole site. Drawings are most of it.

## (g) How to run the tools

`tools/scale/README.md` lists them. The short version:

```sh
bun tools/scale/generate.ts 1000 --bypass                      # a copy with 1,000 bags in .scale/1000
(cd .scale/1000 && bun run --filter '@cj/web' build)
bun tools/scale/bytes.ts . .scale/1000                         # sizes against the limits
bun tools/scale/parts.ts .scale/1000                           # what the largest list page is made of
bun tools/scale/measure.ts --runs 5 <main copy> .scale/1000    # timings
bun tools/scale/popin.ts --runs 3 <main copy> .scale/1000      # fast scrolling and failed files
bun tools/scale/journeys.ts <main copy> .scale/1000            # readers' journeys side by side
```

For the "before" side, check out main elsewhere, copy `tools/scale` into it and run `generate.ts` there.

## (h) What was not verified

- **Safari and Firefox.** Everything ran in Chromium. The site has special handling for how Safari restores a reader's place, and pull request 2 touches that area.
- **A real phone and the live edge.** The network and processor were simulated, against a local server that compresses as Cloudflare does. It does not put urgent
  files first, as Cloudflare can.
- **A real screen reader.** The accessibility checks in the browser tests pass, including after a failed load.
- **The whole browser suite.** 8 spec files most tied to lists ran in the light theme only: 263 passed and 20 failed, 19 of them only on the branch (11 tests, some on two screens). Of those, 9 were rerun
  against the new file names and pass, one of them without its step for the old "Load more" button. Two were read, not rerun: `first-card` (a filter) and the data-saver button itself.
  One, `published-lists.spec.ts:162`, fails here on main too.
- **Lighthouse, dark theme, forced colours.** No stylesheet changed.
- **Real future bags.** The invented ones copy today's mix, 7-version bags included. If new bags have more versions than today's, list pages fill sooner: about 73 versions on one page is the ceiling.
- **Main as it is now.** Six commits landed during this work, including the chart zoom. They are not in these numbers.
- **Each pull request alone.** The gains in (e) come from the whole branch, split by which files they concern.
