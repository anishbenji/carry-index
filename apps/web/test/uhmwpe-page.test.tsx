import type { PublicBuild, PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, expect, it } from "vitest";
import { fabricLists } from "../build/later-cards.ts";
import { sitePages } from "../build/site.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { CATALOGUE } from "./fixtures.ts";
import { switchTo } from "./switch-to.ts";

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
  // Each version left showing: its pane's link, and with several its switch.
  const shown = [...document.querySelectorAll(".card .bp:not([hidden]) > .more a")]
    .filter((el) => !el.closest("[hidden]"))
    .map((el) => el.getAttribute("href")?.split("#v-")[1]);
  const switches = [...document.querySelectorAll("#bag-mixed .bsw label:not([hidden]) input")];
  expect(switches.map((el) => el.getAttribute("value"))).toEqual([
    document.querySelector("#bag-mixed .bp:not([hidden])")?.getAttribute("data-bp"),
  ]);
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

it("introduces the page by the fabric's own versions, not the bag's others", () => {
  const litres = (build: PublicBuild, capacityLitres: number) => ({ ...build, capacityLitres });
  const models = [
    bag("wide", litres(version("ultra", "uhmwpe", 700), 16), litres(version("nylon", "nylon", 600), 45)),
    bag("small", litres(version("small-ultra", "uhmwpe", 900), 36)),
  ];
  const spec = sitePages({ ...CATALOGUE, models }).find(({ file }) => file === "backpacks/uhmwpe.html");
  expect(spec?.description?.replace(/\s/g, " ")).toBe(
    "2 UHMWPE backpacks, from 16 to 36 L, compared by weight, volume and price.",
  );
  if (spec?.page.kind !== "backpacks") throw new Error("no UHMWPE page");
  const { page } = spec;
  const dispose = render(() => <BackpacksPage {...page} />, document.body);
  const intro = document.querySelector(".bhero .thin");
  expect(intro?.textContent).toBe("EDC and travel backpacks, showing UHMWPE versions only. See all backpacks.");
  expect(intro?.querySelector("a")?.getAttribute("href")).toBe("/backpacks");
  dispose();
});

it("keeps catalogue fit indices after fabric selection and weight ordering", () => {
  const models =
    fabricLists([
      bag("one", version("nylon", "nylon", 900), version("ultra", "uhmwpe", 800)),
      bag("two", version("other", "nylon", 850), version("heavy", "uhmwpe", 950), version("light", "uhmwpe", 650)),
    ])[0]?.models ?? [];
  const dispose = render(() => <BackpacksPage models={models} drawings={{}} fabric={FABRIC_PAGES[0]} />, document.body);
  expect(document.querySelector("#bag-one .af")?.getAttribute("data-fit")).toBe("1");
  expect(switchTo(document, "two", "heavy")?.querySelector("input")?.getAttribute("data-fit")).toBe("1");
  expect(switchTo(document, "two", "light")?.querySelector("input")?.getAttribute("data-fit")).toBe("2");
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
