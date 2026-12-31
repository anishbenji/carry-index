# 0015: Pages work without scripts

**Decision.**

- Every public page is a plain HTML file. A script may add to it, but the content never needs one. Pages ship no framework script.
- Each kind of page may load its own small script, after the first paint. One small inline snippet, named in the security
  header, sets the theme and units before it. **Page data never goes into an inline script.**
- Every link is a normal page load, so there is no client router and no service worker.
- Archivo is the only font. It comes from our own site, is not preloaded, and text never waits for it.
- A page's own lazy pictures may start at any time. No script may.
- **Every page works in browsers that are a few years old** ([how old](../public-site.md#accessibility-and-browsers)). Newer features are extras. No lint checks this.

**Why.** A page that is already in the file shows at once on a slow phone and still works when a script fails. A service worker can keep
showing an old page after a fix.

How it looks in practice: [the public site](../public-site.md#size-and-speed).
