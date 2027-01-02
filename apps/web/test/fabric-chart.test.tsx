import type { PublicBuild, PublicModel, WeightChart } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { fabricLists } from "../build/later-cards.ts";
import { weightAssets } from "../build/weight-chart.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { combinedListings, filterModels } from "../src/directory.ts";
import { FABRIC_PAGES } from "../src/routes.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const version = (
  shortName: string,
  fabric: PublicBuild["fabric"],
  weightGrams: number,
  amount: number,
): PublicBuild => ({
  ...(base.builds[0] as PublicBuild),
  slug: shortName.toLowerCase().replace(" ", "-"),
  shortName,
  fabric,
  weightGrams,
  capacityLitres: 24,
  listPrice: { currency: "USD", amount },
});
const bag = (slug: string, ...builds: [PublicBuild, ...PublicBuild[]]): PublicModel => ({
  ...base,
  slug,
  name: slug,
  buildClass: "structured",
  builds,
});
const words = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

/** The UHMWPE list of `bags`, with its chart, as the build makes them. */
async function fabricPage(bags: PublicModel[]) {
  const models = fabricLists(bags)[0]?.models ?? [];
  const { files, frame } = await weightAssets(models, undefined, "uhmwpe");
  const json = [...files].find(([file]) => file.endsWith(".json"))?.[1] ?? "";
  const plot = { ...frame, script: "/assets/weight-chart-12345678.js" };
  const dispose = render(
    () => <BackpacksPage models={models} drawings={{}} fabric={FABRIC_PAGES[0]} plot={plot} />,
    document.body,
  );
  const data = JSON.parse(json) as WeightChart;
  const points = data.models.map(([slug, , , , points]) => [slug, points.map(([, grams, , , name]) => [grams, name])]);
  return { dispose, points: Object.fromEntries(points) };
}

afterEach(() => document.body.replaceChildren());

it("gives a fabric page's own section that fabric's heading, paragraph and two links, and no cards", () => {
  const waxed = { ...version("Only", "canvas", 800, 200), shellFabrics: [{ style: "P400 Wax C4X", family: "canvas" }] };
  const canvas = FABRIC_PAGES.find(({ id }) => id === "canvas");
  const dispose = render(
    () => <BackpacksPage models={[bag("one", waxed)]} drawings={{}} fabric={canvas} />,
    document.body,
  );
  const section = document.querySelector("#fabric");
  expect(words(document.querySelector("h1"))).toBe("Canvas backpacks");
  expect(words(document.querySelector(".bhero .thin"))).toBe(
    "EDC and travel backpacks, showing canvas versions only. See all backpacks.",
  );
  expect(words(section?.querySelector("h2"))).toBe("Canvas");
  expect(words(section?.querySelector(".lede"))).toMatch(
    /^Canvas can be cotton, polyester or a blend\. .+ See canvas construction and care and compare backpack fabrics\.$/,
  );
  expect([...(section?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"))).toEqual([
    "/fabrics/canvas",
    "/fabrics/compare",
  ]);
  dispose();
});

it("links the page of each fabric its bags are in from the top of the backpacks page", () => {
  const two = bag("two", version("Waxed", "canvas", 800, 200), version("Plain", "nylon", 900, 200));
  const first = render(() => <BackpacksPage models={[two]} drawings={{}} />, document.body);
  expect(words(document.querySelector(".bhero .thin"))).toMatch(/ See nylon and canvas backpacks\.$/);
  first();
  const [one, ...rest] = FABRIC_PAGES.map(({ id }) => version(id, id, 800, 200));
  const all = bag("all", one as PublicBuild, ...rest);
  const dispose = render(() => <BackpacksPage models={[all]} drawings={{}} />, document.body);
  const line = document.querySelector(".bhero .thin");
  expect(words(line)).toBe(
    "EDC and travel backpacks, compared by published weight, volume and fabric. See UHMWPE, nylon, polyester, X-Pac, canvas and ECOPAK backpacks.",
  );
  expect([...(line?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"))).toEqual([
    "/backpacks/uhmwpe",
    "/backpacks/nylon",
    "/backpacks/polyester",
    "/backpacks/x-pac",
    "/backpacks/canvas",
    "/backpacks/ecopak",
  ]);
  dispose();
});

it("links the page of a fabric that a bag has only as its other fabric", () => {
  const both = bag("both", { ...version("Only", "uhmwpe", 800, 200), alsoFabrics: ["nylon"] });
  const dispose = render(() => <BackpacksPage models={[both]} drawings={{}} />, document.body);
  expect(words(document.querySelector(".bhero .thin"))).toMatch(/ See UHMWPE and nylon backpacks\.$/);
  dispose();
});

describe("a fabric page's bag whose lightest and cheapest version is in another fabric", () => {
  const mixed = bag(
    "mixed",
    version("Plain", "nylon", 500, 100),
    version("Ultra", "uhmwpe", 700, 300),
    version("Ultra Max", "uhmwpe", 900, 400),
  );
  const single = bag("single", version("Only", "uhmwpe", 800, 200));

  it("shows the page's fabric alone in the facts, card, table and chart, and counts the versions left out", async () => {
    const { dispose, points } = await fabricPage([mixed, single]);
    const [, weights, prices] = [...document.querySelectorAll(".hero-facts .chip")].map(words);
    expect([weights?.slice(0, 9), prices]).toEqual(["700–900 g", "$200 – $400"]);
    expect(words(document.querySelector("#bag-mixed legend"))).toBe("2 of 3 versions of the mixed");
    expect(document.querySelector("#bag-single legend")).toBeNull();
    const row = document.querySelector("tr[data-model=mixed]");
    expect(words(row?.querySelector(".price-cell"))).toBe("$300 – ○$400 (weakest)");
    expect(row?.textContent).not.toContain("500");
    expect(words(document.querySelector("#table .range-note"))).toBe(
      "Weights and prices cover UHMWPE versions only. The lightest version is not always the cheapest.",
    );
    expect(points).toEqual({
      mixed: [
        [700, "Ultra"],
        [900, "Ultra Max"],
      ],
      single: [[800, ""]],
    });
    dispose();
  });

  it("stands among bags of its weight where the full list has it, as under the filter", async () => {
    const birch = bag("birch", version("Plain", "nylon", 500, 100), version("Ultra", "uhmwpe", 700, 300));
    const { dispose } = await fabricPage([bag("alder", version("Only", "uhmwpe", 700, 200)), birch]);
    expect([...document.querySelectorAll("#packs .card")].map((card) => card.id)).toEqual(["bag-birch", "bag-alder"]);
    dispose();
  });

  it("names the version in the chart where the page lists one of several", async () => {
    const { dispose, points } = await fabricPage([bag("mixed", ...(mixed.builds.slice(0, 2) as [PublicBuild]))]);
    expect(points.mixed).toEqual([[700, "Ultra"]]);
    dispose();
  });
});

describe("a bag whose one version comes in two fabrics", () => {
  const both: PublicBuild = {
    ...version("Only", "polyester", 800, 200),
    alsoFabrics: ["nylon"],
    shellFabrics: [
      { style: "Example Shield 210D", family: "polyester" },
      { style: "Example Shield 210D", family: "nylon" },
    ],
  };
  const models = [bag("both", both), bag("plain", version("Plain", "nylon", 900, 200))];
  const chartOf = async (...args: Parameters<typeof weightAssets>) => {
    const { files, frame } = await weightAssets(...args);
    const { models } = JSON.parse([...files].find(([file]) => file.endsWith(".json"))?.[1] ?? "") as WeightChart;
    return { frame, still: files.get(frame.wide.slice(1)) ?? "", points: models[0]?.[4] };
  };

  it("has one mark in both colours, both fabrics in the key and one weight in the readout", async () => {
    const { frame, still, points } = await chartOf(models);
    expect(frame.fabrics.filter(Boolean)).toEqual(["Nylon", "Polyester"]);
    expect(points?.map(([, grams, fabric, , name]) => [grams, fabric, name])).toEqual([
      [800, 5, "Polyester / Nylon"],
      [800, 0, "Polyester / Nylon"],
    ]);
    const mark = /data-m="both".*?<\/g>/.exec(still)?.[0] ?? "";
    expect(mark.match(/class="build-dot"/g)).toHaveLength(1);
    expect(mark).toContain('fill="url(#split-5-0)"');
    expect([frame.sizes, frame.bars]).toEqual([false, false]);
  });

  it("is on each fabric's page once, in that page's colour", async () => {
    for (const [id, index] of [
      ["nylon", 0],
      ["polyester", 5],
    ] as const) {
      const list = filterModels(models, `?fabric=${id}`);
      expect(list.filter(({ slug }) => slug === "both")).toHaveLength(1);
      const { points } = await chartOf(list, undefined, id);
      expect(points?.map(([, grams, fabric, , name]) => [grams, fabric, name])).toEqual([[800, index, ""]]);
    }
  });

  it("puts only UHMWPE cards on the UHMWPE page, and a card for each of its fabrics on the full list", () => {
    const shell: PublicBuild = {
      ...version("Only", "uhmwpe", 800, 200),
      alsoFabrics: ["nylon"],
      shellFabrics: [
        { style: "ULTRA 200X", family: "ULTRA X" },
        { style: "840D nylon", family: "nylon" },
      ],
    };
    const cards = (fabric?: (typeof FABRIC_PAGES)[number]) => {
      const dispose = render(
        () => <BackpacksPage models={[bag("both", shell)]} drawings={{}} fabric={fabric} />,
        document.body,
      );
      const names = [...document.querySelectorAll(".fab-card h3")].map(words);
      dispose();
      return names;
    };
    expect(cards(FABRIC_PAGES[0])).toEqual(["ULTRA"]);
    expect(cards()).toEqual(["ULTRA", "Nylon"]);
  });

  it("names both fabrics on its card, in the table and in its sort key", () => {
    const dispose = render(() => <BackpacksPage models={models} drawings={{}} />, document.body);
    const card = document.querySelector("#bag-both");
    const named = "Example Shield 210D (Polyester / Nylon)";
    const cells = [...(card?.querySelectorAll(".specs div") ?? [])].map(words);
    expect(cells).toContain(`Fabric${named}`);
    expect(card?.getAttribute("data-fabric-sort")).toBe(named);
    expect(words(document.querySelector("#table tr[data-model=both]"))).toContain(named);
    dispose();
  });
});

describe("the chart's key and notes", () => {
  const key = () => words(document.querySelector("#vplot small"));

  it("say nothing where every bag has one mark, one kind and its own volume", async () => {
    const { dispose } = await fabricPage([bag("single", version("Only", "uhmwpe", 800, 200))]);
    expect(key()).toBe("");
    expect(document.querySelectorAll("#vplot small span")).toHaveLength(0);
    dispose();
  });

  it("explain the kinds, sizes, bars and shifted marks a chart has", async () => {
    const { dispose } = await fabricPage([
      bag("two", version("Only", "uhmwpe", 800, 200), version("Heavy", "uhmwpe", 1200, 300)),
      { ...bag("beside", version("Only", "uhmwpe", 810, 200)), buildClass: "packable" },
    ]);
    expect(key()).toBe(
      "● Structured ○ Packable. The largest mark shows the lightest version. Bars join the lightest and heaviest versions. Marks at the same volume can shift up to 0.4 L either way.",
    );
    dispose();
  });

  it("explain the level bar of a bag that changes size", async () => {
    const larger = {
      litres: 30,
      source: { name: "Example Size Page", url: "https://example.org/size", checked: "2026-12-24" },
    };
    const { dispose } = await fabricPage([
      bag("grows", { ...version("Only", "uhmwpe", 800, 200), capacityLitres: 20, expandsTo: larger }),
    ]);
    expect(key()).toBe("Level bars join the volumes of a bag that changes size.");
    dispose();
  });

  it("say which litres the axis leaves out, in the picture's words and the live chart's, and only where it does", async () => {
    const sized = (...litres: number[]) =>
      litres.map((capacityLitres) =>
        bag(`at-${capacityLitres}`, { ...version("Only", "uhmwpe", 600 + 12 * capacityLitres, 200), capacityLitres }),
      );
    const described = async (bags: PublicModel[]) => {
      const { dispose } = await fabricPage(bags);
      const words = [
        document.querySelector("#vplot picture img")?.getAttribute("alt"),
        document.querySelector("#vplot svg.chart")?.getAttribute("aria-label"),
      ];
      dispose();
      return words;
    };
    for (const text of await described(sized(10, 20, 30, 40, 50, 60, 110)))
      expect(text).toMatch(/\. The litre axis is broken and leaves out 62 to 108 L\./);
    for (const text of await described(sized(10, 20, 30, 40, 50, 60))) {
      expect(text).toMatch(/weight.* against volume.*\. The comparison table/i);
      expect(text).not.toContain("axis");
    }
  });

  it("name each kind of pack on /pouches by the shape of its mark", async () => {
    const pouches = (["structured", "ultralight", "packable"] as const).map((buildClass, i) => ({
      ...bag(buildClass, version("Only", "uhmwpe", 100 + 100 * i, 200)),
      category: "pouch" as const,
      buildClass,
    }));
    const group = combinedListings(pouches).find(({ path }) => path === "/pouches");
    if (!group) throw new Error("no pouches list");
    const { frame } = await weightAssets(pouches, group.scale);
    const plot = { ...frame, script: "/assets/weight-chart-12345678.js" };
    const dispose = render(
      () => <BackpacksPage models={pouches} drawings={{}} group={group} plot={plot} />,
      document.body,
    );
    expect(key()).toContain("● Structured ■ Ultralight ○ Packable.");
    dispose();
  });

  it("explain a split mark on every list whose chart has one, and only there", async () => {
    const split = "A split mark shows more than one fabric.";
    const legends = async (...builds: [PublicBuild, ...PublicBuild[]]) => {
      const seen: Record<string, boolean> = {};
      const packs = [bag("one", ...builds)];
      const slings = packs.map((m) => ({ ...m, category: "sling" as const }));
      const group = combinedListings(slings).find(({ path }) => path === "/slings");
      if (!group) throw new Error("no slings list");
      for (const [path, models, props, frame] of [
        ["/backpacks", packs, {}, (await weightAssets(packs)).frame],
        ["/slings", slings, { group }, (await weightAssets(slings, "slings")).frame],
        [
          "/backpacks/uhmwpe",
          packs,
          { fabric: FABRIC_PAGES[0] },
          (await weightAssets(packs, undefined, "uhmwpe")).frame,
        ],
      ] as const) {
        const plot = { ...frame, script: "/assets/weight-chart-12345678.js" };
        const dispose = render(
          () => <BackpacksPage models={models} drawings={{}} plot={plot} {...props} />,
          document.body,
        );
        seen[path] = Boolean(key()?.includes(split));
        dispose();
      }
      return seen;
    };
    const shown = { "/backpacks": true, "/slings": true, "/backpacks/uhmwpe": false };
    expect(await legends({ ...version("Only", "uhmwpe", 800, 200), alsoFabrics: ["nylon"] })).toEqual(shown);
    expect(await legends(version("A", "uhmwpe", 800, 200), version("B", "nylon", 800, 200))).toEqual(shown);
    expect(await legends(version("A", "uhmwpe", 800, 200), version("B", "nylon", 900, 200))).toEqual({
      "/backpacks": false,
      "/slings": false,
      "/backpacks/uhmwpe": false,
    });
  });

  it("name the fabrics on a list of several", async () => {
    const models = [bag("one", version("Only", "uhmwpe", 800, 200)), bag("two", version("Plain", "nylon", 900, 200))];
    const { frame } = await weightAssets(models);
    const plot = { ...frame, script: "/assets/weight-chart-12345678.js" };
    const dispose = render(() => <BackpacksPage models={models} drawings={{}} plot={plot} />, document.body);
    expect([...document.querySelectorAll("#vplot small span:not([hidden])")].map(words)).toEqual(["Nylon", "UHMWPE"]);
    dispose();
  });
});

it.each([
  [13, "short", ["0 0 348 560", "0 0 1082 560"]],
  [14, null, ["0 0 348 1000", "0 0 1082 1120"]],
])("draws a chart of %i bags at its own height", async (count, className, boxes) => {
  const bags = Array.from({ length: count }, (_, i) => bag(`pack-${i}`, version("Only", "uhmwpe", 600 + 50 * i, 200)));
  const { dispose } = await fabricPage(bags);
  expect(document.querySelector("#vplot")?.getAttribute("class")).toBe(className);
  expect([...document.querySelectorAll("#vplot .contrast-guides svg")].map((el) => el.getAttribute("viewBox"))).toEqual(
    boxes,
  );
  expect(document.querySelector("#vplot img")?.getAttribute("height")).toBe(boxes[1]?.split(" ")[3]);
  dispose();
});
