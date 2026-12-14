# Amendment to ADR-0033: a correction opens an email

- **Status:** Proposed (the owner decided this on 2026-12-11). Accepted when the owner merges the pull request that
  carries it.
- **Amends:** [ADR-0033](../0033-no-submissions.md), the contact route on bag pages only. The site still accepts no
  submissions, has no runtime API for content, and never publishes the personal address or the forwarding target.
- **Source:** D202.

## Decision

Each bag page's "Suggest a correction" link opens an email to the public contact alias the about page shows, with a
subject that names the bag. It replaces the pre-filled GitHub issue.

## Consequences

- A reader needs no GitHub account, and what they write is not public.
- The email has no template, so a correction may arrive without its field or source. Each one is checked against a
  source before the data changes.
- The alias now appears on every bag page as well as the about page. It can still be rotated if it draws spam.
