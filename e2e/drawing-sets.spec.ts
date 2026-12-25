import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { SYNTHETIC_PHOTO } from "./photos-fixture.ts";
import { gotoReady, watch } from "./ready.ts";

const ROLL = "/bags/example-roll-pack";
const PLAIN = "/bags/example-roll-pack-plain";
const POUCH = "/bags/example-edition-pouch";
const TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

let dir = "";
test.beforeAll(() => {
  test.setTimeout(90_000);
  dir = mkdtempSync(join(tmpdir(), "cj-drawing-sets-"));
  const script = fileURLToPath(new URL("../apps/web/test/drawing-sets/build.ts", import.meta.url));
  const built = spawnSync("bun", [script, dir], { encoding: "utf8", timeout: 80_000 });
  if (built.status !== 0) throw new Error(`the made-up site did not build: ${built.stderr}`);
});
test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Serves the made-up site with the policy its build wrote for bag pages; returns the drawings asked for. */
async function serve(page: Page): Promise<Set<string>> {
  const client = join(dir, "client");
  const section = readFileSync(join(client, "_headers"), "utf8")
    .split("\n\n")
    .find((block) => block.startsWith("/bags/*\n"));
  const policy = /^ {2}Content-Security-Policy: (.*)$/m.exec(section ?? "")?.[1];
  if (!policy) throw new Error("no policy for bag pages");
  const drawings = new Set<string>();
  await page.route("**/*", (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    if (path.startsWith("/photos/")) return route.fulfill({ contentType: "image/svg+xml", body: SYNTHETIC_PHOTO });
    if (path.startsWith("/drawings/")) drawings.add(path.split("/")[2] ?? "");
    const file = join(client, path.slice(1) + (extname(path) ? "" : ".html"));
    if (!existsSync(file)) return route.fulfill({ status: 404, body: "" });
    const headers = { "content-type": TYPES[extname(file)] ?? "application/octet-stream" };
    const html = file.endsWith(".html") && { "content-security-policy": policy };
    return route.fulfill({ headers: { ...headers, ...html }, body: readFileSync(file) });
  });
  return drawings;
}

const captions = (page: Page) =>
  page
    .locator(".media > figure")
    .evaluateAll((figures) =>
      figures
        .filter((figure) => figure.checkVisibility())
        .map((figure) => figure.querySelector("figcaption > span")?.textContent?.replace(/\s/g, " ")),
    );
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

for (const scripts of [true, false]) {
  test.describe(`scripts=${scripts}`, () => {
    test.use({ javaScriptEnabled: scripts });

    test(`choosing a version shows its own drawings, scripts=${scripts}`, async ({ page }) => {
      const drawings = await serve(page);
      await page.goto(POUCH);
      expect(await captions(page)).toEqual(["Black, Olive · to scale", "Black, Olive · Inside"]);
      // Without scripts, browsers load every lazy image at once, the hidden set's too.
      if (scripts) await expect.poll(() => [...drawings]).toEqual(["example-pouch"]);
      await page.getByRole("radio", { name: "White edition" }).check();
      expect(await captions(page)).toEqual(["White edition · to scale", "White edition · Inside"]);
      await expect.poll(() => [...drawings]).toContain("example-pouch-white");
      await page.getByRole("radio", { name: "Olive" }).check();
      expect(await captions(page)).toEqual(["Black, Olive · to scale", "Black, Olive · Inside"]);
      const deep = page.locator(".media > figure").first().getByText("deep").filter({ visible: true });
      await expect(deep).toHaveText(/^6.cm/);
      expect(await sideways(page)).toBe(0);
    });

    test(`an expanding bag shows both sizes, scripts=${scripts}`, async ({ page }) => {
      await serve(page);
      for (const path of [ROLL, PLAIN]) {
        await page.goto(path);
        expect(await captions(page)).toEqual(["18 L · to scale", "18 L · Inside", "40 L · to scale", "40 L · Inside"]);
        // The check itself needs scripts, so its choice of size shows only with them.
        await expect(page.getByRole("group", { name: "Airline fit at" })).toBeVisible({ visible: scripts });
        expect(await sideways(page)).toBe(0);
      }
    });
  });
}

test("each size of an expanding bag has its own airline results", async ({ page }) => {
  const problems = await watch(page);
  await serve(page);
  await gotoReady(page, ROLL);
  const summary = page.locator(".af");
  await summary.scrollIntoViewIfNeeded();
  await expect(summary.locator("canvas")).toHaveCount(4);
  const small = await summary.textContent();
  await page.getByRole("radio", { name: "40" }).check();
  await expect(summary).not.toHaveText(small ?? "");
  // One bag at two sizes, so its photos stay.
  await expect(page.locator(".media .photos li").first()).toBeVisible();
  await page.locator("#fit summary").click();
  await expect(page.locator("#fit tbody tr")).toHaveCount(10);
  const cells = page.locator("#fit tbody");
  const large = await cells.textContent();
  await page.getByRole("radio", { name: "18" }).check();
  await expect(cells).not.toHaveText(large ?? "");
  await expect(summary).toHaveText(small ?? "");
  expect(problems).toEqual([]);
});

test("pages with several drawing sets have no accessibility problems", async ({ page }) => {
  await serve(page);
  for (const path of [ROLL, PLAIN, POUCH]) {
    await gotoReady(page, path);
    expect((await new AxeBuilder({ page }).analyze()).violations, path).toEqual([]);
  }
});
