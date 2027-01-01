# Changelog

What changed on Carry Journal ([carryjournal.com](https://carryjournal.com)) with each release.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Every successful deployment is a
release, whether a merge to `main`, the daily scheduled rebuild or a manual run started it. Releases are named by date,
`YYYY.MM.DD.N`, where `N` counts that day's deployments. Dates and times are India Standard Time (IST); each time is
when that release's production deploy step finished. A release that changes nothing a reader sees says so.

## [Unreleased]

Changes merged since the last release are described in [docs/changes/](docs/changes/), one file per change, until
the release that deploys them lists them here.

## [2027.01.01.4] - 2027-01-01

Deployed 10:06 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/53087939273/attempts/1)).

### Added

- The ALPAKA 7ven Messenger 16″ - Decade Edition's page says there is a bottle pocket inside the bag, besides the outside ones.

### Fixed

- The Trakke Bannoch Pro's back view shows the dots of its mesh panels, which were missing.

## [2027.01.01.3] - 2027-01-01

Deployed 09:14 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/53081993259/attempts/2)).

### Changed

- Aegean lists an 8 kg carry-on limit and shows separate dimensions for Airbus aircraft and turboprops. Light fares allow one piece total, either a carry-on or a personal item. The table links to its current baggage allowance page.
- Ten airlines show a 1 January 2027 cabin-baggage check date, and Riyadh Air shows 31 December 2026. China Southern Airlines links to its current carry-on baggage page.

## [2027.01.01.2] - 2027-01-01

Deployed 08:42 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/53079355925/attempts/1)).

### Added

- Messengers and briefcases have a page of their own at `/messengers`, with the same filters, sorting, weight chart and comparison table as the other lists. A Type filter shows either type alone.
- The home page and the links at the foot of every page lead to it. On wide screens the home page now shows its numbers four to a row.

### Changed

- On the list of all bags, the Messengers heading opens the new page and the Briefcases heading opens it showing briefcases only. The short addresses `/messengers` and `/briefcases` lead there too.

## [2027.01.01.1] - 2027-01-01

Deployed 01:20 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/53026684002/attempts/1)).

When the owner chose the size a bag is drawn at, that choice and its reason now sit beside the
bag's drawings instead of in the site's code. The writing rules now say that a feature line has no numbers, no named bag
to compare with and no source's name.

The eight browser-test jobs share the same tests more evenly, and two slow tests of the data checks use a small made-up catalogue instead of copying every bag.

A bag whose photos never show its back can now go on it with its front, side and three-quarter
drawings.

When a bag is drawn wider or taller than its published size, because its photo shows it so, that and
the reason now sit beside its drawings instead of in a test. A new bag like that no longer needs a change to a test.

The check that the makers' page still fits at 500 bags fills it with made-up bags. Those now have
longer names, so that adding a real bag no longer fails it.

The three test files that use the site's real catalogue now share one export of it, so the check of fabric links no longer runs out of time.

The largest test file of the site's build takes about a third less time: its builds share the catalogue export, the page code and the compressing of equal pages.

The preview check accepts a build with a messengers and briefcases page, and still asks for the old short addresses of a build without one.

### Added

- New bag pages: the Tortuga Daily Carry Pro Slim, ALPAKA Flight Tote S and 7ven Messenger 16″ - Decade Edition, Aer Sports Duffel and Sports Duffel Max, Trakke Bannoch Pro and Storr, and Mission Workshop Khyte.

## [2026.12.31.8] - 2026-12-31

Deployed 16:42 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52952292338/attempts/1)).

### Added

- The EVERGOODS Civic Travel Bag 26L's page now has 9 photos of the ULTRA version: front, three-quarter, side, back, the top with two zips open, the main compartment, the front pocket, the laptop compartment, and the fabric and zip pulls.

## [2026.12.31.7] - 2026-12-31

Deployed 16:13 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52948347356/attempts/1)).

### Changed

- Twelve airlines, including SunExpress, show a 31 December 2026 cabin-baggage check date.
- Porter Airlines lists one personal item for Basic fares and shows the inch limits it publishes for carry-on bags and personal items.

## [2026.12.31.6] - 2026-12-31

Deployed 15:54 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52945561646/attempts/1)).

A browser test that moves the keyboard to a bag's back view now waits for the page's script first.

### Changed

- The DSPTCH Unit Sling Bag's front and back are drawn level, so their size lines run straight across and up like every
  other bag's.

## [2026.12.31.5] - 2026-12-31

Deployed 14:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52934746253/attempts/1)).

The pinned ws, used only by the build and test tools, moves to 8.23.4, which fixes two ways to
crash or overload it.

The repository's rules are rewritten as nine shorter documents that say what holds today, each rule in one place. The
142 decision files become 14 records and an index that says where each old number went. The launch plans and the first test results are removed; they
stay in the Git history.

### Changed

- Eleven airlines show a 31 December 2026 cabin-baggage check date. The flynas and Flair Airlines links go to their public baggage pages.
- Enter Air, Jeju Air and Jin Air list a 40 × 30 × 15 cm personal item. Jin Air lists 12 kg on four routes to and from Jeju. Enter Air lists the second carry-on size in its baggage FAQ, 55 × 40 × 25 cm, beside its 115 cm total.

## [2026.12.31.4] - 2026-12-31

Deployed 12:37 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52918926591/attempts/1)).

### Changed

- Six bags seen at an angle are drawn with their body as long as it is from the front: the Bellroy Venture Ready Sling
  2.5L and 4L, Venture Sling 10L and Venture Ready Duffel 40L, the ALPAKA Pivot Duffel 28L and the Thule Aion Duffel 35L.
- The Peak Design Travel Duffel 35L and 50L seen at an angle follow the same size rule as the other bags.

## [2026.12.31.3] - 2026-12-31

Deployed 11:36 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52910812052/attempts/2)).

What is measured in a bag's drawings, such as where its body starts and ends, is now kept in a
file beside the drawings instead of in the site's code. A new bag's drawings need a code change only where a size was
decided rather than measured.

The browser tests' helper reads the real drawing tables only when a test needs them, so a check that
starts it five times takes 0.2 seconds again instead of about 4.

This adds releases 2026.12.29.7 to 2026.12.31.2 to the changelog.

### Changed

- The Rework Toshi Sling 6L V2 has five new line drawings, traced from our own photos of the bag.

## [2026.12.31.2] - 2026-12-31

Deployed 00:58 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52820489384/attempts/2)).

### Fixed

- The Fyro Citta Backpack 18L's front drawing stands upright.

## [2026.12.31.1] - 2026-12-31

Deployed 00:19 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52813152095/attempts/2)).

### Added

- The Rework Toshi Sling 6L V2's page now has 8 photos of the X-Pac version: front, three-quarter, side, back, the main compartment, the front pocket, the underside straps, and the fabric and zip pulls.
- The Aer Day Sling 4 Max's page now has 7 photos of the Ultra version: front, three-quarter, side, back, the main compartment, the front pocket, and the fabric and zip pulls.

## [2026.12.30.10] - 2026-12-30

Deployed 23:36 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52807015160/attempts/1)).

### Added

- Where a maker’s own pounds, ounces, inches or centimetres are too far from the figure we show, the page now says what the maker prints, such as “its page prints 0.6 lb”. It covers 18 bags, among them the ALPAKA Elements Tech Case Mini, Peak Design Outdoor Backpack 18L and Osprey Daylite Duffel 45L.

### Changed

- The Tortuga Superlite Daily, Aer Flight Pack 3 and Topo Designs Rover Pack Mini 10L show the grams their makers print: 700 g, 1,500 g and 430 g. They were our conversions from pounds or ounces.
- The Osprey Daylite Carry-On 44L shows 2.33 lb, from the pounds Osprey prints; it was 2.34 lb, converted from grams.
- The weight of the Cotopaxi Allpa 18L Daypack is credited to REI, which prints 1 lb 6 oz.

## [2026.12.30.9] - 2026-12-30

Deployed 22:50 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52788604824/attempts/2)).

### Changed

- A weight, size, laptop size or opening now links to the bag's page on the brand's main site where that page gives it, instead of a regional store or a shop. The figures are the same.

## [2026.12.30.8] - 2026-12-30

Deployed 18:42 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52754750630/attempts/1)).

### Added

- The Piorama Adjustable Bag A10's page shows the bag at 46 L and 62 L and worn as a backpack, drawn at the same scale as the bag at 31 L.

## [2026.12.30.7] - 2026-12-30

Deployed 18:07 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52749345629/attempts/1)).

A bag's page can now show the bag in another state, such as worn as a backpack or partly expanded, beside its usual drawings.

Where a maker's pounds and grams, or inches and centimetres, disagree by more than 4%, a bag's page can now say what the maker prints beside our figure and link to that page. The records that need it follow.

### Added

- Polyester backpacks have a page of their own at `/backpacks/polyester`, with the same filters, sorting, weight chart and comparison table as the other fabrics. The backpacks page and the polyester fabric note link to it.

### Changed

- The links at the foot of every page now include Backpacks, Totes and Duffels, beside Slings and Pouches.

## [2026.12.30.6] - 2026-12-30

Deployed 13:54 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52709525997/attempts/1)).

A backpack now joins the UHMWPE backpacks when UHMWPE is the recorded fibre of one of its main fabrics, instead of by a mark typed on every fabric. The list keeps the same 35 versions.

Every link to a shop, maker, review or video now follows one rule for what may come after the "?" in its address, where each shop had its own list. Tracking tags, access tokens and anything unknown still stop the build.

### Added

- For and Against points, each with its sources, on eight more bags from Black Ember, CODEOFBELL, EVERGOODS, GORUCK, HEIMPLANET, Matador, Osprey and tomtoc.
- One more point on the Osprey Farpoint 40: locking the main zip.

## [2026.12.30.5] - 2026-12-30

Deployed 09:04 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52670174053/attempts/1)).

### Changed

- Air Tahiti applies one size and weight allowance to a cabin bag and personal item together. The airline table shows the shared limits for Economy and Premium.
- Ten airlines show a 30 December 2026 cabin-baggage check date. Avianca links to its current baggage page.
- Avianca shows the inches and pounds it prints, and Air Premia the pounds.

## [2026.12.30.4] - 2026-12-30

Deployed 08:29 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52665813881/attempts/1)).

No change to the site. Each drawing is now made ready for the site once, when it is imported, instead of in every build, and the site publishes that file as it is. The open view of the Cotopaxi Allpa 42L is written a little more exactly, a difference too small to see.

## [2026.12.30.3] - 2026-12-30

Deployed 05:21 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52637898641/attempts/1)).

The build now refuses a bag drawing with a white or near-white shape or line, which dark mode would turn into a dark block over the lines behind it.

Tests no longer retype the site's bags: which bags and versions exist, which chart marks overlap,
which bags have no name on a chart, which drawings are crowded. General rules and the bag files replace the lists.

The browser test that follows every link on the content pages now runs in parts, three today, so each takes less time. Each part grows a little with new bags until another is added, at every 150 sets of drawings.

Scripts and page size rules that nothing uses any more are gone: the first data import, an
older airline report, and the limits for two kinds of page the site does not have.

### Changed

- Bag pages that take their description from EVERGOODS now say "From EVERGOODS", worded as for every other maker.

## [2026.12.30.2] - 2026-12-30

Deployed 00:50 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52592187913/attempts/1)).

No change to the site. A review site whose own name repeats a word, such as "Half Half Travel", now passes the check for doubled words without being typed into it. A doubled word in our own sentences still stops the build, also right beside such a name.

## [2026.12.30.1] - 2026-12-30

Deployed 00:17 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52586739032/attempts/1)).

### Changed

- A bag that expands shows its whole range of volumes, such as "35–45 L", in its At a glance line, on the page of all bags
  and in its sharing picture.
- The volume filter finds a bag that expands at either size and anywhere between.
- On a bag that expands, the At a glance line says which volume its weight per litre is for, such as "128.8 g/L at 4 L".
- On the page of all bags, a volume that does not fit beside the bag's name sits under it at the right edge, in line
  with the other volumes.

## [2026.12.29.14] - 2026-12-29

Deployed 23:17 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52575852668/attempts/1)).

### Added

- Six Moon Designs, a new maker, with the All Day Carry V2 35L and 45L.
- Peak Design Outdoor Sling 2L, 4L and 7L, and ALPAKA Essential Backpack 16L and Essential Backpack Pro 22L.
- TOM BIHN Bixi and Luminary 15, Topo Designs Global Travel Bag 30L and Aer Travel Pack 4 Remix.
- tomtoc Navigator-T66 Liteway 28L and 40L, Navigator-T67 38L, Terra-A27 Portable Pouch, and the Light-T12 Electronic Accessory Pouch in 1L and 1.8L, each with its Pro version.
- BAGSMART Faro 29L, Blast 28L, Faro Light Backpack and Blast 4.5L Hanging Toiletry Bag.
- Nomatic System Travel Backpack 41L, Travel Duffel Bag 40L, System Hybrid Sling 3L and Travel Pouch 0.4L, and Pioneer Carry Global Pouch XL.
- Each has its specs, sources and line drawings.
- Pouches now fill two pages, with a comparison table on a page of its own.

### Changed

- The BAGSMART Blast 38L is now listed as ultralight, beside the new 28L. It was listed as structured.
- "Nylon by maker" adds Six Moon Designs and tomtoc, BAGSMART's fluor-free CORDURA nylon, Pioneer Carry's Baby Ballistic nylon, and Peak Design's Terra Shell on the Outdoor Slings.
- "Polyester by maker" adds fabrics from tomtoc, BAGSMART and Nomatic.
- Links to ALPAKA's shop open the fabric listed on the page, where one shop page sells the bag in several fabrics.

## [2026.12.29.13] - 2026-12-29

Deployed 22:06 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52561731433/attempts/2)).

A page may now be up to 39,999 bytes if it lists bags and up to 18,000 bytes if it does not, compressed, in place of five separate limits.

The tests that build small versions of the site no longer draw every bag again or write every bag's page, and one that runs late no longer upsets the next.

### Changed

- Japan Airlines’ international cabin baggage rules show a 29 December 2026 check date.
- The Thai Airways and ITA Airways entries link to the airlines’ current carry-on baggage pages.
- Korean Air and Turkish Airlines explain that allowances can vary by route. Saudia shows its published inch dimensions and the exception for flights to Saudi Arabia from the US or Canada. Norwegian lists the underseat requirement and the 15 kg shared allowance on Flex. All four show a 29 December 2026 check date.
- Twelve more airlines show a 29 December 2026 check date. The table clarifies regional allowances for Air Caraïbes and Cayman Airways, Aer Lingus’s within-Europe fares, China Eastern’s underseat reference size, and how Thai Airways’ side limits compare with its total.
- Air India Express’s entry distinguishes the single domestic cabin bag from the additional underseat item allowed on international flights.

## [2026.12.29.12] - 2026-12-29

Deployed 21:06 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52551676574/attempts/1)).

### Added

- For and Against points, each with its sources, on 23 more bags from BAGSMART, Cotopaxi, EVERGOODS, GORUCK, Matador, Moment, Osprey, Patagonia, Peak Design, Pioneer Carry, TOM BIHN and tomtoc.
- Three more points on two Patagonia bags: carrying the Black Hole Duffel 40L on your back, and getting a laptop out of the Black Hole Micro MLC 22L at airport security.

## [2026.12.29.11] - 2026-12-29

Deployed 20:37 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52545713160/attempts/1)).

The browser tests now hold for a list of pouches on one page or on two.

### Changed

- On backpack pages and lists, a bag past the ten lightest now says which part of the list its weight is in, such as "In the lightest 20% of backpacks listed" or "In the heaviest 30% of backpacks listed".
- The airline list on a bag page opens with one download fewer.
- Lists and bag pages download a much smaller file for their airline results.

## [2026.12.29.10] - 2026-12-29

Deployed 20:08 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52540594313/attempts/1)).

The browser tests that open every bag's page are shared out by the number of bags, at most 25 sets of drawings to a part, and the list of approved test setups names each of them once.

The browser test that swipes a weight chart on a phone now holds the finger still before it
lifts, so the page always stops where the swipe does.

### Added

- Nomatic, a new maker, with the System Travel Backpack 31L.
- Peak Design Outdoor Backpack 18L, 25L and 45L, Bellroy Lite Daypack 20L and Lite Ready Pack 18L, and GORUCK GR3 45L.
- ALPAKA Elements Backpack Pro 24L and EVERGOODS CIVIC Daily Tote 24L.
- Each has its specs, sources and line drawings.

### Changed

- "Nylon by maker" adds Peak Design's Terra Shell 210D ripstop.
- "Polyester by maker" adds ALPAKA's Axoflux 600D.

## [2026.12.29.9] - 2026-12-29

Deployed 18:59 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52528275891/attempts/1)).

### Changed

- The backpacks page keeps up better while it loads on slower phones: the details for the other pages of bags are read
  in small steps. The page looks the same.

## [2026.12.29.8] - 2026-12-29

Deployed 18:40 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52525036326/attempts/1)).

A browser test of the bag lists waits for the first card's drawings to finish loading before it checks how they load, and a test that opens every bag's page is shared out by the number of bags, so it takes no longer as bags are added.

### Added

- Polyester by maker (`/fabrics/polyester-makers`): each maker's exact polyester fabrics and the bags on them, with the
  notes and sources on makers' own polyesters, set out like Nylon by maker.

### Changed

- The polyester note links to each maker on the new page, where its notes on makers' own polyesters and its list of bags
  now are.
- On a bag page, a polyester the maker calls its own, such as FortiWeave, links straight to that maker on the new page.

## [2026.12.29.7] - 2026-12-29

Deployed 12:29 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52466921527/attempts/1)).

This adds releases 2026.12.28.9 to 2026.12.29.6 to the changelog.

Building the catalogue reads each bag's data file once instead of twice, so the build and its checks take less time.

The build now accepts two more kinds of shop link: ALPAKA links that open a chosen version of a bag, and Peak Design links that open the 2, 4 or 7 litre size.

The check for doubled words now lets through the name of one review site, "Half Half Travel"; "half half" anywhere else still stops the build.

The site's packages move to newer releases (Solid, Cloudflare types and the page speed checker).

### Added

- For and Against points, each with its sources, on 27 bags from Able Carry, Aer, ALPAKA, Bellroy, Cotopaxi, Matador, Mission Workshop, Mystery Ranch, Orbitkey, Patagonia, Thule, TOM BIHN and Tortuga.

### Fixed

- The Patagonia Black Hole Micro MLC 22L is now listed with its laptop sleeve inside the main compartment.
- The summary kept with OutdoorGearLab’s review of the Micro MLC now describes that bag. It quoted praise meant for another one.
- The Tortuga Daily Carry Pro’s description no longer gives a size for the tablet it holds.

## [2026.12.29.6] - 2026-12-29

Deployed 08:27 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52435227870/attempts/2)). A redeploy of the same commit as 2026.12.29.5; no change to the site.

## [2026.12.29.5] - 2026-12-29

Deployed 08:27 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52435227870/attempts/1)).

### Fixed

- On a weight chart, the popup of a bag picked from the list no longer stays up to 7 px too high after the bag's dot first appears at the bottom edge of the window.

## [2026.12.29.4] - 2026-12-29

Deployed 07:07 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52423579898/attempts/2)).

A bag's link to Peak Design's shop can now name two more sizes: 18 and 25 litres.

### Changed

- The list of all bags is now in numbered pages of up to 200 bags, so it opens with less to download. The type links lead
  to the right page, and the filters and sorts still cover every bag.

### Fixed

- On the list of all bags, and on the pouches, canvas and ECOPAK lists, Back and Forward now bring back the filters and
  sort the address names.

## [2026.12.29.3] - 2026-12-29

Deployed 05:52 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52414290052/attempts/2)). A redeploy of the same commit as 2026.12.29.2; no change to the site.

## [2026.12.29.2] - 2026-12-29

Deployed 05:52 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52414290052/attempts/1)).

The checks that run before a preview or a release now accept further numbered pages of the bag list, so a change that adds them can be previewed.

### Added

- On the weight charts, a bag's details now appear in a popup beside its dot: its drawing, and each version's fabric,
  weight, grams per litre at every size and price. On a phone they open in a panel at the foot of the screen.
- A click or tap keeps the popup open, with buttons to see the bag or add it to the comparison. Close it with Escape,
  its ×, a swipe down on a phone, or a click elsewhere.
- A bag that comes in several weights and changes size now has the whole area between them shaded while you look at it.

### Fixed

- Pointing at a dot on the weight charts shows that dot's bag, also where another bag's bar crosses it.
- Clicking a weight chart no longer draws a blue frame round it.

## [2026.12.29.1] - 2026-12-29

Deployed 05:17 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52409576423/attempts/1)).

### Changed

- SalamAir lists a 56 × 45 × 25 cm size limit for its paid 10 kg trolley bag.
- Drukair lists a 100 cm total for carry-on bags.
- Frontier Airlines lists a 35 lb weight limit for the free personal item.
- Kenya Airways lists a 40 × 30 × 15 cm personal accessory in Economy. The combined Economy cabin allowance is 12 kg on flights to or from the EU, US or UK and 10 kg on other routes.
- Philippine Airlines identifies its listed personal-item dimensions as the size for a laptop with case.

## [2026.12.28.22] - 2026-12-28

Deployed 23:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52351907106/attempts/1)).

### Added

- Bellroy Lite Sling 7L and Lite Sling Mini 4L in Dura Lite Nylon and Dura Lite Ripstop, with their specs, sources and line drawings.
- EVERGOODS Transit Duffel 25L and 35L, Matador 45L Global Travel Pack, Tortuga Daily Carry Pro and Daypack Pro, and Able Carry Core Sling, with their specs, sources and line drawings.
- Matador 35L Global Travel Pack, with its specs, sources and line drawings.

### Changed

- "Nylon by maker" adds Bellroy's Dura Lite Ripstop.
- The ECOPAK note lists the Tortuga Daily Carry Pro and Daypack Pro. The Daypack Pro is the first bag listed in ECOPAK EPX70RS.

### Fixed

- The HEIMPLANET Transit Line Travel Pack 28L drawings are see-through. In dark mode the bag appeared as a solid black shape, and in light mode its white fill hid the grid.

## [2026.12.28.21] - 2026-12-28

Deployed 22:56 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52344581569/attempts/2)).

No change to the site. The browser-test jobs have new shares, meant to keep them even now that the drawing test runs in more parts, and the tests of the live speed check finish sooner. The speed check's log now also gives, for each page load, two times of the largest paint it scores and how many objects the browser laid out before it was drawn. Limits and results are unchanged.

Bag pages with many source links or photos download slightly less: the largest is 334 bytes smaller, with the same content and the same look.

## [2026.12.28.20] - 2026-12-28

Deployed 18:18 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52295989252/attempts/1)).

The browser test that checks every bag's drawings now runs in more, shorter parts. The phone tests
of the comparison table and of large text now choose the font they measure, the site's own or a wide system one, and stop
Chromium on Linux rounding each letter to a whole pixel.

The print test now knows a bag whose version has its own drawings, and checks which drawings are
printed as well as how many. The test of bags that change size on the weight graph now also reads the square marks of
ultralight bags.

### Added

- Aer Simple Tote in ULTRA 400X, with its specs, sources and line drawings.
- Pioneer Carry Safari Sling in MANDARIN 840, with its specs, sources and line drawings.
- Pioneer Carry Commuter Zip Wallet in 3XD and 10XD, with its specs, sources and line drawings.
- Pioneer Carry Global Pouch in 10XD, with its specs, sources and line drawings. Its limited RAIDE edition in white TX50 is a version of it, with its own weight, line drawings and photos.
- Each new Pioneer Carry page says that its volume is our own estimate.
- HEIMPLANET Transit Line Travel Pack 28L in Dyecoshell nylon, with its specs, sources and line drawings.

### Changed

- "Nylon by maker" adds Pioneer Carry's 3XD and 10XD.
- The UHMWPE article adds Pioneer Carry's 10XD, and the TX50 of the RAIDE edition.
- The polyester article adds the TX50 of the RAIDE edition.
- 28 light backpacks and duffels are now listed as Ultralight: the Able Carry Thirteen Daybag 13L; Almond Oak Travel Backpack V1 25L; Bellroy Classic Backpack 20L, Venture Grab Pack 27L, Lite Travel Pack 30L and Lite Travel Pack 38L; Cotopaxi Allpa 18L and Allpa 26L Daypacks; EVERGOODS MOUNTAIN Panel Loader 22L; Fjällräven Räven 20 and Skule 28; GORUCK Bullet Ruck Classic 15L; Osprey Daylite 13L, Daylite Plus 20L, Daylite Expandable Travel Pack 26+6, Daylite Carry-On Travel Pack 35, Daylite Carry-On Travel Pack 44 and Transporter Roll Top Pack 30L; Patagonia Black Hole Pack 25L and Black Hole Pack 32L; Piorama Adjustable Bag A10; TOM BIHN Synapse 25, Smart Alec 2.0 and Techonaut 45; and Topo Designs Commuter Backpack, Daypack Classic, Rover Pack Classic and Rover Pack Mini.
- 8 light slings, pouches and briefcases are now listed as Ultralight: the Able Carry Core Sling Mini; ALPAKA Flight Sling 2L; Bellroy Venture Ready Sling 2.5L, Venture Ready Sling 4L and Lite Tech Kit; Osprey Daylite Sling; Patagonia Atom Sling 8L; and TOM BIHN Pilot.
- The Db Weigh Lighter Backpack 25L no longer lists load lifters.

## [2026.12.28.19] - 2026-12-28

Deployed 15:31 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52267763819/attempts/2)).

The speed check now also logs each page load's layouts before the largest paint, when its font's response ended, and its longest tasks. The blocking-time check after a deploy logs a short summary of every load, not only the slow ones, and the machine's processor. Limits and results are unchanged.

### Added

- TOM BIHN Side Hustle, Side Effect, Pilot, Synapse 25, Synik 22 and Smart Alec 2.0 in 630D ballistic nylon and Spectron, each with its specs, sources and line drawings.
- TOM BIHN Synik 26 in 630D ballistic nylon, Spectron and X-Pac, with its specs, sources and line drawings.
- TOM BIHN Techonaut 45 in 630D and 1050D ballistic nylon and Spectron, and Aeronaut 30 in 630D and 1050D ballistic nylon, each with its specs, sources and line drawings.
- Fjällräven Räven 20 and Räven 28 in G-1000 HeavyDuty, Skule 28 in recycled polyester and Färden Carry-On Pack 42 in recycled nylon, each with its specs, sources and line drawings.
- DSPTCH Ruckpack in ballistic nylon, Dot Grid and Dyneema Composite Fabric, and Gym/Work Pack in ballistic nylon, each with its specs, sources and line drawings.
- DSPTCH Mono Sling in Dyneema Composite Fabric, ULTRA 800 and X-Pac X50, with its specs, sources and line drawings.
- DSPTCH Rollpack RND Edition in Dyneema Composite Fabric, ECOPAK EPX200, ECOPAK EPX400, ULTRA 400 and X-Pac X50, with its specs, sources and line drawings.
- DSPTCH Slingpack Small in ballistic nylon, Dyneema Composite Fabric, ECOPAK EPX400 and X-Pac X50, with its specs, sources and line drawings.

### Changed

- "Nylon by maker" has sections for Fjällräven and TOM BIHN, and names DSPTCH's Dot Grid.
- "Polyester" describes Fjällräven's G-1000 HeavyDuty and 600D recycled polyester.
- "Side by side" gives the weight of TOM BIHN's 630D ballistic nylon.
- "DCF" and "X-Pac" name the new bags' fabrics.

## [2026.12.28.18] - 2026-12-28

Deployed 13:53 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52253479605/attempts/2)).

### Changed

- Sky Airline raised the carry-on weight limit from 10 kg to 12 kg. The personal item size limit changed from 45 × 35 × 25 cm to 45 × 35 × 20 cm.

## [2026.12.28.17] - 2026-12-28

Deployed 13:32 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52251249562/attempts/1)).

### Changed

- On the lists of bags, the fabric card "ULTRA X / ULTRA TX" is now called "ULTRA". It covers the 200-, 400- and
  800-denier fabrics, and links to the part of the ULTRA page that explains the first ULTRA fabrics and the X styles.

## [2026.12.28.16] - 2026-12-28

Deployed 13:00 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52246745016/attempts/1)).

### Added

- Mystery Ranch 2 Day Assault and Mission Rover 45 in 500D CORDURA nylon, and Rip Ruck 15 and 32 in 330D Robic nylon, each with its specs, sources and line drawings.
- Topo Designs Commuter Backpack, Daypack Classic, Global Pro Backpack, Klettersack, Rover Pack Classic, Rover Pack Mini and Rover Pack Tech in recycled nylon, each with its specs, sources and line drawings.
- Boundary Supply ARRIS Hauler 35L and Rift Sling 4.5L in 400D coated nylon, each with its specs, sources and line drawings.
- Black Ember KOMPAK in EMBERTEX and CORDURA re/cor nylon and TKX in CORDURA re/cor nylon, each with its specs, sources and line drawings.
- Rework Gear Outbound Travel Pack 30L in 840D nylon, and Toshi Sling 2.5L and 5L in 840D nylon and X-Pac, each with its specs, sources and line drawings.
- Moment Everything Backpack 17L and Everything Travel Pack 28L in Urban Ripstop nylon, each with its specs, sources and line drawings.
- Fyro Citta Backpack 18L in CarbonLite 330D Kodra nylon, with its specs, sources and line drawings.
- BAGSMART Blast 38L Mesh in Taslon nylon and Blast Pro 40L in ripstop nylon, each with its specs, sources and line drawings.
- Mission Workshop Spar Ultra in ULTRA 400X, and Rhake LS in X-Pac VX21 and ULTRA 400X, each with its specs, sources and line drawings.
- Tortuga Expandable Backpack and Travel Backpack Lite 40L in 630D CORDURA re/cor nylon, each with its specs, sources and line drawings.
- Able Carry Core Sling Mini in recycled ripstop nylon, ULTRA 200X and X-Pac VX21, with its specs, sources and line drawings.
- Arc'teryx Verro 20 Backpack in 630D CORDURA nylon, with its specs, sources and line drawings.
- Ctactical CT5 Neo sling in eleven fabrics, with its specs, sources and line drawings.
- EVERGOODS CIVIC Access Sling 1L in 840D nylon, ULTRA 200X and X-Pac X42, and ELEMENT Weathershed 22L in laminated 420D nylon, each with its specs, sources and line drawings.
- Orbitkey Urban Sling Mini 2L in recycled Kodra nylon, with its specs, sources and line drawings.
- Osprey Transporter Roll Top Pack 30L in recycled 630D nylon, with its specs, sources and line drawings.
- Patagonia Atom Sling 8L in recycled 400D polyester, with its specs, sources and line drawings.

### Changed

- "Nylon by maker" has a section for Topo Designs, and names Black Ember's CORDURA re/cor nylon.
- "Nylon by maker" has sections for Arc'teryx, BAGSMART, Orbitkey and Tortuga, and names the laminated nylon EVERGOODS uses on the ELEMENT Weathershed.
- The polyester page names the 400-denier ripstop on Patagonia's Atom Sling.

## [2026.12.28.15] - 2026-12-28

Deployed 12:45 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52244689150/attempts/1)).

### Changed

- Updated the cabin baggage check dates for 23 airlines.
- Hainan Airlines, Philippine Airlines and Kenya Airways now show the inches or pounds each airline publishes. These figures replace our conversions.

## [2026.12.28.14] - 2026-12-28

Deployed 12:16 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52240764377/attempts/1)).

The check of which drawings need their body's edges measured now also covers a version of a bag that has drawings of its own.

### Changed

- When you share a link to the slings, pouches, totes or duffels page, its picture shows that kind of bag, not a backpack.

## [2026.12.28.13] - 2026-12-28

Deployed 11:51 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52237336159/attempts/1)).

The eight browser-test jobs share the same tests out more evenly, so the checks on `main` finish
sooner and leave room for more bags.

A link to a HEIMPLANET product page can now carry `country=US`, which some of the maker's pages need to open for readers outside the US. No page has such a link yet.

### Changed

- A bag with no hip belt now says "No" in its checklist instead of showing a cross, as the other features already do.

## [2026.12.28.12] - 2026-12-28

Deployed 10:41 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52227625538/attempts/2)). A redeploy of the same commit as 2026.12.28.11; no change to the site.

## [2026.12.28.11] - 2026-12-28

Deployed 10:41 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52227625538/attempts/1)).

### Changed

- The totes page is now headed “Totes and totepacks”.

## [2026.12.28.10] - 2026-12-28

Deployed 09:58 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52222788534/attempts/2)). A redeploy of the same commit as 2026.12.28.9; no change to the site.

## [2026.12.28.9] - 2026-12-28

Deployed 09:58 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52222788534/attempts/1)).

This adds releases 2026.12.27.2 to 2026.12.28.8 to the changelog.

The size limit for the page of nylon bags by maker is 18,000 bytes, up from 14,000, so the list has room for more bags. No other limit changes.

### Fixed

- On a phone, opening a filtered list at its weight chart no longer moves the chart down when the chart's title appears, as long as the title fits on two lines. It takes them beside "Clear filters", or above it when the text is large.

## [2026.12.28.8] - 2026-12-28

Deployed 08:45 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52212974031/attempts/2)).

The Lighthouse check starts Chrome without its pre-started spare page process, to stop loads that crash with no measurement.

### Fixed

- Pressing Reset filters on a list no longer moves the filters you are looking at.

## [2026.12.28.7] - 2026-12-28

Deployed 05:24 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52189538507/attempts/1)).

### Added

- ALPAKA Bravo Backpack 23L, Bravo Brief 14″ and 16″, Bravo Tote V2 12L and 14L and Bravo Totepack in Axoflux, and Bravo Sling Max V2 in X-Pac VX21, each with its specs, sources and line drawings.
- ALPAKA Metro Backpack 12L and Metro Backpack Pro V2 in Axoflux 400D, each with its specs, sources and line drawings.
- ALPAKA Metro Crossbody, for the left or right shoulder, in Axoflux 210D, Ultradyne 100D and X-Pac X50, with its specs, sources and line drawings.
- ALPAKA Metro Sling V2 in Axoflux 300D, X-Pac X42 and Ultradyne 100D, and Metro Sling Max in X-Pac X42 and Ultradyne 100D, each with its specs, sources and line drawings.
- ALPAKA Flow Satchels 2L and 4L in Axoflux 210D and X-Pac, Flow Satchel 10L in Axoflux 210D and Flow Totepack in Axoflux 400D washed nylon, each with its specs, sources and line drawings.
- Aer Tech Sling 3, Cable Kit 3 and Gym Tote 2 in 1680D CORDURA ballistic nylon and X-Pac VX42, each with its specs, sources and line drawings.
- Aer Pro Brief in 840D CORDURA re/cor nylon and Tech Brief in 1680D CORDURA ballistic nylon, each with its specs, sources and line drawings.
- Aer Simple Pouch in ULTRA 400X, with its specs, sources and line drawings.
- tomtoc Explorer-T21 10L in CORDURA ballistic nylon, Navigator-T24 7L and UrbanEX-T30 10L in recycled polyester, and TechPack-T73 28L in X-Pac and 1680D nylon, each with its specs, sources and line drawings.
- tomtoc Wander-T26 5.5L in 1680D CORDURA ballistic nylon and X-Pac, with its specs, sources and line drawings.
- WaterField Shinjuku Laptop Backpack, Shinjuku Sling and Tech Folio Backpack in waxed canvas and 1680D ballistic nylon, each with its specs, sources and line drawings.
- WaterField Traverse Sling in waxed canvas and ECOPAK, with its specs, sources and line drawings.
- HEIMPLANET Carry Essentials Commuter Pack 18L and Transit Line Daypack 24L in Dyecoshell nylon, each with its specs, sources and line drawings.
- Gossamer Gear Aero Jet and Piku Sling in recycled ROBIC nylon, each with its specs, sources and line drawings.

### Changed

- "Nylon by maker" lists ALPAKA's Axoflux 400D washed nylon.
- "Polyester" describes ALPAKA's Axoflux 300D as recycled and PFAS-free.
- "Nylon by maker" has sections for Gossamer Gear and HEIMPLANET.
- "Canvas and waxed canvas" names WaterField's waxed canvas bags.
- The tomtoc Explorer-T21 S's drawings are 33% smaller, on the same scale as the new Explorer-T21 10L.

## [2026.12.28.6] - 2026-12-28

Deployed 03:36 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52177259249/attempts/1)).

### Added

- Bellroy Classic Backpack 20L, Classic Daypack 21L and Classic Rolltop 26L in Canva Weave, each with its specs, sources and line drawings.
- Bellroy Classic Sling 3L, 5L and 7L and Classic Tote 16L in Canva Weave, each with its specs, sources and line drawings.
- Bellroy Tokyo Totepack 20L, Tokyo Totepack Compact 14L and Tokyo Tote 15L in Baida Nylon and Nova Nylon, each with its specs, sources and line drawings.
- Bellroy Tokyo Work Bag 20L, a briefcase, and Tokyo Side Bag 1L in Baida Nylon and Nova Nylon, each with its specs, sources and line drawings.
- Black Ember Forge SB, Forge 30, Forge 40, Citadel R3 20 and R3 25, Citadel H2 and Grip Slings 06, 09 and 12 in EMBERTEX nylon, each with its specs, sources and line drawings.
- CODEOFBELL X-POD II and X-PAK EVO in X-Pac and with an ECOPAK front, X-PAK SPORT in X-Pac and ANNEX CASE II in ECOPAK, each with its specs, sources and line drawings.
- EVERGOODS CIVIC Access Sling 2L in 840D nylon and X-Pac X42, and MOUNTAIN Hip Pack 3.5L in 420D nylon, each with its specs, sources and line drawings.
- DSPTCH Cinch Tote 25L in ECOPAK EPX200, ECOPAK EPX400, X-Pac X10, X-Pac X11 and Dyneema Composite Fabric, with its specs, sources and line drawings.
- DSPTCH Corpsware Market Tote 20L in cotton duck and cotton twill, with its specs, sources and line drawings.
- Able Carry Daily Backpack 20L in 1000D CORDURA nylon, with its specs, sources and line drawings.
- Boundary Supply ERRANT MKII X-Pac 20L, with its specs, sources and line drawings.

### Changed

- "Nylon by maker" adds Bellroy's Nova Nylon and the Tokyo bags in Baida Nylon.
- "Polyester" adds the Classic bags to Bellroy's Canva Weave.
- "Nylon by maker" has a section for Black Ember.
- "Canvas" describes DSPTCH's cotton duck and cotton twill.
- "X-Pac" and "DCF" name the versions of the DSPTCH Cinch Tote that use each fabric.

## [2026.12.28.5] - 2026-12-28

Deployed 03:12 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52174488724/attempts/1)).

No change to the site. On a weight chart whose axis ends inside a bag's volume bar, the bar now ends at the chart's edge and the mark beyond it isn't drawn. Both were drawn past the edge, where the chart hides them. The chart's script also holds its letter widths as text, which makes it smaller.

## [2026.12.28.4] - 2026-12-28

Deployed 01:45 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52163799094/attempts/1)).

No change to the site. A list with numbered pages now checks each bag on its other pages just before showing it, instead of checking all of them as the page loads, so adding bags slows the page less.

## [2026.12.28.3] - 2026-12-28

Deployed 00:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52156841255/attempts/2)). A redeploy of the same commit as 2026.12.28.2; no change to the site.

## [2026.12.28.2] - 2026-12-28

Deployed 00:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52156841255/attempts/1)).

### Added

- Osprey Daylite 13L and Daylite Plus 20L daypacks, each with its specs, sources and line drawings.
- Osprey Daylite Expandable Travel Pack 26+6 and Daylite Carry-On Travel Packs 35 and 44, each with its specs, sources and line drawings.
- Osprey Daylite Duffels 30, 45 and 60 in 300D recycled polyester ripstop, each with its specs, sources and line drawings.
- Osprey Daylite Sling, with its specs, sources and line drawings.
- The limited Driftshade versions of the Daylite Plus 20L and the Daylite Sling, in 600D heathered recycled polyester.
- Osprey Farpoint 40, 55 and 70 and Fairview 40 and 70 travel packs, each with its specs, sources and line drawings.
- Osprey Sojourn Porter 30L, 46L and 65L travel packs, each with its specs, sources and line drawings.
- Osprey Transporter Expandable Travel Pack 26+6 and Transporter Travel Packs 36 and 44, each with its specs, sources and line drawings.
- Piorama Adjustable Bag A10, a duffel that expands from 31 to 62 litres, with its specs, sources and line drawings.
- Aer Day Pack 3, Tech Pack 3, Slim Pack 2, Flight Pack 3 and Fit Pack 3 in 1680D CORDURA ballistic nylon and X-Pac VX42, each with its specs, sources and line drawings.
- Aer Duffel Pack 3 in 1680D CORDURA ballistic nylon, X-Pac VX42 and ULTRA 400X, with its specs, sources and line drawings.
- Aer Pro Pack 24L in recycled CORDURA re/cor nylon, with its specs, sources and line drawings.
- Aer Travel Weekender in 1680D CORDURA ballistic nylon and X-Pac VX42, with its specs, sources and line drawings.
- Aer Go Duffel 2 and Go Tote 2 in 210D CORDURA crinkle nylon, each with its specs, sources and line drawings.

### Changed

- "Polyester" covers Osprey's three Daylite fabrics.
- "Nylon by maker" adds the new bags, with a new section for Osprey.

## [2026.12.28.1] - 2026-12-28

Deployed 00:31 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52155087688/attempts/1)).

### Fixed

- On the weight charts, tapping a bag and then one that overlaps it now chooses that second bag. It could skip to a
  third. Tapping a pile of bags again now reaches each of them, even if the finger or the page has moved a little.

## [2026.12.27.21] - 2026-12-27

Deployed 23:19 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52146105328/attempts/1)).

### Added

- On the weight charts, a bag that expands has a level bar from its usual volume to its larger one, with a small mark at
  each. Choosing the bag gives both volumes, such as "35 L, expands to 45 L".

## [2026.12.27.20] - 2026-12-27

Deployed 23:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52144159397/attempts/1)).

No change to the site. The airline rules a bag page loads for "Check by airline" no longer carry every bag's size and weight, so that file stays the same size as bags are added. The bags' figures are in five small files, and a page loads the one with its own bag. The deploy gate checks that every bag is in the right file.

The unit and browser tests that check a bag's drawing or its height line against its size now use the height the bag is drawn at, so a roll-top drawn rolled down is checked at its rolled height. One test holds the list of such bags and their heights to what the owner approved. The ALPAKA Flight Pouch and the Aer Street Sling lose their exceptions in the browser test that a bag's back view stands under its front, on lists and on their own pages: both now pass at the standard limit.

## [2026.12.27.19] - 2026-12-27

Deployed 22:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52140657732/attempts/1)).

### Changed

- A bag's page shows sooner: the squares behind its drawings take less work to paint. They keep their size and place.

## [2026.12.27.18] - 2026-12-27

Deployed 22:07 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52137344257/attempts/1)).

The checks now try the download of their build tool (Bun) up to three times, and verify it, so one
refused request from GitHub no longer fails a whole check.

### Added

- tomtoc Aviator-T33 Chest Bags 1.5L, 2.5L and 3.5L in 70D×140D nylon and 400D recycled polyester, with their specs, sources and line drawings.
- tomtoc Aviator-T35 X-Pac Chest Bags 1.5L, 2.5L and 3.5L in X-Pac VX21, with their specs, sources and line drawings.
- tomtoc Aviator-T37 Travel Crossbody Bag 1.3L in 400D recycled polyester, X-Pac VX21 and the Trail Wanderer Edition, with its specs, sources and line drawings.
- tomtoc UrbanEX-T77 Laptop Backpack 22L in 400D polyester and 840D CORDURA ballistic nylon, with its specs, sources and line drawings.
- tomtoc UrbanEX-T77 Laptop Backpack 26L in 400D polyester, X-Pac and 840D CORDURA ballistic nylon, with its specs, sources and line drawings.
- Minaal Crossbody 2.0 Bag in Picton v2 600D, with its specs, sources and line drawings.
- CODEOFBELL ANNEX LINER II in X-Pac and re/cor RN66 nylon, with its specs, sources and line drawings.
- Cotopaxi Allpa 50L Adventure Travel Pack in recycled 840D nylon, with its specs, sources and line drawings.
- Db Weigh Lighter Helmet Bag 32L in ALUULA Graflyte, with its specs, sources and line drawings.
- Matador 30L Packable Duffel in 100D recycled nylon, with its specs, sources and line drawings.
- Matador FreeFly Packable Duffle in 50D nylon mini ripstop, marked discontinued, with its specs, sources and line drawings.
- Matador x Carryology EDX Ultra Messenger in ULTRA 200TX, marked limited edition and discontinued, with its specs, sources and line drawings.
- Piorama Delta in 900D nylon, with its specs, sources and line drawings at 16 L and at 42 L.
- Patagonia Black Hole Micro MLC 22L, Mini MLC 30L and MLC 45L in 300D recycled polyester, each with its specs, sources and line drawings.
- Patagonia Black Hole Packs 25L and 32L in 300D recycled polyester, each with its specs, sources and line drawings.
- Patagonia Black Hole Duffels 40L, 55L, 70L and 100L in 900D recycled polyester, each with its specs, sources and line drawings.

### Changed

- "Nylon by maker" has a new section for tomtoc.
- The tomtoc Explorer-T21 Sling Bag S now shows tomtoc's warranty as 1 year, or 2 years if the bag is registered.
- "Polyester" adds tomtoc's 400D polyesters and Minaal's Picton v2.
- "Nylon by maker" has new sections for CODEOFBELL and Piorama, and adds the Allpa 50L, the 30L Packable Duffel and the FreeFly.
- "Polyester" covers the two Black Hole fabrics.

## [2026.12.27.17] - 2026-12-27

Deployed 21:03 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52129071930/attempts/1)).

A bag that expands is drawn at the scale of the size its page opens on, not the size it expands to.

The page tests now know a bag that is drawn a second time at its expanded size.

In pounds, the backpacks weight chart now has one more place to try for the label of a density line, for phones about 340 to 355 px wide where heavy bags sit close to the 7 L/lb line.

Three browser tests that open every bag's page now run in more parts, because each takes longer with every bag added. Every bag is still checked.

The weight charts of slings, pouches, totes and duffels can now draw a 7 g/L (65 L/lb) line, for bags lighter than 10 g/L. No chart needs it yet.

The lists of bags now have a fabric card ready for ULTRA 800, which appears once a list holds a bag
made of it.

### Fixed

- On an iPhone or iPad, a tap on a bag that is already chosen or being compared on a weight chart now works. Tapping the same spot again steps through the bags that overlap there.

## [2026.12.27.16] - 2026-12-27

Deployed 20:26 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52124977007/attempts/1)).

### Added

- Bellroy Transit Sling 5L in Recycled Dura Weave, with its specs, sources and line drawings.
- Bellroy Transit Workpack 20L in Recycled Dura Weave and Baida Nylon, with its specs, sources and line drawings.
- Bellroy Transit Workpack 26L in Recycled Dura Weave and Baida Nylon, with its specs, sources and line drawings.
- Bellroy Transit Workpack Pro 22L in Recycled Dura Weave, with its specs, sources and line drawings.
- Bellroy Transit Workpack Pro 28L in Recycled Dura Weave, with its specs, sources and line drawings.
- Bellroy Transit Travel Pack Pro in Recycled Dura Weave, with its specs, sources and line drawings.
- Bellroy Classic Messenger 6L in Canva Weave, with its specs, sources and line drawings.
- Bellroy Classic Messenger 13L in Canva Weave, with its specs, sources and line drawings.
- Bellroy Classic Messenger Gaming Edition 8L in Canva Weave, with its specs, sources and line drawings.
- Thule Subterra 2 Backpack 21L in 800D nylon / polyester, with its specs, sources and line drawings.
- Thule Subterra 2 Backpack 27L in 800D nylon / polyester, with its specs, sources and line drawings.
- Thule Subterra 2 Travel Backpack 26L in 800D nylon / polyester, with its specs, sources and line drawings.
- Thule Subterra 2 Convertible Carry-On 40L in 800D nylon / polyester, with its specs, sources and line drawings.
- ALPAKA Traverse Backpack 30L in Axoflux 400D, X-Pac X42 and X-Pac X50, with its specs, sources and line drawings.
- ALPAKA Traverse Backpack 38L in Axoflux 400D, with its specs, sources and line drawings.

### Changed

- "Nylon by maker" adds the bags that come in a nylon, with a new section for Thule.
- "Polyester" adds Bellroy's Recycled Dura Weave and Canva Weave, and Thule's 800D nylon and polyester mix.
- The Bellroy Venture Messenger 16L's drawings are 19% larger, the ALPAKA Flight Satchel's 6% and the Pioneer Carry A4U Sling 2.0's 7%. Their width was read across the flap, the side pockets and the top band. It is now read across the body.

### Removed

- The Tortuga Superlite Daily's pre-order line.

## [2026.12.27.15] - 2026-12-27

Deployed 20:12 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52122558389/attempts/2)).

The checks on the totes and duffels lists now read every page of a list, so they still hold once a
list runs past 20 bags and gets a second page. The check on the fabric grades in the UHMWPE backpack list does the same.

A bag whose straps stand differently in its front and three-quarter drawings can now have its
three-quarter drawing sized by the bag alone, without the straps.

The browser test that compares every served drawing with its original now runs in twelve parts instead of six, because one part reached its two-minute limit. Every drawing is still compared.

A bag page's link to its maker's part of "Nylon by maker" now comes from the fabric's own record, not
from a list kept by hand, so a new bag needs no entry in that list. Every link on today's pages stays the same.

The daily check of airline baggage rules now runs on the same browser version as the site's own
tests.

A pair of views stands one above the other where a width or depth line, not only the drawings,
would pass the edge of the panel.

### Changed

- A bag opens on a regular version still on sale, before a limited edition or a discontinued one. The EVERGOODS Civic
  Travel Bag 26L now opens on its standard version instead of the limited Ultra edition.

## [2026.12.27.14] - 2026-12-27

Deployed 15:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52090691603/attempts/2)).

Three checks now read every kind of bag and drawing the catalogue holds: a bag drawn from the
front and three-quarter alone, a version with both a second name and a status, and line drawings made with strokes. The
checks of the built pages also let go of each page after reading it, so they need far less memory.

### Changed

- Bag drawings now come in 4 scales, set by the bag's longest side: up to 30 cm, under 40 cm, up to 60 cm and up to
  80 cm. Any two bags in the same group are drawn to the same scale, on every page, so their sizes compare directly.
- The grid behind a drawing is now true to scale. Its caption says how large a square is: 5 or 10 cm, or 2 or 4 inches.
- On a phone, a bag's page shows all its drawings in one row that scrolls sideways, as the lists do. A soft shade marks
  an edge with more to see.
- The drawings of 19 bags have thicker lines, so they are easier to see on the lists. Their shapes are the same.

## [2026.12.27.13] - 2026-12-27

Deployed 12:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52068387549/attempts/1)).

### Changed

- Under every bag drawing, the width line now sits the same short distance below the lowest strap, foot or edge. The
  distance used to differ from bag to bag.
- Where a bag's front and back views stand one above the other, their height lines, width lines and labels line up, as
  far as the panel has room.
- On a phone, and on a few bag pages, the three-quarter view is a little larger.

## [2026.12.27.12] - 2026-12-27

Deployed 11:49 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52067005108/attempts/1)).

### Changed

- Fourteen lines on thirteen bag pages have new wording that their linked pages support, and the credits change on nine.
  - New descriptions: Aer City Pack 2, City Pack Pro 2 in 20L and 24L, Travel Pack 4 in 28L and 35L, and Day Sling 4; DSPTCH Daypack; Fyro Citta Sling 1L and Tenax 22L; GORUCK Bullet Ruck Double Compartment 18L; Rework Gear Toshi Pack 20L V2.
  - New feature lines: GORUCK Bullet Ruck Double Compartment 18L and GR2 34L, and Matador 24L Adventure Pack.

### Fixed

- Seven lines on six bag pages now credit the page that says them. The wording is the same.
  - Able Carry Daily Plus 21L: the description credits Pack Hacker instead of Able Carry.
  - Aer Travel Sling 2: the line about the laptop strap credits two Pack Hacker pages. It credited two Aer pages and one from Pack Hacker.
  - Cotopaxi Allpa 28L Travel Pack: the description links to Cotopaxi's page for Japan instead of its US page, and the line about the laptop zip no longer credits the US page.
  - Peak Design Travel Weekender 25L: the line about the main zip credits Pack Hacker only. It also credited Peak Design.
  - Pioneer Carry Panda Pack XL: the description credits Brooks Review instead of Pioneer Carry.
  - Pioneer Carry Threshold Pack: the description links to another of Pioneer Carry's own pages.

## [2026.12.27.11] - 2026-12-27

Deployed 10:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52059198822/attempts/2)). A redeploy of the same commit as 2026.12.27.10; no change to the site.

## [2026.12.27.10] - 2026-12-27

Deployed 10:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52059198822/attempts/1)).

A bag's record can now say its weight comes from a review or a shop, not the maker, and the page
then says so where it converts that weight. Links to Bellroy's 3L, 5L and 7L sizes and a maker's pounds with three
decimals are accepted too. The data check
also stops when a version links to one product page and takes its facts from another.

### Changed

- On the weight graphs, the button that keeps a bag for comparison reads "Add to compare".
- The note above the airline list says what Close means, how to measure the bag and what a shared weight limit covers.

### Fixed

- Points taken from a reviewer alone no longer appear under "Maker says". They are headed "Features", on the cards and on each bag's own page. Six bags change: the Orbitkey Daily Tote 16L, Pioneer Carry Panda Pack XL, Thule Aion Sling Bag 2L and Aion Travel Backpack 28L, and Troubadour Apex Backpack 4.0 22L and Apex Travel Backpack 33L.
- On a bag page, links to retailers are now headed "Retailers' pages", as a retailer's page can be cited for its own description and not only for its owner reviews.
- Where two pages of one maker describe a bag's opening in the same words, the bag page names the maker once and links
  both pages.

## [2026.12.27.9] - 2026-12-27

Deployed 10:13 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52057323631/attempts/1)).

### Added

- A [Bags by maker](https://carryjournal.com/sources/makers) page lists every maker with links to its bags.

### Changed

- Fabric names follow one style: 420D high-tenacity nylon, 840D ballistic nylon 6, 210D high-tenacity nylon 6,6, CORDURA
  re/cor ripstop nylon and 70D ROBIC.
- The fabric notes and the Matador EDX page write ROBIC in capitals, as the bags' fabric names do.
- The ECOPAK and ULTRA notes write denier with a capital D, such as 70D and 600D.
- Nylon by maker lists each bag under the exact nylon its own page names, and says which bags are discontinued or limited
  editions. The notes on the makers' nylons stay, with their sources.
- Carryology and Pack Hacker have their own headings there, for the bags they made with Bellroy and Matador.
- The Versa Shell note there covers Peak Design's Everyday bags as well as its Travel bags, with Peak Design's press release
  as the source.
- The [Sources](https://carryjournal.com/sources) page links to it in place of the list. Its notes, sources and thanks
  are as before.

### Fixed

- The nylon note and Nylon by maker name ULA's standard fabric as ULA does, 400 ROBIC, and give the 420D ULA states for
  its ROBIC.

## [2026.12.27.8] - 2026-12-27

Deployed 09:05 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52050514868/attempts/1)).

### Changed

- The short text about canvas, on the canvas backpacks page and on the Canvas card in the fabric lists, now covers canvas with and without a wax finish.

## [2026.12.27.7] - 2026-12-27

Deployed 08:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52048532165/attempts/1)).

### Added

- Bellroy Tech Kit in Baida Nylon and Dura Polyester, with its specs, sources and line drawings.
- Bellroy Tech Kit Compact in Baida Nylon and Dura Polyester, with its specs, sources and line drawings.
- Bellroy Lite Tech Kit in Dura Lite Nylon, with its specs, sources and line drawings.
- The volumes of these three bags are our own estimates, and each page says so.

### Changed

- "Nylon by maker" adds the three bags.
- The polyester page lists the Tech Kit and Tech Kit Compact under Bellroy.

## [2026.12.27.6] - 2026-12-27

Deployed 08:28 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52046491958/attempts/1)).

A deploy run now checks that its commit is still the newest on `main` before it compares the build with the live site, as well as right before it publishes. A run that a newer one has overtaken skips the comparison as well as the deploy.

### Added

- Peak Design Everyday Backpack 20L in Versa Shell 400D and X-Pac VX21, with its specs, sources and line drawings.
- Peak Design Everyday Backpack 30L in Versa Shell 400D and X-Pac VX21, with its specs, sources and line drawings.
- Peak Design Everyday Backpack Zip 15L in Versa Shell 400D, with its specs, sources and line drawings.
- Peak Design Everyday Backpack Zip 20L in Versa Shell 400D, with its specs, sources and line drawings.
- Peak Design Everyday Messenger 13L in Versa Shell 400D, with its specs, sources and line drawings.
- Peak Design Everyday Sling 3L in Versa Shell 400D and X-Pac VX21, with its specs, sources and line drawings.
- Peak Design Everyday Sling 6L in Versa Shell 400D and X-Pac VX21, with its specs, sources and line drawings.
- Peak Design Everyday Sling 10L in Versa Shell 400D, with its specs, sources and line drawings.
- Peak Design Everyday Tote 15L in Versa Shell 400D, with its specs, sources and line drawings.
- Peak Design Everyday Totepack 20L in Versa Shell 400D, with its specs, sources and line drawings.
- Peak Design City Sling 2L in Mono Shell 660D, with its specs, sources and line drawings.
- Able Carry Max Backpack 30L in X-Pac X42 and X-Pac VX21, with its specs, sources and line drawings.
- Able Carry Max Backpack 32L in X-Pac VX21 and re/cor 210D ripstop nylon, with its specs, sources and line drawings.

### Changed

- "Nylon by maker" adds these thirteen bags.

## [2026.12.27.5] - 2026-12-27

Deployed 07:57 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52043220795/attempts/1)).

### Added

- X-Pac by maker (`/fabrics/x-pac-makers`) and ULTRA by maker (`/fabrics/ultra-makers`): each maker's exact fabrics and the
  bags on them, set out like Nylon by maker. The X-Pac and ULTRA notes link to each maker.
- The canvas, ECOPAK, polyester and UHMWPE notes list their bags the same way: by maker, then by exact fabric.

### Changed

- The Graflyte note's list of bags has the same layout.
- Limited editions and discontinued bags say so in these lists.
- The makers on the sources page run A to Z whatever their capitals, so ALPAKA follows Able Carry. Each maker's bags are
  in the same order as on the bags page.
- The canvas note's text leaves the three waxed CIVIC Access Pouches to the new list, and the polyester note's text no
  longer names the Db Hugger Backpack 30L.

## [2026.12.27.4] - 2026-12-27

Deployed 07:37 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52041342809/attempts/1)).

### Added

- Every list now has the same filters and sorts. Slings, pouches, totes, duffels and all bags gain filters by maker and by kind of bag (structured, ultralight or packable), sorts by price, fabric and weight for volume, and a Reset filters button, which clears a chosen type too.

### Changed

- Sort now comes first in the filter panel on every list, above the filters. Reset filters stays last.
- The backpack filter named "Kind of pack" is now "Kind of bag", so that one name fits every list.
- A filtered list of slings, pouches, totes or duffels says that it is sorted lightest first, as backpacks do.

## [2026.12.27.3] - 2026-12-27

Deployed 06:28 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52033995063/attempts/2)). A redeploy of the same commit as 2026.12.27.2; no change to the site.

## [2026.12.27.2] - 2026-12-27

Deployed 06:28 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/52033995063/attempts/1)).

The checks on the bags' drawings now accept a set that belongs to one version of a bag, as well as a bag's own set. They still fail for a bag without its own set, a set no bag or version uses, and an unknown bag or version.

In the browser tests of the `/pouches` chart, the expected lines, colours and names now follow the pouches listed there.

A build of the site now reads each long list of bags once, not once for each of its numbered pages, and the tests of the built pages no longer redraw every drawing.

This adds releases 2026.12.26.15 to 2026.12.27.1 to the changelog.

The check of links between pages now opens every page that a link points into, and confirms the place it points to is still there once the page's scripts have run.
The check of the pages in the sitemap also refuses an image or script address with a query, other than a drawing's version, before a change is merged.

### Fixed

- On the nylon backpacks list, what is on screen moves less as the bags near it are drawn.

## [2026.12.27.1] - 2026-12-27

Deployed 01:00 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51996233931/attempts/1)).

### Fixed

- On the pouches page, what is on screen moves less as the bags near it are drawn.

## [2026.12.26.18] - 2026-12-26

Deployed 23:26 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51984848006/attempts/1)).

### Fixed

- On crowded weight charts, a bag's name now moves aside when that makes room for another bag's name, so more bags have
  theirs. On a phone, three more slings are named.
- The line from a bag's name to its mark keeps off the captions on the guide lines wherever the name has another place.

## [2026.12.26.17] - 2026-12-26

Deployed 22:08 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51975310991/attempts/1)).

### Changed

- The duffels page is now "Duffels and weekenders". It also lists weekenders, with a Type filter choice that shows them
  alone. The Weekenders heading on the list of all bags opens it.
- The graph of the canvas backpacks is half as tall, like that of the duffels and weekenders.

## [2026.12.26.16] - 2026-12-26

Deployed 21:24 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51969986660/attempts/1)).

The check that measures every live page after a deploy now asks for 64 replies at once instead of 28, so it has room for 480 pages within the same time limits.

The browser check of the weight chart in high-contrast mode now waits for the chart to be drawn before it switches units.

### Added

- Aer Slim Pouch 2 in CORDURA 1680D, X-Pac VX42 and ULTRA 400X, with its specs, sources and line drawings.
- Aer Travel Kit 3 in CORDURA 1680D, X-Pac VX42 and ULTRA 400X, with its specs, sources and line drawings.
- Aer Travel Kit 3 Small in CORDURA 1680D, X-Pac VX42 and ULTRA 400X, with its specs, sources and line drawings.
- ALPAKA Elements Tech Case Max in Ultradyne 400D, with its specs, sources and line drawings.
- ALPAKA Elements Tech Case Mini in Axoflux 400D ripstop nylon, with its specs, sources and line drawings.
- Pioneer Carry Panda Pack XL in MANDARIN 840, with its specs, sources and line drawings.
- Pioneer Carry Threshold Pack in MANDARIN 840, with its specs, sources and line drawings.
- Pioneer Carry Duration Pack 2.0 in MANDARIN 840, with its specs, sources and line drawings.
- Pioneer Carry Savant Pack 2.0 in MANDARIN 840, with its specs, sources and line drawings.
- A Wash bags section on the page of all bags, with a short address, /wash-bags.
- The waist range the Bellroy Venture Hip Pack 1.5L fits.

### Changed

- The UHMWPE article adds the 400D version of ALPAKA's Ultradyne.
- "Nylon by maker" adds eight of these bags: the three Aer bags, the Elements Tech Case Mini and the four Pioneer Carry backpacks.

## [2026.12.26.15] - 2026-12-26

Deployed 19:41 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51958089175/attempts/1)).

No change to the site. This adds releases 2026.12.26.3 to 2026.12.26.14 to the changelog.

A bag's volume can now be our own estimate, marked as one wherever it shows. No bag uses it yet.

## [2026.12.26.14] - 2026-12-26

Deployed 17:28 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51943414037/attempts/1)).

The test that Back returns to the same place on a filtered list now keeps one font for both page loads.

### Added

- Cotopaxi Allpa 18L Daypack and Allpa 26L Daypack, each in the standard and Del Día versions, with their specs, sources and line drawings.
- Troubadour Apex Backpack 4.0 22L, Apex Slim Backpack 16L and Apex Travel Backpack 33L, with their specs, sources and line drawings.
- The polyester article adds Cotopaxi's 450D polyester and Troubadour's FortiWeave.
- Nylon by maker adds the nylon on Cotopaxi's Allpa 18L and 26L Daypacks.

## [2026.12.26.13] - 2026-12-26

Deployed 16:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51939134510/attempts/1)).

A long bag name that would run off its sharing picture is now set smaller until it fits. No current picture changes.

### Changed

- The slings page also lists hip packs, with a Type filter choice that shows them alone. The Hip packs heading on the
  list of all bags opens it.

## [2026.12.26.12] - 2026-12-26

Deployed 15:56 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51933468190/attempts/2)). A redeploy of the same commit as 2026.12.26.11; no change to the site.

## [2026.12.26.11] - 2026-12-26

Deployed 15:56 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51933468190/attempts/1)).

The chart tests now expect exactly the bags that have a stated volume, so the first backpack without one no longer fails them.

### Fixed

- Names on the weight charts sit nearer their own marks. A name can sit on the shaded gap in the volume scale at every
  screen width, so its pointer no longer crosses the gap to reach it, and more bags have their name.

## [2026.12.26.10] - 2026-12-26

Deployed 11:22 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51904628411/attempts/1)).

### Changed

- The chart of weight against volume on `/pouches` now works like the ones on the other lists. Pick or tap a pouch to
  see its fabrics and weights, zoom in, and compare up to five. Each mark's colour shows its fabric. On a
  phone the whole chart fits the screen.

### Fixed

- With JavaScript on, the grid lines of every list's weight chart are easy to see in a high-contrast theme.

## [2026.12.26.9] - 2026-12-26

Deployed 11:06 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51903072755/attempts/1)).

### Added

- "Nylon by maker" now covers every bag on the site with a nylon version: 12 more makers, from Able Carry to Scarters, and the bags missing from the makers already there, such as Aer's 11 bags in 1680D CORDURA ballistic nylon and the 12 bags in Bellroy's Baida Nylon.
- The canvas page covers GORUCK's waxed duck canvas. The polyester page covers tomtoc's 840D recycled polyester, NIID's NEO Shield 210D, and the recycled polyester of Orbitkey's Daily Totes and Db's Hugger Backpack 30L. The X-Pac page covers Cotton X-Pac X10.

### Changed

- The canvas page links to the Ctactical, EVERGOODS and Thule bags it names, and the polyester page to the Thule Aion 28L.
- On a bag page, Baida Nylon, CarbonLite, Urban Ripstop, Baby Ballistic, MANDARIN and Everlast Nylon now link to their maker's section of "Nylon by maker".
- The nylon page links to every maker on "Nylon by maker".

## [2026.12.26.8] - 2026-12-26

Deployed 10:24 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51898459765/attempts/1)).

### Fixed

- On a backpack list with more than one page, following a link to a section, such as Chart or References, keeps that
  section in the page's address, so a copied or bookmarked link opens there.

## [2026.12.26.7] - 2026-12-26

Deployed 09:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51893442337/attempts/1)).

### Changed

- On the duffels page, nine duffels' angled drawings now show the bag about as large as its front view does. The
  Bellroy Venture Ready Duffels and the Peak Design Travel Duffels are drawn smaller, and the ALPAKA Pivot larger. On a
  wide screen the ALPAKA Momentum and the Thule Aion are larger too.

## [2026.12.26.6] - 2026-12-26

Deployed 09:15 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51891421644/attempts/1)).

### Added

- The home page also shows how many totes and duffels are listed. Each number links to its list.

## [2026.12.26.5] - 2026-12-26

Deployed 09:01 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51889899799/attempts/1)).

### Changed

- On the backpack weight graph, a bag's name can now sit over the shaded part of the volume scale where there is no other room for it, so some mid-sized windows show a few more names.

### Fixed

- The weights under the bags on the home page now start slowly and settle into place, instead of jumping as the page opens.

## [2026.12.26.4] - 2026-12-26

Deployed 08:49 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51888618127/attempts/1)).

### Fixed

- In Safari, scrolling up from the weight chart on the bag lists no longer throws the page back down again and again.
- On the slings, totes and duffels pages, jumping to the weight chart and then scrolling back up moves the bags on
  screen less as they come into view.

## [2026.12.26.3] - 2026-12-26

Deployed 08:38 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51887464476/attempts/1)).

This adds releases 2026.12.25.32 to 2026.12.26.2 to the changelog.

A bag whose maker publishes no volume can now be added: its page says "Not stated" for volume. No bag on the site needs it yet.

### Changed

- A bag page names who gives the volume when it was not read on the maker's own pages. The Cotopaxi Allpa 28L's page now
  says its volume is per REI.

## [2026.12.26.2] - 2026-12-26

Deployed 02:08 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51843816944/attempts/1)).

### Fixed

- Going back from page 2 of a long list, such as the backpacks or the slings, returns to the page link you used. On
  slings it used to land thousands of pixels up the list, and with a keyboard the next Tab started again from the top.

## [2026.12.26.1] - 2026-12-26

Deployed 00:03 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51828903133/attempts/1)).

The browser test of the weight chart's arrows waits until the page has settled after a change of
width or text size.

### Fixed

- On the Bellroy Venture Travel Crossbody 3L's page, the width line under the back view now sits close below the bag.

## [2026.12.25.40] - 2026-12-25

Deployed 23:15 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51823087019/attempts/1)).

### Added

- "Nylon by maker", at `/fabrics/nylon-makers`, says which nylon each maker uses and links to the bags made in it.

### Changed

- The nylon page links to each maker on the new page, where the makers' own nylons and their sources now are.
- On a bag page, a nylon the maker calls its own, such as Versa Shell, links straight to that maker on the new page.

## [2026.12.25.39] - 2026-12-25

Deployed 23:01 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51821333667/attempts/1)).

### Changed

- The Bellroy Venture Ready Duffel 40L and 55L are now classed as Ultralight. At 576 g and 608 g they are light for their volume.

## [2026.12.25.38] - 2026-12-25

Deployed 22:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51818777313/attempts/1)).

A bag can now hold separate drawings for one of its versions, or for the larger size it expands to with that size's own dimensions and airline results. No published bag uses either yet.

### Fixed

- On a bag page without photos, screen readers now hear the full-size viewer named "Drawings", not "Drawings and photos".

## [2026.12.25.37] - 2026-12-25

Deployed 22:26 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51816920547/attempts/1)).

### Changed

- Where a bag's Opening comes from two sources, each source link now follows the words it supports.
- Tags such as "(reviewer)" at the end of a bag's points are in italics, as they are in the fabric notes.

### Fixed

- Printed bag pages and lists no longer leave a blank block where the airline bars had not loaded, or a blank last page.
- A long source name in a spec cell, such as "FilmPhotography.eu", no longer breaks in the middle of the word.
- The closing bracket after an "archived copy" link no longer drops onto a line of its own.

## [2026.12.25.36] - 2026-12-25

Deployed 22:05 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51814493655/attempts/1)).

### Fixed

- On a bag page, "Check by airline" now shows the airlines that match as you type. Before, the list changed only after
  you pressed an airline's button or Enter.
- "Find an airline" puts the best match first, so typing "ana" and pressing Enter chooses ANA rather than Air Astana.
- With "Checked only" on, "Find an airline" offers only airlines the list can show.
- "Clear" now empties "Find an airline" too, so every airline shows again.
- Screen readers now say the name of the airline you choose, and no longer read out suggestions you closed.

## [2026.12.25.35] - 2026-12-25

Deployed 21:54 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51813182545/attempts/1)).

A guide lists every place a new fabric has to appear, and a test names any fabric missing from
one.

### Added

- Totes have a page of their own at `/totes` and duffels have one at `/duffels`. Each has drawings to one scale,
  filters, a chart of weight against volume and a comparison table.

### Changed

- On the list of all bags, the Totes and Duffels headings link to those pages, and the Crossbodies heading opens the
  slings page showing crossbodies only.

## [2026.12.25.34] - 2026-12-25

Deployed 21:32 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51810592652/attempts/1)).

### Added

- Orbitkey Daily Tote 16L in recycled polyester, with its specs, sources and line drawings.
- Orbitkey Daily Tote 21L in recycled polyester, with its specs, sources and line drawings.
- Thule Aion Sling Bag 2L in waxed P600 polyester canvas, with its specs, sources and line drawings.
- Thule Aion Duffel 35L in waxed P600 polyester canvas, with its specs, sources and line drawings.
- Thule Aion Travel Backpack 28L in waxed P600 polyester canvas, with its specs, sources and line drawings.
- Thule Aion Travel Backpack 40L in waxed P600 polyester canvas, with its specs, sources and line drawings.
- Tortuga Travel Backpack Pro 34L in ECOPAK EPX200, with its specs, sources and line drawings.
- Tortuga Travel Backpack Pro 40L in ECOPAK EPX200, with its specs, sources and line drawings.

### Changed

- The canvas and polyester articles add Thule's waxed P600 polyester canvas, and the glossary says canvas can be all
  polyester.

## [2026.12.25.33] - 2026-12-25

Deployed 21:23 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51807247195/attempts/2)).

### Changed

- The canvas card says waxed canvas can be cotton or polyester, and that the darkening and fold marks are on cotton.

## [2026.12.25.32] - 2026-12-25

Deployed 20:56 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51804727557/attempts/2)).

The browser tests start Chromium with a switch that avoids a fault in Chromium itself, where a
page on a machine without a graphics card can stop drawing and a test then waits until its time limit.
The check of the browser test list also makes that list once instead of twice.

This adds releases 2026.12.25.29 to 2026.12.25.31 to the changelog.

A bag page can now show a "Waist" row with the range of waists a hip pack fits, in centimetres
or inches. No bag has the figure yet.

### Fixed

- The backpack comparison tables now show the laptop size already given on a bag's card for every version, with the
  reviewer named where the size is a reviewer's. "17″+" means 17-inch and larger laptops. A backpack with a laptop
  pocket but no size on record reads "Yes" instead of a dash.

## [2026.12.25.31] - 2026-12-25

Deployed 20:06 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51799744622/attempts/1)).

Packages that nothing uses are no longer installed, and every page and script is built exactly as before.

### Fixed

- On a phone, the arrow buttons that appear when you zoom a weight chart no longer cover its top right corner. There is
  a little more space between the buttons and the chart.
- With JavaScript off, the weight charts no longer leave an empty space where their controls would be.
- When a zoomed backpacks chart ends inside the part of the volume scale it leaves out, screen readers now hear the
  last volume the chart shows.

## [2026.12.25.30] - 2026-12-25

Deployed 19:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51797391033/attempts/1)).

### Fixed

- The Able Carry Daybreaker 2 no longer lists a place for a laptop. Its main compartment has a thin divider and no laptop sleeve.

## [2026.12.25.29] - 2026-12-25

Deployed 19:36 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51795861078/attempts/1)).

A bag whose front is its only signed-off outside view can now be drawn from that view alone.

Three browser tests now watch for the end of an animation on every frame instead of waiting for a signal a still page may never send, and the drawing test finishes sooner with the same drawings, views and pages.

This adds releases 2026.12.25.17 to 2026.12.25.28 to the changelog.

### Changed

- The list of all bags sends about 70% less styling with the page: it no longer carries the rules for cards, charts and
  comparison tables, which it does not show. The page looks the same.

## [2026.12.25.28] - 2026-12-25

Deployed 18:20 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51787020368/attempts/1)).

### Changed

- The lines in the drawings of 11 bags are now closer in weight to the other bags in their list. Faint lines are darker on the ALPAKA Flight Sling 1L and 2L, Pivot Backpack 18L, Pivot Tote 28L, Pivot Duffel 28L, Flight Tote L and Flight Tote M, Aer Go Pack 2 and Street Sling, and NIID NEO N1L. Heavy lines are lighter on the Aer Sling Bag 3, and its stitching no longer runs into the lines beside it. Each drawing still shows the same bag, view and size.

## [2026.12.25.27] - 2026-12-25

Deployed 18:10 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51785635166/attempts/1)).

### Added

- Bellroy Venture Ready Pack 26L in Baida Nylon, with its specs, sources and line drawings.
- Added a side drawing of the Bellroy Venture Grab Pack 27L.

## [2026.12.25.26] - 2026-12-25

Deployed 17:56 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51784062985/attempts/1)).

No change to the site. An unused second copy of the code that starts the page controls is gone, and its tests now check the copy the pages run.

## [2026.12.25.25] - 2026-12-25

Deployed 17:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51781102110/attempts/1)).

### Changed

- The home page's backpacks show their maker, name, volume and weight. The fabric names under the Daybreaker 2 and
  Dragonfly are gone; each bag's own page lists its fabrics.

## [2026.12.25.24] - 2026-12-25

Deployed 17:22 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51779983750/attempts/1)).

Tests now catch a hidden drawing counted as shown and a fabric note that loses its figure styles; listing the browser tests takes a third of the time.

From the first wash bag on, the Bags page has a "Wash bags" section and /wash-bags opens it.

### Added

- The CORDURA GORUCK GR2 26L shows a laptop a reviewer fitted in it, a 16-inch MacBook Pro.
- The Able Carry Daybreaker 2 in X-Pac VX21 and the Mission Workshop Meridian LS show where the laptop goes.

### Fixed

- The nylon guide and the fabrics page give coated 500D nylon as 237–271 g/m², the same range as the fabric comparison.
- The Fyro Tenax 22L page credits its magnetic lid to Fyro, and its stretch pockets and expansion zip to the
  Nomads Nation review.

## [2026.12.25.23] - 2026-12-25

Deployed 16:50 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51775802790/attempts/1)).

### Changed

- The home page shows nine backpacks from nine makers, all on sale. New there are the Peak Design City Backpack 15L,
  Matador 18L Personal Item Travel Pack, Able Carry Daybreaker 2, Bellroy Venture Grab Pack 27L, Almond Oak V2 25L and
  ULA Dragonfly 36L, each with its own line drawing.

### Removed

- The Matador EDX, Tortuga Superlite Daily, Ctactical CT21 Lite, EVERGOODS Civic Travel Bag 26L, Aer Travel Pack 4 28L
  and ULA Dragonfly 30L are no longer on the home page. Their own pages stay.

## [2026.12.25.22] - 2026-12-25

Deployed 16:38 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51774628081/attempts/1)).

### Changed

- A link to the list of all bags with filters or a sort in its address, such as "Every bag in ULTRA" in the fabric articles,
  opens with them applied. The list first appears already filtered, with no button to press.

## [2026.12.25.21] - 2026-12-25

Deployed 16:28 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51773178876/attempts/1)).

### Fixed

- Pressing Back after following a source number by keyboard in the fabric notes and the glossary returns the keyboard
  to that number.
- Reset filters moves the keyboard to Filter and sort and leaves the page where it is, so pressing Enter twice no longer
  filters by the first maker.
- Escape closes the Filter and sort panel and returns the keyboard to its button.

## [2026.12.25.20] - 2026-12-25

Deployed 15:59 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51769964618/attempts/1)).

### Added

- Bellroy Venture Grab Pack 27L in Coated Baida Ripstop, with its specs, sources and line drawings.
- Bellroy Venture Hauler Pack 57L in Coated Baida Ripstop, with its specs, sources and line drawings.
- Bellroy Venture Travel Pack 26L in Element Coated Nylon, with its specs, sources and line drawings.
- Bellroy Lite Travel Pack 30L in Dura Lite Nylon, with its specs, sources and line drawings.
- Bellroy Lite Travel Pack 38L in Dura Lite Nylon, with its specs, sources and line drawings.

### Changed

- The nylon article adds Bellroy's Coated Baida Ripstop and Dura Lite Nylon, and names the Venture Travel Pack 26L under
  Element Coated Nylon.

### Fixed

- Contents links and source numbers on the fabric notes, the fabrics page and the glossary land on the heading or source
  they name. Many stopped up to 2,900 px short of it or past it. The same goes for a link opened in a new tab, and Back
  returns to the line you left.
- With large text on a phone, the Fabric column of the comparison tables keeps its words whole instead of breaking them
  letter by letter.
- With large text on a phone, the home page's opening text and bag counts stay on the screen.

## [2026.12.25.19] - 2026-12-25

Deployed 15:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51766285170/attempts/1)).

The page-size check compresses files side by side, each different piece once, and holds them to the same limits.

### Added

- Added a drawing of the open main compartment for the Tortuga Superlite Backpack.

## [2026.12.25.18] - 2026-12-25

Deployed 14:55 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51761926208/attempts/1)).

### Changed

- Fabric notes without a figure or a boxed note carry less styling. They look the same.

## [2026.12.25.17] - 2026-12-25

Deployed 14:38 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51759505637/attempts/1)).

The browser test that picks every bag on the weight chart, by keyboard and by touch, now runs as
shorter tests that share the bags, each with its own time limit. They cover the same bags and checks as before.

This adds releases 2026.12.25.14 to 2026.12.25.16 to the changelog.

### Changed

- On a bag's page, the names of X-Pac, ECOPAK, nylon, canvas and polyester fabrics now link to the fabric note that
  covers them, as ULTRA names already did. ALPAKA's Axodyne and Ultradyne link to their section of the UHMWPE note.

## [2026.12.25.16] - 2026-12-25

Deployed 13:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51753061270/attempts/1)).

The check of the data files reads them with a faster YAML reader and reports the same results.

The build and check tools from #435 are updated: the Cloudflare types and Vite plugin, Lighthouse CI, and Playwright, which now tests in Chromium 161.

### Added

- Seven bags now show the larger size they expand to beside their volume: the Almond Oak 25L V1 and V2, the Fyro Tenax
  22L, and Peak Design's Travel Backpack 20L, 30L and 45L and Travel Duffelpack 65L.

### Changed

- Ten bags state how they open once, instead of twice in different words: the Cotopaxi Allpa 28L, 35L and 42L, the
  Matador 24L Adventure Pack, the Alpaka Momentum Backpack, and Evergoods' Civic Travel Bag 26L and 35L, Civic Panel
  Loader 16L and 24L and Mountain Panel Loader 22L. So do two versions of the Civic Travel Bag 20L.
- The Boundary Supply ERRANT PRO X-Pac 30L page says that the maker uses 30L in the name and lists the volume as 31 L.
- The Almond Oak 25L V2 and Fyro Tenax 22L have shorter lines about expanding, since their larger size now stands beside
  the volume.
- The ECOPAK and X-Pac fabric notes have a clearer heading over their abrasion and tear results, and the ECOPAK note
  explains its layer order and delamination in plainer words.
- The fabric notes shorten dates and maker names and standardise the spelling of ULTRA 80X.

### Fixed

- The ECOPAK, ULTRA and X-Pac fabric notes no longer list six sources that nothing on them cites.
- The fabric comparison page gives coated 500D CORDURA as 237–271 g/m², the same range as the nylon guide.
- The Able Carry Daily Plus 21L and Thirteen Daybag 13L pages show one source link, not two, beside the laptop size.

## [2026.12.25.15] - 2026-12-25

Deployed 11:54 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51738323320/attempts/1)).

### Changed

- The bottle pockets on five bags no longer say "stretch" twice: "2 · stretch · stretch mesh" is now
  "2 · stretch mesh".
- On the Db Weigh Lighter Hugger and the ULA Dragonfly 30L, the weights beside a version the site does not list now sit
  under "Weight comparison".

## [2026.12.25.14] - 2026-12-25

Deployed 11:40 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51736220905/attempts/1)).

An old size test built from 30 made-up bags is gone. The size limits are still checked on every real
page.

This adds releases 2026.12.25.7 to 2026.12.25.13 to the changelog.

### Added

- Bellroy Venture Sling 10L Camera Edition, with its specs, sources and line drawings.
- Bellroy Venture Sling 9L, with its specs, sources and line drawings.
- Bellroy Venture Sling 6L, with its specs, sources and line drawings.
- Bellroy Venture Hip Pack 1.5L, with its specs, sources and line drawings.
- Bellroy Venture Ready Sling 4L, with its specs, sources and line drawings.
- Bellroy Venture Ready Sling 2.5L, with its specs, sources and line drawings.
- Bellroy Venture Travel Crossbody 3L in Element Coated Nylon, with its specs, sources and line drawings.
- Bellroy Venture Messenger 14″ 16L, with its specs, sources and line drawings.
- Bellroy Venture Messenger 16″ 22L, with its specs, sources and line drawings.

### Changed

- The nylon article adds Bellroy's Element Coated Nylon.

## [2026.12.25.13] - 2026-12-25

Deployed 10:35 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51728349566/attempts/1)).

When a page moves while it loads, the speed check now prints how far, however small, and which
part moved. The limit is the same.

The tests of the older still chart use a fixed set of bags in place of the full backpack list, which
has the newer chart, and the tests of three bag names the chart changes now check the newer chart. A browser test of the
weight charts no longer presses the Home key, which scrolls the page on a Mac, so its first tap does not land while the page
is moving. The slow-connection test lets a bag page start that bag's own further drawings, such as the open view, before its
largest paint.

Browser tests that loaded many pages one after another now run as shorter tests, each with its
own time limit, so a busy machine or new bags do not push them past it: the drawing captions, the phone check that a
drawing reaches down to its size line, and the slow-connection check. They cover the same pages and checks as before.

### Changed

- The sling, backpack and fabric list pages carry fewer bytes of styling. They look the same.

## [2026.12.25.12] - 2026-12-25

Deployed 09:41 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51721445037/attempts/1)).

### Fixed

- The key above the comparison table now says its best and weakest marks compare versions still sold, so a discontinued
  bag with a better figure and no mark makes sense.
- The Sources line on the fabric notes uses a curly apostrophe, like the rest of the site.

## [2026.12.25.11] - 2026-12-25

Deployed 09:27 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51719995629/attempts/1)).

### Changed

- The lines in 24 drawings of 14 bags are now closer in weight to the other drawings of the same bag. Faint lines are darker on the Aer Pro Sling and Go Sling 2, tomtoc Explorer-T21 Sling Bag S, ALPAKA Momentum Sling, Pivot Backpack 18L, Pivot Tote 28L and Pivot Duffel 28L, and Peak Design Travel Duffel 80L. Heavy lines are lighter on the Fyro Citta Sling 1L, Rework Gear Toshi Pack 20L V2 and 25L V2, Scarters Terminal Backpack, DSPTCH Daypack and Matador 24L Adventure Pack. Each drawing still shows the same bag, view and size.

## [2026.12.25.10] - 2026-12-25

Deployed 09:16 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51718586336/attempts/1)).

Before the speed check loads the live site, it opens each page once from a copy of the build on
the test machine, so the live loads it judges are made on a machine that has already drawn the page. It still judges three
live loads, with the same limits.

A bag that expands can now show its larger size beside its volume, such as "expands to 65 L", on
its card, on its page and in the comparison table.

### Fixed

- On a phone, the width lines on the pages of the NIID NEO N1L and the Peak Design Travel Duffel 50L, 65L and 80L keep
  clear of the panel's edge. The four bags are drawn a little smaller to make room.

## [2026.12.25.9] - 2026-12-25

Deployed 05:20 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51688399870/attempts/1)).

### Added

- Added a side drawing of the Aer Street Sling.

## [2026.12.25.8] - 2026-12-25

Deployed 04:57 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51685369451/attempts/1)).

### Fixed

- On a phone, choosing a filter that leaves fewer fabric colours in the weight chart's key no longer moves the page
  below it.

## [2026.12.25.7] - 2026-12-25

Deployed 04:39 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51683000364/attempts/1)).

No change to the site. This adds releases 2026.12.25.4 to 2026.12.25.6 to the changelog.

On a wide screen, a bag's angled drawing now gives way when it and the back drawing would fill their row, so the back's height label keeps its space from the edge.

## [2026.12.25.6] - 2026-12-25

Deployed 03:59 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51677853703/attempts/1)).

A browser test now expects "Page 1" in the backpacks heading when a filter leaves more than 20 bags,
as the site shows it.

### Changed

- When a link opens a filtered backpack or sling list at its weight chart, "Clear filters" there answers sooner on a
  phone.

## [2026.12.25.5] - 2026-12-25

Deployed 02:59 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51669527906/attempts/1)).

### Fixed

- On a bag with no listed points, "At a glance" no longer touches the line above "Airline fit", on the bag's page and in the lists.
- On a bag's page, when the Zips or Laptop cell has more than one entry, the next one's line no longer starts with a stray dot.

## [2026.12.25.4] - 2026-12-25

Deployed 02:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51667446955/attempts/1)).

This adds releases 2026.12.25.1 to 2026.12.25.3 to the changelog.

### Added

- Added back drawings of the GORUCK GR0 X-PAC 16L and Bullet Ruck Laptop 16L.

## [2026.12.25.3] - 2026-12-25

Deployed 01:03 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51652728923/attempts/1)).

### Added

- Cotopaxi Allpa 30L Gear Hauler Tote and Allpa 60L Gear Hauler Tote, each in the standard and Del Día versions, with their specs, sources and line drawings.

## [2026.12.25.2] - 2026-12-25

Deployed 00:26 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51647302483/attempts/1)).

### Added

- Added back drawings of 7 GORUCK bags: the Bullet Ruck Classic 15L and Double Compartment 18L, GR1 21L and 26L, and GR2 26L, 34L and 40L.
- Added drawings of the open main compartment for 29 bags:
  - Able Carry Core Sling Plus, Daybreaker 2 and Max EDC
  - Aer City Pack 2 and Day Sling 4 Max
  - Almond Oak Travel Backpack V1 25L
  - ALPAKA Momentum Backpack
  - Boundary Supply Errant Pro X-Pac 30L
  - Ctactical CT15 Lite, CT15 Plus, CT21 Lite and CT21 Plus
  - EVERGOODS Civic Half Zip 22L, Civic Panel Loader 16L and 24L, Civic Travel Bag 20L and 35L, and Mountain Panel Loader 22L
  - Fyro Citta Sling 3L and Levo 36L
  - Matador 18L Personal Item Travel Pack
  - Moment Everything Sling 4L
  - Pioneer Carry A4U Sling 2.0 and Panda Pack
  - Rework Toshi Pack 20L V2 and Toshi Sling 6L V2
  - Tortuga Superlite Daily
  - ULA Cicada 22L and Dragonfly 30L

## [2026.12.25.1] - 2026-12-25

Deployed 00:09 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51644711102/attempts/1)).

This adds releases 2026.12.24.12 to 2026.12.24.13 to the changelog.

### Added

- Bellroy Venture Ready Duffel 40L, with its specs, sources and line drawings.
- Bellroy Venture Ready Duffel 55L, with its specs, sources and line drawings.

## [2026.12.24.13] - 2026-12-24

Deployed 23:29 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51638580127/attempts/1)).

### Fixed

- On a filtered backpack list, clearing the filters from the weight chart keeps the page at the chart. In Safari it used
  to throw the page far up the list.
- A link to the chart of a filtered backpack list, such as `/backpacks?volume=20-24#map`, opens at the chart instead of
  past it.

## [2026.12.24.12] - 2026-12-24

Deployed 23:10 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51635546856/attempts/1)).

No change to the site. This adds releases 2026.12.24.9 to 2026.12.24.11 to the changelog.

A browser test of the bag page now expects one caption for each open view a bag has.

A bag page can now show the back drawing of a bag that has no ¾ drawing; no bag on the site needs it yet.

## [2026.12.24.11] - 2026-12-24

Deployed 21:25 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51618511727/attempts/1)).

### Added

- The Rework Toshi Pack 25L's page now has 5 more photos of the X-Pac version: the main compartment, the front pocket, the back and shoulder straps, the laptop compartment, and the fabric and zip pulls.
- The NIID NEO N2's page now has 7 photos of the sling in Graphite Gray: front, three-quarter, side, back, the main compartment, the underside compartment, and the fabric and zip pulls.

## [2026.12.24.10] - 2026-12-24

Deployed 21:10 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51615908840/attempts/1)).

### Added

- The Able Carry Daily Plus 21L, in re/cor 1000D, Cordura 1000D, Ballistic 1680D, X-Pac VX21 and X-Pac X42, with line
  drawings of the bag closed and open.
- The Able Carry Thirteen Daybag 13L, in re/cor 210D ripstop, X-Pac VX21 and X-Pac X42, with line drawings of the bag
  closed and open.
- Peak Design City Backpack 15L and 22L, with their specs, sources and line drawings.
- Peak Design Travel Backpack 2-in-1 40L, Travel Weekender 25L and Travel Duffelpack 65L, with their specs, sources and line drawings.
- A Weekenders section on the bags page, starting with the Travel Weekender 25L.
- The nylon article adds Peak Design's Mono Shell.

### Changed

- The nylon article lists Peak Design's Versa Shell bags by fabric weight.

## [2026.12.24.9] - 2026-12-24

Deployed 21:00 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51614279151/attempts/1)).

This adds releases 2026.12.24.5 to 2026.12.24.8 to the changelog.

A bag's drawings can now be a front and a three-quarter view alone, when its record says it has neither a side nor a back drawing.

Two browser tests of the backpacks list now follow a bag or a filter onto a second page.

### Fixed

- Sharp corners in drawings made of strokes keep their drawn shape. This slightly changes the three-quarter view of the Evergoods Civic Panel Loader 16L and the open view of the Civic Access Pouch 2L.

## [2026.12.24.8] - 2026-12-24

Deployed 18:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51591593665/attempts/1)).

### Fixed

- A bag whose laptop size and named laptop are the same shows the size once, with its source once. A bag that read “16″ · 16″ MacBook Pro” now reads “16″ MacBook Pro”.

## [2026.12.24.7] - 2026-12-24

Deployed 18:35 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51590131047/attempts/1)).

The browser tests of the backpacks lists share one rule for the height-scale note they expect.

The build now stops, naming the addresses, when it would write a page that the list of published addresses does not hold.

The site builds in less time: drawings are read faster and list pages are measured side by side, with the same files and the same checks.

A bag's link to Peak Design's shop can now name two more sizes: 15 and 22 litres.

### Added

- Db Weigh Lighter Split Duffel 70L, with its specs, sources and line drawings.
- Cotopaxi Allpa 42L Travel Pack in 840D nylon, with its specs, sources and line drawings.

### Changed

- The backpacks list has a fourth page.
- The weight chart on the backpacks list has a break from 44 to 65 L, and the one on the UHMWPE backpacks list has a
  break from 38 to 65 L.
- The DSPTCH Unit Shoulder Bag's description says its jacket strap is built in.

## [2026.12.24.6] - 2026-12-24

Deployed 17:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51581888259/attempts/1)).

### Fixed

- On a small phone with large text, the slings and pouches pages no longer slide sideways: the fabric cards keep to the
  width of the screen.
- In the weight chart, "Zoom to these" also moves the page, so the bags it zooms to are on screen where there is room.
  Before, a bag could end up behind the zoom buttons or off the top or bottom of the screen.
- In Safari, going back to a filtered list after opening a bag returns to that bag's card, even after a quick scroll down
  the list.

## [2026.12.24.5] - 2026-12-24

Deployed 16:16 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51567832509/attempts/1)).

A bag's link to Bellroy's shop can now name its size, so it opens on that version.

This adds releases 2026.12.24.1 to 2026.12.24.4 to the changelog.

The check before each release can now accept a separate list of allowed styles and scripts for
bag pages, and a fixed policy that allows nothing for files that are not pages.

The size limit for the weight charts' data now applies to each page, no longer to all the charts
added together, so more bags can be added. New checks hold each chart to one data file of its own.

A bag's link to Bellroy's shop can now name five more sizes: 26, 30, 38, 40 and 55 litres.

A browser test measures the weight chart's turned label where it is drawn, and another expects the
height-scale note that suits the drawings the backpacks list holds.

### Changed

- An unknown address outside `/bags/` that ends like one of the site's own files, such as `/drawings/none.svg`, shows the
  "not found" page without its styling. Its text and links still work.

### Security

- Bag pages and the other pages each have their own list of allowed styles and scripts, and drawings, icons and other
  files may load nothing.

## [2026.12.24.4] - 2026-12-24

Deployed 07:07 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51483048914/attempts/1)).

A check now measures each width and depth line on a bag's drawing, not only its label, and fails
if the line runs past the edge of the card.

The tests of the built site share one build where they read the same pages, and use a small
made-up catalogue where they check a rule of the build itself, so they no longer slow down as fast as bags are added.

### Added

- The DSPTCH Unit Sling Bag joins the slings. Its width and height lines run along the bag as it is drawn, at an angle.
- The X-Pac version of the EVERGOODS CIVIC Access Pouch 0.5L, marked as limited edition and discontinued, with the archived maker page.

### Changed

- Shop links for Peak Design's Travel Backpack and Travel Duffel open the size and colour the page describes.

## [2026.12.24.3] - 2026-12-24

Deployed 06:05 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51473621229/attempts/1)).

No change to the site. A bag's link to Peak Design's shop can now name its size and colour together, so it opens on that version.

The weight chart can now mark a break in the volume scale when neighbouring bags differ by at least 20 L.

## [2026.12.24.2] - 2026-12-24

Deployed 05:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51463187845/attempts/1)).

### Changed

- The CIVIC Travel Bag 26L on the UHMWPE backpacks page now reads "ULTRA · Limited edition", because only its ULTRA version is limited.
- Weight ranks and the best marks in the comparison tables count only bags on sale, so the bags below a discontinued one move up. The lightest X-Pac backpack listed is now the GORUCK Bullet Ruck Classic 15L, not the discontinued Matador × Carryology EDX.
- The Versions table on a bag's page names each version that is a limited edition or discontinued.
- The comparison tables say "Discontinued" under the bag's name, where a phone shows it without scrolling, instead of in the Price column.
- Choosing a limited or discontinued version on a card now tells screen readers so, as well as its weight and price.

## [2026.12.24.1] - 2026-12-24

Deployed 00:12 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51408606347/attempts/1)).

A bag drawn at an angle can now have its width and height lines along the bag itself, true to
length.

This adds releases 2026.12.23.21 to 2026.12.23.23 to the changelog.

### Fixed

- The weight chart keeps its scales in the margins and updates the numbers as you zoom or move the chart with two fingers.
- The fabric key below the weight chart wraps to fit even with enlarged text on phones.

## [2026.12.23.23] - 2026-12-23

Deployed 22:33 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51388170222/attempts/1)).

### Added

- The Rework Toshi Pack 25L's page now has 4 photos of the X-Pac version: front, three-quarter, side and back.

## [2026.12.23.22] - 2026-12-23

Deployed 22:21 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51385521867/attempts/1)).

Large-list tests now keep bags with custom drawing scales under their original names.

A bag's shop link can now name the size it opens on, for Peak Design's shop.

The speed check now prints the figures of every page load, so a failure can be traced to the load
behind it. After a deploy, the live check waits until each measured page and the files it names arrive with this build's
content and headers before it measures them, for 90 seconds at most. When a browser test fails, the error file it leaves is
kept for 7 days. No limit was loosened.

A test that redraws the committed line drawings reuses the results of the test before it, so it
stays well inside its time limit as bags are added.

### Added

- Cotopaxi Allpa 28L Travel Pack and Allpa 35L Travel Pack, each in Del Día and 840D nylon versions, with their specs, sources and line drawings.
- Peak Design Travel Backpack 20L, 30L and 45L, with their specs, sources and line drawings.
- Peak Design Travel Duffel 35L, 50L, 65L and 80L, with their specs, sources and line drawings.

## [2026.12.23.21] - 2026-12-23

Deployed 18:06 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51332841580/attempts/1)).

The changelog records the twelve releases from 2026.12.23.9 to 2026.12.23.20.

### Changed

- The X-Pac article adds VX21 Ocean Edition: its recycled face and backer, weight, tear and abrasion figures, and water-repellent finish.
- The nylon article adds the fabrics of the Cotopaxi Allpa 35L and Peak Design's Versa Shell.
- The glossary explains deadstock.

## [2026.12.23.20] - 2026-12-23

Deployed 17:39 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51327526530/attempts/1)).

### Added

- Added three-quarter drawings of 8 GORUCK bags: the Bullet Ruck Classic 15L and Double Compartment 18L, GR1 21L and 26L, GR2 26L, 34L and 40L, and Gym Bag 38L.

## [2026.12.23.19] - 2026-12-23

Deployed 17:25 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51325059564/attempts/1)).

### Changed

- The X-Pac version of the EVERGOODS CIVIC Access Pouch 1L is marked as a limited edition, like the 2L from the same summer 2026 capsule.

## [2026.12.23.18] - 2026-12-23

Deployed 17:12 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51322335499/attempts/2)). A redeploy of the same commit as 2026.12.23.17; no change to the site.

## [2026.12.23.17] - 2026-12-23

Deployed 17:12 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51322335499/attempts/1)).

### Added

- The NIID NEO N2 sling has a side drawing.

## [2026.12.23.16] - 2026-12-23

Deployed 16:55 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51319502373/attempts/1)).

### Added

- Added 10 GORUCK bags with sizes, weights, sources and line drawings: the Bullet Ruck Classic 15L, Bullet Ruck Laptop 16L, Bullet Ruck Double Compartment 18L, GR0 X-Pac 16L, GR1 21L and 26L, GR2 26L, 34L and 40L, and Gym Bag 38L.

## [2026.12.23.15] - 2026-12-23

Deployed 16:33 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51315317205/attempts/1)).

### Changed

- The lines in the drawings of eight bags are easier to read and match the rest of the site: ALPAKA Pivot Duffel 28L, Aer Go Pack 2, Aer Street Sling, Aer Day Sling 4, Pioneer Carry A4U Sling 2.0, DSPTCH Unit Shoulder Bag, Almond Oak Travel Backpack V1 25L and Matador EDX. The shapes are unchanged.

## [2026.12.23.14] - 2026-12-23

Deployed 16:17 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51312191876/attempts/1)).

No change to the site. A bag without a back view can show its three-quarter view on its page, and the checks have room for more bags and more pages.

## [2026.12.23.13] - 2026-12-23

Deployed 14:06 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51287264645/attempts/1)).

The bag lists have a card for Dyneema Composite Fabric (DCF), and the DCF note has a list of bags in it. Each shows once a listed bag has a version in DCF.

A bag with no three-quarter drawing can now use its front drawing in its sharing image, and the GORUCK Bullet Ruck Double Compartment 18L has a shorter name for charts.

### Fixed

- Weight charts turn guide labels sideways when the lines are too close together to fit them across.
- The backpack chart adds a 110 g/L guide when a bag weighs more than 95 grams per litre.

## [2026.12.23.12] - 2026-12-23

Deployed 11:53 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51264372577/attempts/1)).

### Changed

- The NIID NEO N1L and NEO N2 slings are listed under both polyester and nylon, and the N2's page says which colours are
  in which.

## [2026.12.23.11] - 2026-12-23

Deployed 11:38 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51261818142/attempts/1)).

### Added

- The line under the weight chart says that a split mark shows more than one fabric, on the lists whose chart has one.

## [2026.12.23.10] - 2026-12-23

Deployed 10:33 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51251664375/attempts/1)).

### Changed

- The bag lists, the Bags page and the sources page download in fewer bytes: the fullest backpacks page and the sources
  page are about 4% smaller, and the Bags page about 11%. Every word, link and picture on them is the same.

## [2026.12.23.9] - 2026-12-23

Deployed 09:17 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51240169964/attempts/1)).

No change to the site. The changelog gains releases 2026.12.23.7 and 2026.12.23.8.

The weight chart no longer hides its bag label again on every scroll when it is already hidden.

## [2026.12.23.8] - 2026-12-23

Deployed 05:58 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51207349310/attempts/1)).

When a page is slow to respond in the live speed check, the log now says what kept the browser
busy.

A browser test of the chart's double tap now scrolls the chart back into view before it taps.

### Fixed

- On the weight charts, a tap on a phone now picks the bag nearest the finger where two bags sit close together.
- Each weight-per-litre label on the weight charts stays beside its own line, zoomed in or not, even when
  one bag is much larger than the rest.

## [2026.12.23.7] - 2026-12-23

Deployed 04:40 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51193684042/attempts/1)).

The weight chart tests take their guide lines from the catalogue, so adding a bag no longer means editing them.

The changelog gains releases 2026.12.23.4 to 2026.12.23.6.

### Added

- Added 3 bags with sizes, weights and sources: the Db Weigh Lighter Backpack 25L, the Db Weigh Lighter Sling 10L and the DSPTCH Unit Shoulder Bag.

## [2026.12.23.6] - 2026-12-23

Deployed 03:33 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51180543754/attempts/1)).

No change to the site. A bag version sold in two fabrics can now be listed, filtered and charted under both.

## [2026.12.23.5] - 2026-12-23

Deployed 02:56 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51172945490/attempts/1)).

### Added

- Pages for nylon, X-Pac, canvas and ECOPAK backpacks. Each lists only the versions in that fabric, with their weights,
  volumes and prices, a weight chart, a comparison table and a short introduction to the fabric.

### Changed

- The backpacks page links to all five fabric pages, and its notes on nylon, X-Pac, canvas and ECOPAK are rewritten.
- The nylon, X-Pac, canvas, ECOPAK and UHMWPE fabric notes link to backpacks and to every bag in that fabric.
- The "Page not found" page links to all backpacks, and the About page links to the comparison of every backpack.

### Fixed

- The slings page has notes on polyester and ALPAKA Ultradyne, and the pouches page on ALPAKA Ultradyne, among the
  fabrics in their bags.
- ECOPAK is spelled the maker's way in filters, charts and tables.
- "X-Pac" no longer splits across two lines in the page introductions, the fabric cards and the comparison tables.

## [2026.12.23.4] - 2026-12-23

Deployed 02:38 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51169388356/attempts/1)).

No change to the site. The browser test that checks every bag's drawing labels at each width now runs in three parts, so
it stays well inside its time limit as bags are added.

The changelog gains releases 2026.12.22.6 to 2026.12.23.3.

The slings and pouches weight charts can now draw a 10 g/L (45 L/lb) line, for bags lighter than
15 g/L.

## [2026.12.23.3] - 2026-12-23

Deployed 01:17 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51152107656/attempts/1)).

The browser tests run on eight machines instead of five, and the short checks share machines to make room.

### Added

- The weight charts on the backpacks, UHMWPE backpacks and slings pages zoom and pan. Pinch, double-tap an empty space,
  use the + and − buttons or keys, or hold Ctrl or Cmd and scroll. Move around with two fingers, a mouse drag, or the
  arrow buttons or keys, and press Reset or 0 for the whole chart. One finger always scrolls the page. More bags are
  named as you zoom in.
- "Zoom to these" fits the bags you have filtered to, or the ones you are comparing.
- "Compare" holds up to five bags on the chart, with their fabrics and weights listed below the picker.

### Fixed

- On the narrowest phones the hint under "Find a bag" shows in full.

## [2026.12.23.2] - 2026-12-23

Deployed 00:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51144713005/attempts/1)).

### Changed

- EVERGOODS and Ctactical are now spelled the way the makers write them.
- The weight and size sources for the Carryology Essentials Sling link to Bellroy's product page.

## [2026.12.23.1] - 2026-12-23

Deployed 00:31 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51141946340/attempts/1)).

The size limit for the airline summary file now grows with the number of bags.

The browser test for jumping to the filters waits until the weight chart is drawn.

### Changed

- The UHMWPE backpacks page has the same weight chart as the backpacks page. It fits a phone without scrolling sideways, and
  picking a bag names its versions and their weights.
- Lists show 20 bags a page, including lists narrowed by a filter. Filters, sorting and the comparison table cover every page.
- The UHMWPE backpacks page says at the top that it shows UHMWPE versions only, and links to all backpacks.
- A card on the UHMWPE page gives how many of a bag's versions it shows, such as "4 of 8 versions".

### Fixed

- The key and notes of the weight charts cover only what each chart shows.
- The comparison page links to every page of its list, not just the first two.

## [2026.12.22.11] - 2026-12-22

Deployed 22:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51118635572/attempts/1)).

### Changed

- Prices for some versions of Ctactical's CT15 and CT21, the Db Weigh Lighter Hugger 30L, the Evergoods CIVIC Travel
  Bag 26L, the Tortuga Superlite, and the ULA Cicada and Dragonfly show 22 Dec 2026 as the date they were checked.

## [2026.12.22.10] - 2026-12-22

Deployed 21:33 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51102476874/attempts/1)).

The data check now compares each weight, volume and size with the maker's own text, and its
public log line gives the number of warnings as well as errors.

### Fixed

- Bag pages now print every drawing, and set the chosen version's photos three to a row. Photos that have loaded print;
  Chrome loads the rest as it prints, but on a slow connection, or in Safari, some may be blank.

## [2026.12.22.9] - 2026-12-22

Deployed 20:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51091085898/attempts/1)).

### Changed

- The sort "Grams per litre: lowest first" is now called "Weight for volume: lightest first", so its name fits both
  metric and imperial units. The order is the same.

### Fixed

- The menu now marks "Bags" on the pages under every bag type, such as the second page of slings and the slings
  comparison.
- The About page's description, which search results can show, now says the catalogue covers bags, not only backpacks.

## [2026.12.22.8] - 2026-12-22

Deployed 19:22 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51073433246/attempts/1)).

### Changed

- The fabric notes’ diagrams are smaller downloads and look the same.
- The backpacks list’s pages are slightly smaller downloads, with every drawing at the same size and in the same place.

## [2026.12.22.7] - 2026-12-22

Deployed 18:30 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51062526232/attempts/1)).

### Changed

- The weight chart on the slings and crossbodies page now matches the backpacks chart. Colour shows the fabric and shape
  shows the kind of build. Hover, tap or pick a bag to see its fabrics and weights, and the page's filters fade the bags
  that do not match.
- On the backpacks and slings charts, a fabric that two builds share at the same weight is listed once.
- Where a bag's builds share a weight in different fabrics, its mark on those charts is split between the fabric colours.

### Fixed

- Filtering the backpacks list no longer pushes its weight chart or bag picker down, and "Clear filters" has a small gap
  before it.
- In dark mode, the picture shown before the weight chart loads now uses the same colours as its key.

## [2026.12.22.6] - 2026-12-22

Deployed 18:07 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51058015270/attempts/1)).

The build drops an unused switch for bag pages without photos and still stops when such a page's stylesheet has no rules for its drawing panel.

The changelog gains releases 2026.12.21.26 to 2026.12.22.5.

The browser tests are divided again between their five parallel jobs, by times measured on
22 December 2026, so the jobs take about equal time. Every test still runs once.

### Changed

- Changes to the airline summary no longer make returning readers download the bag pages’ and lists’ scripts again.

## [2026.12.22.5] - 2026-12-22

Deployed 15:19 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51025045026/attempts/1)).

The slings list tests wait for the right bags to show, not just the right number of them, and the test that opens every bag page runs in four parts so that it finishes in time.

### Added

- Added 9 bags with sizes, weights and sources: the ALPAKA Flight Satchel and Flight Sling Pro, and the Aer Day Sling 4, Pro Sling, City Sling 3, Travel Sling 2, Street Sling, Go Sling 2 and Go Pack 2.

### Changed

- The nylon guide now covers CORDURA's recycled re/cor nylon and the crinkle nylon Aer uses in its Go bags. The polyester guide explains where polyester appears in laminates and linings.

## [2026.12.22.4] - 2026-12-22

Deployed 13:07 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/51000431794/attempts/1)).

No change to the site. The airline fit download is about 2.5 KB smaller after compression.

## [2026.12.22.3] - 2026-12-22

Deployed 11:58 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50989472488/attempts/1)).

The weight chart's second try at loading its script no longer adds a query string to the address, which the check run after each deploy refused.

### Changed

- The text above the backpacks weight chart is a little wider on large screens, so its weight ranges take 2 lines in both metric and imperial.

## [2026.12.22.2] - 2026-12-22

Deployed 11:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50987374851/attempts/1)).

The build can now split a combined list, such as slings and crossbodies, into numbered pages with a
comparison page of its own once it passes 20 bags. No list is that long yet.

### Changed

- On phones, the drawings on the slings list are about 10% smaller at their smallest size. Every sling still shares one scale.

## [2026.12.22.1] - 2026-12-22

Deployed 10:12 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50973302549/attempts/1)).

On pull requests and pushes to `main`, page performance is scored without blocking time, which the speed check measures.

A bag's size can now show the maker's own centimetres and inches when one side is rounded to a whole centimetre and another is not.

### Changed

- The backpack weight chart fits a phone’s width and follows the list filters. Colours show fabrics. Some names appear only when you choose a backpack. Tap a mark, hover over it or choose a name from the list to see fabrics and weights. Tap again to see nearby backpacks.

## [2026.12.21.30] - 2026-12-21

Deployed 21:41 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50841388473/attempts/1)).

### Changed

- The dashed weight-for-volume lines on the slings and pouches charts are spaced evenly, in metric and imperial, and
  every line has its own label.

## [2026.12.21.29] - 2026-12-21

Deployed 20:57 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50832702642/attempts/1)).

### Added

- Added 6 bags, each with line drawings of the outside and the inside, sizes, weights and links to the maker: the ALPAKA Flight Tote M and L, the ALPAKA Flight Sling 1L and 2L, and the NIID NEO N1L and N2.

## [2026.12.21.28] - 2026-12-21

Deployed 20:24 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50825905564/attempts/1)).

The browser check that compares every served drawing with its source runs in six parts, so it stays
within its time limit as bags are added.

### Added

- Added 5 pouches, each with line drawings of the outside and the open compartments, sizes, weights and links to the maker: the EVERGOODS Civic Access Pouch 0.5L, 1L and 2L, and the ALPAKA Flight Pouch and Flight Pouch Pro.

## [2026.12.21.27] - 2026-12-21

Deployed 19:50 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50819353600/attempts/1)).

No change to the site. Once pouches are listed, the home page shows its four bag counts in one column on a small screen
with very large text, so the page does not scroll sideways.

## [2026.12.21.26] - 2026-12-21

Deployed 19:09 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50811100031/attempts/1)).

The changelog gains releases 2026.12.21.24 and 2026.12.21.25.

A quick test now refuses a line drawing whose frame is not in whole numbers, which used to surface only in the slow browser tests.

### Added

- Added 7 EVERGOODS bag pages, each with line drawings, sizes, weights and links to the maker: the Civic Half Zip 22L and 26L, the Civic Panel Loader 16L and 24L, the Civic Travel Bag 20L and 35L, and the Mountain Panel Loader 22L.
- Added feature lines to the Almond Oak 25L V1, the Fyro Citta Sling 1L and 3L, the Aer Sling Bag 3 and the Moment Everything Sling 4L.

## [2026.12.21.25] - 2026-12-21

Deployed 18:10 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50801813472/attempts/1)).

No change to the site. Two backpacks that go live next have front straps that hang far below the body, so the list pages now leave room for straps like theirs above the width line.

## [2026.12.21.24] - 2026-12-21

Deployed 18:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50800322287/attempts/1)).

A crowded weight chart now tries more heights before it leaves its names off.

A bag can now have front, back and three-quarter drawings without a side drawing.

A bag page can now show up to three labelled drawings of its open compartments.

The changelog gains releases 2026.12.21.22 and 2026.12.21.23.

The weight chart now starts at zero for very small bags, and draws fewer density lines for pouches.

### Changed

- The backpack weight chart now labels the Almond Oak Travel Backpack V1 with its maker, like the V2.

## [2026.12.21.23] - 2026-12-21

Deployed 16:41 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50786822455/attempts/1)).

The slowest unit tests for the backpack list and the drawings build their large fixtures once and
no longer repeat work that their checks never read, so they stay within their time limit on a busy machine.

### Changed

- In the airline list on each bag page, airlines marked "Undated" now show size and weight results from their earlier
  figures, and the four airline bars count them.

## [2026.12.21.22] - 2026-12-21

Deployed 14:52 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50767950391/attempts/1)).

The changelog gains releases 2026.12.21.18 to 2026.12.21.21.

### Changed

- The home page shows how many backpacks, slings and bags the site lists, under the sub-title. Each number links to its
  list and matches the total shown there.

### Removed

- The Slings and All bags buttons on the home page. The new numbers link to both lists.

## [2026.12.21.21] - 2026-12-21

Deployed 13:29 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50754985085/attempts/1)).

No change to the site. The list of UHMWPE backpacks has a stylesheet of its own, as the list of slings has, so adding the
19th and 20th bag no longer stops the build.

## [2026.12.21.20] - 2026-12-21

Deployed 13:03 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50751399973/attempts/1)).

### Changed

- In the comparison tables and each bag's Versions table, a star now marks a converted figure, with one short note
  beside the table. The star also marks a price converted to dollars.
- The comparison tables give fabric names more room, so rows are shorter. Columns keep their widths when you sort or
  filter.

### Fixed

- On a phone, the fabric guide's long table notes are no longer squeezed into a narrow column.

## [2026.12.21.19] - 2026-12-21

Deployed 12:52 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50749936322/attempts/1)).

### Changed

- On the list of all backpacks, the weight against volume chart is on the first page. Page 2 of that list, opened directly or reloaded, has a "Chart on page 1" link in its place, on screen and in print.

## [2026.12.21.18] - 2026-12-21

Deployed 11:57 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50742138979/attempts/1)).

The changelog gains releases 2026.12.21.7 to 2026.12.21.17.

### Fixed

- The versions switch on a bag page stays still while the page loads on a slow connection.

## [2026.12.21.17] - 2026-12-21

Deployed 11:16 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50736906300/attempts/1)).

The Pouches list appears once the first pouch is added.

### Fixed

- On the slings chart, the Momentum Sling's line no longer runs between the A4U Sling 2.0's line and its name.

## [2026.12.21.16] - 2026-12-21

Deployed 10:55 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50734396021/attempts/1)).

### Changed

- The Almond Oak V1 is described as "A sleek, lightweight, expandable pack for one-bag travel."

## [2026.12.21.15] - 2026-12-21

Deployed 10:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50733244007/attempts/1)).

### Added

- Bag pages name a bag's base fabric after its shell fabric, in the Fabric tile and the Versions table: for example
  "X-Pac X21 · X-Pac X42 base" on the Rework Gear Toshi packs and "ULTRA 200X · ECOPAK EPLX840 base" on the CTactical
  CT15 and CT21.

### Changed

- The Canvas fabric card on the backpacks page covers both waxed canvases from Halley Stevensons: CTactical's P400
  Alchemy and EVERGOODS' P400 Wax C4X.

## [2026.12.21.14] - 2026-12-21

Deployed 09:48 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50726464265/attempts/1)).

No change to the site. The main backpack list, its numbered pages and its comparison page load less CSS. Measurement labels use less markup.

## [2026.12.21.13] - 2026-12-21

Deployed 09:27 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50723955041/attempts/1)).

### Added

- Added 5 bag pages, each with line drawings, sizes, weights and links to the maker: the Fyro Citta Sling 1L and Citta Sling 3L, the Aer Sling Bag 3, the Moment Everything Sling 4L, and the first-generation Almond Oak Travel Backpack, which is no longer made.

### Changed

- The Matador × Carryology EDX Lite now names its second fabric, 70D Robic, beside its X-Pac VX07, and the Scarters Terminal Backpack T2 names its Mindful Microfibre beside its Everlast Nylon.
- Matador no longer makes the original EDX, the EDX Lite or the EDX ULTRA. Each version links to Matador's archived product page.
- The Matador × Pack Hacker ReFraction Pro is a limited edition.
- The Fyro Levo 36L is now in the Ultralight class.
- The ALPAKA Momentum Sling is now in the Structured class.

### Fixed

- The Aer City Pack 2 X-Pac now shows Aer's own weight in pounds (2.28 lb).
- Corrected the spelling of ECOPAK EPLX840.

## [2026.12.21.12] - 2026-12-21

Deployed 09:03 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50721319876/attempts/1)).

The browser test that sorts a list by price now also checks that bags with no price come after
every priced bag. The test of the fabric introduction on the backpack listings has a title that says the stillness check
runs on the UHMWPE backpacks list only.

### Changed

- The slings chart spaces out its dashed lines above 100 g/L. They now step by 20 (120, 140 and so on) where they stepped by 10. Lines at 100 g/L and below stay 10 apart, and the litres per pound lines are the same.

## [2026.12.21.11] - 2026-12-21

Deployed 08:14 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50715626017/attempts/1)).

### Changed

- A price set in another currency now appears as its rounded dollar figure at the top of a list and in the comparison
  table, so the backpacks list has one price range in dollars. The bag's card and page still show both, such as
  "₹15,990 (about $170)".
- The best and weakest price marks in the comparison table now count those rounded dollar figures too.

## [2026.12.21.10] - 2026-12-21

Deployed 08:00 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50714026269/attempts/1)).

### Fixed

- On the slings page, choosing a Type keeps the other bag links in the jump list where they were. The link of a bag the
  Type hides leaves its space empty, so the list keeps its height and the page below it no longer moves.

## [2026.12.21.9] - 2026-12-21

Deployed 07:07 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50708128913/attempts/1)).

The deploy guide now says the live size check retries a timed-out request within its 90 s window.

The live size check's timing test and the size-budgets test now take their page list from the
build's own page list, so they count every page the site emits, the home page, the directory, the listings and the
journal included, and the size-budgets test holds each page to the HTML budget of its route type in
`packages/deploy/route-budgets.json`.

### Added

- Limited-run bags now say "Limited edition" on their cards, their bag pages and the bags directory. A limited run
  that is also discontinued says both.

## [2026.12.21.8] - 2026-12-21

Deployed 06:20 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50702864882/attempts/1)).

The bag data schema refuses an empty place of manufacture, as the build already did.

### Fixed

- On wide bags' pages, the three-quarter drawing is drawn at its intended height, no longer slightly taller.

## [2026.12.21.7] - 2026-12-21

Deployed 05:51 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50699630722/attempts/1)).

On the weight charts, two bags whose marks are drawn over each other now get their names in separate rows rather than side by side in one row. On a bag page with two rows of drawings, the ¾ view now also counts the room left under the back for a strap or loop hanging below it, so it stands as tall as the back's row. No chart or bag page on the site has such a pair or loop today, so every page keeps its layout.

The changelog gains releases 2026.12.20.1 to 2026.12.21.6.

### Changed

- The weight against volume charts gain dashed lines past their heaviest and lightest bags, in grams per litre and in litres per pound. The backpack charts gain 70 and 75 g/L and 6 L/lb, and the slings chart gains 140 g/L.

## [2026.12.21.6] - 2026-12-21

Deployed 04:46 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50692991968/attempts/1)).

### Changed

- The Tortuga Superlite Daily lists its printed size of 45 x 27 x 17 cm and 18 x 10.5 x 7 in.

## [2026.12.21.5] - 2026-12-21

Deployed 04:22 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50690597801/attempts/1)).

### Added

- Backpack, sling and other bag lists show how each version compares with airline size and weight limits for carry-ons and personal items.

## [2026.12.21.4] - 2026-12-21

Deployed 03:54 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50687720660/attempts/1)).

A bag whose maker prints its size in both inches and whole centimetres can now show both as printed, even when rounding puts them slightly apart.

A build can now list a second fabric beside its shell fabric (`fabric.secondary`): it shows
after the shell grades on the Fabric tile and in the Versions table, and does not count for the fabric class, filters,
chart or UHMWPE list. No bag uses it yet.

### Changed

- The backpack, UHMWPE, slings, comparison and All bags lists download less script on a first visit and respond faster when filtering. The pages look and work the same.

## [2026.12.21.3] - 2026-12-21

Deployed 02:40 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50679825310/attempts/1)).

A new sharing image whose compressed data happens to look like an email address is compressed again with the same pixels, so it passes the deploy check.

### Added

- The Aer Day Sling 4 Max now lists its CORDURA and X-Pac versions beside Ultra, and the Able Carry Core Sling Plus its ripstop and X-Pac versions beside ULTRA.
- The Able Carry Max EDC now lists its ripstop version, and the Rework Toshi Pack 20L, Toshi Pack 25L and Toshi Sling 6L their 840D nylon versions.
- Each version has its own weight, price and link to the maker's page.

### Changed

- The Able Carry Core Sling Plus has a new description that fits all three of its versions.

## [2026.12.21.2] - 2026-12-21

Deployed 01:28 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50672080012/attempts/1)).

### Added

- The ULA Dragonfly 30L now lists its two Robic nylon versions, the Dragonfly 36L its Robic nylon and X-Pac versions, and the Cicada its X-Pac version, each with its own weight, price and link to ULA's page.
- The Ctactical CT21 Plus now covers CORDURA, ROBIC, ECOPAK, waxed canvas, Rough Tex and Soft Stuff nylon versions beside ULTRA, each with its own weight, price and features.

### Changed

- Four points about one fabric or version now show only when that version is chosen: the feel of ULTRA on the Aer City Pack 2 and City Pack Pro 2 24L, ULTRA in rain on the Ctactical CT15 Plus, and the EWP bottle pockets on the ULA Cicada.
- The ULA ULTRA versions carry the fabric in their names: "ULTRA", "ULTRA Patchless", "ULTRA EWP" and "ULTRA Muse EWP".
- Points about ULTRA fabric, or about the weight of an ULTRA version, show only on the ULA versions they describe.
- Bag pages, the All bags directory and the home page download less script on a first visit. The pages look and work the same.

## [2026.12.21.1] - 2026-12-21

Deployed 01:04 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50669747334/attempts/1)).

No change to the site. A bag's shop link can now name the version it opens on, for Rework Gear's shop.

Tests now check bag styles, chart marks, sling listings and fabric notes against the catalogue and sample bags.

A bag whose lightest version has no photo will open on its lightest version with one.

The data check's own tests for bag versions, version-specific pros and cons, and photos now use a small made-up catalogue, so adding or changing a real bag no longer affects them.

Bag pages share more stylesheet rules so that adding versions takes less room in the security header. The size report shows the header length and hash counts.

The browser tests for bag versions, drawings, photos, spec ranges and the comparison key now pick the bag they check from the catalogue, or use a made-up one, instead of naming a real bag and its figures.

## [2026.12.20.8] - 2026-12-20

Deployed 20:57 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50643216622/attempts/1)).

### Added

- The Matador EDX page now has photos of the X-Pac and Lite versions from Carryology.

## [2026.12.20.7] - 2026-12-20

Deployed 20:27 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50640018266/attempts/1)).

### Changed

- On the Matador EDX page, the two drawbacks from a review of the X-Pac version now show only when that version is chosen.

## [2026.12.20.6] - 2026-12-20

Deployed 20:17 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50638914323/attempts/1)).

The data check's own test for version-specific pros and cons now reads every version of the bag it uses, so it keeps working when that bag gains versions.

### Added

- The Ctactical CT15 Lite, CT15 Plus and CT21 Lite pages now cover CORDURA, ROBIC, ECOPAK and waxed canvas versions beside ULTRA, each with its own weight, price and features. The CT15 Plus also comes in Rough Tex and Soft Stuff nylon.

## [2026.12.20.5] - 2026-12-20

Deployed 19:52 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50636239815/attempts/1)).

Bag detail pages now have a 16,000-byte compressed HTML budget, and list pages now have a 39,999-byte compressed HTML budget (keeping 20 full cards in HTML); every other page type keeps its existing limit.

### Changed

- A bag’s strengths and drawbacks can now change when you choose a different version on its page or listing card.
- The airline check now says that a cabin bag on ITA Airways is paid for on the Basic fare, which includes only a small personal item.

## [2026.12.20.4] - 2026-12-20

Deployed 18:31 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50627919042/attempts/1)).

The browser tests no longer rely on the Matador EDX having one version: the checks that need a bag with one version and its own photos now open the Tortuga Superlite Backpack, and the size checks on the UHMWPE listing read the versions that listing shows.

The home page can show the Matador EDX as its Lite version once that version is listed.

### Added

- The Matador x Carryology EDX page now covers all three runs: the first in X-Pac, the lighter EDX Lite, and the current ULTRA version, each with its own weight, price and features.

## [2026.12.20.3] - 2026-12-20

Deployed 04:05 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50547999649/attempts/2)). A redeploy of the same commit as 2026.12.20.2; no change to the site.

## [2026.12.20.2] - 2026-12-20

Deployed 04:05 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50547999649/attempts/1)).

No change to the site. The weight chart now keeps its names when bags gain several fabric versions: it counts a bag
once when it looks for room, however many versions the bag has, and grows taller when the usual height has no room.

Bag pages send fewer bytes by leaving out unused styles and script code.

## [2026.12.20.1] - 2026-12-20

Deployed 03:25 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50544173427/attempts/1)).

This adds releases 2026.12.19.19 to 2026.12.19.25 to the changelog.

Bags with five or more versions no longer trip a build check by mistake.

### Added

- The Matador x Carryology EDX page compares the ULTRA version with the earlier X-Pac one.

## [2026.12.19.25] - 2026-12-19

Deployed 23:32 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50520393023/attempts/1)).

Two tests no longer depend on how many versions a bag has, and a slow drawing test is split in three.

Bags with a canvas version can now be listed.

### Added

- The Evergoods Civic Travel Bag 26L now lists its nylon, X-Pac and waxed canvas versions beside the ULTRA one, each with its own weight, price and link to the maker's page.

### Changed

- Reviews on the Evergoods Civic Travel Bag 26L say which version was reviewed.
- The description of the Evergoods Civic Travel Bag 26L now fits every version, not only the ULTRA one.

## [2026.12.19.24] - 2026-12-19

Deployed 22:43 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50515288587/attempts/1)).

### Fixed

- The ULA Cicada no longer lists 15.5″ as a laptop size: ULA gives that figure as the width of the laptop sleeve.

## [2026.12.19.23] - 2026-12-19

Deployed 22:06 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50511395357/attempts/1)).

### Fixed

- The "Maker says" lists of the Aer City Pack 2, City Pack Pro 2 20L and 24L and Travel Pack 4 35L now show on every fabric version.

## [2026.12.19.22] - 2026-12-19

Deployed 21:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50508013113/attempts/1)).

The build works out a long list's weight chart once instead of again for each of its pages.

### Added

- The Aer City Pack Pro 2 20L and 24L now list their CORDURA nylon and X-Pac versions beside the ULTRA ones, and the 24L its ECOPAK version too, each with its own weight, price, features and link to Aer's page.
- Every version of the Aer City Pack Pro 2 24L now says that its laptop has its own compartment.

### Changed

- The Aer City Pack Pro 2 24L's For and Against lists now cover its side pockets, in place of two lines that were only about the ULTRA version.

## [2026.12.19.21] - 2026-12-19

Deployed 21:11 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50505810299/attempts/1)).

The backpack chart now tries a second spacing for bag names when the first leaves no room, and the fabric cards have an ECOPAK entry that appears once a listed bag uses that fabric.

A bag version whose country of manufacture no source states can now be listed beside versions with a known one; the page leaves the row out for that version.

### Added

- Every version of the Aer Travel Pack 4 28L now says that its laptop has its own compartment.

### Fixed

- The CORDURA and X-Pac versions of the Aer City Pack 2, Travel Pack 4 28L and Travel Pack 4 35L now list the features they share with the ULTRA version: laptop size, bottle pockets, hidden tracker pocket and luggage pass-through, and on the Travel Packs the frame sheet, load lifters and hip-belt attachment points.
- Those versions now list their zips too: waterproof YKK zips on the X-Pac versions, YKK zips on the CORDURA ones.

## [2026.12.19.20] - 2026-12-19

Deployed 20:25 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50501169762/attempts/1)).

### Added

- The Aer City Pack 2, Travel Pack 4 28L and Travel Pack 4 35L now list their CORDURA nylon and X-Pac versions beside the Ultra ones, each with its own weight, price and link to Aer's page.

## [2026.12.19.19] - 2026-12-19

Deployed 20:04 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50499132125/attempts/1)).

This adds releases 2026.12.19.3 to 2026.12.19.18 to the changelog.

### Fixed

- On the backpack lists, the chart and fabric notes no longer move down as the last bag above them is drawn.

## [2026.12.19.18] - 2026-12-19

Deployed 19:08 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50493555370/attempts/1)).

The check that measures every live page after a deploy now asks for 16 pages at once instead of 8, so it has room for more bags within the same time limits.

### Added

- ALPAKA's Momentum Sling and Momentum Duffel, each with four line drawings, its specifications and links to ALPAKA's page and Pack Hacker's review.

## [2026.12.19.17] - 2026-12-19

Deployed 18:14 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50488442678/attempts/1)).

The chart's browser tests now keep waiting when a redraw cancels an animation, instead of stopping with an error.

### Added

- The Scarters Terminal T2 Backpack, a nylon travel backpack, with four line drawings, its specifications and links to the maker's pages.

## [2026.12.19.16] - 2026-12-19

Deployed 17:46 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50485722581/attempts/1)).

The backpack chart keeps bag names visible when several bags have similar weights and volumes.

### Changed

- ALPAKA's Momentum Backpack is now listed as Ultralight instead of Packable, in the filters, the weight chart and on its own page. Its description no longer calls it packable.

## [2026.12.19.15] - 2026-12-19

Deployed 17:24 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50483781922/attempts/1)).

### Changed

- Prices in other currencies now include a US dollar estimate rounded to the nearest $10. Lists with several currencies use that estimate to sort by price.

## [2026.12.19.14] - 2026-12-19

Deployed 17:07 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50482037111/attempts/1)).

### Added

- Bag pages show how each version compares with 198 airlines’ carry-on and personal item limits. Search for an airline or choose a region to see size and weight limits and links to the rules.

## [2026.12.19.13] - 2026-12-19

Deployed 16:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50480373907/attempts/1)).

The deploy gate accepts the two airline fit files that bag pages will load, and the slings test follows the 100 px minimum drawing height.

### Added

- The tomtoc Explorer-T21 Sling Bag S, in recycled polyester and X-Pac, with four line drawings, its specifications and links to the maker's pages.

## [2026.12.19.12] - 2026-12-19

Deployed 15:29 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50472953233/attempts/1)).

Routine airline updates now have a separate preparation and review process.

Records for 62 airlines were checked again, and their limits are the same.

Records for eight airlines were brought up to date. Mokulele Airlines now lists its size and weight limits under the personal item, as the airline does.

The daily airline check now reads sizes that give both units after each number, such as 40 cm/15 in x 30 cm/11 in x 20 cm/7 in.

### Changed

- Short slings can now be drawn at the same scale as the other slings, and sling drawings on phone-width lists can be a little smaller.

### Fixed

- On a bag page, the width line and its label sit below a strap that hangs under the bag, instead of crossing it.

## [2026.12.19.11] - 2026-12-19

Deployed 14:21 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50466918833/attempts/1)).

### Added

- The Mokobara Briefcase, a nylon laptop briefcase, with four line drawings, its specifications and links to the maker's page.

## [2026.12.19.10] - 2026-12-19

Deployed 14:10 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50466020130/attempts/1)).

The build prepares two shared files for airline size and weight comparisons.

Bag pages load the photo viewer styles when a reader first opens a photo or drawing.

### Fixed

- Pressing an arrow key several times while a photo opens now moves by every press.

## [2026.12.19.9] - 2026-12-19

Deployed 12:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50458507927/attempts/1)).

### Changed

- When you filter backpacks, each card starts on the lightest matching version. Sorting uses that version too. On the UHMWPE page, the comparison table shows that version's figures in place of the full range, and keeps them while you look at others on the card.

## [2026.12.19.8] - 2026-12-19

Deployed 12:35 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50457364590/attempts/1)).

The check after each deploy now judges a page's blocking time on the middle of its three loads, so one slow load no longer fails it.

### Added

- The original Scarters Terminal Backpack's page now has ten photos, from the front pockets to the detached sling, and a fifth line drawing of its open tech compartment.

## [2026.12.19.7] - 2026-12-19

Deployed 12:04 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50454434052/attempts/1)).

No change to the site. The comparison table can now display one matching version when filters supply a selection.

## [2026.12.19.6] - 2026-12-19

Deployed 11:40 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50452363475/attempts/1)).

### Changed

- When you filter the Bags directory, a bag with several versions shows the volumes and weights of only the versions that match, and sorting ranks it by the lightest of them.

## [2026.12.19.5] - 2026-12-19

Deployed 11:28 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50451271307/attempts/1)).

### Added

- The original Scarters Terminal Backpack, a discontinued bag, with four line drawings, its specifications and a link to its archived product page.

## [2026.12.19.4] - 2026-12-19

Deployed 10:58 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50448515330/attempts/1)).

No change to the site. The large-list filter script drops the branches used only by the directory and combined listings, reducing its Brotli 4 bundle by 273 B.

## [2026.12.19.3] - 2026-12-19

Deployed 10:49 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50447723151/attempts/1)).

No change to the site. The weight chart looks longer for room for its names when one more bag joins a crowded part of it,
so it keeps every name. The data checks expect a price and a product page only from bags still on sale.

The changelog records the releases of 18 December and the early hours of 19 December.

Bag entries can now credit photos taken by Carry Journal.

Bag pages can show a labelled drawing of an open compartment below the scale drawings, or beside them in the phone photo strip.

## [2026.12.19.2] - 2026-12-19

Deployed 01:00 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50370862186/attempts/1)).

### Changed

- The Able Carry Daybreaker 2 now shows both its bottle pockets: 1 external, 1 internal.

## [2026.12.19.1] - 2026-12-19

Deployed 00:38 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50367027259/attempts/1)).

Bag cards can now show one external and one internal bottle pocket together.

A browser test now waits for the photo viewer to finish closing before it opens another address.

### Changed

- The About page clarifies that each card with a price gives the date it was checked.

## [2026.12.18.13] - 2026-12-18

Deployed 23:00 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50349218081/attempts/1)).

Bag pages can show an approved drawing of the bag packed in a separate row below the scale drawings.

The check of live page sizes after a deploy now asks again for a page whose reply timed out, for up to 90 seconds, instead of failing at once.

### Added

- A drawing of each ALPAKA Pivot bag packed into its sling, and a For point on the Pivot Duffel 28L about its materials.

### Changed

- Pitch credits now show the publisher’s full name.
- Backpack pages now show the same weight rank as the Backpacks list. The UHMWPE list ranks UHMWPE backpacks separately, and the Slings list shows no rank.

## [2026.12.18.12] - 2026-12-18

Deployed 21:36 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50332997567/attempts/1)).

Bag pages now support packed size, packed weight with the cord and shoulder strap length in both unit systems.

The chart test checks whether a line that joins a name to its dot crosses the area of another name.

### Added

- Three ALPAKA bags that fold into their own sling: the Pivot Backpack 18L, the Pivot Duffel 28L and the Pivot Tote 28L, each with four line drawings, its packed size and weight, and a link to its Kickstarter page.

## [2026.12.18.11] - 2026-12-18

Deployed 19:26 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50308821645/attempts/1)).

The changelog records the 18 December fixes made after the launch.

The browser test for scrolling after Back now reads the scroll position from the backpack list, even when the previous page finishes loading late.

A bag's one-line description can cite any public source on file, credited by that source's own name.

### Fixed

- On an iPhone, opening or closing a full-screen photo by tapping no longer draws an orange box around it.

## [2026.12.18.10] - 2026-12-18

Deployed 15:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50273613421/attempts/1)).

### Fixed

- Going Back while a photo fills the screen now closes the photo and keeps you on the bag's page.
- Closing a full-screen photo now returns you to the last photo you viewed, not the one you opened first.

## [2026.12.18.9] - 2026-12-18

Deployed 15:28 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50270710550/attempts/1)).

### Fixed

- If you read the site in imperial units, the units switch at the top shows Imperial as soon as a page opens, instead of showing Metric for a moment first.
- Choosing a filter on the backpack lists and the list of all bags no longer moves the button you pressed out from under your finger. The volume filter now comes first among the filter buttons.

## [2026.12.18.8] - 2026-12-18

Deployed 15:16 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50268406635/attempts/1)).

The changelog records the releases up to the launch on 18 December.

### Changed

- A shared link to a journal post shows the first bag the post links to. "What I look for in a sling" shows a sling.

## [2026.12.18.7] - 2026-12-18

Deployed 14:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50261216588/attempts/2)).

### Added

- The journal opens with its first post, "What I look for in a sling". The menu has a Journal link, and the home page shows the latest post.

## [2026.12.18.6] - 2026-12-18

Deployed 13:03 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50248449797/attempts/1)).

### Added

- The bag lists have an Axodyne button in the fabric filter, for the ALPAKA Momentum.

## [2026.12.18.5] - 2026-12-18

Deployed 09:08 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50218015788/attempts/1)).

### Fixed

- Screen readers name each source link on the fabric notes page as "source" and its number again.

## [2026.12.18.4] - 2026-12-18

Deployed 08:59 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50216814793/attempts/1)).

### Changed

- The introduction to the fabric notes page is shorter.

## [2026.12.18.3] - 2026-12-18

Deployed 07:39 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50206388951/attempts/1)).

No change to the site. The size check now covers every built stylesheet and script and adds a 100-byte Brotli margin to match live edge compression.

Fabric note pages drop unused stylesheet rules and redundant markup so the ULTRA page keeps room under its page size limit.

## [2026.12.18.2] - 2026-12-18

Deployed 06:52 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50199783837/attempts/1)).

Each public deployment now waits for the checks on its exact commit to pass.
The deployment guide explains how the owner can restore a previous version.

The live speed check now warns when one of three loads takes 500 ms or more and fails
when two or more do. Lighthouse reports missing responses, unexpected HTTP statuses and file differences separately.

### Fixed

- Going Back from a backpack now returns you to the same spot in the list and keeps your volume range in the filter fields.

## [2026.12.18.1] - 2026-12-18

Deployed 02:09 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50152225795/attempts/1)).

No change to the site. Records releases 2026.12.16.10 to 2026.12.17.17 in the changelog.

The fabric notes index uses less space for source links so the Journal menu fits within the page size limit.

## [2026.12.17.17] - 2026-12-17

Deployed 21:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50089430690/attempts/1)).

### Added

- Compare slings and crossbodies by weight, volume and fabric. Choose a type to share a filtered list.

### Fixed

- On the weight-against-volume charts, two bags at nearly the same volume and weight sit side by side, so neither mark hides the other.

## [2026.12.17.16] - 2026-12-17

Deployed 20:26 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50081325028/attempts/1)).

### Changed

- Old links to UHMWPE backpacks now open [the UHMWPE backpack list](/backpacks/uhmwpe).
- The ULTRA fabric card names every backpack that uses it.
- Backpack lists say when the front and side drawings share one height scale.

## [2026.12.17.15] - 2026-12-17

Deployed 18:30 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50058535731/attempts/1)).

### Added

- On both backpack lists, filter by one or more makers and by kind of pack. Reset filters keeps your sort order.
- Sort backpacks by price, grams per litre or fabric name.

## [2026.12.17.14] - 2026-12-17

Deployed 17:21 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50045981862/attempts/1)).

Preview and performance checks cover the combined listing when present.

### Added

- Six backpacks with measurements and four drawings each: the Able Carry Daybreaker 2 25L and Max EDC, the DSPTCH
  Daypack, the Matador 18L Personal Item Travel Pack, the Matador x Pack Hacker ReFraction Pro Packable Backpack and the
  Rework Toshi Pack 20L V2.

## [2026.12.17.13] - 2026-12-17

Deployed 16:22 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50035714453/attempts/1)).

### Added

- A Slings link on the home page and in the footer, leading to the slings on the bags page.

### Fixed

- Backpack names stay on the weight and volume chart when many bags sit close together in one area.

## [2026.12.17.12] - 2026-12-17

Deployed 15:37 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50027715567/attempts/1)).

### Changed

- The fabric guide explains cotton canvas, duck numbers and wax finishes. You can compare the weight of waxed canvas with coated nylon and X-Pac.

## [2026.12.17.11] - 2026-12-17

Deployed 14:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50018192416/attempts/1)).

### Added

- The home page's list of what bags are made of has Canvas under "Woven and coated", linking to its fabric note.
- The Learn page links each fabric note, from nylon to canvas, under Fabric notes.

## [2026.12.17.10] - 2026-12-17

Deployed 14:25 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50014826748/attempts/1)).

### Changed

- The weight and volume chart on the backpacks page names the Almond Oak bag "Almond Oak Travel Backpack V2". Its page, card and table row keep the name "Travel Backpack V2 25L".

### Fixed

- Backpack names sit closer to their dots on the weight and volume chart. Short lines connect names to dots where space is tight.
- When names would overlap, a table below the chart lists each bag’s volume and weight.

## [2026.12.17.9] - 2026-12-17

Deployed 13:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50007938830/attempts/1)).

### Changed

- The weight-against-volume chart on the backpack pages draws a 65 g/L density line above the heaviest backpacks. In
  imperial, the 7 L/lb line already sits above them.

## [2026.12.17.8] - 2026-12-17

Deployed 13:22 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50004384177/attempts/1)).

### Fixed

- On a wide screen, the fabric cards on the backpack listings now share their row evenly, with no empty space beside them.

## [2026.12.17.7] - 2026-12-17

Deployed 13:01 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50001269782/attempts/1)).

### Fixed

- The Core Sling Plus page now describes the UltraStretch pocket and links to Able Carry’s description of the fabric.
- The Bellroy × Carryology Essentials Sling page now says that the slider on the rear pocket zip locks in place.

## [2026.12.17.6] - 2026-12-17

Deployed 12:53 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/50000051376/attempts/1)).

### Added

- Seven backpacks with measurements and four drawings each, including the Fyro Levo 36L and Tenax 22L, Pioneer Carry Panda Pack, Boundary Supply Errant Pro X-Pac 30L, Almond Oak 25L V2, Matador 24L Adventure Pack and Rework Toshi Pack 25L V2.
- On backpack listing cards, the Fyro Levo 36L drawings are slightly smaller so the back and ¾ views fit side by side.
  The ¾ view is scaled to look the same size as the front.

## [2026.12.17.5] - 2026-12-17

Deployed 12:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49998794637/attempts/1)).

The live size check after each deploy now asks for eight pages at once instead of four. With
the first-wave backpacks (108 live size requests), a round in which every reply is slow takes 56 seconds instead of
108, so a second round still starts inside the 90-second window and the run stays inside the step's 4 minutes.

### Fixed

- The fabric introduction on the backpack listings no longer jumps while a slow connection is still loading it.

## [2026.12.17.4] - 2026-12-17

Deployed 11:07 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49985061808/attempts/1)).

The data validator now accepts two figures a maker prints (pounds and grams, inches and
centimetres) up to 3% apart, the same limit the publish step and `docs/units.md` already use.

### Fixed

- The page no longer moves when the weight against volume chart comes into view, at any screen width, including on a
  list long enough to make the chart taller.
- On a phone, a weight range in the comparison can run onto a second line after its dash when the table needs the
  room, so the Weight column stays in view beside Model, Fabric and Volume.
- On a backpack list split into numbered pages, the first card's drawings load before the others, as they do on a
  shorter list.

## [2026.12.17.3] - 2026-12-17

Deployed 04:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49921630919/attempts/1)).

### Added

- Backpack pages show a Nylon fabric card when a listed bag is nylon.
- Four slings and one crossbody now have specs and four drawings each. They are the Bellroy Carryology Essentials Sling, Pioneer Carry A4U Sling 2.0, Aer Day Sling 4 Max, Able Carry Core Sling Plus and Rework Gear Toshi Sling 6L V2.

### Changed

- A bag whose back and ¾ drawings are too wide for the shared drawing scale can be drawn a little smaller on the
  backpack pages, with its ¾ drawing sized to match its other drawings, so the other bags' drawings keep their size. Its
  dimension lines match its drawings.

## [2026.12.17.2] - 2026-12-17

Deployed 02:43 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49906062841/attempts/1)).

No change to the site. Backpack listing pages use less data to load.

## [2026.12.17.1] - 2026-12-17

Deployed 01:40 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49893346736/attempts/1)).

### Fixed

- With larger text on a phone, a bag page's drawings now shrink together to fit the panel, so no view is squeezed out
  of scale.

## [2026.12.16.14] - 2026-12-16

Deployed 22:57 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49859088999/attempts/1)).

A build test now expects cards and table rows on /backpacks for backpacks only, so bags of other types can be imported.

### Added

- The Mission Workshop Meridian LS 28L in X-Pac VX21, with measurements and 4 line drawings.

### Changed

- The ULA Dragonfly 30L front drawing no longer carries empty space above the bag.

## [2026.12.16.13] - 2026-12-16

Deployed 22:16 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49850045650/attempts/1)).

### Fixed

- Every drawing on the bag and backpack pages is drawn within half a pixel of its true height, so the front, side and back bodies line up and stand on one base line, tall narrow drawings included.
- The back view's height line stands on the bag's base line wherever the back is drawn at a different scale from the front.

## [2026.12.16.12] - 2026-12-16

Deployed 19:10 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49809901299/attempts/1)).

/backpacks has an X-Pac fabric card, shown once a listed bag uses an X-Pac grade, and the UHMWPE pages show only the UHMWPE fabric cards. Chart names stay clear of other bags' leader lines.

### Changed

- The two ULTRA fabric cards are now one, ULTRA X / ULTRA TX, covering the 200- and 400-denier grades.
- The fabric cards on the backpack pages no longer carry a "(maker claim)" tag; each card names who makes the claim.

## [2026.12.16.11] - 2026-12-16

Deployed 18:00 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49796736913/attempts/1)).

No change to the site. Bag pages use less data to load.

## [2026.12.16.10] - 2026-12-16

Deployed 17:50 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49794998733/attempts/1)).

Folds the change notes of releases 2026.12.16.3 to 2026.12.16.9 into CHANGELOG.md.

Tests no longer assume every catalogue bag is in the UHMWPE listing.

### Added

- A fabric note on canvas and waxed canvas covers the two P400 shells, how they wear and how to rewax them.

## [2026.12.16.9] - 2026-12-16

Deployed 16:26 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49779971900/attempts/1)).

No change to the site. Bag pages now share a fixed set of inline stylesheets so the Content Security Policy header no longer grows with each new bag.

## [2026.12.16.8] - 2026-12-16

Deployed 16:23 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49779534416/attempts/1)).

### Fixed

- The ULTRA note's Pa'lante Packs source now links to an archived copy; the original page no longer exists.

## [2026.12.16.7] - 2026-12-16

Deployed 15:57 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49774912619/attempts/1)).

Test samples and the writing guide's example no longer use stock wording (D374, D377).

### Changed

- Fabric notes no longer list per-metre or per-yard prices; they name the shops and what each sells.
- The comparison page gives a rough guide to relative fabric costs.

## [2026.12.16.6] - 2026-12-16

Deployed 15:46 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49772662253/attempts/1)).

### Changed

- Removed stock updates and retail forecasts from six fabric notes.

## [2026.12.16.5] - 2026-12-16

Deployed 15:41 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49771841879/attempts/1)).

### Changed

- Photo descriptions for the ULA Cicada 22L and Dragonfly 30L give more detail about pockets, straps and how the bags sit on a suitcase.

## [2026.12.16.4] - 2026-12-16

Deployed 15:26 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49769138194/attempts/1)).

### Fixed

- The ULA Dragonfly 36L now shows the removable logo patch on the Standard version and the luggage sleeve and hidden pocket on the Pass Thru version.
- A bag with no hip belt now shows a cross in its checklist instead of "No".

## [2026.12.16.3] - 2026-12-16

Deployed 14:39 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49760366273/attempts/1)).

Records release 2026.12.16.2 in the changelog.

A synthetic sling and pouch now test the directory, bag pages and sharing cards.

### Fixed

- The Evergoods CIVIC Travel Bag 26L checklist now shows that it has no hip belt.
- Review labels now spell CORDURA in capitals.

## [2026.12.16.2] - 2026-12-16

Deployed 13:09 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49745503494/attempts/1)).

Records releases 2026.12.15.13 and 2026.12.16.1 in the changelog.

The backpack list now gets its own stylesheet when it includes bags outside the UHMWPE lists.

If a listing-return test stalls while waiting for a frame or a scroll, it now reports the step, scroll position, page visibility and focus, and the target card’s position when applicable.

Reviewers now check the 30-bag listing on demand. Every pull request still checks the published list and fails if it grows past 20 backpacks.

Check pull requests on a separate preview Worker before merge.

### Added

- Filter bags and backpacks by ULTRA or Graflyte, or choose UHMWPE for the whole family.
- The ULTRA note names the makers and links to their bags. Fabric cards with more than eight bags link to the full list.

## [2026.12.16.1] - 2026-12-16

Deployed 05:50 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49682330028/attempts/1)).

### Fixed

- The home page's bag line-up and links, and a bag page's specs, description and drawings beside the photos,
  stay in place as the page loads on a slow connection.

## [2026.12.15.13] - 2026-12-15

Deployed 22:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49597153985/attempts/1)).

The release notes for 2026.12.15.10 to 2026.12.15.12 move into the changelog.

### Added

- The Graflyte fabric note lists the bags made in Graflyte, by maker, each linked to its page.
- The UHMWPE fabric note links to the UHMWPE backpacks.

## [2026.12.15.12] - 2026-12-15

Deployed 18:31 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49545871741/attempts/1)).

### Changed

- On the home page, the Matador EDX has straight sides, a rounded top and its side zip, and the Evergoods Civic Travel
  Bag 26L has a tapered front panel and side pockets.
- The ULA Dragonfly 30L on the home page has upright sides and a rounded top with no carry loop.
- The Db Hugger 30L, Tortuga Superlite Daily and Tortuga Superlite Backpack on the home page are drawn at their true
  width and height.

## [2026.12.15.11] - 2026-12-15

Deployed 18:22 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49544136956/attempts/1)).

No change to the site. Pages are smaller because the HTML repeats fewer values.

## [2026.12.15.10] - 2026-12-15

Deployed 17:37 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49536056871/attempts/1)).

The changelog now lists the releases from 14 Dec (06:31 IST) to 15 Dec.

A content pull request that adds or changes a bag may also add or replace that bag's sharing image.

The build and deploy steps use setup-node 7.2.0 and setup-uv 10.4.2.

The site's packages move to their latest patch releases (Solid, Playwright, Cloudflare types and Vite plugin).

When Backpacks or UHMWPE backpacks lists more than 20 bags, readers with JavaScript off can read the remaining cards on a second page and compare every bag in one table.

Pull requests and pushes to `main` now have to pass the trace-based page speed check, which
judges load time and blocking time; Lighthouse runs once per page there and judges every other budget, and the
pull request's base is no longer built for a speed comparison. The live check after a deploy is unchanged.

The code checker Biome was updated to 2.6.10.

### Fixed

- The introduction and specs on backpack lists stay in place as the page loads on a slow connection.

## [2026.12.15.9] - 2026-12-15

Deployed 15:21 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49511892124/attempts/1)).

### Fixed

- Firefox keeps your place on a backpack list when you reload the page or go back to it.

## [2026.12.15.8] - 2026-12-15

Deployed 15:11 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49510058083/attempts/1)).

### Added

- Shared links now have preview images. A bag’s preview shows its drawing, maker, model, volume and weight in grams and pounds.

## [2026.12.15.7] - 2026-12-15

Deployed 06:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49429835885/attempts/1)).

### Changed

- On the fabric pages, the glossary and the sources page, links to Challenge's EPX, EPLX, UltraWeave and Hybrid pages and CORDURA's Classic page go to their new addresses. The EPLX link now opens the page with the figures we list. UltraWeave and Classic also link an archived copy.
- Links to CORDURA's re/cor page and its Ballistic, Lite and re/cor RPET sheets, Extremtextil's coated CORDURA 500 and X-Pac VX03, and the Association for Contract Textiles' abrasion guidelines go to archived copies.
- The Dragonfly 30L's point about zip pull cords links one owner review, on ULA's page.
- The Civic Travel Bag 26L's point about smaller frames links a Rushfaster customer's review of an earlier version, on REVIEWS.io, as well as the video review.

### Removed

- The ULTRA page's sentence about buying UltraWeave direct from Challenge.

## [2026.12.15.6] - 2026-12-15

Deployed 05:52 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49428315457/attempts/1)).

### Changed

- New line drawings for the Tortuga Superlite Backpack: front, side, back and three-quarter views, each redrawn from
  photos. The bag is drawn without the hip belt, which Tortuga sells separately.
- The other backpacks' drawings on the list pages are about 13 to 17 % larger on all but the smallest phones.

## [2026.12.15.5] - 2026-12-15

Deployed 05:38 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49426112081/attempts/1)).

The data check and its tests take today's date in Indian time wherever they run.

### Changed

- Eight points on seven bags have new wording and new source links: the Dragonfly 30L's back padding, the EDX's straps, the Civic Travel Bag 26L's side handle, the Travel Pack 4 28L's straps, the City Pack Pro 2 24L's front pocket, the CT21 Lite's back panel, and the CT15 Lite's back panel and inside sleeve. Each links the bag's own page or a review of that bag; the Dragonfly's link names the Standard version.
- The CT21 Lite's point about its simple layout links Ctactical's pages for the bag first. The Civic Travel Bag 26L's point about smaller frames links one review, of the X-Pac version.
- The Matador × Carryology EDX's weight, dimensions, laptop size and maker statements link Carryology's page for the bag. The price links Matador's page and its archived copy.

### Removed

- The Travel Pack 4 28L's point "Comfortable straps help with heavy loads."
- The Civic Travel Bag 26L's point "The back panel could breathe better; some owners report a sweaty back."
- The CT21 Plus's point "The soft top sunglasses pocket isn't very protective."
- The CT15 Lite's point "The quick-access pocket has plenty of room for a phone, ID and badges."

## [2026.12.15.4] - 2026-12-15

Deployed 05:03 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49420354565/attempts/1)).

Tests now check rendered claims, facts and sources against made-up bags and the exported catalogue instead of holding copies of real bag content.

CI now splits browser tests into five shards of about equal time, skips browser and Lighthouse steps on document-only pull requests, and checks catalogue dates in Indian time.

### Changed

- Bag pages are about 300 bytes smaller, because each one now carries only its own bag's drawing rules. They look the
  same, except in some older browsers, where a drawing's height line now stands on the base of the bag.

## [2026.12.15.3] - 2026-12-15

Deployed 03:49 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49406979898/attempts/1)).

Each browser test now runs only in the screen sizes and themes where it can fail differently, and the slow-connection drawing check decides in one run.

### Changed

- A bag's stated height is now the height of its body, without the handle. The front, side and back drawings are scaled to
  that, and the height line runs from the top of the body to its base.

## [2026.12.15.2] - 2026-12-15

Deployed 01:07 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49374612486/attempts/1)).

The live post-deploy Lighthouse check now fails server response on fewer than two cached loads or any load of 500 ms or more, and warns when fewer than two of three loads answer under 100 ms.

End-to-end tests now wait on explicit page signals, reuse key breakpoint loads and single raster passes, and stop scrolling once every drawing has been checked.

The agent rules now split content work (what the site says, and checking it) from site work (building and shipping it), and say how finished content is handed over.

### Changed

- Eight points on five bags no longer end with the name of another version, because the maker's own page for the bag shows or says the same: the Hugger's missing sternum strap, top pocket and laptop sleeve, the EDX's side zip, the CT15 Plus's laptop sleeve, the CT21 Plus's back pocket and hook-and-loop panel, and the City Pack Pro 2 24L's false bottom. Each point now links that page first.

### Removed

- The Matador × Carryology EDX no longer lists "Hard to stand on its own because the bottom isn't flat", which came from a review of the first EDX; Carryology's photo shows the current one standing upright.

## [2026.12.15.1] - 2026-12-15

Deployed 00:11 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49363139354/attempts/1)).

The build can now make a journal: a page for each post, a list of them at `/journal`, a Journal
link in the menu and a line on the home page. None of it shows until there is a first post.

Recorded the decision that the live post-deploy check fails server response on uncached loads or answers of 500 ms or more and warns when fewer than two of three loads answer under 100 ms.

### Added

- The Db Weigh Lighter Hugger 30L lists its bottle pockets: none, marked as our assessment, from the maker's photos.
- The Matador × Carryology EDX page says how the bag opens, marked as our assessment, from Carryology's photos.

### Changed

- The introductions to the Aer City Pack Pro 2 20L and 24L are shorter: how each bag opens, and that the 20L slides over a suitcase handle, are in their specs.
- The Hugger's point about its missing sternum strap no longer mentions bottle pockets, which now have their own row.

### Removed

- The Tortuga Superlite Daily says once, not twice, that it fits under the seat on most flights.

## [2026.12.14.14] - 2026-12-14

Deployed 22:51 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49346443068/attempts/1)).

Lighthouse checks now run in shards, browser CI jobs install Chromium without apt packages, pre-push and validator test suites run in parallel, and end-to-end runs export the catalogue once.

The browser test for a return to a later bag scrolls down one card at a time and stops with a reason if a card is not drawn.

### Added

- UHMWPE backpacks have a page of their own at `/backpacks/uhmwpe`, with the drawings, chart, filters and comparison
  table of the backpacks page and an introduction to the fabrics. The backpacks page links to it.

### Changed

- "All backpacks" on bag pages opens `/backpacks`, and the links on the about page and the "Page not found" page open
  `/backpacks/uhmwpe`.

## [2026.12.14.13] - 2026-12-14

Deployed 21:31 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49328952170/attempts/1)).

Redundant comments have been removed from the test suite.

### Fixed

- The home page's bag drawings are their right size in Firefox, where they covered the introduction and the links.

## [2026.12.14.12] - 2026-12-14

Deployed 20:57 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49321673854/attempts/1)).

No change to the site. Once Backpacks lists more than 20 bags, a reader who comes back to it from another page is on the later bag they left, also when Chrome has put the page back by its own note of where it was.

## [2026.12.14.11] - 2026-12-14

Deployed 18:13 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49288756069/attempts/1)).

No change to the site. Backpacks can hold 20 full cards and add the rest, up to 30 in all, as the page loads. The build refuses a 21st backpack until readers without scripts have a second page of cards and a comparison page.

## [2026.12.14.10] - 2026-12-14

Deployed 17:23 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49279996704/attempts/1)).

Tests no longer pin verbatim wording outside the approved facts list while keeping structural, source-link, attribution, and accessibility checks.

The trial speed check on GitHub's test machines no longer loses a page's main paint when the
browser leaves the page's start out of its recording. It works the start out from the page's load event, or failing
that its first paint, and lists each load it did that for.

### Added

- Every bag page has a "Suggest a correction" link below its sources. It opens an email to Carry Journal with the
  bag's name in the subject.

## [2026.12.14.9] - 2026-12-14

Deployed 15:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49263100264/attempts/1)).

The repository README now describes both apps, the tracked folders, setup commands and checks, and where plans and decisions live. The agent notes no longer say the README describes the retired workflow.

GitHub's test machines no longer ask Microsoft's package server for updates before they install
the test browser. That server refused them on three days running, and nothing the browser needs comes from it.

The notes on how the public site is built now match the code again: the site nav, the comparison table's Maker column, the scaled drawing views, the script chunks and stylesheets the build keeps, the pages Lighthouse measures and the sitemap test.

### Changed

- On wide screens every bag page shows all four drawings at once: front and side, then back and ¾. The button that
  switched between them is gone there, and the drawing panel ends below the drawings. Phones keep the button.

## [2026.12.14.8] - 2026-12-14

Deployed 14:00 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49244649251/attempts/1)).

### Changed

- New line drawings for the ULA Dragonfly 36L: front, side, back and three-quarter views, each redrawn from the product
  photos.

## [2026.12.14.7] - 2026-12-14

Deployed 06:43 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49190199431/attempts/1)).

### Changed

- New line drawings for the ULA Dragonfly 30L: front, side, back and three-quarter views, each redrawn from the product
  photos.
- The Alpaka Momentum Backpack's side, back and three-quarter drawings now show the mesh on its back padding and
  shoulder straps.
- New line drawings for the Aer City Pack 2: front, side, back and three-quarter views, each redrawn from the product
  photos.

## [2026.12.14.6] - 2026-12-14

Deployed 06:31 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49188709012/attempts/1)).

### Changed

- The height line beside a bag's back view now stands where it does beside the front view, so it no longer runs up past
  the bag beside the top handle.
- On wide screens some bags' drawing panels are 2 px taller, so every panel keeps its height when you switch between
  views.

### Fixed

- On phones, a jump link no longer moves to the next line while a page loads over a slow connection, and the cards no
  longer move when you skip past the chart before it is drawn.

## [2026.12.14.5] - 2026-12-14

Deployed 03:57 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49172419319/attempts/1)).

### Changed

- New line drawings for the Aer City Pack Pro 2 20L and Travel Pack 4 35L: front, side, back and three-quarter views,
  each redrawn from the product photos.

## [2026.12.14.4] - 2026-12-14

Deployed 03:42 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49170827309/attempts/1)).

### Fixed

- A redrawn bag shows its new line drawing straight away to readers who have visited before. Their browser could keep
  the old drawing for up to eight days and show it in a space sized for the new one.

## [2026.12.14.3] - 2026-12-14

Deployed 01:42 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49157995074/attempts/1)).

When Lighthouse collection crashes in CI, the runner now reports the matched Lighthouse or browser error code (never raw log text), the measured page if known, and how many loads finished.

### Changed

- New line drawings for the Matador EDX, the Tortuga Superlite Daily, the ULA Cicada 22L and the Db Weigh Lighter
  Hugger 30L: front, side, back and three-quarter views, each redrawn from the product photos.

## [2026.12.14.2] - 2026-12-14

Deployed 00:13 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49148525345/attempts/1)).

### Changed

- New line drawings for the Aer Travel Pack 4 28L, the Aer City Pack Pro 2 24L and the Evergoods Civic Travel Bag 26L:
  front, side, back and three-quarter views, each redrawn from the product photos.

## [2026.12.14.1] - 2026-12-14

Deployed 00:04 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49147534949/attempts/1)).

### Changed

- On bag pages, a photo without a caption no longer has an empty strip below it. On phones the photo is larger and fills that space.
- The Tortuga Superlite Daily photo with measurements no longer has a caption below it.

## [2026.12.13.10] - 2026-12-13

Deployed 22:50 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49139688875/attempts/1)).

### Added

- Photos of the ULA Dragonfly 30L, Dragonfly 36L and Cicada 22L for each version.

## [2026.12.13.9] - 2026-12-13

Deployed 22:27 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49137231964/attempts/1)).

Pull requests that fail a runner-sensitive Lighthouse speed budget on a changed page now compare that page against main over five alternating rounds before failing.

### Fixed

- The width and depth lines under the sketches now match the sizes they state, at the same scale as the height line, and sit under the body of the bag rather than under its straps as well.
- On phones, the ¾ sketch on the widest bags' pages keeps a margin on the right instead of touching the edge of the panel.

## [2026.12.13.8] - 2026-12-13

Deployed 20:05 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49122180248/attempts/1)).

### Added

- Carryology’s photos of the Matador × Carryology EDX Ultra Backpack, including how it sits on the shoulders.

## [2026.12.13.7] - 2026-12-13

Deployed 19:38 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49119251827/attempts/1)).

Tortuga, ULA Equipment and Carryology granted permission to show their photos.

Each bag page now carries only the styles its own photos use.

### Added

- Photos of the Tortuga Superlite Backpack and Superlite Daily, including the open compartments and laptop sleeves.

## [2026.12.13.6] - 2026-12-13

Deployed 18:55 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49115119176/attempts/1)).

Tests share a build and a catalogue export. The tests for approved facts and source links read the built pages directly.

### Fixed

- Bag pages now show the bag’s height and width on the back sketch as well as the front. The ¾ sketch fills the available space beside the back sketch and its measurements.

## [2026.12.13.5] - 2026-12-13

Deployed 18:35 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49113105292/attempts/1)).

No change to the site. Once a bag has photos, its sketches take up most of the gallery on phones, beside a narrow strip of the next photo.

## [2026.12.13.4] - 2026-12-13

Deployed 17:58 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49109438557/attempts/1)).

Tests now check each approved bag and version by name.

### Fixed

- The orange height line shows again beside the sketches on the backpacks page on phones and in narrow windows.

## [2026.12.13.3] - 2026-12-13

Deployed 17:12 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49105148026/attempts/1)).

Pull requests and pushes to `main` now run the trace-based speed check and a single Lighthouse run in a separate shadow workflow (warnings only, 90-day result artifact) beside the existing three-run Lighthouse check, which continues to decide.

### Fixed

- On phones, the back and three-quarter sketches on bag pages sit in the middle of their panel.

## [2026.12.13.2] - 2026-12-13

Deployed 13:28 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49084520966/attempts/1)).

Listing pages load less CSS because the styles used only on individual bag pages stay with those pages.

### Fixed

- The dashed grams-per-litre lines and the grid in the weight and volume charts no longer have gaps beside the bag names.

## [2026.12.13.1] - 2026-12-13

Deployed 12:51 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49081189629/attempts/1)).

Four browser tests whose result cannot depend on the theme or screen size now run once instead of four times on each pull request. Each is listed with its reason and proof, and a check fails if any other test is marked to run once.

### Changed

- Backpacks now includes weight, volume and price ranges, a chart that follows the filters, fabric notes and maker links.
- Both backpack charts show full bag names.

## [2026.12.12.10] - 2026-12-12

Deployed 23:13 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/49005373780/attempts/1)).

### Changed

- Backpack cards show front, side, back and three-quarter drawings. The front, side and back use the same scale across backpacks with measurements. The back has its own width line and, on larger screens, its own height line.
- Drawing captions name the view. Drawings without measurements are labelled “Sketch”.

## [2026.12.12.9] - 2026-12-12

Deployed 17:36 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48972125915/attempts/1)).

### Fixed

- Choosing another version of a bag while its photo strip is still moving takes you to that version's first photo.

## [2026.12.12.8] - 2026-12-12

Deployed 15:48 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48962320596/attempts/1)).

### Fixed

- The drawing panel beside a bag's photos stays exactly the same height on a phone when you switch to the back and ¾ views.

## [2026.12.12.7] - 2026-12-12

Deployed 14:06 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48953038065/attempts/1)).

### Changed

- Several backpack drawings now take fewer bytes to download on the listings and bag pages.

## [2026.12.12.6] - 2026-12-12

Deployed 13:30 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48949799511/attempts/1)).

The speed checks on pull requests can compare pages with `main` again now that the site has no redirects.

Repeated and outdated tests of the public site are removed, and the slowest ones now share their setup.

### Changed

- The CT15 Lite, CT15 Plus, CT21 Lite and CT21 Plus have new drawings in all four views, with smoother outlines and knotted cord zip pulls.

## [2026.12.12.5] - 2026-12-12

Deployed 05:12 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48899905260/attempts/1)).

### Changed

- Best and weakest marks in the backpack comparison tables now follow the backpacks still in view after filtering.

## [2026.12.12.4] - 2026-12-12

Deployed 05:04 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48898878810/attempts/1)).

### Changed

- The fabric notes send less HTML. The ULTRA note uses shorter wording for several claims and reports.

## [2026.12.12.3] - 2026-12-12

Deployed 03:31 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48884704699/attempts/1)).

### Added

- The Carry Journal home page brings together nine backpack drawings at one scale, their volumes and weights, and a guide to bag fabrics.
- Learn links to the fabric notes, fabric comparison and glossary from one place.

### Changed

- The site navigation links to Bags, Learn and About. The footer also links to Sources and gives the data licence.

## [2026.12.12.2] - 2026-12-12

Deployed 02:39 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48876074659/attempts/1)).

### Added

- Browse backpacks by weight and filter them by fabric, style, carry mode or volume. Each backpack has a card, and the comparison table shows the matching backpacks.

## [2026.12.12.1] - 2026-12-12

Deployed 02:17 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48872293869/attempts/1)).

### Added

- Bag pages have a full-screen viewer for their sketches.

### Changed

- On bags with several versions, photos follow the chosen version.
- Line drawings follow the theme’s colours, high-contrast modes included.
- Drawing captions name the view.

## [2026.12.11.8] - 2026-12-11

Deployed 21:45 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48822671579/attempts/1)).

Prepare validated larger photo data, credits, version labels and phone-strip trim measurements for the later bag-page gallery.

Bag records can now list makers' photos, each checked against its recorded hash on every deploy.

### Added

- Bags can be filtered by any whole-litre range using From and To fields. Either end can be left blank.

### Changed

- The ready-made volume ranges now include 35–45 L and Above 45 L. Shared links with older ranges still work.

## [2026.12.11.7] - 2026-12-11

Deployed 21:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48814359093/attempts/1)).

### Added

- Bag cards now include a short pitch. Each bag’s page links to the page it draws on.

### Changed

- Every page loads a smaller script. The pages look and work the same.

## [2026.12.11.6] - 2026-12-11

Deployed 19:52 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48801362126/attempts/1)).

Browser tests now check script-load failures and scroll position when shared bag filters are applied.

### Added

- `/bags` lists every bag by type and maker, with its volume, its weight and a link to each version. It can be filtered
  by style, carry, fabric and volume and sorted, and the address keeps the choice for sharing.
- `/backpacks` leads to the backpacks on that list.

## [2026.12.11.5] - 2026-12-11

Deployed 18:01 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48782944429/attempts/1)).

Records a decision about what each bag's page must hold.

Records where the bag photos will be stored.

### Changed

- The browser tab and home screen icon is a new line drawing of a backpack.

## [2026.12.11.4] - 2026-12-11

Deployed 16:35 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48769324385/attempts/1)).

The site's tests delete the temporary folders they make.

The release checks' tests and the browser tests delete the temporary folders they make.

### Changed

- The About page opens by saying what Carry Journal is, with links to the comparison table and the fabric guide.

## [2026.12.11.3] - 2026-12-11

Deployed 09:29 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48709707323/attempts/1)).

### Fixed

- Going back to the backpack list, or reloading it, returns to the bag you were reading.

## [2026.12.11.2] - 2026-12-11

Deployed 06:08 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48665027157/attempts/2)).

### Fixed

- On a slow connection, opening a link straight to a section of the backpack list no longer makes the page jump while it loads.

## [2026.12.11.1] - 2026-12-11

Deployed 03:01 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48652040271/attempts/1)).

### Added

- The ALPAKA Momentum Backpack card and bag page now show ALPAKA's feature claims, what reviewers and owners liked and disliked, and a note on the fabric.

## [2026.12.10.14] - 2026-12-10

Deployed 23:32 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48611155860/attempts/1)).

### Changed

- Listing cards show each drawn bag's side drawing beside its front drawing, both to the same scale, with the depth marked under the side view. On narrow phones both drawings are drawn a little smaller so they fit side by side. The back and ¾ views stay on each bag's page.

## [2026.12.10.13] - 2026-12-10

Deployed 22:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48593744962/attempts/2)). A redeploy of the same commit as 2026.12.10.12; no change to the site.

## [2026.12.10.12] - 2026-12-10

Deployed 22:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48593744962/attempts/1)).

### Added

- Bag cards include sourced laptop access, zip details and maximum loads, and fuller descriptions of how bags open.

## [2026.12.10.11] - 2026-12-10

Deployed 21:41 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48589382006/attempts/1)).

### Fixed

- On a phone, the comparison table's scroll box is a keyboard stop from the moment the page loads, before the table has been drawn.

## [2026.12.10.10] - 2026-12-10

Deployed 20:27 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48573858812/attempts/1)).

### Added

- Bag cards list sourced details about hip belts, load lifters, frame sheets, bottle pockets, hidden pockets and luggage pass-throughs.

## [2026.12.10.9] - 2026-12-10

Deployed 19:04 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48557654721/attempts/1)).

### Changed

- Listing cards show one front drawing. Full drawing views, specification sources and archived copies are on each bag’s page.

## [2026.12.10.8] - 2026-12-10

Deployed 18:42 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48553390168/attempts/1)).

The catalogue records sources and failed checks for backpack card facts.

### Removed

- The per-bag review links from the UHMWPE backpack listing's About and references section. Each bag's page links to its reviews and sources.

## [2026.12.10.7] - 2026-12-10

Deployed 15:29 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48520175683/attempts/1)).

### Changed

- The comparison table’s Maker column shows only the maker’s name.

## [2026.12.10.6] - 2026-12-10

Deployed 04:50 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48429067269/attempts/1)).

Agent instructions drop the warning about an old copy of the repository that no longer exists.

### Changed

- Bag cards now leave repeated opening, laptop size and fabric details to the spec rows.

## [2026.12.10.5] - 2026-12-10

Deployed 04:07 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48421945638/attempts/1)).

Browser tests check that the About section reserves enough space as makers are added.

### Added

- The ALPAKA Momentum Backpack, with its specs, sources and line drawings.

## [2026.12.10.4] - 2026-12-10

Deployed 03:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48417435962/attempts/1)).

SVG drawing inputs stay local and are skipped by the public catalogue export.

The data validator uses the same dependency versions in CI and in local checks.

CI checks dependencies for new security advisories when dependency or audit files change and once a day.

A deploy run that falls behind `main` skips deployment and passes if a push run for the latest commit is waiting.

Live checks now log request timings, connection details and cache status for each measured page load.

### Fixed

- The bottom of the backpack listing stays in place as the references come into view, even as the Makers list grows.

## [2026.12.10.3] - 2026-12-10

Deployed 01:00 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48386334759/attempts/1)).

The email check no longer has the one-time exception it needed to switch to the shared email program.

### Removed

- The "Updated" date at the top of the UHMWPE backpack list.

## [2026.12.10.2] - 2026-12-10

Deployed 00:33 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48381049317/attempts/2)). A redeploy of the same commit as 2026.12.10.1; no change to the site.

## [2026.12.10.1] - 2026-12-10

Deployed 00:33 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48381049317/attempts/1)).

The repository's email checks also catch an encoded @.

### Changed

- The UHMWPE backpack comparison has one row per bag, with weight and price ranges across its UHMWPE versions.
- Bag pages list each version’s weight, volume, fabric, weight per litre and price. The cards and comparison table use the same sorting rules.

## [2026.12.09.16] - 2026-12-09

Deployed 20:09 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48326351224/attempts/1)).

### Changed

- The fabric cards' "Used by" lines name each bag without repeating its fabric grade in brackets.
- The ULTRA 200X / ULTRA 200TX and ULTRA 400X / ULTRA 400TX fabric cards no longer say the TX backer adds weight.
- The fabric section's introduction links ALPAKA Axodyne alongside ALUULA Graflyte.

## [2026.12.09.15] - 2026-12-09

Deployed 18:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48308099565/attempts/1)).

### Added

- The backpack listing has an ALPAKA Axodyne card, with construction details in the UHMWPE fabric note.

### Changed

- The backpack listing pairs ULTRA 200X with 200TX and ULTRA 400X with 400TX. Each card names the packs that use either
  grade.

### Removed

- The ULTRA 800 and 800TX card leaves the backpack listing. Both grades are covered in the ULTRA fabric note.

## [2026.12.09.14] - 2026-12-09

Deployed 17:37 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48298177255/attempts/1)).

The writing standard now asks reader copy to leave out what is self-evident to a reader.

### Removed

- The notes on how to scroll the weight-against-volume chart and the comparison table on a narrow screen, and the
  chart's axis caption.
- The line saying a switch shows the packs' other views.

## [2026.12.09.13] - 2026-12-09

Deployed 16:13 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48283834957/attempts/1)).

A new record amends ADR-0017: in the live speed check, after a deploy and on the daily run, a
page's server response passes when at least two of its three loads answer in under 100 ms and all three in under 500 ms. The check
itself changes in a later pull request.

The live speed check, after a deploy and on the daily run, now judges each page's server
response on all three loads: at least two must answer in under 100 ms and all three in under 500 ms. Every other
budget, and the check on pull requests, stay as they were.

The speed check now allows content pages under 50 ms of lab blocking time, the budget the
listing already has, instead of 0 ms. When it warns instead of failing is unchanged.

### Fixed

- On a slow connection, a bag page's price and drawings no longer jump while the page loads.

## [2026.12.09.12] - 2026-12-09

Deployed 14:00 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48261375566/attempts/1)).

Fixes the Dragonfly 36L note, which listed a change to the Dragonfly 30L that readers can't see.

This adds releases 2026.12.08.10 to 2026.12.09.11 to the changelog.

### Added

- The points for and against, notes and the maker's own lines for the Aer Travel Pack 4 Ultra 35L, City Pack Pro 2
  Ultra 20L and City Pack 2 Ultra.

## [2026.12.09.11] - 2026-12-09

Deployed 03:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48172136417/attempts/3)). A redeploy of the same commit as 2026.12.09.10; no change to the site.

## [2026.12.09.10] - 2026-12-09

Deployed 03:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48172136417/attempts/2)). A redeploy of the same commit as 2026.12.09.9; no change to the site.

## [2026.12.09.9] - 2026-12-09

Deployed 03:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48172136417/attempts/1)).

### Added

- The Aer City Pack 2 Ultra, with its specs, sources and line drawings.

## [2026.12.09.8] - 2026-12-09

Deployed 03:16 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48168761675/attempts/1)).

### Added

- The Aer City Pack Pro 2 Ultra 20L, with its specs, sources and line drawings.

## [2026.12.09.7] - 2026-12-09

Deployed 02:59 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48165581024/attempts/2)). A redeploy of the same commit as 2026.12.09.6; no change to the site.

## [2026.12.09.6] - 2026-12-09

Deployed 02:59 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48165581024/attempts/1)).

### Changed

- The ULA Dragonfly 30L is listed in ULTRA 400TX, the fabric ULA sells it in. The standard version no longer lists
  ULTRA 400X, 800 and 800TX, and the Patchless version no longer lists 800TX.

## [2026.12.09.5] - 2026-12-09

Deployed 02:33 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48160685552/attempts/1)).

### Added

- The Aer Travel Pack 4 Ultra 35L, with its specs, sources and line drawings.

## [2026.12.09.4] - 2026-12-09

Deployed 01:59 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48154115228/attempts/1)).

### Added

- The Tortuga Superlite Daily, a 20 L pre-order, with its specs, sources and line drawings.

## [2026.12.09.3] - 2026-12-09

Deployed 00:31 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48136729204/attempts/3)). A redeploy of the same commit as 2026.12.09.2; no change to the site.

## [2026.12.09.2] - 2026-12-09

Deployed 00:31 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48136729204/attempts/2)). A redeploy of the same commit as 2026.12.09.1; no change to the site.

## [2026.12.09.1] - 2026-12-09

Deployed 00:31 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48136729204/attempts/1)).

### Fixed

- On a phone, the comparison table's Weight column stays in view in pounds as well as grams: a note such as "(520 g each)" now sits under its weight instead of beside it.

## [2026.12.08.18] - 2026-12-08

Deployed 23:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48128134063/attempts/1)).

### Added

- The ULA Dragonfly 36L in three versions, with specs, sources, the points for and against, and line drawings.

## [2026.12.08.17] - 2026-12-08

Deployed 22:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48116257838/attempts/2)). A redeploy of the same commit as 2026.12.08.16; no change to the site.

## [2026.12.08.16] - 2026-12-08

Deployed 22:47 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48116257838/attempts/1)).

### Fixed

- Keyboard users no longer get a needless Tab stop on the backpack comparison table when it fits a wide screen.

## [2026.12.08.15] - 2026-12-08

Deployed 22:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48107078877/attempts/2)). A redeploy of the same commit as 2026.12.08.14; no change to the site.

## [2026.12.08.14] - 2026-12-08

Deployed 22:02 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48107078877/attempts/1)).

The standing rules now name the drawing and bag files the director may merge, and what stays the owner's choice.

### Fixed

- The jump links on the backpack listing land on their section and stay there.

## [2026.12.08.13] - 2026-12-08

Deployed 20:33 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48088718198/attempts/1)).

### Changed

- Cards on the UHMWPE backpacks listing show at most three For and three Against points without source links, with a link to each bag’s page for the remaining points and all sources.
- On those cards, a point drawn only from reviews of another version ends with that version, such as “first EDX”.
- Review, video, owner-post and launch-coverage lists sit on each bag’s page; the listing keeps the Makers list.
- Updated the About page to note that For and Against points are linked to their sources on each bag’s page.
- Updated the listing’s reserved section heights, including the chart, so jumping to the filters keeps them in place.

## [2026.12.08.12] - 2026-12-08

Deployed 19:45 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48079085331/attempts/1)).

Added two proposed decision records, one on bag types and one on page addresses.

Every bag record now holds the bag's type, one or two sub-styles where they apply and the ways its maker says it can be carried, and the build stops on a value outside the agreed lists.

Vitest, the Workers types and Cloudflare's Vite plugin move to their newer releases. Wrangler,
Vite and Bun's types stay where they are and are now moved by hand; `docs/deploy.md` says why and when.

The deploy gate now refuses a redirect that hides a page or leads nowhere, and a test fails when a
published page would disappear.

### Changed

- Reworded six For and Against points across four bags and reordered the points on bags with more than three on a side.

## [2026.12.08.11] - 2026-12-08

Deployed 12:19 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/48005329176/attempts/1)).

### Changed

- New line drawings for the Matador EDX.

## [2026.12.08.10] - 2026-12-08

Deployed 11:30 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47998540009/attempts/1)).

Bag records, the public schema, the export pipeline and the data validator now hold structured card facts and approved maker pitch lines for all 18 listed versions.

The browser test that compares each line drawing with its source now allows a larger pixel
difference when a tiny shift of the original drawing produces one.

This adds releases 2026.12.07.7 to 2026.12.08.9 to the changelog.

In CI, the two runner-sensitive Lighthouse speed budgets now warn only for a measured page whose loaded files, headers (apart from shared CSP hashes), redirects and serving config match base, and still fail for any page a pull request changes.

### Changed

- New line drawings for the CTactical CT21 Plus.

## [2026.12.08.9] - 2026-12-08

Deployed 04:43 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47941990362/attempts/1)).

### Added

- Each bag's page now has the bag's full card: price and maker link, all four drawings, every version's specs with their sources, "At a glance", For, Against, Notes and "Maker says".
- Each bag's page lists the reviews, videos, owner posts and launch coverage behind its points, with their titles.

## [2026.12.08.8] - 2026-12-08

Deployed 04:23 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47938507622/attempts/1)).

After a deploy, the live page-speed check now waits up to 90 seconds for the live site to serve the new files before it measures.

Added the bag-type classification reference for agents and linked it from `AGENTS.md`.

### Changed

- New line drawings for the CTactical CT15 Plus and CT21 Lite, with lighter, clearer back-panel mesh in the side and
  back views.

## [2026.12.08.7] - 2026-12-08

Deployed 03:29 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47928851845/attempts/1)).

### Changed

- New line drawings for the Aer City Pack Pro 2 24L and the CTactical CT15 Lite.
- New line drawings for the Tortuga Superlite Backpack 34L and the Aer Travel Pack 4 Ultra 28L.

## [2026.12.08.6] - 2026-12-08

Deployed 02:56 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47922695572/attempts/1)).

No change to the site. A merge or a daily rebuild that leaves the site exactly as it is no longer deploys it again.

## [2026.12.08.5] - 2026-12-08

Deployed 02:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47918516157/attempts/1)).

### Changed

- New line drawings for the EVERGOODS CIVIC Travel Bag 26L, the ULA Dragonfly 30L and the Db Weigh Lighter Hugger 30L.
  The Dragonfly's front view is resized so that the bag's body is as tall as in its side view.

## [2026.12.08.4] - 2026-12-08

Deployed 01:41 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47908122856/attempts/1)).

No change to the site. Two page-speed checks that vary with machine speed now warn instead of failing on pushes to main, on live deploys, and on pull requests whose built site and serving configuration are identical to their base.

## [2026.12.08.3] - 2026-12-08

Deployed 01:32 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47906446745/attempts/1)).

### Changed

- The About page now covers what Carry Journal is, how specs and reviews are checked, independence, privacy, the contact address (hello@carryjournal.com) and the site's licences.

## [2026.12.08.2] - 2026-12-08

Deployed 01:23 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47904500950/attempts/1)).

### Changed

- The bags' line drawings are about a fifth smaller to download.

## [2026.12.08.1] - 2026-12-08

Deployed 00:35 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47897989644/attempts/1)).

Source notes in the bag and fabric records and the old migration scripts are tidied.

### Removed

- The Evergoods Civic Travel Bag 26L no longer carries the line about a hip belt.

## [2026.12.07.8] - 2026-12-07

Deployed 23:52 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47889717741/attempts/1)).

### Fixed

- The fabric comparison now says only that Challenge publishes no sample counts for its tear tests. It said so of every
  lab.
- The ECOPAK and polyester notes write denier in the house form in their sentences: "600-denier" or "70D", not "70d".

## [2026.12.07.7] - 2026-12-07

Deployed 23:30 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47885315175/attempts/1)).

No change to the site. The release notes now cover every deploy up to 2026.12.07.6.

## [2026.12.07.6] - 2026-12-07

Deployed 22:54 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47878096733/attempts/1)).

No change to the site. Signed-off line drawings now go through one tool that brings each file within its size limit and
measures how much of the drawing changed.

## [2026.12.07.5] - 2026-12-07

Deployed 20:44 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47851501533/attempts/1)). A redeploy of the same commit as 2026.12.07.4; no change to the site.

## [2026.12.07.4] - 2026-12-07

Deployed 19:09 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47832772141/attempts/1)).

No change to the site. The checks on each change now use a newer version of the step that installs their Python tool.

## [2026.12.07.3] - 2026-12-07

Deployed 18:29 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47825322325/attempts/1)).

No change to the site. The checks on each change now run as separate parts (static checks, build, browser tests in three parallel shards, and Lighthouse), so a failed part can be re-run on its own.

## [2026.12.07.2] - 2026-12-07

Deployed 18:25 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47824946930/attempts/1)).

No change to the site.

## [2026.12.07.1] - 2026-12-07

Deployed 18:12 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47822732619/attempts/1)).

No change to the site. The tools that measure page speed during checks now use fixed versions of two packages that had security advisories; neither package is part of the site.

## [2026.12.06.1] - 2026-12-06

Deployed 18:57 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47654959046/attempts/1)). A redeploy of the same commit as 2026.12.05.5; no change to the site.

## [2026.12.05.5] - 2026-12-05

Deployed 18:48 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47524183785/attempts/1)). A redeploy of the same commit as 2026.12.05.4; no change to the site.

## [2026.12.05.4] - 2026-12-05

Deployed 11:05 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47484498401/attempts/1)).

No change to the site. The repository's release notes now wait in one file per change until the release step
numbers them from the deploy runs.

## [2026.12.05.3] - 2026-12-05

Deployed 10:39 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47482286761/attempts/1)).

No change to the site. The checks on each change now run every part's unit tests on a machine of its own, all at
once, so they no longer time out when they share one.

## [2026.12.05.2] - 2026-12-05

Deployed 02:12 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47421221698/attempts/1)).

No change to the site. Page-size budgets are now set by page type and checked page by page, so a new pack needs no
new budget entry.

## [2026.12.05.1] - 2026-12-05

Deployed 00:50 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47407036862/attempts/1)).

### Changed

- The fabric notes, the fabric notes hub and the glossary draw sections further down the page only as a reader
  nears them, so the first screen appears sooner. The pages look the same.

## [2026.12.04.9] - 2026-12-04

Deployed 22:54 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47386408614/attempts/1)).

No change to the site.

## [2026.12.04.8] - 2026-12-04

Deployed 22:11 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47378578074/attempts/1)).

No change to the site.

## [2026.12.04.7] - 2026-12-04

Deployed 21:38 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47372412584/attempts/1)).

No change to the site. New decision records for the coming site restructure: item and collection addresses
(ADR-0053), the category model (ADR-0054) and page-size budgets by page type (an ADR-0017 amendment).

## [2026.12.04.6] - 2026-12-04

Deployed 18:26 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47338776615/attempts/1)).

### Changed

- On a first visit, pages choose between metric and imperial units from the browser's time zone without first
  loading its date formatting, so less work comes before the first paint. Each visitor sees the same units as before.

## [2026.12.04.5] - 2026-12-04

Deployed 16:45 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47323394599/attempts/1)).

### Changed

- Each card's "At a glance" rank line no longer counts the versions on the site: it reads "Lightest version listed",
  "Joint heaviest version listed" and so on.

### Removed

- The references at the foot of the backpack listing no longer have a "Makers' own pages" list. Each maker is still
  linked once in the Makers list, and each card still links to its maker's page.

## [2026.12.04.4] - 2026-12-04

Deployed 10:42 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47272058063/attempts/1)). The daily
scheduled rebuild of the same commit as 2026.12.04.3; no change to the site.

## [2026.12.04.3] - 2026-12-04

Deployed 04:11 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47219825594/attempts/1)).

A new automated page-speed check (Lighthouse) now runs in the repository's checks and on carryjournal.com after each
release, and Dependabot opens weekly grouped dependency update requests for the build's actions and packages; neither
changes anything on the site.

### Changed

- Pages no longer make the browser fetch the site's typeface before showing anything, so the first paint is no longer
  held for it. A page shows the typeface when it has already arrived by then (as it usually has from the second page
  of a visit, once it is cached) and otherwise keeps the device's own for that page; text never shifts either way.
- The backpack listing, the bag pages and the fabric notes are quicker to show: the listing draws its
  weight-against-volume chart and its references only as you scroll near them, the fabric notes draw their source
  lists the same way, and the listing and bag pages leave out style rules only the fabric notes use. After a switch
  between metric and imperial, the chart's lines turn to their new rates as you reach the chart rather than out of
  sight.

### Fixed

- Each card on the backpack listing now clips anything that would reach past its edge before the card is drawn, so
  accessibility checkers no longer read a card's last links as overlapping the next card's switches. The page looks
  the same.

## [2026.12.04.2] - 2026-12-04

Deployed 02:35 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47202797951/attempts/1)).

### Changed

- The site no longer calls a pack's variants "builds". The listing, the cards, the bag pages, the about page and the
  page descriptions say "versions" instead: a bag page lists "3 versions" in its summary line and a Versions table, a
  card ranks a pack "Heaviest of the 18 versions listed" and compares it with the rest of its versions, and the
  comparison table is headed "Every version". Where the text means the bags themselves, it says "packs" or
  "backpacks" ("Ultralight packs", "The one packable backpack"), the filters' legend for screen readers reads "Kind of
  pack", and the listing's filter message counts backpacks ("No backpacks match the selected filters").
- The fabric notes call how a fabric is made its "construction": the Construction line at the top of the ULTRA, DCF,
  ECOPAK, Graflyte and X-Pac notes, the Construction column in the ULTRA style table, and ECOPAK's two constructions.

## [2026.12.04.1] - 2026-12-04

Deployed 01:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47191728315/attempts/1)).

### Added

- The Graflyte note has a Names section that matches the family names packs and reviews use (Graflyte, Durlyte,
  Aeris, and partner codes such as V-98) to the numbered fabrics on ALUULA's outdoor materials page, with the weights
  each source gives.
- The glossary explains regain, packcloth, taffeta, heather, ciré and RUV, and has entries for Durlyte and Aeris
  beside Graflyte that link to the new Names section. Its source list has six more entries for them.

### Changed

- The fabric hub, Compare and every fabric note (ULTRA, UHMWPE, Graflyte, X-Pac, DCF, ECOPAK, Nylon and Polyester)
  read more plainly. Stock phrases, intensifiers, teaser openers and colon reveals are gone. Each maker's claim is
  dated and carries one of the six claim tags the hub explains, and quotation marks are kept for words a source
  actually wrote. Counts are numerals and deniers are spelled out on first use. ULTRA style names read "ULTRA 200X"
  in the text; Challenge's own spelling ("Ultra200X") stays in its spec table, labelled as Challenge's.
- On the backpack listing, the fabric section links the UHMWPE note's fibre figures instead of repeating the fibre
  makers' steel claims, and links the Graflyte note. Db Journey's dated description of Graflyte appears once, in the
  Graflyte card. The ULTRA 400X, ULTRA 200TX / 400TX and Graflyte cards tag their maker claims, and the CT21 Lite's
  layout line reads "A simple layout with 1 main compartment."
- Apostrophes and quotation marks in the fabric notes and in the cards' For, Against, Notes and Maker says lines are
  typographic (’ and “ ”). A card's converted weight or size gives its source first, then the conversion note.
- The ULTRA note is shorter, and its page is back under the 14 KB compressed size budget.
- A new writing standard sets the voice and house style for every page. The checks that run before each release now
  stop a page that narrates its research, uses one of the known stock phrases or an em dash in its text, or carries a
  claim tag the hub does not define. `bun run copy-check` runs them locally; `bun run copy-voice` still works.

## [2026.12.03.8] - 2026-12-03

Deployed 23:38 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47170272407/attempts/1)).

### Changed

- The backpack listing reads more plainly. The fabric section says what ULTRA is made of and dates each maker's
  steel claim: Avient's 15 Apr 2026 release calls its UHMWPE fibre 15 times stronger than steel by weight, on 23 Oct
  2026 Solstice's Spectra page put its fibre at 15 times the strength of steel by weight, and DSM's brochure gave 15
  times as an upper limit on the same date. It calls Graflyte the newer family, dating Db Journey's description of
  it. The ULTRA 400X and Graflyte cards date the claims they report and say "70-denier" rather than "70d", and the TX
  card says Challenge listed the same tear and abrasion figures for each TX style and its X counterpart on 23 Oct
  2026.
- The chart says construction makes more difference to weight per litre (volume per pound in imperial units) than
  the choice of fabric, gives the packable EDX's figure beside the ultralight and structured ranges, and says frames,
  padding and heavier zips add weight to structured packs. The references paragraph lists the kinds of source below
  it. The cards' section is headed "Specs, drawings and reviews" and says the front and side drawings share one
  height scale across all cards (with dimension labels for width and depth), and the label above the comparison table
  is now "Every build", so it no longer shares "Side by side" with the Compare note.
- On each card, "Compared with its other builds" replaces "Against its other builds", so it no longer reads as more
  points against, and "Notes" replaces "Good to know". The sort menu says "Volume" and "Grams per litre: lowest
  first".
- For and Against lines lose stock phrases ("a big plus", "a strong point", "an excellent pick if you want",
  "low-fuss carry") and lead-in colons, and say "zip" rather than "zipper". Imperial-only figures gain their metric
  equivalent (a 64 U.S. fl oz or 1.9 L bottle, a 168 cm tester). The Tortuga Superlite's clamshell and laptop sleeve
  are now two lines, each with its own sources. The Hugger's top pocket, the Cicada's standing and the Superlite's fit
  say plainly what reviewers and owners reported, the CT15 Plus's line reads "The pocket layout can feel busy.", and
  the Dragonfly's front pocket line gives "nearly unusable when full" to the one owner who said it.
- Bag pages name each build's fabric style (ULTRA 400X, ULTRA 200TX, ALUULA Graflyte) instead of "UHMWPE". A bag
  with one build no longer repeats its weight and volume in a Builds table; its spec sheet gives the build's full
  name instead (such as Db's "Weigh Darker" colour or Matador's Carryology edition), and marks its weight converted
  where the table did. Bags with several builds keep the table, with a Volume column.
- The sources page and every fabric note thank u/strandedvariable for the r/ManyBaggers series on Nylon, X-Pac and
  ULTRA. The sources page drops a line that repeated the one above it and names the main fabric notes page instead
  of calling it "the hub". The 404 page points to the UHMWPE backpacks page by name.
- The Graflyte note dates ALUULA's missing grade weights, opens with Durston's and Arc'teryx's grade weights on the
  same day, and drops "to its credit" from Durston's Wapta 30 line. The Compare note's lede says plainly that a direct
  comparison needs matching test methods and units, credits Graflyte V-98's weight to Durston, dates the Wapta 30's
  missing waterproofing test and ALUULA's missing weights in its tables, and gives the abrasion figures as published
  figures beside the fabric weight they compare at. The UHMWPE and ULTRA notes date Avient's steel claim by its 15 Apr
  2026 release and attribute Solstice's directly, dated 23 Oct 2026. The X-Pac note says "210–500-denier".

## [2026.12.03.7] - 2026-12-03

Deployed 23:08 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47164513088/attempts/1)).

No change to the site.

## [2026.12.03.6] - 2026-12-03

Deployed 20:14 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47130047045/attempts/1)).

No change to the site.

### Changed

- The volume-unit check's speed tests count the work its scan does instead of timing it, so a busy build machine can no
  longer fail them. A test also keeps the check's patterns free of forms whose run time grows with the square of a
  page's length.

## [2026.12.03.5] - 2026-12-03

Deployed 18:18 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47109138612/attempts/1)).

### Fixed

- The fabric notes now agree with each other and with their sources. Compare and the Graflyte note cite ALUULA's May
  2024 investor deck, which charts abrasion and tear figures for four Graflyte grades with no test method or unit; the
  tables give Graflyte's weight and list its tear and abrasion as not published to a standard. The Graflyte note adds
  the 52, 78 and 98 g/m² weights Garage Grown Gear listed on 18 Dec 2024, and dates Durston's comparison of its V-98
  (98 g/m²) with ULTRA 200X (130 g/m²).
- Compare's abrasion paragraph gives dated ratios by fabric and counts X-Pac VX21 as X-Pac, not ECOPAK. The UHMWPE and
  ULTRA notes date the "15 times stronger than steel" claims and say no maker gave a steel grade for them, while DSM's
  rope charts use 180 kp/mm² steel wire. The Polyester note gives the stretch at break of polyester and nylon, and the
  X-Pac note links hyperTEC's Ultra-PE faces to their section.
- Cordura is described as a brand that is usually nylon, not a fibre of its own, on the Nylon, X-Pac and glossary
  pages; the Polyester note says ECOPAK is mostly polyester, with nylon in some hybrid faces. The ECOPAK note's owner
  report links its source, a doubled word on the Polyester note is gone, and the Polyester and X-Pac notes lose a
  stray space before a full stop.
- Every fabric note's credit line now ends "Carry Journal wrote these notes." after the series credit.
- The listing's fabric section says ULTRA's cross-ply is in its X and TX styles only, and has a card for ULTRA 800 and
  800TX, so every fabric grade on a bag card belongs to a family card. It says first-generation ULTRA 800 has no
  cross-ply, that 800TX adds a cross-ply and a polyester ripstop backer, and gives Challenge's listing on 23 Oct 2026:
  ULTRA 800X with a 70d backer, at 415 g/m². The Graflyte card says no test results with a stated method are
  published. It links to the ULTRA note's section on the two generations, which now
  names the first-generation styles (100, 200, 400 and 800) and gives the same dated 800TX figures. On wider screens
  the Graflyte card, last and alone on its row, spans the row.

## [2026.12.03.4] - 2026-12-03

Deployed 17:12 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47098331621/attempts/1)).

No change to the site.

## [2026.12.03.3] - 2026-12-03

Deployed 14:01 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47066105172/attempts/1)).

### Added

- The site's checks (`bun run size` in CI, and the deploy gate before upload) now fail any page that gives a volume in
  cubic inches, so volumes always read in litres.

### Changed

- In imperial, volume now stays in litres everywhere: in the listing's hero, on the cards, in the comparison table, on
  the chart and on the bag pages. Weights, sizes and weight per litre still switch.
- Imperial weights and sizes now show the maker's own figures as the maker prints them, in pounds and ounces and in
  inches, such as "27.4 oz (1.71 lb)" on a card and the maker's pounds in the tables; a figure the maker does not give
  is worked out from the metric one and marked as converted, on the cards and in the tables.
- With no saved choice, a reader whose browser is set to a United States time zone now sees imperial first; a choice
  made with the units switch is saved and still wins.

### Fixed

- In imperial, the weight difference between two builds now adds up against the makers' figures shown beside it, and
  reads "About" when it has to be worked out from the grams; the two weights beside it show the maker's ounces where
  the maker prints them, as does a line saying two builds weigh the same. Where two builds weigh the same but their
  makers print different pounds or ounces, the imperial view also gives the grams they share.
- The imperial weight ranges at the top of the listing and the bag pages now run from the lightest to the heaviest
  figure shown for a build.

## [2026.12.03.2] - 2026-12-03

Deployed 13:26 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47061980404/attempts/1)).

### Added

- A source with a saved copy in the Internet Archive's Wayback Machine is now followed by a second link, "archived
  copy", wherever it is cited. Matador's page for the EDX is the first to have one.

### Changed

- A pack made by two makers now credits both. The Matador × Carryology EDX names both makers on its card, in the
  comparison table's Maker column, in the fabric strip's "Used by" line, on its bag page and in its page title;
  Carryology joins the listing's and the sources page's lists of makers, and filtering the listing by either maker finds
  the EDX.
- The about page no longer counts the bags and makers, so it cannot disagree with the lists of makers.

### Security

- A link whose address hides an invisible control character, or an archived copy whose address points outside the
  page it copies, is now refused before the site is built. The data checker's error messages name the field and the
  rule it broke but no longer repeat the rejected address, so a private token pasted into one cannot reach a log.

## [2026.12.03.1] - 2026-12-03

Deployed 09:18 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/47030280999/attempts/1)). The daily scheduled rebuild, with no change to the site.

## [2026.12.02.11] - 2026-12-02

Deployed 15:42 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46858683438/attempts/1)).

### Changed

- Every comparison, bag-builds, and fabric table now carries a screen-reader caption naming its scrollable region, concise
  row headers (moving Maker and Class into their own sortable columns after Price so Weight stays beside Model on narrow
  screens), and proper row-group headings on fabric tables.
- Sortable column headers now turn into sort buttons only when interactive sorting is available (staying plain text when
  scripts are off or blocked), let screen readers hear which column a table is sorted by, and announce table sorts in
  their own status line while card build switches announce the chosen build's weight and price.
- Scrollable tables and charts are keyboard tab stops only when their contents actually scroll, outbound links carry
  one consistent `↗` mark across every page without reading it aloud, and card source and footnote links have more
  breathing room for touch.

## [2026.12.02.10] - 2026-12-02

Deployed 15:03 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46852010235/attempts/1)). No change to the site.

### Changed

- The copy-voice check's speed tests count the work its scan does instead of timing it, so a busy build machine can no
  longer fail them. A test also keeps the check's phrase patterns free of forms whose run time grows with the square of
  a paragraph's length.

## [2026.12.02.9] - 2026-12-02

Deployed 14:29 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46846448502/attempts/1)).

### Changed

- In pounds, the weight-against-volume chart's density lines now sit at round values in litres per pound (7, 8, 9,
  10, 11, 12, 15, 20 and 30 L/lb) instead of the metric lines converted to decimals, so every value on the chart is a
  round number in the unit shown.
- Switching between metric and imperial now turns each chart line smoothly to its new value and crossfades the line
  labels and weight ticks; with reduced motion turned on, the switch is instant.

## [2026.12.02.8] - 2026-12-02

Deployed 14:13 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46843849843/attempts/1)).

### Added

- A security contact page at
  [`/.well-known/security.txt`](https://carryjournal.com/.well-known/security.txt), in the standard format security
  researchers look for: it says how to report a problem privately (through GitHub, or by email to
  hello@carryjournal.com) and links the site's security policy.

### Changed

- Pages may now send requests to the site itself; before, they could send none. Requests to any other site are still
  blocked.

### Security

- Tightened the browser's script protections: pages now tell the browser to refuse any code that turns plain text
  into page markup or a script (Trusted Types).

## [2026.12.02.7] - 2026-12-02

Deployed 07:23 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46790707029/attempts/1)).

### Changed

- Bag pages now inline a smaller bag-specific stylesheet instead of the full listing stylesheet, prioritize the largest
  front/side bag drawing for faster first paint, defer non-essential controls until after paint (with a 3 s cap), and
  skip off-screen layout work on long listing pages with `content-visibility`.

## [2026.12.02.6] - 2026-12-02

Deployed 06:26 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46782959882/attempts/1)).

### Changed

- Tightened reader copy across the listing hero, bag cards, and fabric notes to state facts and dated sources directly
  instead of narrating research steps, and added a built-site copy-voice check (`copy-voice`) to CI and the deploy
  gate.

## [2026.12.02.5] - 2026-12-02

Deployed 06:14 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46781380700/attempts/1)).

### Changed

- Updated the site icon in browser tabs (SVG with an ICO fallback) and on Apple home screens (`apple-touch-icon.png`)
  to the Carry Journal mark, outlined so it stays legible in both light and dark browser chrome.

## [2026.12.02.4] - 2026-12-02

Deployed 06:05 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46780087420/attempts/1)).

### Added

- `robots.txt` now opens with the Content Signals preamble (including the EU Directive 2019/790 Article 4 reservation
  of rights), notes that the signals do not limit the CC BY 4.0 licence on Carry Journal's own catalogue compilation,
  and signals `search=yes, ai-input=yes, ai-train=no`.

## [2026.12.02.3] - 2026-12-02

Deployed 05:57 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46778875138/attempts/1)).

### Changed

- Bag pages now highlight their active section in the top navigation bar; on narrow screens, the header keeps visual
  and keyboard tab order aligned with the controls row below the navigation links.
- On fabric notes pages, the scrollable fabric row now fades its start edge only once scrolled, reveals the current
  page's link once fonts settle, and preserves keyboard focus and pointer presses without jumping out from under the
  cursor.

## [2026.12.02.2] - 2026-12-02

Deployed 05:48 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46777503731/attempts/1)). No change to
the site.

## [2026.12.02.1] - 2026-12-02

Deployed 04:06 IST. A scheduled rebuild with no change to the site.

## [2026.12.01.8] - 2026-12-01

Deployed 22:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46698549453/attempts/1)).

### Fixed

- Switching themes (from the theme button, when returning to a cached page, or when your device changes appearance
  under Auto) now repaints controls at once instead of letting their colour fade lag behind the rest of the page, while
  hover and button-press transitions stay smooth.

## [2026.12.01.7] - 2026-12-01

Deployed 21:01 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46679611714/attempts/1)).

### Changed

- Card source lines now name each publisher once, followed by numbered links when several of its pages are cited,
  keeping every source link while removing repeated publisher names.
- Numbers stay joined to their units with narrow no-break spaces, imperial capacities format with spaces and `cu in`,
  laptop sizes use inch marks (`″`), and weight, volume and rate ranges show the unit once at the end.
- Card spec sheets stay in two columns from 320 px wide and reflow cleanly to full-width rows at 200% text size.

## [2026.12.01.6] - 2026-12-01

Deployed 18:32 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46652034634/attempts/1)).

### Changed

- On narrow screens, the comparison table keeps the header row and a narrower model column (maker name only) in view so
  the weight column shows beside it right away, even at 320 px, and scrolls both ways with a note describing how to use
  it.
- On narrow screens, the weight-against-volume chart keeps its text at full size and scrolls sideways, with a note above
  it, while fitting the page when printed.

## [2026.12.01.5] - 2026-12-01

Deployed 18:11 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46648506492/attempts/1)).

### Fixed

- In Windows contrast themes (forced colours), active unit and filter toggles, build pills, bag drawings, fabric
  figures and every chart line, grid, ray, range bar and legend swatch stay clearly visible and distinct in both site
  themes.
- Hovering over a pressed unit or filter toggle keeps its label readable against its fill.

## [2026.12.01.4] - 2026-12-01

Deployed 17:56 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46645945491/attempts/1)).

### Added

- Every page now opens with a "Skip to content" link for keyboard readers, hidden until focused, that jumps past the
  site header (and past the fabric menu on fabric notes) straight to the main content.
- The UHMWPE listing's jump navigation now starts with section links to the chart, the spec sheets and drawings, the
  comparison table and the references, before the links to each backpack.

## [2026.12.01.3] - 2026-12-01

Deployed 14:34 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46612676683/attempts/1)).

### Changed

- The fabric notes pages, and other pages that show no units, load a smaller start-up script, which brings the
  Ultra note back under its 14 kB size limit.
- Bag drawings are kept by your browser for a day, so pages you have already visited show them without
  downloading them again.

### Added

- After each release, every page's real compressed size on carryjournal.com is checked against its size limit.

## [2026.12.01.2] - 2026-12-01

Deployed 14:11 IST ([run](https://github.com/anishbenji/carry-index/actions/runs/46609064912/attempts/1)).
The Ultra fabric note shipped 18 bytes over its 14 kB size limit in this release; 2026.12.01.3 brings it back under.

### Added

- Every page names its own address on carryjournal.com, so search engines treat it as the one copy to show.
- Link previews in messaging and social apps show each page's own title and description.
- The browser's address bar takes the site's background colour, light or dark to match your system setting.
- A changelog in the repository (this file), with the history of every release so far.

### Changed

- The listing's "Updated" line shows only the date; the old revision letter ("Rev AN") is gone.
- Updated dates on the listing and the fabric notes are marked up as dates, and the sitemap tells search engines
  when the listing and each note last changed.

## [2026.12.01.1] - 2026-12-01

Deployed 02:43 IST.

### Changed

- The listing's comparison table marks the best figure with ● and the weakest with ○, in the Weight and g/L (L/lb in
  imperial units) columns, and in Price when the prices share a currency. The marks no longer rely on colour alone.
- The note above the table explains the two marks and names the columns that have them.
- The red for the weakest figure is a different shade, further from the orange of links.

## [2026.11.30.6] - 2026-11-30

Deployed 22:13 IST.

### Fixed

- Thirteen front and back drawings are resized so that the bag's body is as tall as in its side view, on the listing
  cards and bag pages.
- Front and back views are moved so the bag's body stands on the same base line as in the side view, and the straps
  of a back view no longer run into its "Back" label. The three-quarter views and one back view that hides the bag's
  base are not moved.

## [2026.11.30.5] - 2026-11-30

Deployed 20:53 IST. The daily scheduled rebuild, with no change to the site.

## [2026.11.30.4] - 2026-11-30

Deployed 20:26 IST. No change to the site.

### Changed

- Speed checks in the test suite measure processor time instead of clock time, so that a busy build machine is less
  likely to fail them. Several checks that went through all the drawings or pages in one test now run one test for
  each.

## [2026.11.30.3] - 2026-11-30

Deployed 14:06 IST. No change to the site.

### Changed

- The project rules now name the only test web addresses the repository's email check accepts.

## [2026.11.30.2] - 2026-11-30

Deployed 11:45 IST.

### Added

- Fuller listing cards: price and a link to the maker, dimensions on the drawings, more specs, the points for and
  against, what the maker says, and a switch between the versions of a bag that has more than one.
- Price, Laptop and Opening columns in the listing's comparison table. The best and weakest values are marked for
  weight, weight per volume and price (price only when the listed prices share a currency).
- Back and three-quarter drawings for every bag, loaded only when a card's views switch asks for them.
- 10 diagrams in the fabric notes, on the ULTRA, X-Pac, ECOPAK, UHMWPE and DCF pages.
- Archivo as the site's display font, served from the site itself.
- The updated side view of the CT21 Plus.

### Changed

- A card's weight, price, dimensions, opening and laptop size each link to the source they were checked against; a
  figure with no such check is marked "unverified".

## [2026.11.30.1] - 2026-11-30

Deployed 00:33 IST. No change to the site.

### Changed

- Research notes on Ultradyne, Axodyne and other UHMWPE fabrics, kept in the repository for later fabric notes.
- Airline size records rewritten with whole numbers, as the airline checker writes them.

## [2026.11.29.4] - 2026-11-29

Deployed 18:52 IST. A scheduled rebuild with no change to the site.

## [2026.11.29.3] - 2026-11-29

Deployed 14:21 IST.

### Changed

- The listing chart's lines match the approved design: ten density lines from 60 to 15 g/L on a red-to-teal ramp,
  dark axes, short leader lines from each dot to its label, and one bar joining the versions of a bag at the same
  volume.
- Every density line in the chart reaches at least 3:1 contrast against the page in the light theme.

### Fixed

- The airline checker accepts only the airline's own `https` site as a source.

## [2026.11.29.2] - 2026-11-29

Deployed 13:08 IST. No visible change.

### Changed

- Three lines in the bag records no longer mention the owner's own bags.

## [2026.11.29.1] - 2026-11-29

Deployed 11:38 IST. At 12:15 IST the site went live at carryjournal.com, with this release; until then it was
only on its preview address. mycarryjournal.com forwards to it.

### Added

- The approved design for the listing and the 12 bag pages: the hero, the two fabric families, a weight-against-volume
  chart, spec sheets with line drawings and the comparison table.
- Fabric notes: a hub at `/fabrics`, eight fabric pages, a fabric comparison and a glossary.
- `/about` and `/sources`.
- A theme switch on every page, a metric and imperial switch on the listing and bag pages, and sort and filter on
  the listing. Without JavaScript every page still reads in full.

### Security

- Scripts and styles run only from the site itself or from inline code whose hash the page allows.

## [2026.11.28.4] - 2026-11-28

Deployed 22:03 IST.

### Added

- The first pages, on the preview address: the listing of 12 UHMWPE backpacks at `/uhmwpe-backpacks`, a page for each bag at
  `/bags/<name>`, and a "page not found" page. `/` leads to the listing until there is a home page.
- Every page is plain HTML with no JavaScript and stays within its size budget.

## [2026.11.28.3] - 2026-11-28

Deployed 17:17 IST. No change to the site.

### Changed

- The recorded decision on who may reach the private app: the owner's own devices only.

## [2026.11.28.2] - 2026-11-28

Deployed 16:41 IST. No change to the site.

### Changed

- Results of the technical trial and the decision records that followed it.

## [2026.11.28.1] - 2026-11-28

Deployed 15:46 IST. The first deployment, with no pages yet.

### Added

- Automatic deployment: every merge to `main` starts a build that deploys the site, after a gate that checks no private
  data and only allowed files go out. A release is a build whose production deploy succeeded.
- Security headers on every response.

[Unreleased]: https://github.com/anishbenji/carry-index/compare/247806b...main
[2027.01.01.4]: https://github.com/anishbenji/carry-index/compare/c2d3260...247806b
[2027.01.01.3]: https://github.com/anishbenji/carry-index/compare/517b57c...c2d3260
[2027.01.01.2]: https://github.com/anishbenji/carry-index/compare/92b16a0...517b57c
[2027.01.01.1]: https://github.com/anishbenji/carry-index/compare/aea49f5...92b16a0
[2026.12.31.8]: https://github.com/anishbenji/carry-index/compare/ac9314a...aea49f5
[2026.12.31.7]: https://github.com/anishbenji/carry-index/compare/fd50689...ac9314a
[2026.12.31.6]: https://github.com/anishbenji/carry-index/compare/95036e5...fd50689
[2026.12.31.5]: https://github.com/anishbenji/carry-index/compare/f56549a...95036e5
[2026.12.31.4]: https://github.com/anishbenji/carry-index/compare/9a07c43...f56549a
[2026.12.31.3]: https://github.com/anishbenji/carry-index/compare/fa63c72...9a07c43
[2026.12.31.2]: https://github.com/anishbenji/carry-index/compare/1d53a35...fa63c72
[2026.12.31.1]: https://github.com/anishbenji/carry-index/compare/201bbd0...1d53a35
[2026.12.30.10]: https://github.com/anishbenji/carry-index/compare/a019268...201bbd0
[2026.12.30.9]: https://github.com/anishbenji/carry-index/compare/8d3f0ba...a019268
[2026.12.30.8]: https://github.com/anishbenji/carry-index/compare/2d42f7a...8d3f0ba
[2026.12.30.7]: https://github.com/anishbenji/carry-index/compare/cd63efb...2d42f7a
[2026.12.30.6]: https://github.com/anishbenji/carry-index/compare/8ef6a05...cd63efb
[2026.12.30.5]: https://github.com/anishbenji/carry-index/compare/8c72229...8ef6a05
[2026.12.30.4]: https://github.com/anishbenji/carry-index/compare/abe57ea...8c72229
[2026.12.30.3]: https://github.com/anishbenji/carry-index/compare/3eb0328...abe57ea
[2026.12.30.2]: https://github.com/anishbenji/carry-index/compare/e639df6...3eb0328
[2026.12.30.1]: https://github.com/anishbenji/carry-index/compare/844c04b...e639df6
[2026.12.29.14]: https://github.com/anishbenji/carry-index/compare/1fda90e...844c04b
[2026.12.29.13]: https://github.com/anishbenji/carry-index/compare/4db16db...1fda90e
[2026.12.29.12]: https://github.com/anishbenji/carry-index/compare/4e56740...4db16db
[2026.12.29.11]: https://github.com/anishbenji/carry-index/compare/96bf93d...4e56740
[2026.12.29.10]: https://github.com/anishbenji/carry-index/compare/eb2dca2...96bf93d
[2026.12.29.9]: https://github.com/anishbenji/carry-index/compare/552068e...eb2dca2
[2026.12.29.8]: https://github.com/anishbenji/carry-index/compare/e03851a...552068e
[2026.12.29.7]: https://github.com/anishbenji/carry-index/compare/6028331...e03851a
[2026.12.29.6]: https://github.com/anishbenji/carry-index/actions/runs/52435227870/attempts/2
[2026.12.29.5]: https://github.com/anishbenji/carry-index/compare/78cb565...6028331
[2026.12.29.4]: https://github.com/anishbenji/carry-index/compare/d6dfff3...78cb565
[2026.12.29.3]: https://github.com/anishbenji/carry-index/actions/runs/52414290052/attempts/2
[2026.12.29.2]: https://github.com/anishbenji/carry-index/compare/5d51657...d6dfff3
[2026.12.29.1]: https://github.com/anishbenji/carry-index/compare/9a7cd5b...5d51657
[2026.12.28.22]: https://github.com/anishbenji/carry-index/compare/c2f2f44...9a7cd5b
[2026.12.28.21]: https://github.com/anishbenji/carry-index/compare/feb1eca...c2f2f44
[2026.12.28.20]: https://github.com/anishbenji/carry-index/compare/ba678f5...feb1eca
[2026.12.28.19]: https://github.com/anishbenji/carry-index/compare/cd65793...ba678f5
[2026.12.28.18]: https://github.com/anishbenji/carry-index/compare/fc32639...cd65793
[2026.12.28.17]: https://github.com/anishbenji/carry-index/compare/45dfc85...fc32639
[2026.12.28.16]: https://github.com/anishbenji/carry-index/compare/5a58b9f...45dfc85
[2026.12.28.15]: https://github.com/anishbenji/carry-index/compare/5aa0154...5a58b9f
[2026.12.28.14]: https://github.com/anishbenji/carry-index/compare/84f5e32...5aa0154
[2026.12.28.13]: https://github.com/anishbenji/carry-index/compare/b48a779...84f5e32
[2026.12.28.12]: https://github.com/anishbenji/carry-index/actions/runs/52227625538/attempts/2
[2026.12.28.11]: https://github.com/anishbenji/carry-index/compare/50c57fb...b48a779
[2026.12.28.10]: https://github.com/anishbenji/carry-index/actions/runs/52222788534/attempts/2
[2026.12.28.9]: https://github.com/anishbenji/carry-index/compare/a50fcfb...50c57fb
[2026.12.28.8]: https://github.com/anishbenji/carry-index/compare/cd5de0c...a50fcfb
[2026.12.28.7]: https://github.com/anishbenji/carry-index/compare/19f8773...cd5de0c
[2026.12.28.6]: https://github.com/anishbenji/carry-index/compare/686bde9...19f8773
[2026.12.28.5]: https://github.com/anishbenji/carry-index/compare/147ca7e...686bde9
[2026.12.28.4]: https://github.com/anishbenji/carry-index/compare/c6b76ae...147ca7e
[2026.12.28.3]: https://github.com/anishbenji/carry-index/actions/runs/52156841255/attempts/2
[2026.12.28.2]: https://github.com/anishbenji/carry-index/compare/eb2da12...c6b76ae
[2026.12.28.1]: https://github.com/anishbenji/carry-index/compare/1642869...eb2da12
[2026.12.27.21]: https://github.com/anishbenji/carry-index/compare/f037502...1642869
[2026.12.27.20]: https://github.com/anishbenji/carry-index/compare/dbb5223...f037502
[2026.12.27.19]: https://github.com/anishbenji/carry-index/compare/f66325e...dbb5223
[2026.12.27.18]: https://github.com/anishbenji/carry-index/compare/ea26193...f66325e
[2026.12.27.17]: https://github.com/anishbenji/carry-index/compare/62cf146...ea26193
[2026.12.27.16]: https://github.com/anishbenji/carry-index/compare/76af570...62cf146
[2026.12.27.15]: https://github.com/anishbenji/carry-index/compare/cbc9533...76af570
[2026.12.27.14]: https://github.com/anishbenji/carry-index/compare/8805fea...cbc9533
[2026.12.27.13]: https://github.com/anishbenji/carry-index/compare/9e0633e...8805fea
[2026.12.27.12]: https://github.com/anishbenji/carry-index/compare/407c140...9e0633e
[2026.12.27.11]: https://github.com/anishbenji/carry-index/actions/runs/52059198822/attempts/2
[2026.12.27.10]: https://github.com/anishbenji/carry-index/compare/6cb52ba...407c140
[2026.12.27.9]: https://github.com/anishbenji/carry-index/compare/687fc21...6cb52ba
[2026.12.27.8]: https://github.com/anishbenji/carry-index/compare/bb7b3c2...687fc21
[2026.12.27.7]: https://github.com/anishbenji/carry-index/compare/64fe78c...bb7b3c2
[2026.12.27.6]: https://github.com/anishbenji/carry-index/compare/eb21091...64fe78c
[2026.12.27.5]: https://github.com/anishbenji/carry-index/compare/54c3032...eb21091
[2026.12.27.4]: https://github.com/anishbenji/carry-index/compare/d01ba2f...54c3032
[2026.12.27.3]: https://github.com/anishbenji/carry-index/actions/runs/52033995063/attempts/2
[2026.12.27.2]: https://github.com/anishbenji/carry-index/compare/bf4e40c...d01ba2f
[2026.12.27.1]: https://github.com/anishbenji/carry-index/compare/c64be39...bf4e40c
[2026.12.26.18]: https://github.com/anishbenji/carry-index/compare/f4178f2...c64be39
[2026.12.26.17]: https://github.com/anishbenji/carry-index/compare/204111e...f4178f2
[2026.12.26.16]: https://github.com/anishbenji/carry-index/compare/1d0af76...204111e
[2026.12.26.15]: https://github.com/anishbenji/carry-index/compare/32588d7...1d0af76
[2026.12.26.14]: https://github.com/anishbenji/carry-index/compare/6e429f9...32588d7
[2026.12.26.13]: https://github.com/anishbenji/carry-index/compare/2a07b92...6e429f9
[2026.12.26.12]: https://github.com/anishbenji/carry-index/actions/runs/51933468190/attempts/2
[2026.12.26.11]: https://github.com/anishbenji/carry-index/compare/4bde701...2a07b92
[2026.12.26.10]: https://github.com/anishbenji/carry-index/compare/eaa1332...4bde701
[2026.12.26.9]: https://github.com/anishbenji/carry-index/compare/d720aac...eaa1332
[2026.12.26.8]: https://github.com/anishbenji/carry-index/compare/3aedba8...d720aac
[2026.12.26.7]: https://github.com/anishbenji/carry-index/compare/501940f...3aedba8
[2026.12.26.6]: https://github.com/anishbenji/carry-index/compare/361316e...501940f
[2026.12.26.5]: https://github.com/anishbenji/carry-index/compare/b5cda58...361316e
[2026.12.26.4]: https://github.com/anishbenji/carry-index/compare/1cd5609...b5cda58
[2026.12.26.3]: https://github.com/anishbenji/carry-index/compare/bea6a2c...1cd5609
[2026.12.26.2]: https://github.com/anishbenji/carry-index/compare/6e5629f...bea6a2c
[2026.12.26.1]: https://github.com/anishbenji/carry-index/compare/8243fd3...6e5629f
[2026.12.25.40]: https://github.com/anishbenji/carry-index/compare/b2019fd...8243fd3
[2026.12.25.39]: https://github.com/anishbenji/carry-index/compare/dad9aa1...b2019fd
[2026.12.25.38]: https://github.com/anishbenji/carry-index/compare/5456bcd...dad9aa1
[2026.12.25.37]: https://github.com/anishbenji/carry-index/compare/2e45610...5456bcd
[2026.12.25.36]: https://github.com/anishbenji/carry-index/compare/b98f69f...2e45610
[2026.12.25.35]: https://github.com/anishbenji/carry-index/compare/2085deb...b98f69f
[2026.12.25.34]: https://github.com/anishbenji/carry-index/compare/652e612...2085deb
[2026.12.25.33]: https://github.com/anishbenji/carry-index/compare/018f6ef...652e612
[2026.12.25.32]: https://github.com/anishbenji/carry-index/compare/7db0107...018f6ef
[2026.12.25.31]: https://github.com/anishbenji/carry-index/compare/4d9ed67...7db0107
[2026.12.25.30]: https://github.com/anishbenji/carry-index/compare/bbcfa91...4d9ed67
[2026.12.25.29]: https://github.com/anishbenji/carry-index/compare/b212499...bbcfa91
[2026.12.25.28]: https://github.com/anishbenji/carry-index/compare/7140947...b212499
[2026.12.25.27]: https://github.com/anishbenji/carry-index/compare/e1c1b1d...7140947
[2026.12.25.26]: https://github.com/anishbenji/carry-index/compare/6033f7a...e1c1b1d
[2026.12.25.25]: https://github.com/anishbenji/carry-index/compare/83301a4...6033f7a
[2026.12.25.24]: https://github.com/anishbenji/carry-index/compare/2993357...83301a4
[2026.12.25.23]: https://github.com/anishbenji/carry-index/compare/13046db...2993357
[2026.12.25.22]: https://github.com/anishbenji/carry-index/compare/bb232e6...13046db
[2026.12.25.21]: https://github.com/anishbenji/carry-index/compare/73e29bd...bb232e6
[2026.12.25.20]: https://github.com/anishbenji/carry-index/compare/1885a99...73e29bd
[2026.12.25.19]: https://github.com/anishbenji/carry-index/compare/60ae61f...1885a99
[2026.12.25.18]: https://github.com/anishbenji/carry-index/compare/854802b...60ae61f
[2026.12.25.17]: https://github.com/anishbenji/carry-index/compare/b1150fd...854802b
[2026.12.25.16]: https://github.com/anishbenji/carry-index/compare/b694057...b1150fd
[2026.12.25.15]: https://github.com/anishbenji/carry-index/compare/0d59890...b694057
[2026.12.25.14]: https://github.com/anishbenji/carry-index/compare/3566e46...0d59890
[2026.12.25.13]: https://github.com/anishbenji/carry-index/compare/6e6a062...3566e46
[2026.12.25.12]: https://github.com/anishbenji/carry-index/compare/04d4a8f...6e6a062
[2026.12.25.11]: https://github.com/anishbenji/carry-index/compare/c33f539...04d4a8f
[2026.12.25.10]: https://github.com/anishbenji/carry-index/compare/d3d8237...c33f539
[2026.12.25.9]: https://github.com/anishbenji/carry-index/compare/141df48...d3d8237
[2026.12.25.8]: https://github.com/anishbenji/carry-index/compare/551bf23...141df48
[2026.12.25.7]: https://github.com/anishbenji/carry-index/compare/6a339ec...551bf23
[2026.12.25.6]: https://github.com/anishbenji/carry-index/compare/1131050...6a339ec
[2026.12.25.5]: https://github.com/anishbenji/carry-index/compare/69eb96b...1131050
[2026.12.25.4]: https://github.com/anishbenji/carry-index/compare/4899da6...69eb96b
[2026.12.25.3]: https://github.com/anishbenji/carry-index/compare/f759a17...4899da6
[2026.12.25.2]: https://github.com/anishbenji/carry-index/compare/b8b19ea...f759a17
[2026.12.25.1]: https://github.com/anishbenji/carry-index/compare/45d0ee8...b8b19ea
[2026.12.24.13]: https://github.com/anishbenji/carry-index/compare/f895e5c...45d0ee8
[2026.12.24.12]: https://github.com/anishbenji/carry-index/compare/9ed4b1e...f895e5c
[2026.12.24.11]: https://github.com/anishbenji/carry-index/compare/864d735...9ed4b1e
[2026.12.24.10]: https://github.com/anishbenji/carry-index/compare/604ee78...864d735
[2026.12.24.9]: https://github.com/anishbenji/carry-index/compare/21455c3...604ee78
[2026.12.24.8]: https://github.com/anishbenji/carry-index/compare/5e9f257...21455c3
[2026.12.24.7]: https://github.com/anishbenji/carry-index/compare/fe344cd...5e9f257
[2026.12.24.6]: https://github.com/anishbenji/carry-index/compare/a8c02f3...fe344cd
[2026.12.24.5]: https://github.com/anishbenji/carry-index/compare/654cba9...a8c02f3
[2026.12.24.4]: https://github.com/anishbenji/carry-index/compare/771ac88...654cba9
[2026.12.24.3]: https://github.com/anishbenji/carry-index/compare/0830f72...771ac88
[2026.12.24.2]: https://github.com/anishbenji/carry-index/compare/7cd8ffb...0830f72
[2026.12.24.1]: https://github.com/anishbenji/carry-index/compare/f984d5d...7cd8ffb
[2026.12.23.23]: https://github.com/anishbenji/carry-index/compare/c0558af...f984d5d
[2026.12.23.22]: https://github.com/anishbenji/carry-index/compare/2b5cbba...c0558af
[2026.12.23.21]: https://github.com/anishbenji/carry-index/compare/bd22c5b...2b5cbba
[2026.12.23.20]: https://github.com/anishbenji/carry-index/compare/eb97562...bd22c5b
[2026.12.23.19]: https://github.com/anishbenji/carry-index/compare/01a7998...eb97562
[2026.12.23.18]: https://github.com/anishbenji/carry-index/actions/runs/51322335499/attempts/2
[2026.12.23.17]: https://github.com/anishbenji/carry-index/compare/4c61df7...01a7998
[2026.12.23.16]: https://github.com/anishbenji/carry-index/compare/4d8131a...4c61df7
[2026.12.23.15]: https://github.com/anishbenji/carry-index/compare/ffecc8a...4d8131a
[2026.12.23.14]: https://github.com/anishbenji/carry-index/compare/a0c763c...ffecc8a
[2026.12.23.13]: https://github.com/anishbenji/carry-index/compare/20ee1cb...a0c763c
[2026.12.23.12]: https://github.com/anishbenji/carry-index/compare/fb0f0cc...20ee1cb
[2026.12.23.11]: https://github.com/anishbenji/carry-index/compare/481659e...fb0f0cc
[2026.12.23.10]: https://github.com/anishbenji/carry-index/compare/f210392...481659e
[2026.12.23.9]: https://github.com/anishbenji/carry-index/compare/bab6fae...f210392
[2026.12.23.8]: https://github.com/anishbenji/carry-index/compare/fe87f37...bab6fae
[2026.12.23.7]: https://github.com/anishbenji/carry-index/compare/fdab6f8...fe87f37
[2026.12.23.6]: https://github.com/anishbenji/carry-index/compare/730d930...fdab6f8
[2026.12.23.5]: https://github.com/anishbenji/carry-index/compare/8cca8fa...730d930
[2026.12.23.4]: https://github.com/anishbenji/carry-index/compare/191b163...8cca8fa
[2026.12.23.3]: https://github.com/anishbenji/carry-index/compare/c64acd4...191b163
[2026.12.23.2]: https://github.com/anishbenji/carry-index/compare/1b75175...c64acd4
[2026.12.23.1]: https://github.com/anishbenji/carry-index/compare/db45ad5...1b75175
[2026.12.22.11]: https://github.com/anishbenji/carry-index/compare/15ca7d3...db45ad5
[2026.12.22.10]: https://github.com/anishbenji/carry-index/compare/c5db7c7...15ca7d3
[2026.12.22.9]: https://github.com/anishbenji/carry-index/compare/7e64e4a...c5db7c7
[2026.12.22.8]: https://github.com/anishbenji/carry-index/compare/bdb424f...7e64e4a
[2026.12.22.7]: https://github.com/anishbenji/carry-index/compare/dc18e69...bdb424f
[2026.12.22.6]: https://github.com/anishbenji/carry-index/compare/6d699a9...dc18e69
[2026.12.22.5]: https://github.com/anishbenji/carry-index/compare/08bd43e...6d699a9
[2026.12.22.4]: https://github.com/anishbenji/carry-index/compare/9323519...08bd43e
[2026.12.22.3]: https://github.com/anishbenji/carry-index/compare/2808be4...9323519
[2026.12.22.2]: https://github.com/anishbenji/carry-index/compare/c50391a...2808be4
[2026.12.22.1]: https://github.com/anishbenji/carry-index/compare/699a53f...c50391a
[2026.12.21.30]: https://github.com/anishbenji/carry-index/compare/9abb2e4...699a53f
[2026.12.21.29]: https://github.com/anishbenji/carry-index/compare/14801e9...9abb2e4
[2026.12.21.28]: https://github.com/anishbenji/carry-index/compare/519f573...14801e9
[2026.12.21.27]: https://github.com/anishbenji/carry-index/compare/4a8d397...519f573
[2026.12.21.26]: https://github.com/anishbenji/carry-index/compare/c8f2cce...4a8d397
[2026.12.21.25]: https://github.com/anishbenji/carry-index/compare/94ff9a6...c8f2cce
[2026.12.21.24]: https://github.com/anishbenji/carry-index/compare/f481d48...94ff9a6
[2026.12.21.23]: https://github.com/anishbenji/carry-index/compare/bf4d23f...f481d48
[2026.12.21.22]: https://github.com/anishbenji/carry-index/compare/6b67117...bf4d23f
[2026.12.21.21]: https://github.com/anishbenji/carry-index/compare/bdafaa8...6b67117
[2026.12.21.20]: https://github.com/anishbenji/carry-index/compare/e991786...bdafaa8
[2026.12.21.19]: https://github.com/anishbenji/carry-index/compare/efdde41...e991786
[2026.12.21.18]: https://github.com/anishbenji/carry-index/compare/b2e52ab...efdde41
[2026.12.21.17]: https://github.com/anishbenji/carry-index/compare/c4cd0ff...b2e52ab
[2026.12.21.16]: https://github.com/anishbenji/carry-index/compare/b845530...c4cd0ff
[2026.12.21.15]: https://github.com/anishbenji/carry-index/compare/3cfc154...b845530
[2026.12.21.14]: https://github.com/anishbenji/carry-index/compare/bd4ed98...3cfc154
[2026.12.21.13]: https://github.com/anishbenji/carry-index/compare/478461f...bd4ed98
[2026.12.21.12]: https://github.com/anishbenji/carry-index/compare/0ac0806...478461f
[2026.12.21.11]: https://github.com/anishbenji/carry-index/compare/a9353a2...0ac0806
[2026.12.21.10]: https://github.com/anishbenji/carry-index/compare/982d3c6...a9353a2
[2026.12.21.9]: https://github.com/anishbenji/carry-index/compare/453e515...982d3c6
[2026.12.21.8]: https://github.com/anishbenji/carry-index/compare/8fd6584...453e515
[2026.12.21.7]: https://github.com/anishbenji/carry-index/compare/8103105...8fd6584
[2026.12.21.6]: https://github.com/anishbenji/carry-index/compare/b6cb9e9...8103105
[2026.12.21.5]: https://github.com/anishbenji/carry-index/compare/16e8248...b6cb9e9
[2026.12.21.4]: https://github.com/anishbenji/carry-index/compare/3182669...16e8248
[2026.12.21.3]: https://github.com/anishbenji/carry-index/compare/75d05df...3182669
[2026.12.21.2]: https://github.com/anishbenji/carry-index/compare/dde1afe...75d05df
[2026.12.21.1]: https://github.com/anishbenji/carry-index/compare/595bf1e...dde1afe
[2026.12.20.8]: https://github.com/anishbenji/carry-index/compare/5e7dca6...595bf1e
[2026.12.20.7]: https://github.com/anishbenji/carry-index/compare/d29c08f...5e7dca6
[2026.12.20.6]: https://github.com/anishbenji/carry-index/compare/49e1bb5...d29c08f
[2026.12.20.5]: https://github.com/anishbenji/carry-index/compare/675070e...49e1bb5
[2026.12.20.4]: https://github.com/anishbenji/carry-index/compare/17936cc...675070e
[2026.12.20.3]: https://github.com/anishbenji/carry-index/actions/runs/50547999649/attempts/2
[2026.12.20.2]: https://github.com/anishbenji/carry-index/compare/b23e1e3...17936cc
[2026.12.20.1]: https://github.com/anishbenji/carry-index/compare/adaacfc...b23e1e3
[2026.12.19.25]: https://github.com/anishbenji/carry-index/compare/2824038...adaacfc
[2026.12.19.24]: https://github.com/anishbenji/carry-index/compare/f77176e...2824038
[2026.12.19.23]: https://github.com/anishbenji/carry-index/compare/30c291e...f77176e
[2026.12.19.22]: https://github.com/anishbenji/carry-index/compare/27917e9...30c291e
[2026.12.19.21]: https://github.com/anishbenji/carry-index/compare/0025d1b...27917e9
[2026.12.19.20]: https://github.com/anishbenji/carry-index/compare/fb5f13c...0025d1b
[2026.12.19.19]: https://github.com/anishbenji/carry-index/compare/f56630e...fb5f13c
[2026.12.19.18]: https://github.com/anishbenji/carry-index/compare/d281ef8...f56630e
[2026.12.19.17]: https://github.com/anishbenji/carry-index/compare/121a643...d281ef8
[2026.12.19.16]: https://github.com/anishbenji/carry-index/compare/57fb0b4...121a643
[2026.12.19.15]: https://github.com/anishbenji/carry-index/compare/af95089...57fb0b4
[2026.12.19.14]: https://github.com/anishbenji/carry-index/compare/fb29e19...af95089
[2026.12.19.13]: https://github.com/anishbenji/carry-index/compare/17a10d0...fb29e19
[2026.12.19.12]: https://github.com/anishbenji/carry-index/compare/0b66fa0...17a10d0
[2026.12.19.11]: https://github.com/anishbenji/carry-index/compare/a30a33e...0b66fa0
[2026.12.19.10]: https://github.com/anishbenji/carry-index/compare/f4ba32e...a30a33e
[2026.12.19.9]: https://github.com/anishbenji/carry-index/compare/f2116f3...f4ba32e
[2026.12.19.8]: https://github.com/anishbenji/carry-index/compare/eaa63ee...f2116f3
[2026.12.19.7]: https://github.com/anishbenji/carry-index/compare/b78730a...eaa63ee
[2026.12.19.6]: https://github.com/anishbenji/carry-index/compare/f26c211...b78730a
[2026.12.19.5]: https://github.com/anishbenji/carry-index/compare/4cde442...f26c211
[2026.12.19.4]: https://github.com/anishbenji/carry-index/compare/a594839...4cde442
[2026.12.19.3]: https://github.com/anishbenji/carry-index/compare/db5bbe6...a594839
[2026.12.19.2]: https://github.com/anishbenji/carry-index/compare/dab99e5...db5bbe6
[2026.12.19.1]: https://github.com/anishbenji/carry-index/compare/c148f60...dab99e5
[2026.12.18.13]: https://github.com/anishbenji/carry-index/compare/1d1db93...c148f60
[2026.12.18.12]: https://github.com/anishbenji/carry-index/compare/efe6f8e...1d1db93
[2026.12.18.11]: https://github.com/anishbenji/carry-index/compare/f6c3380...efe6f8e
[2026.12.18.10]: https://github.com/anishbenji/carry-index/compare/ba26645...f6c3380
[2026.12.18.9]: https://github.com/anishbenji/carry-index/compare/e78d702...ba26645
[2026.12.18.8]: https://github.com/anishbenji/carry-index/compare/debb090...e78d702
[2026.12.18.7]: https://github.com/anishbenji/carry-index/compare/94e7f3f...debb090
[2026.12.18.6]: https://github.com/anishbenji/carry-index/compare/3ead9fe...94e7f3f
[2026.12.18.5]: https://github.com/anishbenji/carry-index/compare/6212263...3ead9fe
[2026.12.18.4]: https://github.com/anishbenji/carry-index/compare/ef71535...6212263
[2026.12.18.3]: https://github.com/anishbenji/carry-index/compare/eee1ac4...ef71535
[2026.12.18.2]: https://github.com/anishbenji/carry-index/compare/73c2d90...eee1ac4
[2026.12.18.1]: https://github.com/anishbenji/carry-index/compare/48b6e04...73c2d90
[2026.12.17.17]: https://github.com/anishbenji/carry-index/compare/a51e262...48b6e04
[2026.12.17.16]: https://github.com/anishbenji/carry-index/compare/99ce246...a51e262
[2026.12.17.15]: https://github.com/anishbenji/carry-index/compare/056fc75...99ce246
[2026.12.17.14]: https://github.com/anishbenji/carry-index/compare/3339f4f...056fc75
[2026.12.17.13]: https://github.com/anishbenji/carry-index/compare/84a53ea...3339f4f
[2026.12.17.12]: https://github.com/anishbenji/carry-index/compare/2d48f63...84a53ea
[2026.12.17.11]: https://github.com/anishbenji/carry-index/compare/67c70a7...2d48f63
[2026.12.17.10]: https://github.com/anishbenji/carry-index/compare/6a7874d...67c70a7
[2026.12.17.9]: https://github.com/anishbenji/carry-index/compare/9a5f22e...6a7874d
[2026.12.17.8]: https://github.com/anishbenji/carry-index/compare/4c3ea88...9a5f22e
[2026.12.17.7]: https://github.com/anishbenji/carry-index/compare/054dadd...4c3ea88
[2026.12.17.6]: https://github.com/anishbenji/carry-index/compare/008851c...054dadd
[2026.12.17.5]: https://github.com/anishbenji/carry-index/compare/9cd32ca...008851c
[2026.12.17.4]: https://github.com/anishbenji/carry-index/compare/f8c87fd...9cd32ca
[2026.12.17.3]: https://github.com/anishbenji/carry-index/compare/5f60167...f8c87fd
[2026.12.17.2]: https://github.com/anishbenji/carry-index/compare/d321ace...5f60167
[2026.12.17.1]: https://github.com/anishbenji/carry-index/compare/7244d95...d321ace
[2026.12.16.14]: https://github.com/anishbenji/carry-index/compare/4073079...7244d95
[2026.12.16.13]: https://github.com/anishbenji/carry-index/compare/d48e5da...4073079
[2026.12.16.12]: https://github.com/anishbenji/carry-index/compare/13f482d...d48e5da
[2026.12.16.11]: https://github.com/anishbenji/carry-index/compare/c6767ec...13f482d
[2026.12.16.10]: https://github.com/anishbenji/carry-index/compare/4da7a01...c6767ec
[2026.12.16.9]: https://github.com/anishbenji/carry-index/compare/61493f1...4da7a01
[2026.12.16.8]: https://github.com/anishbenji/carry-index/compare/842bd9b...61493f1
[2026.12.16.7]: https://github.com/anishbenji/carry-index/compare/a0335e3...842bd9b
[2026.12.16.6]: https://github.com/anishbenji/carry-index/compare/9340a01...a0335e3
[2026.12.16.5]: https://github.com/anishbenji/carry-index/compare/9ccb84c...9340a01
[2026.12.16.4]: https://github.com/anishbenji/carry-index/compare/f89f0c3...9ccb84c
[2026.12.16.3]: https://github.com/anishbenji/carry-index/compare/be59122...f89f0c3
[2026.12.16.2]: https://github.com/anishbenji/carry-index/compare/da3587f...be59122
[2026.12.16.1]: https://github.com/anishbenji/carry-index/compare/d638d72...da3587f
[2026.12.15.13]: https://github.com/anishbenji/carry-index/compare/dc5dcfe...d638d72
[2026.12.15.12]: https://github.com/anishbenji/carry-index/compare/d1d25be...dc5dcfe
[2026.12.15.11]: https://github.com/anishbenji/carry-index/compare/d473994...d1d25be
[2026.12.15.10]: https://github.com/anishbenji/carry-index/compare/c1f551d...d473994
[2026.12.15.9]: https://github.com/anishbenji/carry-index/compare/7155e10...c1f551d
[2026.12.15.8]: https://github.com/anishbenji/carry-index/compare/359b879...7155e10
[2026.12.15.7]: https://github.com/anishbenji/carry-index/compare/cd75b05...359b879
[2026.12.15.6]: https://github.com/anishbenji/carry-index/compare/855fc7b...cd75b05
[2026.12.15.5]: https://github.com/anishbenji/carry-index/compare/cb78539...855fc7b
[2026.12.15.4]: https://github.com/anishbenji/carry-index/compare/147605c...cb78539
[2026.12.15.3]: https://github.com/anishbenji/carry-index/compare/8d37833...147605c
[2026.12.15.2]: https://github.com/anishbenji/carry-index/compare/546f7c1...8d37833
[2026.12.15.1]: https://github.com/anishbenji/carry-index/compare/5b2a0b3...546f7c1
[2026.12.14.14]: https://github.com/anishbenji/carry-index/compare/13951b9...5b2a0b3
[2026.12.14.13]: https://github.com/anishbenji/carry-index/compare/c7cb1b6...13951b9
[2026.12.14.12]: https://github.com/anishbenji/carry-index/compare/afa7dd0...c7cb1b6
[2026.12.14.11]: https://github.com/anishbenji/carry-index/compare/31f45be...afa7dd0
[2026.12.14.10]: https://github.com/anishbenji/carry-index/compare/6121e2b...31f45be
[2026.12.14.9]: https://github.com/anishbenji/carry-index/compare/69abccd...6121e2b
[2026.12.14.8]: https://github.com/anishbenji/carry-index/compare/0a5c1f0...69abccd
[2026.12.14.7]: https://github.com/anishbenji/carry-index/compare/8d0851f...0a5c1f0
[2026.12.14.6]: https://github.com/anishbenji/carry-index/compare/7a27eea...8d0851f
[2026.12.14.5]: https://github.com/anishbenji/carry-index/compare/44e7b96...7a27eea
[2026.12.14.4]: https://github.com/anishbenji/carry-index/compare/ec869ec...44e7b96
[2026.12.14.3]: https://github.com/anishbenji/carry-index/compare/99fe6ad...ec869ec
[2026.12.14.2]: https://github.com/anishbenji/carry-index/compare/7770cbc...99fe6ad
[2026.12.14.1]: https://github.com/anishbenji/carry-index/compare/b137408...7770cbc
[2026.12.13.10]: https://github.com/anishbenji/carry-index/compare/99c2032...b137408
[2026.12.13.9]: https://github.com/anishbenji/carry-index/compare/0e20fbc...99c2032
[2026.12.13.8]: https://github.com/anishbenji/carry-index/compare/c38f512...0e20fbc
[2026.12.13.7]: https://github.com/anishbenji/carry-index/compare/a92bd5f...c38f512
[2026.12.13.6]: https://github.com/anishbenji/carry-index/compare/df420ae...a92bd5f
[2026.12.13.5]: https://github.com/anishbenji/carry-index/compare/085c90c...df420ae
[2026.12.13.4]: https://github.com/anishbenji/carry-index/compare/0b54efa...085c90c
[2026.12.13.3]: https://github.com/anishbenji/carry-index/compare/2d177df...0b54efa
[2026.12.13.2]: https://github.com/anishbenji/carry-index/compare/c704415...2d177df
[2026.12.13.1]: https://github.com/anishbenji/carry-index/compare/be94374...c704415
[2026.12.12.10]: https://github.com/anishbenji/carry-index/compare/6228fcc...be94374
[2026.12.12.9]: https://github.com/anishbenji/carry-index/compare/51ad883...6228fcc
[2026.12.12.8]: https://github.com/anishbenji/carry-index/compare/0074b14...51ad883
[2026.12.12.7]: https://github.com/anishbenji/carry-index/compare/9ca1e6e...0074b14
[2026.12.12.6]: https://github.com/anishbenji/carry-index/compare/fe9475e...9ca1e6e
[2026.12.12.5]: https://github.com/anishbenji/carry-index/compare/b8b086d...fe9475e
[2026.12.12.4]: https://github.com/anishbenji/carry-index/compare/6b533ce...b8b086d
[2026.12.12.3]: https://github.com/anishbenji/carry-index/compare/05baec2...6b533ce
[2026.12.12.2]: https://github.com/anishbenji/carry-index/compare/977dc8c...05baec2
[2026.12.12.1]: https://github.com/anishbenji/carry-index/compare/bb7090b...977dc8c
[2026.12.11.8]: https://github.com/anishbenji/carry-index/compare/9d43fbe...bb7090b
[2026.12.11.7]: https://github.com/anishbenji/carry-index/compare/29193a0...9d43fbe
[2026.12.11.6]: https://github.com/anishbenji/carry-index/compare/c20c459...29193a0
[2026.12.11.5]: https://github.com/anishbenji/carry-index/compare/41dc34f...c20c459
[2026.12.11.4]: https://github.com/anishbenji/carry-index/compare/4a09dbf...41dc34f
[2026.12.11.3]: https://github.com/anishbenji/carry-index/compare/44b6858...4a09dbf
[2026.12.11.2]: https://github.com/anishbenji/carry-index/compare/709bc9e...44b6858
[2026.12.11.1]: https://github.com/anishbenji/carry-index/compare/f1fa152...709bc9e
[2026.12.10.14]: https://github.com/anishbenji/carry-index/compare/cfc6fbb...f1fa152
[2026.12.10.13]: https://github.com/anishbenji/carry-index/actions/runs/48593744962/attempts/2
[2026.12.10.12]: https://github.com/anishbenji/carry-index/compare/44e8374...cfc6fbb
[2026.12.10.11]: https://github.com/anishbenji/carry-index/compare/d2bf309...44e8374
[2026.12.10.10]: https://github.com/anishbenji/carry-index/compare/d652dfb...d2bf309
[2026.12.10.9]: https://github.com/anishbenji/carry-index/compare/2b36fae...d652dfb
[2026.12.10.8]: https://github.com/anishbenji/carry-index/compare/36ea01f...2b36fae
[2026.12.10.7]: https://github.com/anishbenji/carry-index/compare/de54a02...36ea01f
[2026.12.10.6]: https://github.com/anishbenji/carry-index/compare/7ea0f0a...de54a02
[2026.12.10.5]: https://github.com/anishbenji/carry-index/compare/1f4cadd...7ea0f0a
[2026.12.10.4]: https://github.com/anishbenji/carry-index/compare/8bd03a8...1f4cadd
[2026.12.10.3]: https://github.com/anishbenji/carry-index/compare/a1d9805...8bd03a8
[2026.12.10.2]: https://github.com/anishbenji/carry-index/actions/runs/48381049317/attempts/2
[2026.12.10.1]: https://github.com/anishbenji/carry-index/compare/a125e02...a1d9805
[2026.12.09.16]: https://github.com/anishbenji/carry-index/compare/fa8f9d5...a125e02
[2026.12.09.15]: https://github.com/anishbenji/carry-index/compare/6b462ae...fa8f9d5
[2026.12.09.14]: https://github.com/anishbenji/carry-index/compare/34e80f8...6b462ae
[2026.12.09.13]: https://github.com/anishbenji/carry-index/compare/b03be39...34e80f8
[2026.12.09.12]: https://github.com/anishbenji/carry-index/compare/013d75d...b03be39
[2026.12.09.11]: https://github.com/anishbenji/carry-index/actions/runs/48172136417/attempts/3
[2026.12.09.10]: https://github.com/anishbenji/carry-index/actions/runs/48172136417/attempts/2
[2026.12.09.9]: https://github.com/anishbenji/carry-index/compare/226a7c7...013d75d
[2026.12.09.8]: https://github.com/anishbenji/carry-index/compare/4e0788f...226a7c7
[2026.12.09.7]: https://github.com/anishbenji/carry-index/actions/runs/48165581024/attempts/2
[2026.12.09.6]: https://github.com/anishbenji/carry-index/compare/dedb005...4e0788f
[2026.12.09.5]: https://github.com/anishbenji/carry-index/compare/1c7244c...dedb005
[2026.12.09.4]: https://github.com/anishbenji/carry-index/compare/cfcfac0...1c7244c
[2026.12.09.3]: https://github.com/anishbenji/carry-index/actions/runs/48136729204/attempts/3
[2026.12.09.2]: https://github.com/anishbenji/carry-index/actions/runs/48136729204/attempts/2
[2026.12.09.1]: https://github.com/anishbenji/carry-index/compare/415fd90...cfcfac0
[2026.12.08.18]: https://github.com/anishbenji/carry-index/compare/7244b2b...415fd90
[2026.12.08.17]: https://github.com/anishbenji/carry-index/actions/runs/48116257838/attempts/2
[2026.12.08.16]: https://github.com/anishbenji/carry-index/compare/2cd11e0...7244b2b
[2026.12.08.15]: https://github.com/anishbenji/carry-index/actions/runs/48107078877/attempts/2
[2026.12.08.14]: https://github.com/anishbenji/carry-index/compare/bae556b...2cd11e0
[2026.12.08.13]: https://github.com/anishbenji/carry-index/compare/1f5d5bb...bae556b
[2026.12.08.12]: https://github.com/anishbenji/carry-index/compare/14dd396...1f5d5bb
[2026.12.08.11]: https://github.com/anishbenji/carry-index/compare/f4c7983...14dd396
[2026.12.08.10]: https://github.com/anishbenji/carry-index/compare/33bdf5e...f4c7983
[2026.12.08.9]: https://github.com/anishbenji/carry-index/compare/30c17ae...33bdf5e
[2026.12.08.8]: https://github.com/anishbenji/carry-index/compare/23e5963...30c17ae
[2026.12.08.7]: https://github.com/anishbenji/carry-index/compare/a845997...23e5963
[2026.12.08.6]: https://github.com/anishbenji/carry-index/compare/2266df9...a845997
[2026.12.08.5]: https://github.com/anishbenji/carry-index/compare/f9f7614...2266df9
[2026.12.08.4]: https://github.com/anishbenji/carry-index/compare/8867fc6...f9f7614
[2026.12.08.3]: https://github.com/anishbenji/carry-index/compare/17b08cd...8867fc6
[2026.12.08.2]: https://github.com/anishbenji/carry-index/compare/e211b96...17b08cd
[2026.12.08.1]: https://github.com/anishbenji/carry-index/compare/0a95f90...e211b96
[2026.12.07.8]: https://github.com/anishbenji/carry-index/compare/97501ac...0a95f90
[2026.12.07.7]: https://github.com/anishbenji/carry-index/compare/6ec2465...97501ac
[2026.12.07.6]: https://github.com/anishbenji/carry-index/compare/0799106...6ec2465
[2026.12.07.5]: https://github.com/anishbenji/carry-index/actions/runs/47851501533/attempts/1
[2026.12.07.4]: https://github.com/anishbenji/carry-index/compare/d6304f7...0799106
[2026.12.07.3]: https://github.com/anishbenji/carry-index/compare/ccd4fa1...d6304f7
[2026.12.07.2]: https://github.com/anishbenji/carry-index/compare/5bc270c...ccd4fa1
[2026.12.07.1]: https://github.com/anishbenji/carry-index/compare/4cc96a7...5bc270c
[2026.12.06.1]: https://github.com/anishbenji/carry-index/actions/runs/47654959046/attempts/1
[2026.12.05.5]: https://github.com/anishbenji/carry-index/actions/runs/47524183785/attempts/1
[2026.12.05.4]: https://github.com/anishbenji/carry-index/compare/a70ca30...4cc96a7
[2026.12.05.3]: https://github.com/anishbenji/carry-index/compare/f3df754...a70ca30
[2026.12.05.2]: https://github.com/anishbenji/carry-index/compare/304aaa4...f3df754
[2026.12.05.1]: https://github.com/anishbenji/carry-index/compare/18066d4...304aaa4
[2026.12.04.9]: https://github.com/anishbenji/carry-index/compare/c51ea7f...18066d4
[2026.12.04.8]: https://github.com/anishbenji/carry-index/compare/5ed6718...c51ea7f
[2026.12.04.7]: https://github.com/anishbenji/carry-index/compare/ed57f3e...5ed6718
[2026.12.04.6]: https://github.com/anishbenji/carry-index/compare/1d69b7a...ed57f3e
[2026.12.04.5]: https://github.com/anishbenji/carry-index/compare/3d3a1b7...1d69b7a
[2026.12.04.4]: https://github.com/anishbenji/carry-index/actions/runs/47272058063/attempts/1
[2026.12.04.3]: https://github.com/anishbenji/carry-index/compare/1c9a2e0...3d3a1b7
[2026.12.04.2]: https://github.com/anishbenji/carry-index/compare/c7c90f1...1c9a2e0
[2026.12.04.1]: https://github.com/anishbenji/carry-index/compare/0477fca...c7c90f1
[2026.12.03.8]: https://github.com/anishbenji/carry-index/compare/a264f6b...0477fca
[2026.12.03.7]: https://github.com/anishbenji/carry-index/compare/8631030...a264f6b
[2026.12.03.6]: https://github.com/anishbenji/carry-index/compare/3dd7602...8631030
[2026.12.03.5]: https://github.com/anishbenji/carry-index/compare/c44aab1...3dd7602
[2026.12.03.4]: https://github.com/anishbenji/carry-index/compare/59f0cb8...c44aab1
[2026.12.03.3]: https://github.com/anishbenji/carry-index/compare/bdd3e1b...59f0cb8
[2026.12.03.2]: https://github.com/anishbenji/carry-index/compare/41ca9d0...bdd3e1b
[2026.12.03.1]: https://github.com/anishbenji/carry-index/actions/runs/47030280999/attempts/1
[2026.12.02.11]: https://github.com/anishbenji/carry-index/compare/7efd1d3...41ca9d0
[2026.12.02.10]: https://github.com/anishbenji/carry-index/compare/dc18fb9...7efd1d3
[2026.12.02.9]: https://github.com/anishbenji/carry-index/compare/19c5c29...dc18fb9
[2026.12.02.8]: https://github.com/anishbenji/carry-index/compare/05513dc...19c5c29
[2026.12.02.7]: https://github.com/anishbenji/carry-index/compare/f104fb6...05513dc
[2026.12.02.6]: https://github.com/anishbenji/carry-index/compare/da1ab13...f104fb6
[2026.12.02.5]: https://github.com/anishbenji/carry-index/compare/dce5eb7...da1ab13
[2026.12.02.4]: https://github.com/anishbenji/carry-index/compare/294cb9d...dce5eb7
[2026.12.02.3]: https://github.com/anishbenji/carry-index/compare/ee915ff...294cb9d
[2026.12.02.2]: https://github.com/anishbenji/carry-index/compare/e231842...ee915ff
[2026.12.02.1]: https://github.com/anishbenji/carry-index/actions/runs/46761375374/attempts/1
[2026.12.01.8]: https://github.com/anishbenji/carry-index/compare/5df12cc...e231842
[2026.12.01.7]: https://github.com/anishbenji/carry-index/compare/2f2f5fa...5df12cc
[2026.12.01.6]: https://github.com/anishbenji/carry-index/compare/279fdaa...2f2f5fa
[2026.12.01.5]: https://github.com/anishbenji/carry-index/compare/0900049...279fdaa
[2026.12.01.4]: https://github.com/anishbenji/carry-index/compare/5ba1239...0900049
[2026.12.01.3]: https://github.com/anishbenji/carry-index/compare/2ffc536...5ba1239
[2026.12.01.2]: https://github.com/anishbenji/carry-index/compare/9efc396...2ffc536
[2026.12.01.1]: https://github.com/anishbenji/carry-index/compare/9db5995...9efc396
[2026.11.30.6]: https://github.com/anishbenji/carry-index/compare/93ca8eb...9db5995
[2026.11.30.5]: https://github.com/anishbenji/carry-index/actions/runs/46449637061
[2026.11.30.4]: https://github.com/anishbenji/carry-index/compare/a82735a...93ca8eb
[2026.11.30.3]: https://github.com/anishbenji/carry-index/compare/e8a79bf...a82735a
[2026.11.30.2]: https://github.com/anishbenji/carry-index/compare/1b958c7...e8a79bf
[2026.11.30.1]: https://github.com/anishbenji/carry-index/compare/ec2bdce...1b958c7
[2026.11.29.4]: https://github.com/anishbenji/carry-index/actions/runs/46267008690
[2026.11.29.3]: https://github.com/anishbenji/carry-index/compare/a42e967...ec2bdce
[2026.11.29.2]: https://github.com/anishbenji/carry-index/compare/1ac1b33...a42e967
[2026.11.29.1]: https://github.com/anishbenji/carry-index/compare/7cf16bd...1ac1b33
[2026.11.28.4]: https://github.com/anishbenji/carry-index/compare/7aeab7c...7cf16bd
[2026.11.28.3]: https://github.com/anishbenji/carry-index/compare/40be2c0...7aeab7c
[2026.11.28.2]: https://github.com/anishbenji/carry-index/compare/3200675...40be2c0
[2026.11.28.1]: https://github.com/anishbenji/carry-index/commit/3200675
