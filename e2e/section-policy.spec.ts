import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { gotoReady, watch } from "./ready.ts";

const CLIENT = fileURLToPath(new URL("../apps/web/dist/client/", import.meta.url));
const FILE_POLICY =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; " +
  "require-trusted-types-for 'script'; trusted-types 'none'";
const BAG = "/bags/tortuga-superlite-backpack";

const files = () =>
  readdirSync(CLIENT, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(CLIENT.length))
    .sort();
const inlineStyle = (html: string) => /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "";
const inlineScript = (html: string) => /<script>([\s\S]*?)<\/script(?=[\s/>])[^>]*>/i.exec(html)?.[1];

/** One address for each stylesheet and script the build inlines, by the policy it is served under. */
function pageKinds(): string[] {
  const kinds = new Map<string, string>();
  for (const file of files()) {
    if (extname(file) !== ".html" || file === "404.html") continue;
    const html = readFileSync(join(CLIENT, file), "utf8");
    const key = [file.startsWith("bags/"), inlineStyle(html), inlineScript(html)].join("\0");
    if (!kinds.has(key)) kinds.set(key, `/${file.replace(/(?:^index)?\.html$/, "")}`);
  }
  return [...kinds.values(), "/no-such-page", "/bags/no-such-bag"];
}

const violations = (problems: readonly string[]) =>
  problems.filter((text) => /csp|content security policy/i.test(text));
const styled = (page: Page) => page.evaluate(() => document.styleSheets.length > 0);

/** Serves `body`'s answer at an address, under the policy that address really has. */
async function replacePage(page: Page, path: string, body: (own: string) => string | Promise<string>) {
  await page.route(`**${path}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await body(await response.text()) });
  });
}

test("every kind of page runs with its styles and scripts and no policy violation", { tag: "@desktop" }, async ({
  page,
}) => {
  test.slow();
  const problems = await watch(page);
  const kinds = pageKinds();
  expect(kinds.length).toBeGreaterThan(10);
  for (const path of kinds) {
    await gotoReady(page, path);
    expect(await styled(page), path).toBe(true);
    expect(violations(problems), path).toEqual([]);
  }
});

test("each kind of file that is not a page is served with the fixed policy that allows nothing", {
  tag: "@once",
}, async ({ request }) => {
  const samples = new Map(
    files()
      .filter((file) => extname(file) !== ".html")
      .map((file) => [extname(file), file]),
  );
  samples.delete("");
  expect(samples.size).toBeGreaterThan(5);
  for (const file of samples.values()) {
    const response = await request.get(`/${file}`);
    expect(response.status(), file).toBe(200);
    expect(response.headers()["content-security-policy"], file).toBe(FILE_POLICY);
  }
});

for (const [what, path, body] of [
  ["a changed stylesheet on a bag page", BAG, (own: string) => own.replace("<style>", "<style>p{color:red}")],
  ["a changed stylesheet on another page", "/about", (own: string) => own.replace("<style>", "<style>p{color:red}")],
  ["a bag page's stylesheet on another page", "/about", () => readFileSync(join(CLIENT, `${BAG}.html`), "utf8")],
  ["a list's stylesheet on a bag page", BAG, () => readFileSync(join(CLIENT, "backpacks.html"), "utf8")],
] as const) {
  test(`${what} is blocked`, { tag: "@once" }, async ({ page }) => {
    const problems = await watch(page);
    await replacePage(page, path, body);
    await page.goto(path);
    expect(await styled(page)).toBe(false);
    expect(violations(problems).join("\n")).toContain("style-src-elem");
  });
}
