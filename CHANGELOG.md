# Changelog

What changed on Carry Journal ([carryjournal.com](https://carryjournal.com)) with each release.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Every deployment is a release: each merge
to `main`, and the daily scheduled rebuild. Releases are named by date, `YYYY.MM.DD.N`, where `N` counts that day's
deployments. Dates and times are India Standard Time (IST). A release that changes nothing a reader sees says so.

## [2026.11.30.7] - 2026-11-30

No change to the site.

### Added

- A changelog in the repository (this file), with the history of every release so far.

## [2026.11.30.6] - 2026-11-30

Deployed 22:12 IST.

### Fixed

- Every view of a bag is now drawn with its body at the same height, so the front, side and back drawings of one bag
  compare at true scale on the listing cards and bag pages.
- The front and back views stand on the same base line as the side view, and the straps of a back view no longer run
  into its "Back" label.

## [2026.11.30.5] - 2026-11-30

Deployed 20:52 IST. The daily scheduled rebuild, with no change to the site.

## [2026.11.30.4] - 2026-11-30

Deployed 20:25 IST. No change to the site.

### Changed

- Speed checks in the test suite measure processor time instead of clock time, so a busy build machine no longer
  fails them. Checks that cover every drawing or every page now run once per drawing or page.

## [2026.11.30.3] - 2026-11-30

Deployed 14:05 IST. No change to the site.

### Changed

- The project rules now name the only test web addresses the repository's email check accepts.

## [2026.11.30.2] - 2026-11-30

Deployed 11:44 IST.

### Added

- Full listing cards: a switch between a bag's versions, drawn dimensions, specs with a source for each figure, the
  points for and against, and what the maker says.
- A comparison table on the listing, with the best and weakest figure in each column marked.
- Back and three-quarter drawings for every bag, loaded only when a card's views switch asks for them.
- 16 diagrams in the fabric notes.
- Archivo as the site's display font, served from the site itself.
- The updated side view of the CT21 Plus.

### Changed

- Every figure on a card now links to where it came from: weight, price, dimensions, opening and laptop size.

## [2026.11.30.1] - 2026-11-30

Deployed 00:32 IST. No change to the site.

### Changed

- Research notes on Ultradyne, Axodyne and other UHMWPE fabrics, kept in the repository for later fabric notes.
- Airline size records rewritten with whole numbers, as the airline checker writes them.

## [2026.11.29.4] - 2026-11-29

Deployed 18:51 IST. A scheduled rebuild with no change to the site.

## [2026.11.29.3] - 2026-11-29

Deployed 14:20 IST.

### Changed

- The listing chart's lines match the approved design: ten density lines from 60 to 15 g/L on a red-to-teal ramp,
  dark axes, short leader lines from each dot to its label, and one bar joining the versions of a bag at the same
  volume.
- Every line in the chart reaches at least 3:1 contrast against the page in the light theme.

### Fixed

- The airline checker accepts only the airline's own `https` site as a source.

## [2026.11.29.2] - 2026-11-29

Deployed 13:07 IST. No visible change.

### Changed

- Three lines in the bag records no longer mention the owner's own bags.

## [2026.11.29.1] - 2026-11-29

Deployed 11:37 IST. At 12:15 IST the site went live at carryjournal.com, with this release; until then it was
only on its preview address. mycarryjournal.com forwards to it.

### Added

- The approved design for the listing and the 12 bag pages: the hero, the two fabric families, a weight-against-volume
  chart, spec sheets with line drawings and the comparison table.
- Fabric notes: a hub at `/fabrics`, eight fabric pages, a fabric comparison and a glossary.
- `/about` and `/sources`.
- A theme switch on every page, a metric and imperial switch where there are measurements, and sort and filter on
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

Deployed 17:16 IST. No change to the site.

### Changed

- The recorded decision on who may reach the private app: the owner's own devices only.

## [2026.11.28.2] - 2026-11-28

Deployed 16:40 IST. No change to the site.

### Changed

- Results of the technical trial and the decision records that followed it.

## [2026.11.28.1] - 2026-11-28

Deployed 15:46 IST. The first deployment, with no pages yet.

### Added

- Automatic deployment: every merge to `main` builds the site and deploys it, after a gate that checks no private data
  and only allowed files go out.
- Security headers on every response.

[2026.11.30.7]: https://github.com/anishbenji/carry-index/compare/9db5995...main
[2026.11.30.6]: https://github.com/anishbenji/carry-index/compare/93ca8eb...9db5995
[2026.11.30.5]: https://github.com/anishbenji/carry-index/commit/93ca8eb
[2026.11.30.4]: https://github.com/anishbenji/carry-index/compare/a82735a...93ca8eb
[2026.11.30.3]: https://github.com/anishbenji/carry-index/compare/e8a79bf...a82735a
[2026.11.30.2]: https://github.com/anishbenji/carry-index/compare/1b958c7...e8a79bf
[2026.11.30.1]: https://github.com/anishbenji/carry-index/compare/ec2bdce...1b958c7
[2026.11.29.4]: https://github.com/anishbenji/carry-index/commit/ec2bdce
[2026.11.29.3]: https://github.com/anishbenji/carry-index/compare/a42e967...ec2bdce
[2026.11.29.2]: https://github.com/anishbenji/carry-index/compare/1ac1b33...a42e967
[2026.11.29.1]: https://github.com/anishbenji/carry-index/compare/7cf16bd...1ac1b33
[2026.11.28.4]: https://github.com/anishbenji/carry-index/compare/7aeab7c...7cf16bd
[2026.11.28.3]: https://github.com/anishbenji/carry-index/compare/40be2c0...7aeab7c
[2026.11.28.2]: https://github.com/anishbenji/carry-index/compare/3200675...40be2c0
[2026.11.28.1]: https://github.com/anishbenji/carry-index/commit/3200675
