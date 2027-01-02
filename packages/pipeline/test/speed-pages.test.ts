import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readSpeedPages } from "../src/speed-pages.ts";

function read(text: string) {
  const root = mkdtempSync(join(tmpdir(), "cj-speed-pages-"));
  try {
    mkdirSync(join(root, "data"));
    writeFileSync(join(root, "data/speed-pages.json"), text);
    return readSpeedPages(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const pages = { "bag page": "/bags/example-pack-20l", "fabric note": "/fabrics/example" };

it("reads the page of each kind", () => {
  expect(read(JSON.stringify(pages))).toEqual(pages);
});

it.each([
  ["a kind left out", JSON.stringify({ "bag page": pages["bag page"] })],
  ["an unknown kind", JSON.stringify({ ...pages, home: "/" })],
  ["a page of another kind", JSON.stringify({ ...pages, "bag page": "/fabrics/example" })],
  ["another site's page", JSON.stringify({ ...pages, "bag page": "https://example.com/bags/example-pack" })],
  ["a page in a folder below", JSON.stringify({ ...pages, "fabric note": "/fabrics/example/2" })],
  ["a page with a query", JSON.stringify({ ...pages, "fabric note": "/fabrics/example?a=1" })],
  ["a kind twice", JSON.stringify(pages).replace("{", '{"bag page":"/bags/example-sling",')],
  ["something that is not JSON", "{"],
  ["nothing", ""],
])("refuses %s, naming the file", (_what, text) => {
  expect(() => read(text)).toThrow(/^data\/speed-pages\.json: /);
});
