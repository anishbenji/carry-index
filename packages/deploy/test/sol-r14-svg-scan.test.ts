/**
 * Sol security-sol round 3 on 35 (r14), P2: an address or a canary split across adjacent SVG labels
 * (`<text>someone@</text>\n<text>example.org</text>`) was never seen whole, as only `.html` files were also scanned with
 * their tags removed, and the white space between two labels stayed in that form. An `.svg` is now scanned with its
 * tags removed and, as a page is too, with the white space between tags dropped as well, so adjacent text runs join.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { CANARY_MARKER, scanBundle } from "../src/canary.ts";
import type { TempDir } from "./helpers.ts";
import { tempDir, writeTree } from "./helpers.ts";

const temps: TempDir[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) t.cleanup();
});

function scan(files: Record<string, string>) {
  const dir = tempDir("cj-r14-svg-");
  temps.push(dir);
  writeTree(dir.root, files);
  return scanBundle(dir.root);
}

const svg = (labels: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40">${labels}</svg>\n`;
const head = CANARY_MARKER.slice(0, 6);
const tail = CANARY_MARKER.slice(6);

describe("addresses and canaries split across adjacent SVG labels (35 r14, P2)", () => {
  test.each([
    ["two adjacent labels", "<text>person@</text><text>example.org</text>", "email"],
    ["two labels on separate lines", "<text>person@</text>\n<text>example.org</text>", "email"],
    ["two indented labels", '<text x="1">person@</text>\n  <text x="2">example.org</text>', "email"],
    ["a label and a tspan", "<text>person@<tspan>example.org</tspan></text>", "email"],
    ["a title and a description", "<title>person@</title>\n<desc>example.org</desc>", "email"],
    [
      "a label with a quoted > in an attribute",
      '<text>person@</text><text aria-label="x > y">example.org</text>',
      "email",
    ],
    ["the canary across two labels", `<text>${head}</text><text>${tail}42</text>`, "canary"],
    ["the canary across two lines", `<text>${head}</text>\n  <text>${tail}42</text>`, "canary"],
  ])("%s is found in a drawing", async (_name, labels, rule) => {
    expect(await scan({ "drawings/x/sketch/x-front.svg": svg(labels) })).toEqual([
      { path: "drawings/x/sketch/x-front.svg", rule },
    ]);
  });

  test("the same split is found in an SVG drawn inline in a page", async () => {
    const page = `<!doctype html><figure><svg><text>person@</text>\n  <text>example.org</text></svg></figure>`;
    expect(await scan({ "bags/x.html": page })).toEqual([{ path: "bags/x.html", rule: "email" }]);
  });

  test("labels that only sit side by side, with no address or marker across them, are not a hit", async () => {
    const labels = "<text>Front</text>\n<text>45 cm</text><text>@ 2x</text>\n<text>example</text><text>CJ-</text>";
    expect(await scan({ "drawings/x/sketch/x-front.svg": svg(labels) })).toEqual([]);
  });
});

describe("the repository's own drawings and fabric figures give no hit (positive control)", () => {
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  const svgsIn = (dir: string): string[] =>
    readdirSync(join(repo, dir))
      .filter((name) => name.endsWith(".svg"))
      .map((name) => `${dir}/${name}`);
  const drawings = readdirSync(join(repo, "drawings"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(repo, "drawings", entry.name, "sketch")))
    .flatMap((entry) => svgsIn(`drawings/${entry.name}/sketch`));
  const figures = svgsIn("content/materials/figures");

  test("every drawing and figure on file is scanned and none is a hit", async () => {
    expect(drawings.length).toBeGreaterThanOrEqual(48);
    expect(figures).toHaveLength(16);
    const dir = tempDir("cj-r14-real-svg-");
    temps.push(dir);
    for (const path of [...drawings, ...figures]) {
      mkdirSync(join(dir.root, path, ".."), { recursive: true });
      copyFileSync(join(repo, path), join(dir.root, path));
    }
    expect(await scanBundle(dir.root)).toEqual([]);
  });
});
