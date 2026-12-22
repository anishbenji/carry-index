# Scale lab

Prototype tools for the 1,000-bag study. Everything they write goes to `.scale/`, which Git ignores. No synthetic bag ever
enters `data/`.

| Command | What it does |
| --- | --- |
| `bun tools/scale/generate.ts 1000 --bypass` | A copy of this checkout in `.scale/1000` with 1,000 bags: the real ones and clones with invented makers, names, figures, sources (`example.com`) and their own drawing files. `--bypass` lifts the limits listed in `bypass.ts`, in the copy only. `--out .scale/<name>` names it; `--as 300` keeps a 300-bag copy's makers |
| `cd .scale/1000 && bun run --filter '@cj/web' build` | Builds it. A `LIMIT` line is a limit that would have stopped the build |
| `bun tools/scale/bytes.ts .scale/1000 …` | The largest page of each kind and each shared file against its limit |
| `bun tools/scale/measure.ts --runs 5 .scale/1000 .scale/p1000` | Times `/backpacks` on a slow phone, copies taking turns. `--fast` lifts the network limit |
| `bun tools/scale/same.ts <before> <after>` | Every page's words and links, and 25 filter, sort and link choices, card by card |
| `bun tools/scale/same-widgets.ts <before> <after>` | The airline results and the charts |
| `bun tools/scale/changed.ts <copy> <copy with one more bag>` | What a returning reader downloads again |
| `bun tools/scale/options.ts <built copy> …` | What each way to filter a long list costs |
| `bun tools/scale/parts.ts <copy> [<page>]` | What a list page's bytes are made of |
| `bun tools/scale/journeys.ts <before> <after> [--phone]` | Filters, sorts, page turns and Back, step by step, then pages without scripts and in print |
| `bun tools/scale/back.ts <copy> …` | How far from their card Back leaves a reader |
| `bun tools/scale/popin.ts [--failures] <copy> …` | Empty places while scrolling fast, and files that don't come |

The findings are in `REPORT.md`. Add `--grown` to `same.ts` for copies of more bags than today's.

To compare with `main`, run `generate.ts` from a checkout of `main` that has this folder copied in.
