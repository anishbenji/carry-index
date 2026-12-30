import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { allowListRow } from "../../deploy/src/allow-list.ts";
import { FABRIC_PAGES } from "../../deploy/src/fabric-pages.ts";
import { REPO_ROOT } from "../src/cli/root.ts";
import { LIGHTHOUSE_PAGES } from "../src/lighthouse.ts";

/** Written out, not read from the table, so a row lost there fails here. */
const APPROVED = [
  "/backpacks/uhmwpe",
  "/backpacks/nylon",
  "/backpacks/polyester",
  "/backpacks/x-pac",
  "/backpacks/canvas",
  "/backpacks/ecopak",
];

test("the table holds the approved fabric pages, and each is published, let through the gate and measured", () => {
  const published = JSON.parse(readFileSync(join(REPO_ROOT, "data/published-addresses.json"), "utf8")) as string[];
  expect(FABRIC_PAGES.map(({ id }) => `/backpacks/${id}`)).toEqual(APPROVED);
  for (const path of APPROVED) {
    expect(published).toContain(path);
    for (const page of ["", "/page/2", "/compare"])
      expect(allowListRow(`${path.slice(1)}${page}.html`)?.kind, `${path}${page}`).toBe("page");
    expect(LIGHTHOUSE_PAGES).toContainEqual(expect.objectContaining({ path, listing: true }));
  }
});

test("the gate refuses a fabric that is not in the table", () => {
  for (const page of ["", "/page/2", "/compare"])
    expect(allowListRow(`backpacks/dcf${page}.html`), page).toBeUndefined();
});
