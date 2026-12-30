# 0047: Tools and deploys

**Decision.**

- **Exact versions,** in `package.json` and the lockfile only. Tools that are not packages are still pinned where they are fetched
  ([updating tools](../deploy.md#updating-tools)). Documents don't repeat them. A new dependency needs the owner's yes.
- Bun runs and builds. Vitest and Playwright test; `bun test` is not used. Biome checks style, and TypeScript is strict.
- **Deploys run only in GitHub Actions,** on each merge to `main`, once a day and by hand. The daily one refreshes what depends on the date.
- The Worker's `workers.dev` test address is hidden from search engines.
- Source maps are never published.
- An outside service watches the home page and tells the owner when it is down.
- Cloudflare stays on its free plan. A paid service needs the owner's yes.

**Why.** Exact versions make a build repeatable. Keeping deploys on GitHub keeps the deploy password off the working machines.

How it runs: [deploying](../deploy.md).
