import { defineConfig, devices } from "@playwright/test";
import { COLOR_SCHEMES } from "./e2e/themes.ts";

/**
 * End-to-end, accessibility and header tests against the built site (`bun run build` first), sealed by the deploy
 * gate and served by `wrangler dev` (e2e/serve.ts). Every test runs in both colour schemes, at desktop and phone
 * sizes, unless it is tagged `@once`, which runs it in desktop light only. Chromium only: the only browser CI installs.
 *
 * A test may be `@once` only when the theme, width, touch and pixel density cannot change its result, shown by breaking
 * what it guards and seeing desktop light fail every time. Each one is listed with its reason and proof in
 * `e2e/once.json`, and a unit test (`packages/checks/test/e2e-once.test.ts`) fails when the tags and the list differ.
 * That test cannot judge a reason, so a new entry needs a coverage review. Axe tests always run in all four.
 */
const ONCE = /(?:^|\s)@once(?:\s|$)/;
const PORT = 8818;

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: [["list"]],
  // A fixed time zone outside the United States, so the default units are metric wherever the suite runs (units rule
  // 7); a test that needs a United States one sets its own.
  use: { baseURL: `http://127.0.0.1:${PORT}`, timezoneId: "Europe/London" },
  projects: COLOR_SCHEMES.flatMap((colorScheme) => [
    {
      name: `desktop-${colorScheme}`,
      use: { ...devices["Desktop Chrome"], colorScheme },
      ...(colorScheme === "light" ? {} : { grepInvert: ONCE }),
    },
    { name: `phone-${colorScheme}`, use: { ...devices["Pixel 7"], colorScheme }, grepInvert: ONCE },
  ]),
  webServer: {
    command: `bun e2e/serve.ts ${PORT}`,
    url: `http://127.0.0.1:${PORT}/uhmwpe-backpacks`,
    reuseExistingServer: false,
    timeout: 60_000,
    // Playwright kills the server outright by default, before e2e/serve.ts can delete its sealed folder.
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
  },
});
