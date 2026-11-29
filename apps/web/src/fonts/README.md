# Fonts

`archivo-latin.woff2` is the site's one font file (ADR-0050): Archivo, a variable font with the weight (300 to 900)
and width (72 to 125) axes, 62,312 bytes, SHA-256
`c3127ed8e028824aaaad39066ec78fd87b3776e72ce42af5b6e7fbe69dfa0a68`. Copyright 2020 The Archivo Project Authors,
licensed under the SIL Open Font License 1.1 (`OFL.txt`). The OFL names no reserved font name for Archivo, so the
cut below keeps the name.

## Where it came from

The Latin file Google Fonts serves for `family=Archivo:wdth,wght@62..125,100..900`, fetched once on 29 Nov 2026:

- stylesheet: `https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&display=swap` (the
  `/* latin */` block, requested with a current Chrome user agent)
- file: `https://fonts.gstatic.com/s/archivo/v25/k3kQo8UDI-1M0wlSfdnoLmvDIaI.woff2`, 90,096 bytes, SHA-256
  `4c98b9d490d1698ec95f2ff17a6c7d0e72691864c0c5d7bc2a2c161b45afe5ad`

The site never requests either address; the file is served from the site's own `/assets/`.

## How it was cut

With fontTools 4 in a throwaway environment outside the repository (`uv run --no-project --with fonttools --with
brotli`), no project dependency:

1. `fontTools.varLib.instancer`: weight limited to 300..900 and width to 72..125 (the ranges the stylesheet uses).
2. `fontTools.subset`: glyphs for U+0020-007E, the Latin-1 punctuation and accented letters the site and western
   European names use (U+00A0, A3, A9, AB, AE, B0-B3, B5, B7, B9, BB-BE, C5, C9, D6, D7, DC, DF, E0-E2, E4, E5,
   E7-EB, ED, EF, F1, F3, F4, F6-F8, FA, FC), U+0131, U+0152-0153, U+02BC, U+02C6, U+02DA, U+02DC and
   U+2000-2215 where the source has them; layout features `kern`, `liga`, `ccmp`, `locl`, `rvrn`, `tnum`, `pnum`;
   name records 0-6, 13, 14 and 25; flavour `woff2`.

A character outside the file is drawn in the system font. To add one, repeat the two steps with the wider set and
update the size row in the root `package.json` and ADR-0050's numbers.

The deploy gate accepts this file only by its SHA-256 (`REVIEWED_FONT_SHA256` in `packages/deploy/src/allow-list.ts`):
its body is Brotli-compressed, so the canary and email scans cannot read it. Replacing the font means changing that
line too, which never auto-merges.
