import type { PublicBuild, PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { APPROVED_TYPE_PATHS } from "../../../packages/deploy/test/approved-lists.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagsPage } from "../src/BagsPage.tsx";
import { combinedListings } from "../src/directory.ts";
import { TYPE_GROUPS } from "../src/routes.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { CATALOGUE } from "./fixtures.ts";
import { choices, openPanel } from "./pack-panel.ts";

const base = CATALOGUE.models[0] as PublicModel;
const build = base.builds[0] as PublicBuild;

type Own = Partial<PublicModel> & { litres: number | null; grams: number; usd: number; fabric: PublicBuild["fabric"] };
const bag = (slug: string, { litres, grams, usd, fabric, ...model }: Own): PublicModel => ({
  ...base,
  carryModes: ["hand"],
  subStyles: ["travel-pack"],
  ...model,
  slug,
  name: slug,
  builds: [
    {
      ...build,
      slug: `${slug}-only`,
      capacityLitres: litres,
      weightGrams: grams,
      gramsPerLitre: litres && grams / litres,
      fabric,
      shellFabrics: [],
      listPrice: { currency: "USD", amount: usd },
    },
  ],
});
/** In the order `/bags` shows them (by maker); `d` has no published volume. */
const BAGS = [
  bag("a", { brand: "Alpha", buildClass: "structured", litres: 4, grams: 400, usd: 90, fabric: "nylon" }),
  bag("b", { brand: "Bravo", buildClass: "ultralight", litres: 12, grams: 300, usd: 200, fabric: "uhmwpe" }),
  bag("c", { brand: "Charlie", buildClass: "packable", litres: 6, grams: 200, usd: 50, fabric: "canvas" }),
  bag("d", {
    ...{ brand: "Delta", buildClass: "structured", litres: null, grams: 100, usd: 120, fabric: "polyester" },
    ...{ subStyles: ["daypack"], carryModes: ["shoulder"] },
  }),
];

/** Every list page, so that a new group is held to the same filters. */
const PAGES = [
  "/backpacks",
  ...combinedListings(TYPE_GROUPS.map(({ types }) => typed(BAGS, types[0])[0])).map((g) => g.path),
  "/bags",
];
function typed(models: readonly PublicModel[], category: PublicModel["category"]) {
  return models.map((model) => ({ ...model, category })) as [PublicModel, ...PublicModel[]];
}

let dispose: (() => void) | undefined;
function open(path: string, query = "", models: readonly PublicModel[] = BAGS) {
  history.replaceState(null, "", path + query);
  const group = TYPE_GROUPS.map(({ types }) => combinedListings(typed(models, types[0]))[0]).find(
    (g) => g?.path === path,
  );
  dispose = render(
    () =>
      path === "/bags" ? (
        <BagsPage models={typed(models, "tote")} />
      ) : group ? (
        <BackpacksPage group={group} models={group.models} drawings={{}} />
      ) : (
        <BackpacksPage models={typed(models, "backpack")} drawings={{}} />
      ),
    document.body,
  );
}
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
});

const shown = () =>
  [...document.querySelectorAll<HTMLElement>("[data-model]:not([hidden], tr)")].map((el) => el.dataset.model).join("");
const groups = () =>
  [...document.querySelectorAll<HTMLElement>("#facets fieldset:not([hidden]) legend")].map((el) => el.textContent);
const offered = (label: string) =>
  choices(document, label)
    .filter((pill) => !pill.hidden)
    .map((pill) => pill.textContent);
const press = (label: string, text: string) => {
  const pill = choices(document, label).find((el) => el.textContent?.startsWith(text));
  if (!pill) throw new Error(`no ${text} in ${label}`);
  pill.click();
};
const sorter = () => document.querySelector("#cj-sort") as HTMLSelectElement;
const sortBy = (value: string) => {
  sorter().value = value;
  sorter().dispatchEvent(new Event("change"));
};
const reset = () =>
  [...document.querySelectorAll<HTMLButtonElement>("#facets button")].find((el) => el.textContent === "Reset filters");

it("covers the pages the site has", () => {
  expect(PAGES).toEqual(["/backpacks", ...APPROVED_TYPE_PATHS, "/bags"]);
});

describe.each(PAGES)("%s", (path) => {
  it("offers every filter, with a count beside each value", () => {
    open(path);
    openPanel(document);
    expect(groups()).toEqual(["Volume (L)", "Maker", "Kind of bag", "Fabric", "Style", "Carry"]);
    expect(offered("Volume (L)")).toEqual(["Under 10\u202fL (2)", "10–19\u202fL (1)"]);
    expect(offered("Maker")).toEqual(["Alpha (1)", "Bravo (1)", "Charlie (1)", "Delta (1)"]);
    expect(offered("Kind of bag")).toEqual(["Packable (1)", "Structured (2)", "Ultralight (1)"]);
    expect(offered("Fabric")).toEqual(["Canvas (1)", "Nylon (1)", "Polyester (1)", "UHMWPE (1)"]);
  });

  it("puts Sort first in the panel and Reset filters last, in the order the keyboard goes", () => {
    open(path);
    openPanel(document);
    const controls = [...document.querySelectorAll<HTMLElement>("#facets :is(select, input, button)")];
    expect(controls[0]).toBe(sorter());
    expect(controls.at(-1)).toBe(reset());
    expect(controls.every((el) => el.tabIndex === 0)).toBe(true);
    const count = () => document.querySelector("[data-count]")?.textContent;
    const total = count();
    sorter().focus();
    sortBy("weight-desc");
    expect([document.activeElement, count()]).toEqual([sorter(), `${total} · Weight: heaviest first`]);
    press("Maker", "Bravo");
    expect(count()).toMatch(/^1 of 4 \w+ · Weight: heaviest first$/);
    reset()?.click();
    expect([sorter().value, count()]).toEqual(["weight-desc", `${total} · Weight: heaviest first`]);
  });

  it("filters by maker and kind, keeps them in the address, and resets them", () => {
    open(path);
    openPanel(document);
    expect(reset()?.hidden).toBe(true);
    press("Kind of bag", "Structured");
    expect(new Set(shown())).toEqual(new Set("ad"));
    expect(offered("Maker")).toEqual(["Alpha (1)", "Delta (1)"]);
    press("Maker", "Delta");
    expect([shown(), location.search]).toEqual(["d", "?maker=delta&build=structured"]);
    reset()?.click();
    expect([shown().length, location.search]).toEqual([4, ""]);
    expect(document.activeElement).toBe(document.querySelector("[data-facets-open]"));
  });

  it("shows what the address says on Back, after a link in the page and a reset", async () => {
    open(path);
    openPanel(document);
    press("Maker", "Delta");
    history.pushState(null, "", "#packs");
    dispatchEvent(new PopStateEvent("popstate"));
    expect(shown()).toBe("d");
    reset()?.click();
    expect([shown().length, location.search]).toEqual([4, ""]);
    const back = new Promise((resolve) => addEventListener("popstate", resolve, { once: true }));
    history.back();
    await back;
    expect([shown(), location.search]).toEqual(["d", "?maker=delta"]);
    history.replaceState(null, "", path);
    dispatchEvent(new PopStateEvent("popstate"));
    expect(shown()).toHaveLength(4);
  });

  it("offers every sort and puts a bag with no figure for it last", () => {
    open(path);
    openPanel(document);
    expect(new Set([...sorter().options].map(({ text }) => text))).toEqual(
      new Set([
        "Fabric: A to Z",
        "Maker: A to Z",
        "Price: lowest first",
        "Volume: largest first",
        "Volume: smallest first",
        "Weight for volume: lightest first",
        "Weight: heaviest first",
        "Weight: lightest first",
      ]),
    );
    const orders = Object.entries({
      "price-asc": "cadb",
      "fabric-asc": "cadb",
      "gpl-asc": "bcad",
      "capacity-asc": "acbd",
      "capacity-desc": "bcad",
      "weight-asc": "dcba",
      "weight-desc": "abcd",
    });
    for (const [sort, order] of orders) {
      sortBy(sort);
      expect([sort, shown(), location.search]).toEqual([sort, order, `?sort=${sort}`]);
    }
  });

  it("applies a shared link's maker, kind and sort", () => {
    open(path, "?maker=charlie,delta,alpha,stale&build=structured,packable,unknown&sort=price-asc");
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    expect(shown()).toBe("cad");
    expect(location.search).toBe("?maker=alpha,charlie,delta&build=packable,structured&sort=price-asc");
    expect(document.querySelector("[data-count]")?.textContent).toMatch(/^3 of 4 \w+ · Price: lowest first$/);
  });

  it("leaves out what has one value, and keeps the volume fields", () => {
    const [one] = BAGS as [PublicModel];
    open(path, "", [one, { ...one, slug: "a2", name: "a2" }]);
    expect(document.querySelectorAll("#facets button")).toHaveLength(0);
    openPanel(document);
    expect(groups()).toEqual(["Volume (L)"]);
    expect(offered("Volume (L)")).toEqual([]);
    expect(document.querySelectorAll("#volume-from, #volume-to")).toHaveLength(2);
    expect([...sorter().options].map(({ text }) => text)).not.toContain("Fabric: A to Z");
  });
});

it("sorts a bag of several versions on /bags by its fabrics, or by the one a filter keeps, and keeps its pounds", () => {
  const [a, b, c] = BAGS as [PublicModel, PublicModel, PublicModel];
  // Its fabrics read "UHMWPE / Nylon", the lighter version first.
  const two = { ...a, slug: "t", name: "t", builds: [...b.builds, ...a.builds] };
  open("/bags", "", [b, c, two]);
  const pounds = () => document.querySelector("#bag-t .u-i")?.textContent;
  const before = pounds();
  expect(before).toMatch(/^[\d.–]+\Wlb$/);
  openPanel(document);
  sortBy("fabric-asc");
  expect([shown(), pounds()]).toEqual(["cbt", before]);
  press("Fabric", "Nylon");
  press("Fabric", "UHMWPE");
  press("Kind of bag", "Structured");
  expect([shown(), pounds()]).toEqual(["t", before]);
});

it.each([
  ["/slings", "sling", "crossbody"],
  ["/duffels", "duffel", "weekender"],
  ["/messengers", "messenger", "briefcase"],
] as const)(
  "%s opens from %s's shared type address beside the other filters, and Reset clears the type",
  (path, first, type) => {
    const models = [...typed(BAGS.slice(0, 2), first), ...typed(BAGS.slice(2), type)];
    const [group] = combinedListings(models);
    if (!group) throw new Error(`no ${path}`);
    history.replaceState(null, "", `${path}#type=${type}`);
    dispose = render(() => <BackpacksPage group={group} models={models} drawings={{}} />, document.body);
    openPanel(document);
    const field = document.querySelector("#cj-type") as HTMLSelectElement;
    expect([field.value, new Set(shown()), location.search]).toEqual([type, new Set("cd"), `?type=${type}`]);
    expect(offered("Maker")).toEqual(["Charlie (1)", "Delta (1)"]);
    press("Maker", "Delta");
    sortBy("price-asc");
    expect([shown(), location.search]).toEqual(["d", `?type=${type}&maker=delta&sort=price-asc`]);
    press("Maker", "Delta");
    expect(reset()?.hidden).toBe(false);
    reset()?.click();
    expect([shown().length, field.value, location.search]).toEqual([4, "", "?sort=price-asc"]);
  },
);
