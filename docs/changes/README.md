# Release notes waiting for a release

Each pull request adds one file here, named `<task>-<slug>.md` (for example `88-changelog-unreleased.md`), and
leaves `CHANGELOG.md` alone unless it carries the [release commit](#making-a-release). A name is lowercase ASCII letters, digits and hyphens, starting with a letter or digit,
then `.md` (`^[a-z0-9][a-z0-9-]{0,80}\.md$`); this folder holds nothing else but this README. Any other entry stops
the release. After deploys, `bun run changelog:release` moves each note into the numbered release that
first deployed its commit and deletes the file.

A note is one of two kinds. A change a reader of the site can see is one or more Keep a Changelog lists:

```markdown
### Changed

- The fabric notes draw sections further down the page only as a reader nears them. The pages look the same.
```

The sections are `### Added`, `### Changed`, `### Removed`, `### Fixed` and `### Security`, each a `- ` list whose
items may run on over indented lines; a paragraph above them may give context. A change nobody sees on the site is a paragraph that starts
"No change to the site.", optionally followed by what changed:

```markdown
No change to the site. Page-size budgets are now set by page type and checked page by page.
```

Write the detail after "No change to the site." so it reads on its own: in a release that also has visible changes,
it appears above their lists without that opening sentence.

Notes are reader copy: they state what changed, in plain language (`docs/writing.md`). The release step refuses a
file with any other heading on any line, an empty section, a line in a section that is not a list item, or
"No change to the site." beside a list of changes. `bun run changelog:release --preview` shows the notes committed on
the branch as one release; a test parses every file here.

## Making a release

**A release is every attempt of `deploy-public` whose deploy step (id `deploy`) succeeds,** whatever started it. An attempt that skips or fails that step is
not one: its changes ship with the next attempt that deploys their commit. `CHANGELOG.md` holds them all.

**Only the release commit edits `CHANGELOG.md`, and only one open pull request may hold one.** It rides with another task's pull request, never with one that adds
bags or drawings.

1. Wait until no `deploy-public` run on `main` is queued or running. Fetch, and branch from `origin/main` in a full checkout with no other changes. The GitHub
   CLI must be 2.57.0 or later and signed in to github.com.
2. Run `bun run changelog:release` (`--dry-run` writes nothing). It reads the notes and history from one commit of `main`, and every attempt that deployed since the newest
   release. For each it writes `## [YYYY.MM.DD.N] - YYYY-MM-DD` (India time), a "Deployed" line with a link, and the notes that attempt shipped. Then it deletes those
   note files. It names any commit that added no note: write that one into the entry by hand.
3. Commit that alone, add the task's work and its own note on top, and open the pull request.

The script refuses, rather than guesses, when: a numbered entry has no Deployed line; a note has another heading, or a stray line in a list; a note already
shipped; a deployed commit isn't in the history; the newest release's run can't be read; or GitHub lists 1,000 or more runs for the period.
