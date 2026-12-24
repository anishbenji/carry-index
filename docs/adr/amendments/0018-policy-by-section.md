# Amendment to ADR-0018: one policy for bag pages, one for the other pages, a fixed one for files

- **Status:** Proposed (2026-12-23, pending the owner)
- **Amends:** the accepted [ADR-0018 amendment](0018-spike-results.md), point 2 ("One hash set for the whole site").
  Point 1 (stylesheets are inlined and named by hash) and "no `'unsafe-inline'`" are unchanged.
- **Source:** branch `fix/csp-line-room`

## Context

Every page and file is sent one Content-Security-Policy that names each distinct inline stylesheet and script on the
site. On 23 Dec 2026 that line is 1,921 characters, 13 of its 27 stylesheets being bag pages'. Cloudflare allows 2,000
in a line and each stylesheet costs 54, so the second new kind of bag page would stop the deploy.

The line also changes whenever any stylesheet does, for files that have none. After two deploys, a Cloudflare location
briefly served an unchanged file with a policy other than the new release's, and the live check failed.

## Options

1. **Fewer distinct stylesheets only.** Bag pages need fewer kinds than they have, and this branch removes the ones that
   differ only in rules that change nothing. It is not enough alone: every kind the templates can make, with the other
   pages' stylesheets, still passes 2,000 characters.
2. **A policy for each page.** Each page would allow only its own, but Cloudflare allows 100 rules and there are more
   pages than that.
3. **A policy for each section that needs one, with fewer stylesheets.** Recommended.

## Decision proposed

1. `/*` names the hashes of every page outside `/bags/`. `/bags/*` removes that policy and sets one naming the hashes of
   bag pages and of the 404 page, which answers unknown addresses there.
2. Files that are not pages get a fixed policy by extension, written in `apps/web/public/_headers`, that allows nothing.
3. Bag stylesheets carry the photo and drawing rules in one form for each kind of page, not one for each combination a
   bag happens to have.
4. The deploy gate accepts `! Content-Security-Policy` only in a rule that sets a policy no looser than `/*`'s, apart from
   its own style and script hashes, and that both sorts and stands after `/*`. The build fails unless every page is
   served with exactly one policy that names all its inline code.

## Consequences

- No page may run or load anything it could not before, and each may run less: a bag stylesheet is refused on every
  other page, and a list's on a bag page.
- Files keep one policy from release to release.
- A mistyped address that ends in a file extension, such as `/drawings/none.svg`, gets the 404 page without its styles
  or script. Its text and links still work.
- Room, measured on 24 Dec 2026: the `/*` line falls from 1,921 characters to 1,165, so 15 more stylesheets or scripts
  fit, and the `/bags/*` line is 841, so 21 more fit. All 27 kinds of bag stylesheet the templates can make would bring
  it to 1,867. A test site of 500 backpacks had the same two lines as the real site of that
  day. The file has 15 rules of the 100 allowed.
- `bun run size` fails a pull request when a built line reaches 1,800 characters, after 11 more hashes on `/*` or 17 on
  `/bags/*`, so all 27 kinds would trip that early warning while still within Cloudflare's 2,000.
- The largest bag page is unchanged at 15,332 bytes. The second largest, which this grows by 146, is 15,232. The limit
  stays 16,000.
