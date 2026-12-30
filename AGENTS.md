# The Carry Index: notes for agents

One public repository (`anishbenji/carry-index`) for two apps: **Carry Journal**, the public site
(carryjournal.com), and **Kit Watch**, the private app (kit.carryjournal.com). "Carry Index" is the internal
name only; never use it on the public site.

This is the only instruction file for every agent (Claude Code, Codex, Antigravity). Do not add a `CLAUDE.md`,
`GEMINI.md` or other model-specific file: Claude Code stops reading this file when a `CLAUDE.md` sits beside it.

## Start here

- `docs/brief/unified-brief.md`: the plan for both apps, the shared data model, the publish step and Release 1.
  Where it differs from `docs/brief/architecture.md`, it wins.
- `docs/brief/architecture.md`: the public site plan (rendering, pipeline, quality gates).
- `docs/units.md`: the metric and imperial rules for the public site (volume stays in litres in both; ADR-0052).
- `docs/bag-types.md`: bag-type definitions, boundary tie-breakers, and worked rulings — read when classifying a bag, auditing a bag's primary type, adding new bag entries, or updating the category/style schema.
- `docs/brief/decisions.md` and `docs/adr/` (one record per entry, by the same id, e.g. N2 is ADR-0017): decisions already made. Do not reopen them; a change needs a new
  ADR the owner accepts.

## You are in the right folder

The main checkout is `~/code/the-carry-index`; worktrees for branches live under `~/code/carry-index-wt/`.
Both are correct checkouts. To check: `git remote get-url origin` names `anishbenji/carry-index`.

## The privacy wall

The repository is public. Private records never enter it.

- No real Kit Watch records, purchases, prices paid, order references, addresses, medicine, or personal email
  addresses (the owner's included, and the private forwarding target) in code, tests, fixtures, docs, commit
  messages, PRs or screenshots. The one exception is the public contact alias on carryjournal.com that the
  about page shows (ADR-0033).
- Other people appear as roles ("partner", "friend"), never by name.
- Fixtures are synthetic. Exports from the old Kit Watch page stay outside this folder.
- Synthetic email addresses and URL hosts in tests use `example.com`, `example.org` or `example.net`, never a
  bare `.example`, `.test` or `.invalid` host: CI's per-commit email scan fails a PR if any of its commits ever
  added another.
- `.gitignore` is an allow-list: everything is ignored unless listed. The local folders `design/`,
  `research/`, `reports/`, `handoffs/`, `_backup-*/`, `drawings/raw source images/`,
  `drawings/gemini-inputs/` and `drawings/svg-inputs/` are reference only and are never committed (no
  `git add -f`). A new top-level path needs an allow-list entry in its own reviewed PR.
- A pre-push hook runs, on the commits being pushed, CI's secret scan, email rule and misnamed-media rule, the
  wall's Wrangler-config rule, the secret scan and email rule over commit and tag messages and names, pushed branch
  and tag names and added file names, a check of commit and tag emails and a refusal of the local-only paths above, with the checks and policy taken from origin/main, or from the
  copy `bun run hooks:install` pinned while origin/main has none, never from the checkout (`docs/deploy.md`, threat
  model there). Install it once per clone with `bun run hooks:install`. Never push with `--no-verify`.
- Backups go into an archive, not a loose folder. A pass may take a backup as a top-level
  `_backup-YYYY-MM-DD-<what>/` folder while it needs it; when the pass is done, add that folder to the month's
  archive `_backup-archive-YYYY-MM.tar.xz` (top level; make it if it is missing), check the archive lists the
  folder's files, then delete the folder. Never leave a `_backup-*/` folder behind. Scripts that rebuild from a
  backup extract the folder they need from the archive first. To add one (uses only macOS's built-in `tar`):

  ```sh
  b=_backup-2026-12-03-data            # the folder to archive
  a=_backup-archive-${b:8:7}.tar.xz    # its month's archive
  t=$(mktemp -d)
  [ -f "$a" ] && tar -xJf "$a" -C "$t"
  cp -R "$b" "$t/"
  (cd "$t" && tar --exclude .DS_Store -cJf - _backup-*) > "$a.new"
  tar -tJf "$a.new" | grep -q "^$b/" && mv "$a.new" "$a" && rm -rf "$b" "$t"
  ```

## Stack rules

- Solid 2.0.x at exact versions for both apps; never Solid 1 patterns or SolidStart. Check Solid 2 APIs
  against the v2 docs and the skills shipped in `node_modules/solid-js/skills/`.
- Zod 4 schemas live in `packages/schema`. They run in `packages/pipeline` and in the private Worker (which
  validates its API inputs and outputs with them); `apps/web` imports types only. No Effect in v1.
- Every external input (hand-entered specs, airline-checker output, private API requests) is parsed with its
  schema before use; malformed input stops the build or is rejected, never passed on.
- TypeScript 7 strict, Biome, Bun workspaces. Exact pins; no new dependency without the owner's OK.
- Ask the owner first before a new paid service, any change to the never-public list, or any change to a public
  URL (ADR-0056 fixes them, such as `/bags/<slug>` for every bag and `/gear/<item>` for anything that is not a bag).
  The paths that never auto-merge are listed in `docs/brief/unified-brief.md` (standing rules).
- Measurements are whole millimetres and grams; every spec has a source link. A failed source check is
  recorded, never dropped.
- Budgets (ADR-0017), accessibility checks, security headers and the three privacy-wall checks are never
  relaxed to meet a date. Cut scope instead.

## Reader copy

**Reader copy states what is.** Pages, fabric notes, card lines and any data field that renders say what
was selected and what is true. They never narrate the research or the selection: no exclusion lists or
reasons, no selection checklists, no "I couldn't find / I found no / when I checked / my search wasn't
exhaustive", no promises of future work, no counts of how many sources agree. Write the fact about the
source with a date ("Challenge publishes no care guidance", "added a 40L size on 23 Oct 2026") or cut it. The
reasons and the gaps belong in data notes, plans and handoffs. First person is fine for the owner's own
voice; quoted review and video titles stay as published. The deploy gate's `check`, which CI runs on every
build, enforces the phrase list; only link text the renderer marks `data-cite` (a quoted citation title) is exempt.

**Writing standard.** Reader copy is held to `docs/writing.md`. The `copy-check` CI step and the deploy gate's `check` enforce all three of its rule groups: process voice, AI idiom and the claim-tag allow-list. The cross-model review catches the rest.

## Content and site work

Two flows, each with its own director:

- **The content director** owns what the site says: bag records and their sources, wording, fabric notes, the choice of
  photos, and drawings up to the optimised files. It checks each claim against its source and the bag's own photos,
  gets the owner's approval, and hands over a committed `data/…` branch with a note. It never pushes, opens a pull
  request or merges.
- **The software director** owns everything else, and ships that branch. It never changes the approved files under
  `data/`, `content/` and `drawings/`; it may add the bag's `measures.json`, any row it needs in
  `apps/web/src/drawing-decisions.ts`, its entry in the approved bags list and the change note, and update the reviewed
  list of overlapping chart marks (`overlappingPairs`).
  A problem caused by content goes back to the content director, and so does a wrong claim on the live site.
- **Journal posts** come finished from the writing thread. The software director copies the text word for word into
  `content/journal/` and adds the front matter and the addresses.

Signed-off line drawings wait in a local queue, `handoffs/_site-import/` in the main checkout (never committed). Its
`README.md` is the runbook; where it disagrees with this file, the docs or an ADR, they win. A drawing that cannot meet
its size limit is blocked; the limit never moves.

**Drawings are prepared once, at import** (ADR-0062). This repository holds only prepared drawings, which the site serves
unchanged, and a row for each in `drawings/<set>/sketch/prepared.json`. Raw drawings are in the raw store, a
private repository: push a new one there before its pull request opens here. Never edit a drawing or a row by
hand; run `tools/drawings/prepare-cli.ts --store <checkout of the raw store> <set>` after any change to a raw drawing.
What a person measures in a set's drawings goes in `measures.json` beside them, by hand, with the `of` that tool prints.

**The light content lane.** Content runs in its own lane, in parallel with site development. It never waits on that work
and never rides along with it.

- Separate branches and pull requests: content is never mixed into a feature, refactor or restructure, or the other
  way round.
- Content is: files under `drawings/<set>/sketch/`, `prepared.json` and `measures.json` included; a new `DRAWING_FAMILIES` row in
  `apps/web/src/drawing-decisions.ts` (any other change to that file, a family's `reason` included, needs the owner's OK); bag files
  in `data/bags/`, new or changed, and their catalogue approval; the sharing image
  `apps/web/build/sharing/bags-<slug>-<hash>.png` of each bag the pull request adds or changes, and the entries this takes
  off `apps/web/build/sharing-from-raw.json`; `data/sections/`;
  fabric notes in `content/`; and the change note.
- Content is also a bag's rows in `data/sources.yaml`, `data/brands.yaml` and `data/materials.yaml`, a new bag's line
  in `data/published-addresses.json` and, for a type's first live bag, its short address there (`/<type id>` from
  `TYPE_SECTIONS` in `apps/web/src/directory.ts`; approved by ADR-0056 with that bag), and the bag's entry in the
  approved bags and versions list in `packages/pipeline/test/public.test.ts`. A bag that first takes a list past a page
  boundary also adds that list's exact new `/page/N` and `/compare` lines to `data/published-addresses.json`, with no
  code or limit change. Entries are only added, except that an existing entry may be changed or
  removed only to match a content change whose approval by the owner is quoted in the pull request. Loosening a check,
  as opposed to an entry, is not content: it waits for the owner, with a reason. Unserved sketch files may be removed
  only when the optimiser reports them as removed.
- When a test resting on bag content is written, or fails because content changed, first decide whether it records an
  approval or checks the site. Approvals are decided by the content director with the owner. A site test takes its
  expected value from `data/` or the exported catalogue, never from the site's own code, or uses a made-up bag, so
  valid content never fails it just because a count or example changed.
- A content pull request may change the reviewed list of overlapping chart marks (`overlappingPairs`). Adding an overlap
  needs the owner's OK, quoted in the pull request. One that a content change has removed comes off the list with that
  change.
- A pull request that touches anything else (components, build code, schema, budgets, CI) is not a content one: split
  that part out.
- The full local check suite still runs and must pass. A pull request that only adds bags or drawings, with the rows and
  test lists they need, uses the short one instead: types, lint, build, data, privacy wall and security (owner, 22 Dec
  2026). Every GitHub check must pass in both cases. Review covers what changed for readers: before and after renders
  of each view and of the bag's sharing image, sizes and ink difference, and the figures in `measures.json`, with any change to `drawing-decisions.ts` flagged for the owner. Each
  claim and figure is checked against its source link, and reader copy against `docs/writing.md`, by a reviewer from
  another model family than its author. The content director arranges that check before handover, and it counts while the
  content files are unchanged; both reviewers of the final commit still check everything else. There is no design or
  code review beyond these.
- A few sets per pull request. The software director may merge it once the checks and two independent reviews from
  different model families pass, within the limits in `docs/brief/unified-brief.md` (standing rules); anything beyond
  them waits for the owner.

## Changelog

`CHANGELOG.md` holds the release notes for the site (Keep a Changelog format). Every `deploy-public` run attempt whose
production deploy step (the gate step, id `deploy`) succeeds is a release, whatever triggered it: a merge to `main`,
the daily schedule, a manual run or a re-run. An attempt that skips or fails that step is not one (a manual
`apply_triggers` run only applies triggers): its changes ship with the next attempt that deploys their commit.

**Only the director's release commit edits `CHANGELOG.md`, and only one open pull request may hold one.** It rides with
another task's pull request, never a content-lane one. Every pull request adds one note file of its own,
`docs/changes/<task>-<slug>.md` (format in `docs/changes/README.md`): either `### Added`, `### Changed`,
`### Removed`, `### Fixed` or `### Security` lists in plain language a reader of the site can follow, or a paragraph
that starts "No change to the site." Separate files mean two pull requests never conflict over notes.
`bun run changelog:release --preview` shows the notes committed on the branch as one release.

**Releasing** (the director, after deploys; in a task's pull request as above, never a push to `main`):

1. Wait until no `deploy-public` run on `main` is queued or in progress, fetch `origin`, and branch from
   `origin/main` in a full (not sparse) checkout with no other changes. The GitHub CLI, version 2.57.0 or later
   (`gh auth status --active`), must be signed in to github.com (`gh auth login`); the script calls the API only
   through `gh api --hostname github.com`.
2. Run `bun run changelog:release` (`--dry-run` prints without writing). It resolves `origin/main` (`--ref` names another
   commit) to one commit at the start, reads `CHANGELOG.md`, the notes and the history from that commit only, and
   writes only when the checkout is that commit with no changes, checked again just before writing. Through `gh` it reads every attempt that deployed since the newest release in `CHANGELOG.md` (every run
   created within GitHub's 30-day re-run window before it is checked), and for each one, in the order their deploy
   steps finished, writes `## [YYYY.MM.DD.N] - YYYY-MM-DD` (IST date of that finish; N counts that day's releases), a
   "Deployed HH:MM IST ([run](…/attempts/N))" line, the notes of every file whose commit that attempt deployed and
   its link reference (the comparison with the previous release's commit, or the run when the commit is the same).
   It deletes the folded note files and names any commit in a release that added no note: write that note into the
   entry by hand.
3. Commit that alone, add the task's work and its note on top, and open the pull request. The script refuses, rather than
   guesses, when any numbered entry has no Deployed line, a note has any other heading or a line in a section that is
   not a list item, a note's commit already shipped in a recorded release, a deployed commit is not in that history, the newest
   release's run cannot be read, or GitHub lists 1,000 or more runs for the window.

## Things that must not move

- `tools/airline-checker` runs daily from the main checkout through launchd and writes into `data/airlines/`.
  Do not move or rename it or change its output format (ADR-0032). Its daily writes appear as working-tree
  changes in the main checkout; do not commit, stash or discard them there.
- The old Kit Watch page stays the working tool until milestone 7. Do not touch it without asking.

## Reference: the HTML mock workflow (retired)

Until 25 Nov 2026 the site was worked out as single-page HTML mocks in `design/` (`ultra-carry-index-v1…v20`,
then `carry-journal-vNN.html`), each built by a `design/build/build_vNN.py` script from the previous one, with
the Rev letter and "Updated" date in `data/sections/uhmwpe-backpacks.yaml`. That folder is local reference
material: its layouts, copy and the checks in `design/build/v23/` feed the new build, but no new mock pages
are made and nothing in `design/` is committed. If you are ever asked to make one anyway, the old rules hold:
a new iteration is a new file, never modify an earlier page or build script, never reuse a Rev letter, and
sketches in dark mode use the referenced SVG filter `url(#sk-ink)` (WebKit ignores CSS filter functions on an
SVG child).
