import { join } from "node:path";
import type { PublicBuild, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { afterEach, expect, it } from "vitest";
import { sharingCards } from "../build/sharing.ts";
import { sitePages } from "../build/site.ts";
import { weightAssets } from "../build/weight-chart.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagsPage } from "../src/BagsPage.tsx";
import { filterModels } from "../src/directory.ts";
import { BagPage } from "../src/pages.tsx";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import { CATALOGUE } from "./fixtures.ts";

const [pair, single] = CATALOGUE.models as [PublicModel, PublicModel];
const only = single.builds[0] as PublicBuild;
const estimate = (build: PublicBuild, litres: number): PublicBuild => ({
  ...build,
  capacityLitres: litres,
  capacityEstimated: true,
  gramsPerLitre: null,
});
const bag = (slug: string, builds: PublicBuild[]): PublicModel => ({
  ...single,
  slug,
  name: slug,
  builds: builds.map((build, i) => ({ ...build, slug: `${slug}-${i}` })),
});
const guess = bag("guess", [estimate(only, 1.7)]);
const two = bag(
  "two",
  pair.builds.map((build) => estimate(build, 1.7)),
);
const small = bag("small", [{ ...only, capacityLitres: 1 }]);
const large = bag("large", [{ ...only, capacityLitres: 4 }]);
const all = [guess, two, small, large];
/** What a reader sees or hears for the figure, whatever the owner settles the words on. */
const MARKED = "about 1.7 L";

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? "";
let dispose = () => {};
afterEach(() => {
  dispose();
  dispose = () => {};
  history.replaceState(null, "", "/");
});
function mount(page: () => JSX.Element, doc = document.implementation.createHTMLDocument("estimates")): Document {
  dispose = render(page, doc.body);
  return doc;
}
const list = (models: PublicModel[], fallback?: "compare") => () => (
  <BackpacksPage
    models={models}
    references={CATALOGUE.references}
    drawings={{}}
    {...(fallback === undefined ? {} : { fallback })}
  />
);
/** The estimated figure without the words that mark it. */
const bare = (el: Element | null | undefined) => text(el).replaceAll(MARKED, "").includes("1.7 L");
const volumeOf = (root: Element | Document | null) =>
  text([...(root?.querySelectorAll(".specs dt") ?? [])].find((dt) => text(dt) === "Volume")?.nextElementSibling);

it.each([
  ["one version", guess],
  ["two versions", two],
])("marks the volume everywhere on the page of a bag of %s, and says it is ours", (_, model) => {
  const doc = mount(() => <BagPage model={model} drawing={undefined} references={CATALOGUE.references} />);
  expect(text(doc.querySelector(".lede"))).toContain(MARKED);
  expect(volumeOf(doc)).toBe("about 1.7 L our estimate");
  expect(bare(doc.body)).toBe(false);
  // The Versions table keeps the column's heading, with a dash under it.
  expect(text(doc.body)).not.toMatch(/\d\s*(?:g\/L|L\/lb)/);
});

it("marks it on the card and in the comparison, and leaves its weight per litre out", () => {
  for (const fallback of [undefined, "compare"] as const) {
    const doc = mount(list(all, fallback));
    if (!fallback) expect(volumeOf(doc.querySelector("#bag-guess"))).toBe(MARKED);
    const row = doc.querySelector('#table tbody tr[data-model="guess"]');
    expect(text(row?.children[2])).toBe(MARKED);
    expect([...(row?.querySelectorAll(".sr-only") ?? [])].map(text)).toContain("Not stated");
    expect(bare(doc.body)).toBe(false);
    dispose();
  }
});

it("sorts and filters by the estimate like any other volume", () => {
  const doc = mount(list(all));
  initListing(doc);
  const button = doc.querySelector<HTMLButtonElement>('#table th[data-sort-key="capacity"] button');
  const order = () => {
    button?.click();
    return [...doc.querySelectorAll<HTMLElement>("#table tbody tr")].map((tr) => tr.dataset.model);
  };
  expect(order()).toEqual(["small", expect.anything(), expect.anything(), "large"]);
  expect(order()).toEqual(["large", expect.anything(), expect.anything(), "small"]);
  expect(filterModels(all, "?volume=0-1").map(({ slug }) => slug)).toEqual(["guess", "two", "small"]);
});

it("keeps the mark on /bags after a filter or sort writes the figure again", () => {
  for (const query of ["", "?volume=0-1", "?sort=capacity-desc"]) {
    history.replaceState(null, "", `/bags${query}`);
    const doc = mount(() => <BagsPage models={all} />, document);
    initDirectory(doc);
    doc.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    for (const slug of ["guess", "two"]) expect(text(doc.querySelector(`#bag-${slug} .dir-facts`))).toContain(MARKED);
    expect(bare(doc.querySelector(".dir"))).toBe(false);
    dispose();
  }
});

it("puts the marked volume with the bag's name in the chart", async () => {
  const data = [...(await weightAssets(all)).files]
    .filter(([file]) => file.endsWith(".json"))
    .map(([, body]) => JSON.parse(body));
  expect(data).toHaveLength(1);
  const models = data[0].models as unknown[][];
  expect(
    models.map(([slug, , name, , , volume]) => [slug, String(name).includes(MARKED.replace(" L", "\u202fL")), volume]),
  ).toEqual([
    ["guess", true, MARKED.replace(" L", "\u202fL")],
    ["two", true, MARKED.replace(" L", "\u202fL")],
    ["small", false, undefined],
    ["large", false, undefined],
  ]);
});

it.each([
  ["pouch", "pouches", "pouch"],
  ["hip-pack", "slings", "sling"],
] as const)(
  "marks a %s on the /%s chart, in its data and in the pictures drawn from it",
  async (category, path, others) => {
    const models = [guess, small, large].map((model) => ({ ...model, category: model === guess ? category : others }));
    const spec = sitePages({ ...CATALOGUE, models, listing: [] }, {}).find(({ file }) => file === `${path}.html`)?.page;
    if (spec?.kind !== "backpacks") throw new Error(`no /${path}`);
    const { files, frame } = await weightAssets(spec.models, spec.group?.scale);
    const named = `guess, ${MARKED.replace(" L", "\u202fL")}`;
    const data: { models: unknown[][] } = JSON.parse(files.get(frame.url.slice(1)) ?? "");
    expect(new Set(data.models.map(([, , name]) => name))).toEqual(new Set([named, "large", "small"]));
    for (const picture of [frame.phone, frame.wide]) {
      const svg = new DOMParser().parseFromString(files.get(picture.slice(1)) ?? "", "image/svg+xml");
      // A name beside its mark may take two lines.
      const names = [...svg.querySelectorAll("[data-m]")].map((mark) =>
        [...mark.querySelectorAll("text")].map((line) => line.textContent).join(" "),
      );
      expect(new Set(names)).toEqual(new Set([named, "large", "small"]));
    }
  },
);

it("marks it in the sharing picture, and in a list's range only where an estimate sets an end", () => {
  const iso = { src: "/drawings/x/sketch/x-sketch-iso.svg", width: 100, height: 100 };
  const pages = sitePages(
    { ...CATALOGUE, models: [guess], listing: [guess] },
    { guess: { front: iso, side: iso, iso } },
  );
  const page = pages.find((p) => p.page.kind === "bag");
  if (!page) throw new Error("no bag page");
  const svg = '<svg><path d="M0 0L1 1"/></svg>';
  const [card] = sharingCards(join(import.meta.dirname, ".."), [page], new Map([[iso.src, svg]])).cards;
  expect(card?.alt.replaceAll("\u202f", " ")).toContain(MARKED);
  const chip = (models: PublicModel[]) => {
    const words = text(mount(list(models)).querySelector(".hero-facts .chip"));
    dispose();
    return words;
  };
  expect(chip(all)).toBe("1–4 L");
  expect(chip([guess, large])).toBe("about 1.7–4 L");
});
