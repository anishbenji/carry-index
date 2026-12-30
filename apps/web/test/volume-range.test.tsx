import { join } from "node:path";
import type { PublicBuild, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { sharingCards } from "../build/sharing.ts";
import { sitePages } from "../build/site.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagsPage } from "../src/BagsPage.tsx";
import { Card, cardHrefs } from "../src/Card.tsx";
import { filterModels } from "../src/directory.ts";
import { BagPage } from "../src/pages.tsx";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const source = { name: "Example Size Page", url: "https://example.org/volumes", checked: "2026-12-24" };
const version = (slug: string, litres: number, expands?: number, compresses?: number): PublicBuild => ({
  ...(base.builds[0] as PublicBuild),
  slug,
  capacityLitres: litres,
  ...(expands ? { expandsTo: { litres: expands, source } } : {}),
  ...(compresses ? { compressesTo: { litres: compresses, source } } : {}),
});
const bag = (slug: string, ...builds: [PublicBuild, ...PublicBuild[]]): PublicModel => ({
  ...base,
  slug,
  name: slug,
  builds,
});
const grows = bag("grows", version("grows-only", 35, 45));
const three = bag("three", version("three-only", 35, 45, 30));
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  history.replaceState(null, "", "/");
});
const mount = (page: () => JSX.Element) => {
  disposers.push(render(page, document.body));
  return document;
};

it.each([
  [grows, "35–45 L"],
  [three, "30–45 L"],
  [bag("shrinks", version("shrinks-only", 35, undefined, 30)), "30–35 L"],
  [bag("fixed", version("fixed-only", 35)), "35 L"],
] as const)("gives the whole range in the glance line, on a bag page and a list card (%#)", (model, range) => {
  const rate = model.builds[0]?.gramsPerLitre;
  for (const page of [
    () => <BagPage model={model} drawing={undefined} references={CATALOGUE.references} />,
    () => <Card model={model} drawing={undefined} filtered />,
  ]) {
    const doc = mount(page);
    const line = text(doc.querySelector(".gl-line"));
    expect(line?.startsWith(`${range} · `)).toBe(true);
    // The rate stays the one for the volume in the record, which a range then names.
    expect(line).toContain(` · ${rate} g/L${range.includes("–") ? " at 35 L" : ""} · `);
    disposers.pop()?.();
  }
});

it("says each size on the bag page, with the source of each", () => {
  const doc = mount(() => <BagPage model={three} drawing={undefined} references={CATALOGUE.references} />);
  expect(text(doc.querySelector(".lede"))).toMatch(/ · 35 L, compresses to 30 L, expands to 45 L$/);
  const row = [...doc.querySelectorAll(".specs dt")].find((dt) => text(dt) === "Volume")?.nextElementSibling;
  expect(text(row)).toMatch(/^35 L compresses to 30 L per Example Size Page.* expands to 45 L per Example Size Page/);
  expect(row?.querySelectorAll(`a[href="${source.url}"]`)).toHaveLength(2);
  expect(cardHrefs(three).filter((href) => href === source.url)).toHaveLength(2);
});

it("gives the range in the sharing picture and its text", () => {
  const iso = { src: "/drawings/x/sketch/x-sketch-iso.svg", width: 100, height: 100 };
  const pages = sitePages(
    { ...CATALOGUE, models: [three], listing: [three] },
    { three: { front: iso, side: iso, iso } },
  );
  const page = pages.find((spec) => spec.page.kind === "bag");
  if (!page) throw new Error("no bag page");
  const svg = '<svg><path d="M0 0L1 1"/></svg>';
  const [card] = sharingCards(join(import.meta.dirname, ".."), [page], new Map([[iso.src, svg]])).cards;
  expect(card?.alt).toContain("30–45\u202fL");
  expect(card?.html).toContain("30–45\u202fL");
});

describe("the volume filter", () => {
  const smaller = bag("smaller", version("smaller-only", 32));
  const found = (query: string) => filterModels([grows, three, smaller], query).map(({ slug }) => slug);

  it.each([
    ["34-34", ["three"]],
    ["35-35", ["grows", "three"]],
    ["40-41", ["grows", "three"]],
    ["45-45", ["grows", "three"]],
    ["46-", []],
    ["30-30", ["three"]],
    ["20-29", []],
  ] as const)("finds a bag at either end of its range and between, for %s L", (band, slugs) => {
    expect(found(`?volume=${band}`)).toEqual(slugs);
  });

  const listed = (doc: Document) =>
    [...doc.querySelectorAll<HTMLElement>(".dir li[data-model]")]
      .filter((el) => el.closest("[hidden]") === null)
      .map((el) => el.dataset.model);
  const open = (models: PublicModel[], query: string) => {
    history.replaceState(null, "", `/bags${query}`);
    const doc = mount(() => <BagsPage models={models} />);
    initDirectory(doc);
    doc.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    return doc;
  };

  it("finds it on /bags too, whose line gives the range before and after", () => {
    const line = (doc: Document, slug: string) => text(doc.querySelector(`#bag-${slug} .litres`));
    const doc = open([grows, three, smaller], "?volume=40-41");
    expect(listed(doc)).toEqual(["grows", "three"]);
    expect([line(doc, "grows"), line(doc, "three"), line(doc, "smaller")]).toEqual(["35–45 L", "30–45 L", "32 L"]);
  });

  it("redraws a bag of several versions with the range of those that pass", () => {
    const pair = bag("pair", version("plain", 28), version("expands", 35, 45, 30));
    const doc = open([pair, smaller], "?volume=40-41");
    const line = () => text(doc.querySelector("#bag-pair .litres"));
    expect(line()).toBe("30–45 L");
    const [from, to] = [
      doc.querySelector<HTMLInputElement>("#volume-from"),
      doc.querySelector<HTMLInputElement>("#volume-to"),
    ];
    if (!from || !to) throw new Error("no volume fields");
    from.value = "";
    to.value = "";
    to.dispatchEvent(new Event("change", { bubbles: true }));
    expect(line()).toBe("28–45 L");
  });

  it.each([
    ["capacity-asc", ["smaller", "three", "pair", "large"]],
    ["capacity-desc", ["large", "pair", "three", "smaller"]],
  ])("still sorts by the volume in the record, for %s", (sort, order) => {
    const pair = bag("pair", version("one", 36, 60), version("two", 36, 60, 20));
    const large = bag("large", version("large-only", 40));
    expect(listed(open([pair, large, three, smaller], `?sort=${sort}`))).toEqual(order);
  });

  it.each([
    ["capacity-asc", ["small", "light", "plain", "heavy", "both", "ten", "large"]],
    ["capacity-desc", ["large", "ten", "both", "light", "plain", "heavy", "small"]],
  ])("sorts a list's bags of one version by the volume in the record as a number, for %s", (sort, order) => {
    const one = (slug: string, weightGrams: number, ...litres: [number, number?, number?]) =>
      bag(slug, { ...version(`${slug}-only`, ...litres), weightGrams });
    const models = [
      one("large", 300, 100),
      one("ten", 400, 10),
      one("light", 500, 8, 12),
      one("plain", 600, 8),
      one("heavy", 700, 8, 11),
      one("both", 800, 9, 20, 5),
      one("small", 900, 4, 8),
    ];
    history.replaceState(null, "", `/backpacks?sort=${sort}`);
    const doc = mount(() => <BackpacksPage models={models} drawings={{}} />);
    initDirectory(doc);
    doc.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    const cards = [...doc.querySelectorAll<HTMLElement>("#packs .card")];
    expect(cards.map((el) => el.dataset.model)).toEqual(order);
  });

  it("finds it on a list, and sorts there by the volume in the record", () => {
    const pair = bag("pair", version("one", 36, 60), version("two", 36, 60, 20));
    const large = bag("large", version("large-only", 40));
    history.replaceState(null, "", "/backpacks?volume=40-41&sort=capacity-desc");
    const doc = mount(() => <BackpacksPage models={[pair, large, three, smaller]} drawings={{}} />);
    initDirectory(doc);
    doc.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    const cards = [...doc.querySelectorAll<HTMLElement>("#packs .card")].filter((el) => !el.hidden);
    expect(cards.map((el) => el.dataset.model)).toEqual(["large", "pair", "three"]);
  });
});
