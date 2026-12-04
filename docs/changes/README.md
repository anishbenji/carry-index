# Release notes waiting for a release

Each pull request adds one file here, named `<task>-<slug>.md` (for example `88-changelog-unreleased.md`), and
never edits `CHANGELOG.md`. After deploys, `bun run changelog:release` moves each note into the numbered release that
first deployed its commit and deletes the file (AGENTS.md, "Changelog").

A note is one of two kinds. A change a reader of the site can see is one or more Keep a Changelog lists:

```markdown
### Changed

- The fabric notes draw sections further down the page only as a reader nears them. The pages look the same.
```

The sections are `### Added`, `### Changed`, `### Deprecated`, `### Removed`, `### Fixed` and `### Security`, each a
`- ` list; a paragraph above them may give context. A change nobody sees on the site is a paragraph that starts
"No change to the site.", optionally followed by what changed:

```markdown
No change to the site. Page-size budgets are now set by page type and checked page by page.
```

Write the detail after "No change to the site." so it reads on its own: in a release that also has visible changes,
it appears above their lists without that opening sentence.

Notes are reader copy: they state what changed, in plain language (`docs/writing.md`). The release step refuses a
file with any other heading, an empty section, or "No change to the site." beside a list of changes.
`bun run changelog:release --preview` shows the waiting notes as one release; a test parses every file here.
