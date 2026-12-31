# 0046: The site is files only

**Decision.** The public site is a Cloudflare Worker that serves files and runs no code of ours. Anything that would need a server is
worked out when the site is built.

- Styles sit inside each page. The security header names each inline style and script by its hash, and never allows unlisted ones.
- There are three header policies: one for bag pages, one for all other pages, and a fixed one for files that allows nothing. Cloudflare limits a header line to 2,000 characters, so one policy for the
  whole site doesn't fit. How each applies: [the public site](../public-site.md#where-each-policy-applies).

**Why.** There is no server code to attack, to slow a page down or to pay for.
