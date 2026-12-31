import { defineConfig, devices } from "@playwright/test";
import { COLOR_SCHEMES } from "./e2e/themes.ts";

/**
 * End-to-end, accessibility and header tests against the built site (`bun run build` first), sealed by the deploy
 * gate and served by `wrangler dev` (e2e/serve.ts). Every test runs in both colour schemes, at desktop and phone
 * sizes, unless it carries a setup tag: `@once` (desktop light), `@light` (desktop and phone light), `@desktop`
 * (desktop light and dark), or `@phone-light` (phone light). Chromium only: the only browser CI installs.
 *
 * A test may drop a setup only when that dimension cannot change its result, shown by breaking what it guards.
 * Each tagged test in this default suite (not `e2e/evidence/`) is listed with its tag, reason and proof in
 * `e2e/once.json`, and a unit test (`packages/checks/test/e2e-once.test.ts`) fails when the tags and the list differ.
 * That test cannot judge a reason, so a new entry needs a coverage review. Axe tests always run in all four.
 */
const PHONE_ONLY = /(?:^|\s)@phone-light(?:\s|$)/;
const DESKTOP_ONLY = /(?:^|\s)@(?:once|desktop)(?:\s|$)/;
const LIGHT_ONLY = /(?:^|\s)@(?:once|light|phone-light)(?:\s|$)/;
const REDUCED = /(?:^|\s)@(?:once|light|desktop|phone-light)(?:\s|$)/;
const PORT = 8818;
/** `ONE_PAGE_PORT` in e2e/one-page.ts, whose import here would stop specs importing it under a config outside e2e/. */
const ONE_PAGE_PORT = 8819;

export default defineConfig({
  testDir: "e2e",
  testIgnore: ["**/evidence/**"],
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  // A trial from January 2027. Playwright takes half the cores, so two of the four on GitHub's machines; two tests at
  // once kept about 2.3 busy on a Mac. Back to its own choice if three make tests time out or fail now and then.
  ...(process.env.GITHUB_ACTIONS === "true" ? { workers: 3 } : {}),
  reporter: [["list"]],
  // A fixed time zone outside the United States, so the default units are metric wherever the suite runs (units rule
  // 7); a test that needs a United States one sets its own. The switch is KEEP_DRAWING in e2e/launch.ts, written out
  // here because Playwright cannot load one module for both this file and the tests when a config elsewhere imports it.
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    timezoneId: "Europe/London",
    launchOptions: { args: ["--disable-best-effort-tasks"] },
  },
  projects: COLOR_SCHEMES.flatMap((colorScheme) => [
    {
      name: `desktop-${colorScheme}`,
      use: { ...devices["Desktop Chrome"], colorScheme },
      grepInvert: colorScheme === "light" ? PHONE_ONLY : LIGHT_ONLY,
    },
    {
      name: `phone-${colorScheme}`,
      use: { ...devices["Pixel 7"], colorScheme },
      grepInvert: colorScheme === "light" ? DESKTOP_ONLY : REDUCED,
    },
  ]),
  webServer: [
    { command: `bun e2e/serve.ts ${PORT}`, url: `http://127.0.0.1:${PORT}/backpacks/uhmwpe`, timeout: 60_000 },
    // Builds the site once more first, about ten seconds.
    {
      command: "bun e2e/one-page-site.ts",
      url: `http://127.0.0.1:${ONE_PAGE_PORT}/backpacks/uhmwpe`,
      timeout: 120_000,
    },
  ].map((server) => ({
    ...server,
    reuseExistingServer: false,
    // Playwright kills a server outright by default, before it can delete its temporary folder.
    gracefulShutdown: { signal: "SIGTERM" as const, timeout: 10_000 },
  })),
});
