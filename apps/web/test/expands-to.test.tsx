import type { PublicBuild, PublicModel, WeightChart } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { weightAssets } from "../build/weight-chart.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagCard, Card, cardHrefs } from "../src/Card.tsx";
import { filterModels, versionTokens, volumePills } from "../src/directory.ts";
import { cardKeys, figuresText } from "../src/listing-view.ts";
import { BagPage, comparisonData } from "../src/pages.tsx";
import { initListing } from "../src/scripts/listing-dom.ts";
import { listingRanks, listingStats, modelsByLightest } from "../src/view.ts";
import { CATALOGUE } from "./fixtures.ts";

const [pair, single] = CATALOGUE.models as [PublicModel, PublicModel];
const [heavy, light] = pair.builds as [PublicBuild, PublicBuild];
const only = single.builds[0] as PublicBuild;
const source = {
  name: "Example Size Page",
  url: "https://example.org/expanded",
  archived: "https://archive.example.org/expanded",
  checked: "2026-12-24",
};
const expanding = (build: PublicBuild, litres: number): PublicBuild => ({ ...build, expandsTo: { litres, source } });
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

function mount<T>(page: () => JSX.Element, read: (doc: Document) => T): T {
  const doc = document.implementation.createHTMLDocument("expanding bags");
  const dispose = render(page, doc.body);
  try {
    return read(doc);
  } finally {
    dispose();
  }
}
const bagPage = (model: PublicModel) => () => (
  <BagPage model={model} drawing={undefined} references={CATALOGUE.references} />
);
const list = (models: PublicModel[], fallback?: "compare") => () => (
  <BackpacksPage
    models={models}
    references={CATALOGUE.references}
    drawings={{}}
    {...(fallback === undefined ? {} : { fallback })}
  />
);
const volumes = (doc: Document) =>
  [...doc.querySelectorAll(".specs dt")].filter((dt) => text(dt) === "Volume").map((dt) => dt.nextElementSibling);

it("gives a bag page's volume with the size it expands to, credited to that figure's own source", () => {
  const model = { ...single, builds: [expanding(only, 28)] };
  mount(bagPage(model), (doc) => {
    expect(text(doc.querySelector(".lede"))).toMatch(/ · 20\.5 L, expands to 28 L$/);
    const [volume] = volumes(doc);
    expect(text(volume)).toMatch(/^20\.5 L expands to 28 L per Example Size Page/);
    expect([...(volume?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"))).toEqual([
      source.url,
      source.archived,
    ]);
    expect(volume?.querySelector("a")?.getAttribute("aria-label")).toContain("expanded volume source");
    // Rule 5 of docs/units.md: litres in both unit systems.
    expect(volume?.querySelector("[data-i], .u-m, .u-i")).toBeNull();
  });
  expect(cardHrefs(model).filter((href) => href === source.url || href === source.archived)).toHaveLength(2);
});

it("says the larger size on a list card without the credit", () => {
  const model = { ...single, builds: [expanding(only, 28)] };
  mount(
    () => <Card model={model} drawing={undefined} filtered />,
    (doc) => {
      expect(text(volumes(doc)[0])).toBe("20.5 L expands to 28 L");
      expect(doc.querySelector(`a[href="${source.url}"]`)).toBeNull();
      expect(doc.querySelector(".card")?.getAttribute("data-vol")).toBe("20.5-28");
    },
  );
});

it("says it only of the version that expands", () => {
  const model = { ...pair, builds: [heavy, expanding(light, 45)] };
  mount(bagPage(model), (doc) => {
    // The lightest version comes first.
    expect(volumes(doc).map(text)).toEqual([expect.stringMatching(/^30 L expands to 45 L per /), "30 L"]);
    expect(text(doc.querySelector(".lede"))).toMatch(/ · 30 L$/);
    expect([...doc.querySelectorAll(".builds-sec tbody tr")].map((row) => text(row.children[2]))).toEqual([
      "30 L expands to 45 L",
      "30 L",
    ]);
  });
  mount(
    () => <BagCard model={model} drawing={undefined} />,
    (doc) => expect(doc.body.textContent?.match(/expands to/g)).toHaveLength(1),
  );
});

it.each([
  ["one of its versions does not expand", [heavy, expanding(light, 45)], "30 L"],
  ["its versions expand to different sizes", [expanding(heavy, 40), expanding(light, 45)], "30 L"],
  [
    "its versions start from different sizes",
    [expanding(heavy, 45), { ...expanding(light, 45), capacityLitres: 28 }],
    "28–30 L",
  ],
  ["every version expands to one size", [expanding(heavy, 45), expanding(light, 45)], "30 L expands to 45 L"],
])("gives a bag's one comparison row the larger size only when all its versions share it: %s", (_, builds, row) => {
  for (const fallback of [undefined, "compare"] as const) {
    mount(list([{ ...pair, builds }], fallback), (doc) =>
      expect(text(doc.querySelector("#table tbody tr")?.children[2])).toBe(row),
    );
  }
});

it("gives each version's own comparison row its own larger size", () => {
  mount(list([{ ...pair, builds: [heavy, expanding(light, 45)] }]), (doc) => {
    const rows = doc.querySelector<HTMLTemplateElement>("template[data-vrows]")?.content.querySelectorAll("tr") ?? [];
    expect([...rows].map((row) => [row.dataset.version, text(row.children[2])])).toEqual([
      [heavy.slug, "30 L"],
      [light.slug, "30 L expands to 45 L"],
    ]);
  });
});

it("shows the short form in the comparison, with the rest for screen readers", () => {
  mount(list([{ ...single, builds: [expanding(only, 28)] }]), (doc) => {
    const note = doc.querySelector("#table tbody .sub");
    expect(text(note?.querySelector(".sr-only"))).toBe("expands");
    expect(text(note)).toBe("expands to 28 L");
  });
});

it("sorts the comparison by the smaller size in both directions", () => {
  const bag = (slug: string, litres: number, larger?: number): PublicModel => {
    const build = { ...only, slug, capacityLitres: litres };
    return { ...single, slug, name: slug, builds: [larger ? expanding(build, larger) : build] };
  };
  mount(list([bag("small", 20, 60), bag("middle", 30), bag("large", 40)]), (doc) => {
    initListing(doc);
    const button = doc.querySelector<HTMLButtonElement>('#table th[data-sort-key="capacity"] button');
    const order = () => {
      button?.click();
      return [...doc.querySelectorAll<HTMLElement>("#table tbody tr")].map((row) => row.dataset.model);
    };
    expect(order()).toEqual(["small", "middle", "large"]);
    expect(order()).toEqual(["large", "middle", "small"]);
  });
});

it("leaves ranks, order, weight per litre and the chart's main marks as they are without it", async () => {
  const plain = [pair, single];
  const expanded = [
    { ...pair, builds: [expanding(heavy, 45), expanding(light, 45)] },
    { ...single, builds: [expanding(only, 47)] },
  ];
  const chart = async (models: PublicModel[]) => {
    const { files, frame } = await weightAssets(models);
    const { models: charted, scale }: WeightChart = JSON.parse(files.get(frame.url.slice(1)) ?? "");
    // The litre axis, its break and the g/L lines take in the larger size. The weight axis and the rest stay.
    const { from, to, skip, beside, dx, metric, imperial, ...rest } = scale;
    const main = charted.map(([slug, name, label, kind, points]) => [slug, name, label, kind, points]);
    return { main, scale: rest, litres: rest.x0 + dx + skip, lightest: metric.rates.at(-1) ?? 0 };
  };
  const read = async (models: PublicModel[]) => ({
    ranks: [...listingRanks(models)],
    order: modelsByLightest(models).map(({ slug }) => slug),
    stats: listingStats(models),
    comparison: comparisonData(models).stats,
    keys: models.map((model) => cardKeys(model)),
    figures: models.map((model) => figuresText(model, () => "")),
    tokens: models.flatMap((model) => model.builds.map((build) => versionTokens(build).t)),
    chart: await chart(models),
  });
  const { chart: short, ...before } = await read(plain);
  const { chart: long, ...after } = await read(expanded);
  expect(after).toEqual(before);
  expect([long.main, long.scale]).toEqual([short.main, short.scale]);
  expect(short.litres).toBeLessThan(45);
  expect(long.litres).toBeGreaterThan(47);
  expect(long.lightest).toBeLessThanOrEqual(short.lightest);
  // The filter alone finds each bag by its larger size and the sizes between, as well as its smaller one.
  const filtered = (models: PublicModel[]) =>
    ["20-24", "30-34", "35-45", "46-"].map((band) => filterModels(models, `?volume=${band}`).map(({ slug }) => slug));
  expect(filtered(plain)).toEqual([[single.slug], [pair.slug], [], []]);
  const both = expect.arrayContaining([pair.slug, single.slug]);
  expect(filtered(expanded)).toEqual([[single.slug], both, both, [single.slug]]);
  expect(volumePills(expanded).length).toBeGreaterThan(volumePills(plain).length);
});
