// @vitest-environment node
import type { PublicModel } from "@cj/schema";
import { expect, it } from "vitest";
import { withFurtherPages } from "../build/further-pages.ts";
import { MAKER_BAGS_PER_PAGE, MAKER_PAGES } from "../build/maker-lists.ts";
import { articleFromMarkdown, contentPages, SHEETS, withBags } from "../build/notes.ts";
import type { PageSpec } from "../build/site.ts";
import { sitePages } from "../build/site.ts";
import { pagePath } from "../src/content-routes.ts";
import { byText } from "../src/directory.ts";
import { BAGS_PER_PAGE, CARDS_IN_HTML } from "../src/routes.ts";
import { CATALOGUE } from "./fixtures.ts";

const [, BAG] = CATALOGUE.models as [PublicModel, PublicModel];
const [VERSION] = BAG.builds as [PublicModel["builds"][number]];
const FABRIC = MAKER_PAGES[0] as "nylon";

const totes = (count: number): PublicModel[] =>
  Array.from({ length: count }, (_, i) => ({
    ...BAG,
    category: "tote",
    slug: `made-tote-${i}`,
    builds: [{ ...VERSION, slug: `made-tote-${i}-one`, fabric: FABRIC }],
  }));

/** The pages of a site of `count` bags, all of one type, maker and fabric. */
function siteOf(count: number): PageSpec[] {
  const catalogue = { ...CATALOGUE, models: totes(count), listing: [] };
  const articles = SHEETS.filter(({ parent }) => parent === undefined).map((sheet) =>
    articleFromMarkdown(sheet, `# ${sheet.label}\n\nA subtitle\n\nThe lede.\n\n## First {#first}\n\nText.`, {
      sources: [],
      written: "1 Jan 2000",
    }),
  );
  return [
    ...sitePages(catalogue),
    ...contentPages({ articles: withBags(articles, catalogue.models), files: [], figures: new Map() }, catalogue),
  ];
}
const addressesOf = (pages: readonly PageSpec[]) =>
  pages.flatMap(({ file, page }) => (page.kind === "notFound" ? [] : [pagePath(file)]));
const inNumbers = (base: string, last: number) => Array.from({ length: last - 1 }, (_, i) => `${base}/page/${i + 2}`);

it("adds a line for the next page of a list, of /bags and of a makers' page, after the page before it", () => {
  const before = siteOf(CARDS_IN_HTML * 2);
  const after = siteOf(CARDS_IN_HTML * 2 + 1);
  const published = [...addressesOf(before), `/bags/made-tote-${CARDS_IN_HTML * 2}`];
  const { addresses, added, left } = withFurtherPages(published, after);
  expect(added).toEqual(["/totes/page/3"]);
  expect(left).toEqual([]);
  expect(addresses[addresses.indexOf("/totes/page/2") + 1]).toBe("/totes/page/3");
  expect(addresses.filter((address) => address !== "/totes/page/3")).toEqual(published);

  const most = Math.max(BAGS_PER_PAGE, MAKER_BAGS_PER_PAGE) + 1;
  const many = siteOf(most);
  const bags = addressesOf(many).filter((address) => !/\/page\/\d+$/.test(address));
  const all = withFurtherPages(bags, many);
  const expected = [
    "/bags/page/2",
    `/fabrics/${FABRIC}-makers/page/2`,
    ...inNumbers("/totes", Math.ceil(most / CARDS_IN_HTML)),
  ];
  expect([...all.added].sort(byText)).toEqual(expected.sort(byText));
  expect(all.left).toEqual([]);
});

it("adds nothing for a list that isn't published, and names its pages as left", () => {
  const site = siteOf(CARDS_IN_HTML + 1);
  const published = addressesOf(site).filter((address) => !address.startsWith("/totes"));
  const { addresses, added, left } = withFurtherPages(published, site);
  expect(added).toEqual([]);
  expect(addresses).toEqual(published);
  expect(left).toEqual(["/totes", "/totes/page/2", "/totes/compare"]);
});

it("leaves every other new address: a bag, a comparison page, a page of a list past a missing one", () => {
  const site = siteOf(CARDS_IN_HTML * 2 + 1);
  const gone = ["/bags/made-tote-0", "/totes/compare", "/about"];
  const published = addressesOf(site).filter((address) => !gone.includes(address));
  expect(withFurtherPages(published, site)).toEqual({ addresses: published, added: [], left: expect.any(Array) });
  expect([...withFurtherPages(published, site).left].sort(byText)).toEqual([...gone].sort(byText));

  const skipped = site.filter(({ file }) => file !== "totes/page/2.html");
  const first = addressesOf(site).filter((address) => !address.startsWith("/totes/page/"));
  expect(withFurtherPages(first, skipped)).toEqual({ addresses: first, added: [], left: ["/totes/page/3"] });
});

it("never takes a line away when a list has shrunk", () => {
  const published = addressesOf(siteOf(CARDS_IN_HTML * 2 + 1));
  const { addresses, added } = withFurtherPages(published, siteOf(3));
  expect(addresses).toEqual(published);
  expect(added).toEqual([]);
});
