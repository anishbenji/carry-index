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
  limit: 600,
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
          <Card model={bag} drawing={set} />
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
        <Card model={bag} drawing={{ ...drawing, open }} />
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
    const dispose = render(() => <Card model={model} drawing={drawing} filtered={filtered} />, root);
    const images = [...root.querySelectorAll<HTMLImageElement>(".draw img")];
    expect(images.map((img) => img.getAttribute("src"))).toEqual([
      "/drawings/synthetic/sketch/front.svg",
      "/drawings/synthetic/sketch/side.svg",
      "/drawings/synthetic/sketch/back.svg",
      "/drawings/synthetic/sketch/iso.svg",
    ]);
    // 500 mm is 160 px in the 60 cm class, and each view's scale adds its frame. The ¾ is as tall as the front.
    expect(images.map((img) => img.height)).toEqual([176, 160, 168, 176]);
    for (const image of images) expect(image.width).toBeGreaterThan(0);
    for (const image of images.slice(2)) expect(image.loading).toBe("lazy");
    expect([...root.querySelectorAll(".vlab")].map((el) => el.textContent)).toEqual(["Front", "Side", "Back", "¾"]);
    expect(root.querySelector(".fig-cap > span")?.textContent).toBe("Sketch · to scale, 10\u202fcm grid");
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
      () => (bag ? <BagCard model={labelled} drawing={drawing} /> : <Card model={labelled} drawing={drawing} />),
      root,
    );
    expect(root.querySelector(".fig-cap > span")?.textContent).toBe(
      measured ? "Sketch · to scale, 10\u202fcm grid" : "Sketch",
    );
    expect(root.querySelectorAll(".squares")).toHaveLength(measured ? root.querySelectorAll(".dviews").length : 0);
    expect(root.querySelector(".view-iso .vlab")?.textContent).toBe("¾");
    dispose();
  }
});

it.each([
  { limit: 300, square: ["5\u202fcm", "2\u202fin"], px: 32 },
  { limit: 400, square: ["5\u202fcm", "2\u202fin"], px: 24 },
  { limit: 600, square: ["10\u202fcm", "4\u202fin"], px: 32 },
  { limit: 800, square: ["10\u202fcm", "4\u202fin"], px: 24 },
] as const)("draws a $limit mm class over squares of $square.0, at its drawings' scale", ({ limit, square, px }) => {
  for (const [bag, times] of [
    [false, 1],
    [true, 1.4],
  ] as const) {
    const size = { height: limit, width: limit / 2, depth: limit / 4 };
    const sized = { ...model, builds: model.builds.map((build) => ({ ...build, dimensionsMm: size })) };
    const set = { ...drawing, limit };
    const root = document.createElement("div");
    const dispose = render(
      () => (bag ? <BagCard model={sized} drawing={set} /> : <Card model={sized} drawing={set} />),
      root,
    );
    const length = root.querySelector(".fig-cap [data-i]");
    expect([length?.textContent, length?.getAttribute("data-i")]).toEqual(square);
    const rows = [...root.querySelectorAll(".dviews")];
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows)
      expect(Number(row.querySelector(".squares svg")?.getAttribute("width"))).toBeCloseTo(px * times, 1);
    dispose();
  }
});

it("draws a bag at its own height where it has one, says so on its line, and keeps the published size in the specs", () => {
  const sizes = {
    dimensionsMm: { height: 640, width: 280, depth: 200 },
    dimensionsInches: { height: 640 / 25.4, width: 280 / 25.4, depth: 200 / 25.4, converted: true },
  };
  const builds = model.builds.map((b) => ({ ...b, ...sizes, converted: { ...b.converted, dimensions: false } }));
  const rolled = { ...model, builds };
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={rolled} drawing={{ ...drawing, drawnMm: 475 }} />, root);
  // 475 mm is 213 px on a page in the 600 mm class.
  expect(root.querySelector<HTMLImageElement>(".view-side img")?.height).toBe(213);
  const label = root.querySelector(".view-front .dh [data-i]");
  expect([label?.textContent, label?.getAttribute("data-i")]).toEqual(["47.5\u202fcm", "18.7\u202fin"]);
  for (const drawn of root.querySelectorAll(".draw")) drawn.remove();
  expect(root.textContent).toMatch(/64\scm × 28\scm/);
  expect(root.textContent).not.toContain("47.5");
  dispose();
});

it.each([
  [475, "18.7\u202fin"],
  [508, "20.0\u202fin"],
])("gives a height of %d mm measured from a drawing as our inches beside a maker's own", (drawnMm, inches) => {
  const sizes = {
    dimensionsMm: { height: 640, width: 280, depth: 200 },
    dimensionsInches: { height: 25.25, width: 11, depth: 7.875, converted: false },
  };
  const sized = { ...model, builds: model.builds.map((build) => ({ ...build, ...sizes })) };
  for (const Shown of [Card, BagCard]) {
    const root = document.createElement("div");
    const dispose = render(() => <Shown model={sized} drawing={{ ...drawing, drawnMm }} />, root);
    const label = (line: string) => root.querySelector(`${line} [data-i]`)?.getAttribute("data-i");
    expect(label(".view-front .dh")).toBe(inches);
    expect(label(".view-front .dw")).toBe("11\u202fin");
    expect(label(".view-side .dw")).toBe("7.875\u202fin");
    dispose();
  }
});

it("keeps a maker's own inches for the depth of a back lying down, beside a height measured from a drawing", () => {
  const sizes = {
    dimensionsMm: { height: 350, width: 550, depth: 323.85 },
    dimensionsInches: { height: 13.75, width: 21.625, depth: 12.75, converted: false },
  };
  const sized = { ...model, builds: model.builds.map((build) => ({ ...build, ...sizes })) };
  const set = { ...drawing, drawnMm: 300, back: { ...drawing.back, upright: "depth" as const } };
  for (const Shown of [Card, BagCard]) {
    const root = document.createElement("div");
    const dispose = render(() => <Shown model={sized} drawing={set} />, root);
    const label = (line: string) => root.querySelector(`${line} [data-i]`)?.getAttribute("data-i");
    expect(label(".view-front .dh")).toBe("11.8\u202fin");
    expect(label(".view-back .dh")).toBe("12.75\u202fin");
    expect(label(".view-side .dw")).toBe("12.75\u202fin");
    dispose();
  }
});

/** A drawing's rows of views, each view by its name. */
const pageRows = (root: Element) =>
  [...root.querySelectorAll(".drawing-strip .dviews")].map((row) =>
    [...row.querySelectorAll(".vlab")].map((el) => el.textContent),
  );

it("draws a bag page's views at 1.4 times a list's size", () => {
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={drawing} />, root);
  // 500 mm is 224 px, and each view's scale adds its frame. The ¾ is as tall as the front.
  const heights = [...root.querySelectorAll<HTMLImageElement>(".draw img")].map((img) => img.height);
  expect(heights).toEqual([246, 224, 235, 246]);
  dispose();
});

it("shows the ¾ alone in a bag page's second row, as tall as the front, when a bag has no back view", () => {
  const { back: _, ...set } = { ...drawing, front: { ...drawing.front, scale: 1 } };
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={set} />, root);
  expect(pageRows(root)).toEqual([["Front", "Side"], ["¾"]]);
  expect(root.querySelector<HTMLImageElement>(".view-iso img")?.height).toBe(224);
  dispose();
});

it("shows the back alone in a bag page's second row, with its lines, when a bag has no ¾ view", () => {
  const { iso: _, ...set } = drawing;
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={set} />, root);
  expect(pageRows(root)).toEqual([["Front", "Side"], ["Back"]]);
  expect([...root.querySelectorAll<HTMLImageElement>(".view-back img")].map((img) => [img.src, img.alt])).toEqual([
    [new URL(set.back.src, location.href).href, `Line-art sketch of the ${model.name}, back view`],
  ]);
  expect(root.querySelectorAll(".view-back .dh, .view-back .dw")).toHaveLength(2);
  dispose();
});

it("stacks a bag page's views one to a row when its front is too wide for another beside it", () => {
  const { iso: _, ...rest } = drawing;
  const set = { ...rest, front: { ...drawing.front, width: 170 } };
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={set} />, root);
  expect(pageRows(root)).toEqual([["Front"], ["Side"], ["Back"]]);
  dispose();
});

it.each([
  // At 0.48 px to the millimetre the front is 154 px wide and the back 130, which with the gap between them is 306 of
  // the 307 px a pair may take on a card. A line of 154 px passes the back by 12, and one of 116 by nothing.
  { width: 320, rows: [["Front"], ["Back"], ["¾"]] },
  { width: 240, rows: [["Front", "Back"], ["¾"]] },
])("stacks a list card's front and back where the back's $width mm width line leaves a pair no room", (bag) => {
  const wide = {
    ...model,
    builds: model.builds.map((build) => ({ ...build, dimensionsMm: { height: 150, width: bag.width, depth: 100 } })),
  };
  const set = {
    limit: 400,
    front: { src: "/made-up/front.svg", width: 213, height: 100 },
    back: { src: "/made-up/back.svg", width: 180, height: 100 },
    iso: { src: "/made-up/iso.svg", width: 210, height: 100 },
  } satisfies DrawingSet;
  const root = document.createElement("div");
  const dispose = render(() => <Card model={wide} drawing={set} />, root);
  expect(pageRows(root)).toEqual(bag.rows);
  dispose();
});

describe.each([
  // Both are wider than tall: 192 px and 166 px long, and two thirds as tall. Each ¾ is as long, and 0.625 as tall.
  { category: "sling", size: { height: 180, width: 300, depth: 90 }, limit: 300, heights: [128, 120] },
  { category: "tote", size: { height: 400, width: 520, depth: 160 }, limit: 600, heights: [111, 104] },
] as const)("a made-up $category with a front and ¾ alone", ({ category, size, limit, heights }) => {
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
    limit,
    front: { src: "/made-up/front.svg", width: 150, height: 100, aspect: 1.5 },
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
        const images = [...root.querySelectorAll<HTMLImageElement>(".drawing-strip img")];
        expect(images.map((img) => [img.getAttribute("src"), img.alt, img.getAttribute("fetchpriority")])).toEqual([
          [set.front.src, `Line-art sketch of the Made-up ${category}, front view`, "high"],
          [set.iso.src, `Line-art sketch of the Made-up ${category}, three-quarter view`, null],
        ]);
        expect(root.querySelectorAll(".draw img")).toHaveLength(2 + inside.length);
        expect(labels(root, "figcaption").slice(1)).toEqual(inside);
        expect([root.querySelectorAll(".draw .dh").length, root.querySelectorAll(".draw .dw").length]).toEqual([1, 1]);
      },
    );
  });

  it("draws only those views on its list card", () => {
    shown(
      () => <Card model={bag} drawing={set} />,
      (root) => {
        expect(labels(root, ".drawing-strip .vlab")).toEqual(["Front", "¾"]);
        const images = [...root.querySelectorAll<HTMLImageElement>(".draw img")];
        expect(images.map((img) => [img.getAttribute("src"), img.alt])).toEqual([
          [set.front.src, ""],
          [set.iso.src, ""],
        ]);
        expect(images.map((img) => img.height)).toEqual(heights);
        // Each has one box kept for it before it loads: neither ¾ is too tall for a phone's row.
        const spaces = [...root.querySelectorAll(".drawing-space")].map((space) => space.getAttribute("class"));
        expect(spaces).toEqual(["drawing-space", "drawing-space"]);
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
  const dispose = render(() => <Card model={model} drawing={three} filtered />, root);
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
  const dispose = render(() => <Card model={model} drawing={five} filtered />, root);
  expect([...root.querySelectorAll(".vlab")].map((el) => el.textContent)).toEqual([
    "Front",
    "Side",
    "Back",
    "with frame",
    "¾",
  ]);
  dispose();
});
