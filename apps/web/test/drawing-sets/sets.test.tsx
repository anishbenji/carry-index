import type { PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { sitePages } from "../../build/site.ts";
import { BackpacksPage } from "../../src/BackpacksPage.tsx";
import { cardHrefs } from "../../src/Card.tsx";
import { combinedListings } from "../../src/directory.ts";
import { drawingPanels, openingKey } from "../../src/drawing-sets.ts";
import type { DrawingSet } from "../../src/drawings.ts";
import { BagPage } from "../../src/pages.tsx";
import { CATALOGUE } from "../fixtures.ts";
import { ONE_SET_BAGS, SET_BAGS, SETS } from "./bags.ts";

const [pack, , pouch] = SET_BAGS as [PublicModel, PublicModel, PublicModel];
const sets: Record<string, DrawingSet> = Object.fromEntries(
  Object.entries(SETS).map(([key, { code, size }]) => {
    const view = (name: string, width: number) => ({ src: `/drawings/${code}/${name}.svg`, width, height: size[0] });
    return [
      key,
      {
        front: view("front", size[1]),
        side: view("side", size[2]),
        back: view("back", size[1]),
        iso: view("iso", size[1]),
      },
    ];
  }),
);
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();
function mount<T>(page: () => JSX.Element, read: (doc: Document) => T): T {
  const doc = document.implementation.createHTMLDocument("drawing sets");
  const dispose = render(page, doc.body);
  try {
    return read(doc);
  } finally {
    dispose();
  }
}
const bagPage = (model: PublicModel) => () => (
  <BagPage
    model={model}
    drawing={sets[openingKey(model)]}
    panels={drawingPanels(model, sets)}
    references={CATALOGUE.references}
  />
);
const panelsOf = (doc: Document) =>
  [...doc.querySelectorAll(".media > figure")].map((figure) => ({
    panes: figure.getAttribute("data-bp"),
    caption: text(figure.querySelector("figcaption > span")),
    front: figure.querySelector("img")?.getAttribute("src"),
    sizes: [...figure.querySelectorAll(".dim")].map(text),
  }));

it("draws each version with its own set, in the switch's panes", () => {
  mount(bagPage(pouch), (doc) => {
    const [own, white, ...rest] = panelsOf(doc);
    expect(rest).toEqual([]);
    expect(own).toMatchObject({
      panes: "1 3",
      caption: "Black, Olive · to scale",
      front: "/drawings/example-pouch/front.svg",
    });
    expect(white).toMatchObject({
      panes: "2",
      caption: "White edition · to scale",
      front: "/drawings/example-pouch-white/front.svg",
    });
    // Black and Olive differ in depth: each label follows its version's place in the switch, not in the set.
    const labels = [...(doc.querySelector(".media > figure")?.querySelectorAll(".dw [data-bp]") ?? [])];
    expect(labels.map((el) => [el.getAttribute("data-bp"), text(el)])).toEqual([
      ["1", expect.stringMatching(/^5.cm deep$/)],
      ["3", expect.stringMatching(/^6.cm deep$/)],
    ]);
    // Only the set the page opens on loads with it.
    const eager = [...doc.querySelectorAll(".media img:not([loading])")].map((img) => img.getAttribute("src"));
    expect(eager).toEqual(["/drawings/example-pouch/front.svg", "/drawings/example-pouch/side.svg"]);
    expect(doc.querySelector(".bands.bsw")).toBeNull();
  });
});

it("draws an expanding bag at both sizes as one version, and asks which size the airlines are checked for", () => {
  mount(bagPage(pack), (doc) => {
    const [closed, open] = panelsOf(doc);
    expect([closed?.panes, open?.panes]).toEqual([null, null]);
    expect(closed?.caption).toMatch(/^18.L · to scale$/);
    expect(open?.caption).toMatch(/^40.L · to scale$/);
    expect(closed?.sizes.join()).toMatch(/44.cm/);
    expect(open?.sizes.join()).toMatch(/62.cm/);
    expect(open?.sizes.join()).not.toMatch(/44.cm/);
    expect(text(doc.querySelector(".lede"))).toMatch(/^1 version · .*18.L, expands to 40.L$/);
    expect(doc.querySelector("#builds")).toBeNull();
    const radios = [...doc.querySelectorAll<HTMLInputElement>("[data-fit]")];
    expect(radios.map((r) => [r.dataset.fit, r.value, r.checked])).toEqual([
      ["0", "1", true],
      ["1", "1", false],
    ]);
    const rows = [...doc.querySelectorAll(".specs dt")].map((dt) => [text(dt), text(dt.nextElementSibling)]);
    expect(rows.find(([dt]) => /^H × W × D at 40.L$/.test(dt ?? ""))?.[1]).toMatch(/^62 × 31 × 21.cm/);
  });
  expect(cardHrefs(pack).filter((href) => href === "https://www.example.com/products/sets")).toHaveLength(4);
});

it("draws a card and the sharing image with the set of the version the bag opens on", () => {
  expect(openingKey(pouch)).toBe(pouch.slug);
  const lighter = {
    ...pouch,
    builds: pouch.builds.map((b) => (b.limited ? { ...b, weightGrams: 100 } : b)) as PublicModel["builds"],
  };
  expect(openingKey(lighter)).toBe("example-edition-pouch#example-edition-pouch-white");
  expect(drawingPanels(lighter, sets).map(({ places }) => places)).toEqual([[1], [2, 3]]);
  const spec = sitePages({ ...CATALOGUE, models: [lighter] }, sets).find(({ page }) => page.kind === "bag");
  expect(spec?.page).toMatchObject({ drawing: { front: { src: "/drawings/example-pouch-white/front.svg" } } });
  const card = (model: PublicModel) => {
    const [group] = combinedListings([model]);
    return mount(
      () => <BackpacksPage {...(group && { group })} models={[model]} drawings={sets} />,
      (doc) => ({
        drawn: new Set([...doc.querySelectorAll(".card img")].map((img) => img.getAttribute("src")?.split("/")[2])),
        caption: text(doc.querySelector(".card figcaption")),
        height: text(doc.querySelector(".card .dh")),
      }),
    );
  };
  expect(card(lighter)).toEqual({
    drawn: new Set(["example-pouch-white"]),
    caption: "White edition · to scale",
    height: expect.stringMatching(/^15.cm$/),
  });
  expect(card(pack)).toEqual({
    drawn: new Set(["example-roll"]),
    caption: expect.stringMatching(/^18.L · to scale$/),
    height: expect.stringMatching(/^44.cm$/),
  });
});

it("leaves a bag with one set as it was", () => {
  for (const model of ONE_SET_BAGS) {
    expect(drawingPanels(model, sets)).toEqual([]);
    expect(openingKey(model)).toBe(model.slug);
  }
});
