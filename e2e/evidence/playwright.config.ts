import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import config from "../../playwright.config.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { webServer: server, projects, globalSetup } = config;
if (!projects || typeof globalSetup !== "string") throw new Error("Expected shared Playwright projects and setup");
if (!server || Array.isArray(server)) throw new Error("Expected a single shared Playwright server");

export default defineConfig({
  ...config,
  testDir: ".",
  testIgnore: [],
  projects: projects.map((project) => ({ ...project, testIgnore: [] })),
  globalSetup: resolve(root, globalSetup),
  webServer: { ...server, cwd: root },
});
