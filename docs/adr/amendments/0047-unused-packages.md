# Amendment to ADR-0047: packages nothing uses are not installed

- **Status:** Proposed. Accepted when the owner merges the pull request that carries it.
- **Amends:** [ADR-0047](../0047-toolchain.md), the consequence "Two Wrangler versions are installed", and its
  amendment [Vitest 5.1.2, one Wrangler, three packages moved by hand](0047-package-versions.md), "One Wrangler" and the
  consequence about a plugin release that brings a second version. The rest of both stands.
- **Source:** a search of every source, config, script and workflow file, and of the peer needs of every installed
  package, 25 Dec 2026

## Decision

- **`apps/web`** no longer declares `@cloudflare/vite-plugin`, `@solidjs/prerender`, `prerender-crawler`,
  `@solidjs/testing-library`, `@solidjs/meta`, `@solidjs/router` or its own `wrangler`.
- **`apps/kit`** no longer declares `@solidjs/testing-library`. It keeps `@solidjs/router` (ADR-0028) and
  `@solidjs/meta`.
- **The root** no longer declares `browserslist`.
- **One Wrangler, declared once.** The root `package.json` holds the only `wrangler` entry, 4.168.0. The deploy gate and
  the local test server run it from the root `node_modules/.bin`. The approved pin does not move.

## Consequences

- The Cloudflare plugin's own Miniflare and `workerd` are no longer installed beside Wrangler's.
- The package list in [`docs/spike/toolchain.md`](../../spike/toolchain.md), "Layout", describes the spike's install, not
  today's.
- The browser floor in [ADR-0027](../0027-browser-floor.md) does not change. No file reads its Browserslist query
  through the removed package.
- Bringing any of these packages back is a new dependency and needs the owner's OK.
