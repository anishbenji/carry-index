import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { allowListRow } from "../../deploy/src/allow-list.ts";
import { FABRIC_PAGES } from "../../deploy/src/fabric-pages.ts";
import { TYPE_GROUPS, TYPE_LIST_IDS, TYPE_SECTIONS } from "../../deploy/src/type-pages.ts";
import { APPROVED_FABRIC_PATHS, APPROVED_TYPE_LISTS } from "../../deploy/test/approved-lists.ts";
import { REPO_ROOT } from "../src/cli/root.ts";
import { LIGHTHOUSE_PAGES } from "../src/lighthouse.ts";

test("the table holds the approved fabric pages, and each is published, let through the gate and measured", () => {
  const published = JSON.parse(readFileSync(join(REPO_ROOT, "data/published-addresses.json"), "utf8")) as string[];
  expect(FABRIC_PAGES.map(({ id }) => `/backpacks/${id}`)).toEqual(APPROVED_FABRIC_PATHS);
  for (const path of APPROVED_FABRIC_PATHS) {
    expect(published).toContain(path);
    for (const page of ["", "/page/2", "/compare"])
      expect(allowListRow(`${path.slice(1)}${page}.html`)?.kind, `${path}${page}`).toBe("page");
    expect(LIGHTHOUSE_PAGES).toContainEqual(expect.objectContaining({ path, listing: true }));
  }
});

test("the table holds the approved type lists, and each is published and let through the gate", () => {
  const published = JSON.parse(readFileSync(join(REPO_ROOT, "data/published-addresses.json"), "utf8")) as string[];
  const rows = TYPE_GROUPS.map(({ types, title }) => ({ ...TYPE_SECTIONS[types[0]], title, types }));
  expect(rows).toEqual(APPROVED_TYPE_LISTS);
  expect(TYPE_LIST_IDS).toEqual(APPROVED_TYPE_LISTS.map(({ id }) => id));
  for (const { id } of APPROVED_TYPE_LISTS) {
    expect(published).toContain(`/${id}`);
    for (const page of ["", "/page/2", "/compare"])
      expect(allowListRow(`${id}${page}.html`)?.kind, `/${id}${page}`).toBe("page");
  }
});

test("the gate refuses a numbered page of a list that is not in the table", () => {
  for (const page of ["page/2", "compare"]) expect(allowListRow(`not-a-list/${page}.html`), page).toBeUndefined();
});

test("the gate refuses a fabric that is not in the table", () => {
  for (const page of ["", "/page/2", "/compare"])
    expect(allowListRow(`backpacks/dcf${page}.html`), page).toBeUndefined();
});
