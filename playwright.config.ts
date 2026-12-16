import { defineConfig, devices } from "@playwright/test";
import { COLOR_SCHEMES } from "./e2e/themes.ts";

// Default-suite setup tags need review because e2e/once.json checks cannot judge the evidence for dropping a setup.
const PHONE_ONLY = /(?:^|\s)@phone-light(?:\s|$)/;
const DESKTOP_ONLY = /(?:^|\s)@(?:once|desktop)(?:\s|$)/;
const LIGHT_ONLY = /(?:^|\s)@(?:once|light|phone-light)(?:\s|$)/;
const REDUCED = /(?:^|\s)@(?:once|light|desktop|phone-light)(?:\s|$)/;
const PORT = 8818;

export default defineConfig({
  testDir: "e2e",
  testIgnore: ["**/evidence/**"],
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
      grepInvert: colorScheme === "light" ? PHONE_ONLY : LIGHT_ONLY,
    },
    {
      name: `phone-${colorScheme}`,
      use: { ...devices["Pixel 7"], colorScheme },
      grepInvert: colorScheme === "light" ? DESKTOP_ONLY : REDUCED,
    },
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
