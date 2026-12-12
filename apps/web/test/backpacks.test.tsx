import type { PublicBuild, PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { chooseBackpackCards, trimBackpackCards } from "../build/backpack-size.ts";
import type { BackpackTreatment } from "../src/BackpacksPage.tsx";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const build = base.builds[0] as PublicBuild;
const models = [
  {
    ...base,
    slug: "mixed",
    builds: [
      {
        ...build,
        slug: "light",
        shortName: "Light",
        capacityLitres: 14,
        weightGrams: 400,
        fabric: "uhmwpe",
        converted: { ...build.converted, weight: true },
      },
      {
        ...build,
        slug: "roomy",
        shortName: "Roomy",
        capacityLitres: 24.5,
        weightGrams: 700,
        fabric: "nylon",
        imperialWeight: { ...build.imperialWeight, converted: true },
      },
    ],
  },
  { ...base, slug: "other", builds: [{ ...build, slug: "other-version", capacityLitres: 24, weightGrams: 600 }] },
] satisfies [PublicModel, PublicModel];

const front = { src: "/drawings/fixture/sketch/fixture-front.svg", width: 70, height: 100, scale: 0.9 };
const side = { ...front, src: "/drawings/fixture/sketch/fixture-side.svg", width: 50, scale: 1 };

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
});

describe("backpack listing", () => {
  it.each(["slim", "compact"] as const)(
    "matches a shared filter against the same version in %s cards and table",
    (treatment) => {
      history.replaceState(null, "", "/backpacks?fabric=nylon&volume=20-24&sort=weight-desc#bag-other");
      const dispose = render(
        () => <BackpacksPage models={models} drawings={{ mixed: { front, side } }} treatment={treatment} />,
        document.body,
      );
      initDirectory(document);
      expect([...document.querySelectorAll(".card")].map(({ id }) => id)).toEqual(["bag-mixed", "bag-other"]);
      expect(document.querySelectorAll("#bag-mixed .dviews img[loading=lazy]")).toHaveLength(2);
      expect(
        [...document.querySelectorAll("tbody tr:not([hidden])")].map((el) => el.getAttribute("data-model")),
      ).toEqual(["mixed", "other"]);
      expect(document.querySelector("#bag-mixed .dviews img")?.getAttribute("height")).toBe("244");
      expect(document.querySelector("tbody tr[data-model=mixed]")?.textContent).toContain("2 versions");
      expect(document.querySelector("tbody tr[data-model=mixed] td:nth-child(4)")?.textContent).toMatch(/400.*700/);
      const versionLink = document.querySelector('#bag-mixed a[href$="#v-light"]');
      expect(versionLink?.textContent).toBe(`Light of the ${base.name}`);
      expect(versionLink?.querySelector(".sr-only")?.textContent).toBe(` of the ${base.name}`);
      document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
      expect(document.querySelector("[data-count]")?.textContent).toContain("1 of 2 backpacks");
      expect([...document.querySelectorAll(".card:not([hidden])")].map(({ id }) => id)).toEqual(["bag-mixed"]);
      expect(
        [...document.querySelectorAll("tbody tr:not([hidden])")].map((el) => el.getAttribute("data-model")),
      ).toEqual(["mixed"]);
      expect(document.querySelector("tbody tr[data-model=mixed]")?.textContent).toContain("2 versions");
      if (treatment === "compact") {
        expect(document.querySelector("#bag-mixed li[data-version=light] .u-m.sub")?.textContent).toBe(
          "converted from the maker’s pounds",
        );
        expect(document.querySelector("#bag-mixed li[data-version=roomy] .u-i.sub")?.textContent).toBe(
          "converted from the maker’s grams",
        );
      }
      expect(document.querySelector("#bag-mixed [data-version=light]")?.hasAttribute("hidden")).toBe(true);
      expect(document.querySelector("#bag-mixed [data-version=roomy]")?.hasAttribute("hidden")).toBe(false);
      expect(
        [...document.querySelectorAll<HTMLAnchorElement>(".dir-count a:not([hidden])")].map((a) => a.pathname),
      ).toContain("/bags/other");
      expect(document.activeElement?.hasAttribute("data-facets-open")).toBe(true);
      if (treatment === "slim")
        expect(document.querySelector("#bag-mixed input:checked")?.getAttribute("value")).toBe("2");
      dispose();
    },
  );

  it.each([20, 21])("keeps the card anchors at %i models and limits the hero jumps", (count) => {
    const many = Array.from({ length: count }, (_, i) => ({ ...(models[1] as PublicModel), slug: `pack-${i}` }));
    const dispose = render(() => <BackpacksPage models={many} drawings={{}} treatment="compact" />, document.body);
    expect(document.querySelectorAll(".jump a")).toHaveLength(2 + (count === 20 ? count : 0));
    expect(document.querySelectorAll(".cards [id^=bag-]")).toHaveLength(count);
    dispose();
  });
});

describe("backpack treatment trigger", () => {
  it("uses the tighter encoding at the byte and forecast boundaries", () => {
    expect(trimBackpackCards([29_999, 29_999], [2_000, 2_000])).toBe(false);
    expect(trimBackpackCards([29_999, 30_000], [2_000, 2_000])).toBe(true);
    expect(trimBackpackCards([29_999, 29_999], [2_000, 2_001])).toBe(true);
    expect(trimBackpackCards([29_999, 29_999], [2_000, 0])).toBe(true);
  });
});

type Sizes = readonly [number, number];

function measureTreatment(models: readonly PublicModel[], sizes: Record<BackpackTreatment, Sizes>, marginal = 500) {
  const renders: { treatment: BackpackTreatment; models: readonly PublicModel[] }[] = [];
  const measurements: BackpackTreatment[] = [];
  const selector = () =>
    chooseBackpackCards(
      models,
      (treatment, rendered) => {
        renders.push({ treatment, models: rendered });
        const cards = rendered
          .map(({ slug }) => `<li class="card" id="bag-${slug}"><ul><li>Version</li></ul></li>`)
          .join("");
        const rows = rendered.map(({ slug }) => `<tr data-model="${slug}"><td>Range</td></tr>`).join("");
        return `${treatment}<ol>${cards}</ol><table>${rows}</table>`;
      },
      (html) => {
        const kind = html.split("<", 1)[0] as BackpackTreatment;
        measurements.push(kind);
        const [gzip, brotli] = sizes[kind];
        const cards = [...html.matchAll(/<li class="card"/g)].length;
        const rows = [...html.matchAll(/<tr data-model=/g)].length;
        expect(rows).toBe(cards);
        const delta = (cards - models.length) * marginal;
        return [gzip + delta, brotli + delta];
      },
    );
  return { selector, renders, measurements };
}

const slim: Sizes = [24_000, 24_000];
const tooLarge: Sizes = [29_999, 30_000];

describe("complete backpack treatment selection", () => {
  it.each([
    [18, "slim", slim, slim],
    [40, "without-glance", tooLarge, slim],
    [80, "compact", tooLarge, tooLarge],
  ] as const)("selects %s mixed-version models as %s", (count, expected, full, trimmed) => {
    const catalogue = Array.from({ length: count }, (_, i) => ({
      ...(i % 2 === 0 ? models[0] : models[1]),
      slug: `fixture-${i}`,
    }));
    const sizes = { slim: full, "without-glance": trimmed, compact: [25_000, 24_000] as Sizes };
    const { selector, renders } = measureTreatment(catalogue, sizes);
    expect(selector()).toBe(expected);
    expect(renders.at(-1)?.models.some((model) => model.builds.length === 2)).toBe(true);
    sizes.slim = slim;
    expect(selector()).toBe("slim");
  });

  it("accepts compact HTML at 35,999 B and rejects it at 36,000 B in either encoding", () => {
    const sizes = { slim: tooLarge, "without-glance": tooLarge, compact: [35_999, 35_999] as Sizes };
    const { selector } = measureTreatment(models, sizes);
    expect(selector()).toBe("compact");
    for (const over of [
      [36_000, 35_999],
      [35_999, 36_000],
    ] as const) {
      sizes.compact = over;
      expect(selector).toThrow(/limit 35999 B/);
    }
  });

  it("drops the summary at two forecast additions while its HTML stays under 30,000 B", () => {
    const sizes = { slim: [29_999, 29_999] as Sizes, "without-glance": slim, compact: slim };
    expect(measureTreatment(models, sizes, 2_000).selector()).toBe("slim");
    expect(measureTreatment(models, sizes, 2_001).selector()).toBe("without-glance");
  });

  it("stops measuring removals as soon as one rules out the summary", () => {
    const catalogue = Array.from({ length: 40 }, (_, i) => ({ ...models[0], slug: `fixture-${i}` }));
    const sizes = { slim: [29_999, 29_999] as Sizes, "without-glance": slim, compact: slim };
    const { selector, measurements } = measureTreatment(catalogue, sizes, 2_001);
    expect(selector()).toBe("without-glance");
    expect(measurements.filter((kind) => kind === "slim")).toHaveLength(2);
    expect(measurements.filter((kind) => kind === "without-glance")).toHaveLength(41);
  });

  it("forecasts a sparse treatment using three distinct single additions", () => {
    const { selector, renders } = measureTreatment(models, { slim, "without-glance": slim, compact: slim });
    expect(selector()).toBe("slim");
    expect(renders.map(({ models }) => models.length)).toEqual([2, 3, 3, 3]);
    expect(new Set(renders.slice(1).map(({ models }) => models.at(-1)?.slug)).size).toBe(3);
    for (const { models: rendered } of renders) expect(rendered.slice(0, 2)).toEqual(models);
  });
});
