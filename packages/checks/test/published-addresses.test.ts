/**
 * `data/published-addresses.json` lists the address of every page on the site (R2). The other tests work out the pages
 * from the same data as the build, so they would not notice a renamed slug dropping a published page.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { REPO_ROOT } from "../src/cli/root.ts";
import { sourcePages } from "./helpers.ts";

const FILE = "data/published-addresses.json";
const published = JSON.parse(readFileSync(join(REPO_ROOT, FILE), "utf8")) as string[];
const pages = sourcePages(REPO_ROOT);

/** What differs between the listed addresses and those of the built `files`; 404.html has no address of its own. */
function addressProblems(listed: readonly string[], files: readonly string[]): string[] {
  const built = files
    .filter((file) => file !== "404.html")
    .map((file) => (file === "index.html" ? "/" : `/${file.replace(/\.html$/, "")}`));
  return [
    ...listed
      .filter((address) => !built.includes(address))
      .map(
        (address) => `${address} is published but has no page now. Deleting its line in ${FILE} withdraws the page.`,
      ),
    ...built
      .filter((address) => !listed.includes(address))
      .map((address) => `${address} is a new page. Add this line to ${FILE}: ${JSON.stringify(address)}`),
  ];
}

test("every published address has a page, and every page is listed", () => {
  expect(addressProblems(published, pages)).toEqual([]);
});

test("a renamed bag is noticed at its old and its new address", () => {
  const bag = pages.find((file) => file.startsWith("bags/")) ?? "";
  const old = `/${bag.replace(".html", "")}`;
  const renamed = pages.map((file) => (file === bag ? "bags/example-renamed.html" : file));
  expect(addressProblems(published, renamed)).toEqual([
    `${old} is published but has no page now. Deleting its line in ${FILE} withdraws the page.`,
    `/bags/example-renamed is a new page. Add this line to ${FILE}: "/bags/example-renamed"`,
  ]);
});

test("a root index.html is listed as /", () => {
  expect(addressProblems(["/"], ["index.html", "404.html"])).toEqual([]);
});
