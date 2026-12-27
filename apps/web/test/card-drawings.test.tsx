import type { PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it, vi } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagCard, Card } from "../src/Card.tsx";
import type { Drawing, DrawingSet } from "../src/drawings.ts";
import { syncScrollBoxes } from "../src/scripts/controls-dom.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const model: PublicModel = {
  ...base,
  builds: base.builds.map((build) => ({ ...build, dimensionsMm: { height: 500, width: 300, depth: 200 } })),
};
const drawing = {
  front: { src: "/drawings/synthetic/sketch/front.svg", width: 70, height: 100, scale: 1.1 },
  side: { src: "/drawings/synthetic/sketch/side.svg", width: 50, height: 100 },
  back: { src: "/drawings/synthetic/sketch/back.svg", width: 75, height: 100, scale: 1.05 },
  iso: { src: "/drawings/synthetic/sketch/iso.svg", width: 90, height: 100 },
} satisfies DrawingSet;

it.each(["packed", "open"] as const)(
  "keeps the %s viewer row outside the scale caption and off listing cards",
  (view) => {
    const label = view === "open" ? "Tech compartment" : "Packed";
    const bag = { ...model, drawings: [{ view, file: "/extra.svg", ...(view === "open" ? { label } : {}) }] };
    const extra = { src: "/extra.svg", width: 200, height: 120 };
    const set = { ...drawing, ...(view === "open" ? { open: [{ ...extra, label }] } : { packed: extra }) };
    const root = document.createElement("div");
    const dispose = render(
      () => (
        <>
          <Card model={bag} drawing={set} pxPerMm={0.4} />
          <BagCard model={bag} drawing={set} />
        </>
      ),
      root,
    );
    const links = root.querySelectorAll('a[data-viewer][href="/extra.svg"]');
    expect(links).toHaveLength(1);
    const figure = links[0]?.closest("figure");
    expect(figure?.querySelector("figcaption")?.textContent).toBe(label);
    if (view === "open") expect(links[0]?.querySelector("img")?.alt).toContain(label);
    expect(figure?.previousElementSibling?.querySelector(".fig-cap")?.textContent).toContain("Sketch · to scale");
    expect(root.querySelectorAll('img[src="/extra.svg"]')).toHaveLength(1);
    dispose();
  },
);

it("keeps every interior in record order on the bag page alone", () => {
  const open = ["Front pockets", "Zip pocket and cards", "Main compartment"].map((label, i) => ({
    ...drawing.front,
    label,
    src: `/pocket-${i}.svg`,
  }));
  const bag = { ...model, drawings: open.map(({ src, label }) => ({ view: "open" as const, file: src, label })) };
  const root = document.createElement("div");
  const dispose = render(
    () => (
      <>
        <Card model={bag} drawing={{ ...drawing, open }} pxPerMm={0.4} />
        <BagCard model={bag} drawing={{ ...drawing, open }} />
      </>
    ),
    root,
  );
  const links = [...root.querySelectorAll<HTMLAnchorElement>('a[data-viewer][href^="/pocket-"]')];
  expect(links.map((a) => a.dataset.caption)).toEqual(open.map((d) => d.label));
  expect(links.map((a) => a.querySelector("img")?.alt)).toEqual(
    open.map((d) => `Line-art sketch of the ${bag.name}, ${d.label}`),
  );
  expect(root.querySelectorAll('img[src^="/pocket-"]')).toHaveLength(3);
  dispose();
});

it.each([false, true])(
  "renders every available view, ordered and reserved, on a listing card with version filters=%s",
  (filtered) => {
    const root = document.createElement("div");
    const dispose = render(() => <Card model={model} drawing={drawing} pxPerMm={0.4} filtered={filtered} />, root);
    const images = [...root.querySelectorAll<HTMLImageElement>(".draw img")];
    expect(images.map((img) => img.getAttribute("src"))).toEqual([
      "/drawings/synthetic/sketch/front.svg",
      "/drawings/synthetic/sketch/side.svg",
      "/drawings/synthetic/sketch/back.svg",
      "/drawings/synthetic/sketch/iso.svg",
    ]);
    expect(images.map((img) => img.height)).toEqual([220, 200, 210, 210]);
    for (const image of images) expect(image.width).toBeGreaterThan(0);
    for (const image of images.slice(2)) expect(image.loading).toBe("lazy");
    expect([...root.querySelectorAll(".vlab")].map((el) => el.textContent)).toEqual(["Front", "Side", "Back", "¾"]);
    expect(root.querySelector(".vsw")).toBeNull();
    expect(root.querySelector(".fig-cap > span")?.textContent).toBe("Sketch · to scale");
    expect(root.querySelector(".view-iso")?.textContent).toBe("¾");
    const strip = root.querySelector(".drawing-strip");
    expect(strip?.tagName).toBe("SECTION");
    expect(strip?.getAttribute("tabindex")).toBe("0");
    expect(strip?.getAttribute("role")).toBe("group");
    expect(strip?.getAttribute("aria-label")).toBe(`Drawings of the ${model.name}`);
    dispose();
  },
);

it.each([true, false])("uses exact drawing captions with measurements=%s on cards and bag pages", (measured) => {
  const labelled = {
    ...model,
    builds: model.builds.map((build) => ({ ...build, dimensionsMm: measured ? build.dimensionsMm : null })),
  };
  for (const bag of [false, true]) {
    const root = document.createElement("div");
    const dispose = render(
      () =>
        bag ? (
          <BagCard model={labelled} drawing={drawing} />
        ) : (
          <Card model={labelled} drawing={drawing} pxPerMm={0.4} />
        ),
      root,
    );
    expect(root.querySelector(".fig-cap > span")?.textContent).toBe(measured ? "Sketch · to scale" : "Sketch");
    expect(root.querySelector(".v-bi .vw:last-child")?.textContent).toBe("¾");
    dispose();
  }
});

it("shows the ¾ alone in a bag page's second row when a bag has no back view", () => {
  const { back: _, ...set } = { ...drawing, front: { ...drawing.front, scale: 1 } };
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={set} />, root);
  expect([...root.querySelectorAll(".v-bi .vlab")].map((el) => el.textContent)).toEqual(["¾"]);
  // The front's 160 px stands in for the back's, plus the 28 px of its width line and label.
  expect(root.querySelector<HTMLImageElement>(".v-bi img")?.height).toBe(188);
  expect(root.querySelector(".vsw")?.textContent).toBe(`¾ view of the ${model.name}`);
  dispose();
});

it("shows the back alone in a bag page's second row, with its lines and its own switch, when a bag has no ¾ view", () => {
  const { iso: _, ...set } = drawing;
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={set} />, root);
  expect([...root.querySelectorAll(".v-bi .vlab")].map((el) => el.textContent)).toEqual(["Back"]);
  expect([...root.querySelectorAll<HTMLImageElement>(".v-bi img")].map((img) => [img.src, img.alt])).toEqual([
    [new URL(set.back.src, location.href).href, `Line-art sketch of the ${model.name}, back view`],
  ]);
  expect(root.querySelectorAll(".v-bi .dh, .v-bi .dw")).toHaveLength(2);
  expect(root.querySelector(".vsw")?.textContent).toBe(`Back view of the ${model.name}`);
  expect(root.querySelector<HTMLElement>(".vsw")?.title).toBe("Back view");
  dispose();
});

it("shows a wide bag's back beside its side, with no second row or switch, when the bag has no ¾ view", () => {
  const { iso: _, ...rest } = drawing;
  const set = { ...rest, front: { ...drawing.front, width: 170 } };
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={set} />, root);
  expect([...root.querySelectorAll(".v-fs .vlab")].map((el) => el.textContent)).toEqual(["Front", "Side", "Back"]);
  expect(root.querySelectorAll(".v-bi, .vsw")).toHaveLength(0);
  dispose();
});

describe.each([
  { category: "sling", size: { height: 180, width: 300, depth: 90 }, pxPerMm: 0.5 },
  { category: "tote", size: { height: 400, width: 520, depth: 160 }, pxPerMm: 0.4 },
] as const)("a made-up $category with a front and ¾ alone", ({ category, size, pxPerMm }) => {
  const bag: PublicModel = {
    ...base,
    slug: `made-up-${category}`,
    name: `Made-up ${category}`,
    category,
    drawings: [],
    photos: [],
    builds: base.builds.map((build) => ({ ...build, dimensionsMm: size })),
  };
  const set = {
    front: { src: "/made-up/front.svg", width: 150, height: 100 },
    iso: { src: "/made-up/iso.svg", width: 160, height: 100 },
  } satisfies DrawingSet;
  const open = [{ src: "/made-up/open.svg", width: 150, height: 100, label: "Main pocket" }];
  const shown = (view: () => JSX.Element, check: (root: HTMLElement) => void) => {
    const root = document.createElement("div");
    const dispose = render(view, root);
    check(root);
    dispose();
  };
  const labels = (root: HTMLElement, selector: string) =>
    [...root.querySelectorAll(selector)].map((el) => el.textContent);

  it.each([
    { extra: {}, inside: [] },
    { extra: { open }, inside: ["Main pocket"] },
    { extra: { packed: { ...open[0] } as Drawing }, inside: ["Packed"] },
  ])("draws only those views on its page, with $inside", ({ extra, inside }) => {
    shown(
      () => <BagCard model={bag} drawing={{ ...set, ...extra }} />,
      (root) => {
        expect(labels(root, ".draw .vlab")).toEqual(["Front", "¾"]);
        expect(labels(root, ".draw .vw:not(:has(img))")).toEqual([]);
        const images = [...root.querySelectorAll<HTMLImageElement>(".v-fs img, .v-bi img")];
        expect(images.map((img) => [img.getAttribute("src"), img.alt, img.getAttribute("fetchpriority")])).toEqual([
          [set.front.src, `Line-art sketch of the Made-up ${category}, front view`, "high"],
          [set.iso.src, `Line-art sketch of the Made-up ${category}, three-quarter view`, null],
        ]);
        expect(root.querySelectorAll(".draw img")).toHaveLength(2 + inside.length);
        expect(labels(root, "figcaption").slice(1)).toEqual(inside);
        expect(root.querySelector(".vsw")?.textContent).toBe(`¾ view of the Made-up ${category}`);
        expect([root.querySelectorAll(".draw .dh").length, root.querySelectorAll(".draw .dw").length]).toEqual([1, 1]);
      },
    );
  });

  it("draws only those views on its list card", () => {
    shown(
      () => <Card model={bag} drawing={set} pxPerMm={pxPerMm} />,
      (root) => {
        expect(labels(root, ".drawing-strip .vlab")).toEqual(["Front", "¾"]);
        const images = [...root.querySelectorAll<HTMLImageElement>(".draw img")];
        expect(images.map((img) => [img.getAttribute("src"), img.alt])).toEqual([
          [set.front.src, ""],
          [set.iso.src, ""],
        ]);
        // Both are drawn at the front's height, to the scale given, in a box kept for each before it loads.
        expect(images.map((img) => img.height)).toEqual([size.height * pxPerMm, size.height * pxPerMm]);
        // The ¾ keeps two, one for the desktop's rows and one for the phone's strip.
        const spaces = [...root.querySelectorAll(".drawing-space")].map((space) => space.getAttribute("class"));
        expect(spaces).toEqual(["drawing-space", "drawing-space on-wide", "drawing-space on-strip"]);
        expect([root.querySelectorAll(".draw .dh").length, root.querySelectorAll(".draw .dw").length]).toEqual([1, 1]);
      },
    );
  });

  it("is compared by its figures, with no drawing", () => {
    shown(
      () => <BackpacksPage models={[bag]} drawings={{ [bag.slug]: set }} fallback="compare" />,
      (root) => {
        expect(root.querySelectorAll(`[data-model="${bag.slug}"]`).length).toBeGreaterThan(0);
        expect(root.querySelectorAll("img, .draw, .no-draw")).toHaveLength(0);
      },
    );
  });
});

it("keeps a named drawing group and focuses it only while it overflows", () => {
  const strip = document.createElement("div");
  strip.className = "drawing-strip";
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", "Drawings of a synthetic bag");
  document.body.append(strip);
  vi.stubGlobal("innerWidth", 390);
  let width = 320;
  Object.defineProperty(strip, "clientWidth", { value: 320 });
  Object.defineProperty(strip, "scrollWidth", { get: () => width });
  syncScrollBoxes(document);
  expect(strip.hasAttribute("tabindex")).toBe(false);
  expect(strip.getAttribute("role")).toBe("group");
  width = 640;
  syncScrollBoxes(document);
  expect(strip.getAttribute("role")).toBe("group");
  expect(strip.getAttribute("aria-label")).toBe("Drawings of a synthetic bag");
  expect(strip.getAttribute("tabindex")).toBe("0");
  width = 320;
  syncScrollBoxes(document);
  expect(strip.hasAttribute("tabindex")).toBe(false);
  expect(strip.getAttribute("role")).toBe("group");
  expect(strip.getAttribute("aria-label")).toBe("Drawings of a synthetic bag");
  strip.remove();
  vi.unstubAllGlobals();
});

it("renders a lone back view without requiring a three-quarter partner", () => {
  const root = document.createElement("div");
  const { iso: _iso, ...three } = drawing;
  const dispose = render(() => <Card model={model} drawing={three} pxPerMm={0.4} filtered />, root);
  expect(root.querySelectorAll(".draw img")).toHaveLength(3);
  expect([...root.querySelectorAll(".vlab")].map((el) => el.textContent)).toEqual(["Front", "Side", "Back"]);
  dispose();
});

it("orders scaled and extra views before the final perspective regardless of input order", () => {
  const root = document.createElement("div");
  const five = {
    "with-frame": { ...drawing.front, src: "/drawings/synthetic/sketch/with-frame.svg" },
    iso: drawing.iso,
    back: drawing.back,
    side: drawing.side,
    front: drawing.front,
  };
  const dispose = render(() => <Card model={model} drawing={five} pxPerMm={0.4} filtered />, root);
  expect([...root.querySelectorAll(".vlab")].map((el) => el.textContent)).toEqual([
    "Front",
    "Side",
    "Back",
    "with frame",
    "¾",
  ]);
  dispose();
});
