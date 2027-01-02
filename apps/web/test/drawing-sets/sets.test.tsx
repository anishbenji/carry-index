import type { PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { sitePages } from "../../build/site.ts";
import { BackpacksPage } from "../../src/BackpacksPage.tsx";
import { cardHrefs } from "../../src/Card.tsx";
import { combinedListings } from "../../src/directory.ts";
import { drawingPanels, openingKey, pagePanels } from "../../src/drawing-sets.ts";
import type { DrawingSet, PageSet } from "../../src/drawings.ts";
import { BagPage } from "../../src/pages.tsx";
import { sayBuild } from "../../src/scripts/controls-dom.ts";
import { CATALOGUE } from "../fixtures.ts";
import {
  FLAT_BAG,
  FRONT_BACK_BAG,
  LENGTHS,
  LEVELS_BAG,
  ONE_SET_BAGS,
  SET_BAGS,
  SETS,
  STATE_BAG,
  STATELESS_BAG,
} from "./bags.ts";

const [pack, , pouch] = SET_BAGS as [PublicModel, PublicModel, PublicModel];
const all = Object.entries(SETS).map(([key, { code, size, views, lying, volume }]) => {
  const view = (name: string, width: number) => ({ src: `/drawings/${code}/${name}.svg`, width, height: size[0] });
  const limit = code.includes("pouch") ? 300 : 600;
  if (views?.[0] === "three-quarter") return [key, { limit, lengthMm: LENGTHS[code], iso: view("iso", size[1]) }];
  if (views?.[0] === "side") return [key, { limit, lengthMm: LENGTHS[code], side: view("side", size[2]) }];
  const has = (name: string) => !views || views.some((each) => each === name);
  return [
    key,
    {
      limit,
      ...(LENGTHS[code] && { lengthMm: LENGTHS[code] }),
      ...(volume && { litres: volume }),
      front: view("front", size[1]),
      ...(has("side") && { side: view("side", size[2]) }),
      ...(has("back") && {
        back: {
          ...view("back", size[1]),
          ...(lying && { height: size[2], scale: size[2] / size[0], upright: "depth" as const }),
        },
      }),
      ...(has("three-quarter") && { iso: view("iso", size[1]) }),
    },
  ];
});
const isState = ([key]: (typeof all)[number]) => LENGTHS[SETS[String(key)]?.code ?? ""] !== undefined;
const sets: Record<string, DrawingSet> = Object.fromEntries(all.filter((entry) => !isState(entry)));
const states: Record<string, PageSet> = Object.fromEntries(all.filter(isState));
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
    panels={pagePanels(model, sets, states)}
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

it("leaves no empty place on the page of a bag without a back", () => {
  const [model] = ONE_SET_BAGS as [PublicModel];
  const { back, ...drawing } = sets[openingKey(model)] as DrawingSet;
  expect(back).toBeDefined();
  mount(
    () => <BagPage model={model} drawing={drawing} references={CATALOGUE.references} />,
    (doc) => {
      const rows = [...doc.querySelectorAll(".drawing-strip .dviews")];
      expect(
        rows.map((row) => [...row.querySelectorAll(".vw")].map((view) => text(view.querySelector(".vlab")))),
      ).toEqual([["Front", "Side"], ["¾"]]);
      for (const view of doc.querySelectorAll(".drawing-strip .vw"))
        expect(view.querySelectorAll("img")).toHaveLength(1);
    },
  );
});

it("draws each version with its own set, in the switch's panes", () => {
  mount(bagPage(pouch), (doc) => {
    const [own, white, ...rest] = panelsOf(doc);
    expect(rest).toEqual([]);
    expect(own).toMatchObject({
      panes: "1 3",
      caption: "Black, Olive · to scale, 5 cm grid",
      front: "/drawings/example-pouch/front.svg",
    });
    expect(white).toMatchObject({
      panes: "2",
      caption: "White edition · to scale, 5 cm grid",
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

it("labels a back that lies down with each version's depth, as long as it is, on its page and its card", () => {
  const lines = (doc: Document) =>
    [...doc.querySelectorAll(".view-back .dh")].map((line) => [
      line.getAttribute("data-bp"),
      text(line),
      line.querySelector("span > svg")?.getAttribute("height"),
    ]);
  const inches = (doc: Document) =>
    [...doc.querySelectorAll(".view-back .dh [data-i]")].map((label) => label.getAttribute("data-i"));
  mount(bagPage(FLAT_BAG), (doc) => {
    // 600 mm is 192 px on a list and 1.4 times that on the page.
    expect(lines(doc)).toEqual([
      ["1", expect.stringMatching(/^28.cm.* deep$/), "125"],
      ["2", expect.stringMatching(/^24.cm.* deep$/), "108"],
    ]);
    expect(inches(doc)).toEqual([expect.stringMatching(/^11\.0.in$/), expect.stringMatching(/^9\.4.in$/)]);
    expect(text(doc.querySelector(".view-front .dh"))).toMatch(/^30.cm/);
    expect(doc.querySelector(".view-back img")?.getAttribute("alt")).toBe(
      "Line-art sketch of the Example Flat Duffel, back view",
    );
    // The lines are drawn for the eye. Screen readers have the size in the specs.
    for (const line of doc.querySelectorAll(".dh, .dw")) expect(line.getAttribute("aria-hidden")).toBe("true");
    const sizes = [...doc.querySelectorAll(".specs dt")].filter((dt) => /^H × W × D/.test(text(dt) ?? ""));
    expect(text(sizes[0]?.nextElementSibling)).toMatch(/^30.cm × 60.cm × 28.cm/);
  });
  const [group] = combinedListings([FLAT_BAG]);
  mount(
    () => <BackpacksPage {...(group && { group })} models={[FLAT_BAG]} drawings={sets} />,
    (doc) => expect(lines(doc).map(([, , px]) => px)).toEqual(["90", "77"]),
  );
});

it("gives a back that lies down its own depth at each size of an expanding bag", () => {
  const lying = Object.fromEntries(
    Object.entries(sets).map(([key, set]) => [
      key,
      { ...set, back: { ...set.back, upright: "depth" } } as unknown as DrawingSet,
    ]),
  );
  const page = () => (
    <BagPage model={pack} panels={drawingPanels(pack, lying)} references={CATALOGUE.references} drawing={undefined} />
  );
  const depths = mount(page, (doc) => [...doc.querySelectorAll(".view-back .dh")].map(text));
  expect(depths).toEqual([expect.stringMatching(/^13.cm.* deep$/), expect.stringMatching(/^21.cm.* deep$/)]);
});

it("draws an expanding bag at both sizes as one version, and asks which size the airlines are checked for", () => {
  mount(bagPage(pack), (doc) => {
    const [closed, open] = panelsOf(doc);
    expect([closed?.panes, open?.panes]).toEqual([null, null]);
    expect(closed?.caption).toMatch(/^18.L · to scale, 10 cm grid$/);
    expect(open?.caption).toMatch(/^40.L · to scale, 10 cm grid$/);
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
    builds: pouch.builds.map((b) =>
      b.limited ? { ...b, limited: undefined, weightGrams: 100 } : b,
    ) as PublicModel["builds"],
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
    caption: "White edition · to scale, 5 cm grid",
    height: expect.stringMatching(/^15.cm$/),
  });
  expect(card(pack)).toEqual({
    drawn: new Set(["example-roll"]),
    caption: expect.stringMatching(/^18.L · to scale, 10 cm grid$/),
    height: expect.stringMatching(/^44.cm$/),
  });
});

it("draws a bag's other states on its page after its own set, at its scale, and prints no size for them", () => {
  mount(bagPage(STATE_BAG), (doc) => {
    const [own, larger, worn, ...rest] = panelsOf(doc);
    expect(rest).toEqual([]);
    expect(own?.caption).toMatch(/^20.L · to scale, 10 cm grid$/);
    expect(own?.sizes.join()).toMatch(/24.cm/);
    expect([larger, worn].map((panel) => [panel?.caption, panel?.sizes])).toEqual([
      [expect.stringMatching(/^36.L$/), []],
      ["Backpack", []],
    ]);
    const [, wide, tall] = [...doc.querySelectorAll(".media > figure")];
    expect([wide, tall].map((panel) => panel?.querySelectorAll(".squares").length)).toEqual([0, 0]);
    expect([...(wide?.querySelectorAll("img") ?? [])].map((img) => img.alt)).toEqual([
      expect.stringMatching(/^Line-art sketch of the Example Cinch Duffel, 36.L, three-quarter view$/),
    ]);
    // 400, 700 and 560 mm at one scale: the widest view, 700 mm, is what holds the page's scale.
    const [front, iso, back] = ["example-cinch/front", "example-cinch-36l/iso", "example-cinch-backpack/front"].map(
      (src) => doc.querySelector(`.media img[src*="${src}"]`),
    );
    const width = Number(iso?.getAttribute("width"));
    expect(width).toBeLessThanOrEqual(343);
    expect(Number(front?.getAttribute("width")) / width).toBeCloseTo(400 / 700, 1);
    expect(Number(back?.getAttribute("height")) / width).toBeCloseTo(560 / 700, 1);
  });
});

it("draws a bag's expanded sides after its usual drawings, smallest first, as tall as its own side", () => {
  mount(bagPage(LEVELS_BAG), (doc) => {
    const [own, ...levels] = panelsOf(doc);
    expect(own?.caption).toMatch(/^30.L · to scale, 10 cm grid$/);
    expect(levels.map(({ caption, sizes }) => [caption, sizes])).toEqual([
      [expect.stringMatching(/^38.L$/), []],
      [expect.stringMatching(/^46.L$/), []],
    ]);
    const sides = [...doc.querySelectorAll(".media .view-side img")];
    expect(sides.map((img) => img.getAttribute("alt"))).toEqual([
      expect.stringMatching(/^Line-art sketch of the Example Zip Pack, 30.L, side view$/),
      expect.stringMatching(/^Line-art sketch of the Example Zip Pack, 38.L, side view$/),
      expect.stringMatching(/^Line-art sketch of the Example Zip Pack, 46.L, side view$/),
    ]);
    expect(new Set(sides.map((img) => img.getAttribute("height"))).size).toBe(1);
    const widths = sides.map((img) => Number(img.getAttribute("width")));
    expect(widths).toEqual(widths.toSorted((a, b) => a - b));
  });
});

it("calls a bag's only expanded side Expanded", () => {
  const drawings = LEVELS_BAG.drawings.flatMap((row) =>
    row.state === "46 L" ? [] : [row.state ? { ...row, state: "Expanded" } : row],
  );
  const lone = { [`${LEVELS_BAG.slug}#Expanded`]: states[`${LEVELS_BAG.slug}#38 L`] as PageSet };
  const panels = pagePanels({ ...LEVELS_BAG, drawings }, sets, lone);
  expect(panels.map(({ name }) => name)).toEqual([expect.stringMatching(/^30.L$/), "Expanded"]);
  expect(panels[1]?.set).toBe(Object.values(lone)[0]);
});

it("draws a front and a back alone on a bag's page and its card, then its states as its record orders them", () => {
  const viewsOf = (root: ParentNode | null | undefined) =>
    [...(root?.querySelectorAll(".vw img") ?? [])].map((img) => img.getAttribute("src")?.replace(/.*\//, ""));
  mount(bagPage(FRONT_BACK_BAG), (doc) => {
    const figures = [...doc.querySelectorAll(".media > figure")];
    expect(figures.map(viewsOf)).toEqual([["front.svg", "back.svg"], ["iso.svg"], ["front.svg"]]);
    const [own, rolled, full] = panelsOf(doc);
    expect(own?.caption).toMatch(/^45.L · to scale, 10 cm grid$/);
    expect(rolled?.caption).toBe("Partly rolled");
    expect(full?.caption).toMatch(/^70.L$/);
    expect([rolled?.sizes, full?.sizes]).toEqual([[], []]);
  });
  const [group] = combinedListings([FRONT_BACK_BAG]);
  mount(
    () => <BackpacksPage {...(group && { group })} models={[FRONT_BACK_BAG]} drawings={sets} />,
    (doc) => {
      const card = doc.querySelector(`[data-model="${FRONT_BACK_BAG.slug}"]`);
      expect(viewsOf(card)).toEqual(["front.svg", "back.svg"]);
    },
  );
});

it("captions a bag's own set by the volume it shows, and goes by the bag's own volume without one and on a list", () => {
  const { slug } = FRONT_BACK_BAG;
  const { litres: _, ...plain } = sets[slug] as DrawingSet;
  const without = { ...sets, [slug]: plain as DrawingSet };
  const names = (from: typeof sets) => pagePanels(FRONT_BACK_BAG, from, states).map(({ name }) => name);
  const others = ["Partly rolled", expect.stringMatching(/^70.L$/)];
  expect(names(sets)).toEqual([expect.stringMatching(/^45.L$/), ...others]);
  expect(names(without)).toEqual([expect.stringMatching(/^30.L$/), ...others]);
  const [group] = combinedListings([FRONT_BACK_BAG]);
  const list = (from: typeof sets) =>
    mount(
      () => <BackpacksPage {...(group && { group })} models={[FRONT_BACK_BAG]} drawings={from} />,
      (doc) => doc.body.innerHTML,
    );
  expect(list(sets)).toBe(list(without));
});

it("keeps a bag's other states off every list, and off the page of a bag without them", () => {
  const [group] = combinedListings([STATE_BAG]);
  const list = (model: PublicModel) =>
    mount(
      () => <BackpacksPage {...(group && { group })} models={[model]} drawings={sets} />,
      (doc) => doc.body.innerHTML,
    );
  expect(list(STATE_BAG)).toBe(list(STATELESS_BAG));
  const levelless = { ...LEVELS_BAG, drawings: LEVELS_BAG.drawings.filter(({ state }) => !state) };
  expect(list(LEVELS_BAG)).toBe(list(levelless));
  expect(openingKey(STATE_BAG)).toBe(STATE_BAG.slug);
  for (const model of [STATELESS_BAG, ...SET_BAGS])
    expect(pagePanels(model, sets, states)).toEqual(drawingPanels(model, sets));
});

it("leaves a bag with one set as it was", () => {
  for (const model of ONE_SET_BAGS) {
    expect(drawingPanels(model, sets)).toEqual([]);
    expect(openingKey(model)).toBe(model.slug);
  }
});

it("draws both sizes of an expanding bag to one scale, whichever of them is the wider", () => {
  const heights = (width?: number) => {
    const drawn = Object.fromEntries(
      Object.entries(sets).map(([key, set]) => [
        key,
        { ...set, front: { ...set.front, width: width ?? set.front.width } },
      ]),
    );
    const page = () => (
      <BagPage model={pack} panels={drawingPanels(pack, drawn)} references={CATALOGUE.references} drawing={undefined} />
    );
    return mount(page, (doc) =>
      [...doc.querySelectorAll('.media img[src*="front"]')].map((img) => Number(img.getAttribute("height"))),
    );
  };
  // 440 and 620 mm, 600 mm being 192 px on a list and 1.4 times that on the page.
  expect(heights()).toEqual([197, 278]);
  const [closed = 0, open = 0] = heights(1500);
  expect(closed).toBeLessThan(197);
  expect(Math.abs(open - (closed * 620) / 440)).toBeLessThanOrEqual(1);
});

it("keeps a card's drawing and its sizes true of the versions its caption names, whichever is chosen", () => {
  const [group] = combinedListings([pouch]);
  mount(
    () => <BackpacksPage {...(group && { group })} models={[pouch]} drawings={sets} />,
    (doc) => {
      const card = doc.querySelector(".card");
      expect(text(card?.querySelector("figcaption"))).toBe("Black, Olive · to scale, 5 cm grid");
      const panes = [...(card?.querySelectorAll(".draw [data-bp]") ?? [])];
      // The white edition (2) has drawings of its own, on its page: the card keeps the black one's, with its depth.
      expect(panes.map((el) => [el.getAttribute("data-bp"), text(el)])).toEqual([
        ["1 2", expect.stringMatching(/^5.cm deep$/)],
        ["3", expect.stringMatching(/^6.cm deep$/)],
      ]);
    },
  );
});

it("says how a list's drawings are scaled from the set each card draws", () => {
  const own = sets["example-edition-pouch"] as DrawingSet;
  const white = "example-edition-pouch#example-edition-pouch-white";
  const alone = { ...sets, [white]: { limit: own.limit, front: own.front } } as Record<string, DrawingSet>;
  const lighter = {
    ...pouch,
    builds: pouch.builds.map((b) =>
      b.limited ? { ...b, limited: undefined, weightGrams: 100 } : b,
    ) as PublicModel["builds"],
  };
  const [group] = combinedListings([lighter]);
  const note = (model: PublicModel) =>
    mount(
      () => <BackpacksPage {...(group && { group })} models={[model]} drawings={alone} />,
      (doc) => ({
        text: text(doc.querySelector("[data-scales]")) || doc.querySelector("[data-note]")?.getAttribute("data-note"),
        images: doc.querySelectorAll(".card img").length,
      }),
    );
  expect(note(lighter)).toEqual({ text: expect.stringMatching(/^The front drawings share/), images: 1 });
  expect(note(pouch)).toEqual({ text: expect.stringMatching(/^The front and side drawings share/), images: 4 });
  // The front-only edition beside the whole set, on the bag's page.
  mount(
    () => (
      <BagPage model={pouch} drawing={own} panels={drawingPanels(pouch, alone)} references={CATALOGUE.references} />
    ),
    (doc) => {
      const [, front] = [...doc.querySelectorAll(".media > figure")];
      expect(front?.querySelectorAll("img")).toHaveLength(1);
      expect(text(front?.querySelector("figcaption"))).toBe("White edition · to scale, 5 cm grid");
    },
  );
});

it("names a gallery for what it holds, and says which size the airline check now reads", () => {
  const [, plain] = SET_BAGS as [PublicModel, PublicModel];
  const label = (model: PublicModel) =>
    mount(bagPage(model), (doc) => doc.querySelector(".media")?.getAttribute("aria-label"));
  expect([label(pack), label(plain)]).toEqual(["Drawings and photos", "Drawings"]);
  mount(bagPage(pack), (doc) => {
    document.body.replaceChildren(...doc.body.childNodes);
    const status = document.querySelector(".card [data-bsw-status]");
    expect(document.querySelectorAll("[data-bsw-status][role=status]")).toHaveLength(1);
    const [, open] = document.querySelectorAll<HTMLInputElement>("[data-fit]");
    sayBuild(open as HTMLInputElement);
    expect(text(status)).toMatch(/^Airline fit at 40.L\.$/);
    document.body.replaceChildren();
  });
});
