import type { PublicBuild, PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, expect, it } from "vitest";
import { CARDS_IN_HTML, fabricLists, listingSheetBags } from "../build/later-cards.ts";
import { sitePages } from "../build/site.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { chartLayout, chartRules, chartSlotCss } from "../src/chart.ts";
import { FABRIC_PAGES } from "../src/routes.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { modelSummary } from "../src/view.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const version = (slug: string, fabric: PublicBuild["fabric"], weightGrams: number): PublicBuild => ({
  ...(base.builds[0] as PublicBuild),
  slug,
  shortName: slug,
  fabric,
  weightGrams,
  capacityLitres: 24,
});
const bag = (slug: string, ...builds: [PublicBuild, ...PublicBuild[]]): PublicModel => ({ ...base, slug, builds });

const mixed = bag("mixed", version("mixed-ultra", "uhmwpe", 700), version("mixed-nylon", "nylon", 1400));
const plain = bag("plain", version("plain-ultra", "uhmwpe", 900));
const nylon = bag("nylon", version("nylon-only", "nylon", 1900));

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
});

it("lists the bags and versions that /backpacks?fabric=uhmwpe leaves showing", () => {
  history.replaceState(null, "", "/backpacks?fabric=uhmwpe");
  const dispose = render(() => <BackpacksPage models={[mixed, plain, nylon]} drawings={{}} />, document.body);
  initDirectory(document);
  document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
  const shown = [...document.querySelectorAll<HTMLElement>("[data-version]")]
    .filter((el) => !el.closest("[hidden]"))
    .map((el) => el.dataset.version);
  dispose();
  expect(shown).toEqual(["mixed-ultra", "plain-ultra"]);
  const listed = fabricLists([mixed, plain, nylon, { ...plain, slug: "tote", category: "tote" }])[0]?.models ?? [];
  expect(listed.flatMap((model) => model.builds.map((build) => build.slug))).toEqual(shown);
});

it("is the main page in search of the listings that match it, and of no other once another fabric is live", () => {
  const mains = (models: PublicModel[], listing: PublicModel[]) =>
    Object.fromEntries(
      sitePages({ ...CATALOGUE, models, listing }).flatMap(({ file, canonical }) =>
        canonical ? [[file, canonical]] : [],
      ),
    );
  expect(mains([plain], [plain])).toEqual({
    "bags.html": "backpacks/uhmwpe.html",
    "backpacks.html": "backpacks/uhmwpe.html",
  });
  expect(mains([plain, nylon], [plain])).toEqual({
    "backpacks.html": "bags.html",
  });
});

it("draws each chart's lines at its own angles once the pages list different bags", () => {
  const own = (models: PublicModel[], scope?: string) => chartSlotCss(chartLayout(models).geometry, scope);
  const all = [plain, nylon];
  expect(own([plain])).not.toBe(own(all));
  const css = chartRules(
    [plain],
    [
      [all, ".bc"],
      [[plain], ".uc"],
    ],
  );
  // The scopes weigh the same, so the last one a chart has decides. The filter page's chart has all three.
  expect(css).toBe([own([plain]), own(all, ".bc"), own([plain], ".uc")].join("\n"));
  const dispose = render(
    () => <BackpacksPage models={[plain]} drawings={{}} fabric={FABRIC_PAGES[0]} />,
    document.body,
  );
  expect(document.querySelector("svg.chart")?.getAttribute("class")).toBe("chart bc uc");
  dispose();
  expect(
    chartRules(
      [plain],
      [
        [[plain], ".bc"],
        [[plain], ".uc"],
      ],
    ),
  ).toBe(own([plain]));
});

it("keeps the drawing rules of a UHMWPE bag outside the listing once only the backpacks page is large", () => {
  const others = Array.from({ length: CARDS_IN_HTML }, (_, n) => ({ ...nylon, slug: `nylon-${n}` }));
  const bags = listingSheetBags({ models: [plain, mixed, ...others] });
  expect(bags.map(({ slug }) => slug)).toEqual(["plain", "mixed"]);
});

it("keeps only the UHMWPE page's bags on the shared sheet even for a short list", () => {
  const sling = { ...plain, slug: "sling", category: "sling" as const };
  const bags = listingSheetBags({ models: [plain, mixed, nylon, sling] });
  expect(bags.map(({ slug }) => slug)).toEqual(["plain", "mixed"]);
});

it("uses the lightest version across fabrics for drawing height when /backpacks shares the sheet", () => {
  const ultra = { ...version("ultra", "uhmwpe", 900), dimensionsMm: { height: 500, width: 300, depth: 200 } };
  const xpac = { ...version("xpac", "x-pac", 800), dimensionsMm: { height: 420, width: 300, depth: 200 } };
  const bags = listingSheetBags({ models: [bag("pack", ultra, xpac)] });
  expect(bags.map((model) => modelSummary(model).versions[0].dimensionsMm?.height)).toEqual([420]);
});

it("keeps catalogue fit indices after fabric selection and weight ordering", () => {
  const models =
    fabricLists([
      bag("one", version("nylon", "nylon", 900), version("ultra", "uhmwpe", 800)),
      bag("two", version("other", "nylon", 850), version("heavy", "uhmwpe", 950), version("light", "uhmwpe", 650)),
    ])[0]?.models ?? [];
  const dispose = render(() => <BackpacksPage models={models} drawings={{}} fabric={FABRIC_PAGES[0]} />, document.body);
  expect(document.querySelector("#bag-one .af")?.getAttribute("data-fit")).toBe("1");
  expect(document.querySelector('#bag-two [data-version="heavy"] input')?.getAttribute("data-fit")).toBe("1");
  expect(document.querySelector('#bag-two [data-version="light"] input')?.getAttribute("data-fit")).toBe("2");
  dispose();
});

it("offers fit on bags carried separately and leaves it off interior bags", () => {
  const categories = [
    "duffel",
    "tote",
    "sling",
    "backpack",
    "pouch",
    "dopp-kit",
    "packing-cube",
    "laptop-sleeve",
  ] as const;
  const models = categories.map((category) => ({ ...plain, category, slug: category }));
  const dispose = render(() => <BackpacksPage models={models} drawings={{}} />, document.body);
  expect([...document.querySelectorAll(".card:has(.af)")].map((card) => card.id)).toEqual([
    "bag-backpack",
    "bag-duffel",
    "bag-sling",
    "bag-tote",
  ]);
  dispose();
});
