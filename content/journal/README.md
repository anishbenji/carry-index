# Journal posts

Each post is one file here, `<slug>.md`, served at `/journal/<slug>`. This README is never published.

```
---
title: A title
date: 2026-12-23
description: One sentence for search results and shared links.
---

The text.
```

The title and description are plain text; put one that contains `: ` in double quotes. The text takes the fabric notes'
Markdown (`apps/web/src/markdown.ts`), without figures, source numbers or a `#` heading: the title is the page's
heading. Links to the site's own pages start with `/` and must lead to a page the build makes.

To add a post:

1. Add its file. Its date is the day readers see. No build waits for that day: merging the file publishes the post.
2. Add its address to `data/published-addresses.json`, and `/journal` with the first post.
3. Add its note in `docs/changes/`.

Until there is a post, the site has no `/journal` page, menu item or home page line.
