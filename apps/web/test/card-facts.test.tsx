import type { PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { BagCard, Card, cardHrefs } from "../src/Card.tsx";
import { checklistRows, laptopFacts, openingFact, specFacts } from "../src/card-facts.ts";
import { CATALOGUE } from "./fixtures.ts";

const source = {
  name: "Example Feature Guide",
  title: null,
  url: "https://example.org/features",
  archived: "https://archive.example.org/features",
  checked: "2026-11-27",
};

it("renders sourced checklist values in both cards and credits in the bag's version pane", () => {
  const base = CATALOGUE.models[1];
  const b = base?.builds[0];
  if (!base || !b) throw new Error("No single-build fixture");
  const credits = ["hip-belt", "load-lifters", "frame-sheet", "bottle-pockets", "luggage"].map((field) => ({
    ...source,
    url: `https://example.org/${field}`,
    archived: `https://archive.example.org/${field}`,
  }));
  const [hipBelt, loadLifters, frameSheet, bottlePockets, luggage] = credits;
  if (!hipBelt || !loadLifters || !frameSheet || !bottlePockets || !luggage) throw new Error("Expected five credits");
  const model: PublicModel = {
    ...base,
    builds: [
      {
        ...b,
        card: {
          opens: null,
          laptopAccess: null,
          laptopFits: null,
          zips: [],
          maxLoad: null,
          hipBelt: { value: "attachment_points", words: "sold separately", source: hipBelt },
          loadLifters: { value: false, source: loadLifters },
          frameSheet: { value: true, words: "HDPE", source: frameSheet },
          bottlePockets: { value: { count: 0, kind: "none" }, words: null, source: bottlePockets },
          hiddenPocket: { value: true, words: "passport", source: null },
          luggagePassThrough: { value: true, source: luggage },
        },
      },
    ],
  };
  const listing = document.createElement("div");
  const bag = document.createElement("div");
  const disposeListing = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, listing);
  const disposeBag = render(() => <BagCard model={model} drawing={undefined} />, bag);
  try {
    const rows = (root: HTMLElement) =>
      [...root.querySelectorAll(".card-checklist > div")].map((row) => [
        row.querySelector("dt")?.textContent,
        row.querySelector("dd")?.firstChild?.textContent,
      ]);
    expect(rows(listing)).toEqual([
      ["Hip belt", "Attachment points · sold separately"],
      ["Load lifters", "No"],
      ["Frame sheet", "Yes · HDPE"],
      ["Bottle pockets", "None"],
      ["Hidden pocket", "Yes · passport"],
      ["Luggage pass-through", "Yes"],
    ]);
    expect(rows(bag)).toEqual(rows(listing));
    for (const root of [listing, bag]) {
      const own = [...root.querySelectorAll(".card-checklist > div")].filter((row) =>
        row.textContent?.includes("our assessment"),
      );
      expect(own.map((row) => row.querySelector("dt")?.textContent)).toEqual(["Hidden pocket"]);
    }
    expect(listing.querySelectorAll(".card-checklist a")).toHaveLength(0);
    const citations = [...bag.querySelectorAll(".card-checklist dd")].map((dd) =>
      [...dd.querySelectorAll("a")].map((a) => a.getAttribute("href")),
    );
    expect(citations).toEqual([
      [hipBelt.url, hipBelt.archived],
      [loadLifters.url, loadLifters.archived],
      [frameSheet.url, frameSheet.archived],
      [bottlePockets.url, bottlePockets.archived],
      [],
      [luggage.url, luggage.archived],
    ]);
    const labels = [...bag.querySelectorAll(".card-checklist dd")].map(
      (dd) => dd.querySelector("a")?.getAttribute("aria-label") ?? null,
    );
    expect(labels).toEqual([
      `Example Feature Guide: hip belt source for the ${model.name}, checked 27 Nov 2026`,
      `Example Feature Guide: load lifters source for the ${model.name}, checked 27 Nov 2026`,
      `Example Feature Guide: frame sheet source for the ${model.name}, checked 27 Nov 2026`,
      `Example Feature Guide: bottle pockets source for the ${model.name}, checked 27 Nov 2026`,
      null,
      `Example Feature Guide: luggage pass-through source for the ${model.name}, checked 27 Nov 2026`,
    ]);
    for (const href of citations.flat()) expect(cardHrefs(model)).toContain(href);
  } finally {
    disposeBag();
    disposeListing();
  }
  const emptyCard: NonNullable<PublicModel["builds"][number]["card"]> = {
    opens: null,
    laptopAccess: null,
    laptopFits: null,
    zips: [],
    maxLoad: null,
    hipBelt: null,
    loadLifters: null,
    frameSheet: null,
    bottlePockets: null,
    hiddenPocket: null,
    luggagePassThrough: null,
  };
  const format = (card: Partial<NonNullable<PublicModel["builds"][number]["card"]>>) =>
    checklistRows({ ...b, card: { ...emptyCard, ...card } }).map(({ label, text }) => [label, text]);
  expect(format({ hipBelt: { value: "none", words: null, source: hipBelt } })).toEqual([["Hip belt", "No"]]);
  expect(format({ hipBelt: { value: "included", words: "removable", source: hipBelt } })).toEqual([
    ["Hip belt", "Included · removable"],
  ]);
  for (const [pockets, expected] of [
    [{ count: 0, kind: "none" as const }, "None"],
    [{ count: 2, kind: "external_and_internal" as const }, "1 external, 1 internal"],
    [{ count: 2, kind: "stretch" as const }, "2 · stretch"],
    [{ count: 1, kind: "internal" as const }, "1 · internal"],
    [{ count: 1, kind: "internal_stretch" as const, form: "fold_away" as const }, "1 · internal stretch · fold-away"],
    [{ count: 2, kind: "external" as const, form: "zip_expandable" as const }, "2 · external · zip-expandable"],
    [{ count: 1, kind: "external_access" as const }, "1 · external access"],
  ] as const) {
    expect(format({ bottlePockets: { value: pockets, words: null, source: bottlePockets } })).toEqual([
      ["Bottle pockets", expected],
    ]);
  }
  for (const [kind, words, expected] of [
    ["stretch", "stretch mesh", "2 · stretch mesh"],
    ["internal_stretch", "stretch mesh", "2 · internal · stretch mesh"],
    ["stretch", "stretch woven", "2 · stretch woven"],
    ["stretch", "mesh", "2 · stretch · mesh"],
    ["external", "stretch mesh", "2 · external · stretch mesh"],
  ] as const) {
    expect(format({ bottlePockets: { value: { count: 2, kind }, words, source: bottlePockets } })).toEqual([
      ["Bottle pockets", expected],
    ]);
  }
});

it.each([
  {
    value: { grams: 11340, pounds: 25, metricAsPrinted: null, imperialAsPrinted: "25.0 lb", converted: "grams" },
    figures: ["11\u202f340\u202fg", "25.0 lb"],
    note: [".u-m", "converted from the maker’s pounds"],
  },
  {
    value: { grams: 11000, pounds: 24.25, metricAsPrinted: "11.0 kg", imperialAsPrinted: null, converted: "pounds" },
    figures: ["11.0 kg", "24.25\u202flb"],
    note: [".u-i", "converted from the maker’s grams"],
  },
  {
    value: { grams: 11000, pounds: 25, metricAsPrinted: "11 kg", imperialAsPrinted: "25 lb", converted: null },
    figures: ["11 kg", "25 lb"],
    note: null,
  },
] as const)("keeps the printed maximum load and credits the sourced specs ($figures)", ({ value, figures, note }) => {
  const base = CATALOGUE.models[1];
  const b = base?.builds[0];
  if (!base || !b) throw new Error("No single-build fixture");
  const credit = (slug: string, archived?: string) => ({
    ...source,
    url: `https://example.org/${slug}`,
    ...(archived ? { archived } : { archived: undefined }),
  });
  const openingOld = credit("opening-old");
  const openingCard = credit("opening-card", "https://archive.example.org/opening-card");
  const laptopSize = credit("laptop-size");
  const laptopFit = credit("laptop-fit");
  const laptopAccess = credit("laptop-access");
  const zip1 = credit("zip-1", "https://archive.example.org/zip-1");
  const zip2 = credit("zip-2");
  const zip3 = credit("zip-3");
  const maxLoadSource = credit("max-load", "https://archive.example.org/max-load");
  const model: PublicModel = {
    ...base,
    builds: [
      {
        ...b,
        opening: "Full clamshell",
        openingSource: openingOld,
        laptopInches: 14,
        laptopSource: laptopSize,
        card: {
          opens: { value: "clamshell", words: "full clamshell opening", source: openingCard },
          laptopAccess: { value: "side_zip", source: laptopAccess },
          laptopFits: { value: { inches: 16, device: "Test laptop" }, source: note ? null : laptopFit },
          zips: [
            { words: "YKK RC", source: zip1 },
            { words: "YKK RC coated zippers", source: zip2 },
            { words: "Zippers with cord pulls", source: zip3 },
            { words: "Uncredited zip", source: null as unknown as typeof source },
          ],
          maxLoad: { value, source: maxLoadSource },
          hipBelt: null,
          loadLifters: null,
          frameSheet: null,
          bottlePockets: null,
          hiddenPocket: null,
          luggagePassThrough: null,
        },
      },
    ],
  };
  const listing = document.createElement("div");
  const bag = document.createElement("div");
  const disposeListing = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, listing);
  const disposeBag = render(() => <BagCard model={model} drawing={undefined} />, bag);
  try {
    const row = (root: HTMLElement, label: string) =>
      [...root.querySelectorAll(".specs > div")].find(
        (candidate) => candidate.querySelector("dt")?.textContent === label,
      );
    for (const surface of [listing, bag]) {
      const load = row(surface, "Maker’s maximum load");
      expect(
        [...(load?.querySelectorAll("dd > .u-m:not(.sub), dd > .u-i:not(.sub)") ?? [])].map((node) => node.textContent),
      ).toEqual(figures);
      const notes = [...(load?.querySelectorAll(".sub.u-m, .sub.u-i") ?? [])];
      if (note) {
        expect(notes).toHaveLength(1);
        expect(notes[0]?.matches(note[0])).toBe(true);
        expect(notes[0]?.textContent).toBe(note[1]);
      } else {
        expect(notes).toHaveLength(0);
      }
      expect(row(surface, "Opening")?.querySelector("dd")?.firstChild?.textContent).toBe("Full clamshell");
      expect(row(surface, "Laptop")?.textContent).toContain("Side zip");
      if (note) expect(row(surface, "Laptop")?.textContent).not.toContain("Test laptop");
      else expect(row(surface, "Laptop")?.textContent).toContain("16″ Test laptop");
      expect(row(surface, "Zips")?.textContent).toContain("YKK RC coated zips");
      // A source credit is a block, so on the bag page it ends its entry's line; a list card's entries share one.
      const shown = (...entries: string[]) => (surface === bag ? entries : [entries.join(" · ")]);
      const lines = (label: string) => {
        const cell = row(surface, label)?.querySelector("dd")?.cloneNode(true) as Element;
        for (const end of cell.querySelectorAll(".sub")) end.replaceWith("\n");
        return cell.textContent?.split("\n").flatMap((line) => line.trim() || []);
      };
      expect(lines("Zips")).toEqual(shown("YKK RC", "YKK RC coated zips", "Zips with cord pulls"));
      expect(lines("Laptop")).toEqual(shown("14″", ...(note ? [] : ["16″ Test laptop"]), "Side zip"));
    }
    expect(listing.querySelectorAll(".specs a.ext")).toHaveLength(0);
    const linksIn = (label: string) =>
      [...(row(bag, label)?.querySelectorAll("dd a") ?? [])].map((a) => [
        a.getAttribute("href"),
        a.getAttribute("aria-label"),
      ]);
    expect(linksIn("Opening")).toEqual([
      [openingOld.url, `Example Feature Guide: opening source for the ${model.name}, checked 27 Nov 2026`],
      [openingCard.url, `Example Feature Guide: opening source for the ${model.name}, checked 27 Nov 2026`],
      [
        openingCard.archived,
        `archived copy of Example Feature Guide: opening source for the ${model.name}, checked 27 Nov 2026`,
      ],
    ]);
    expect(linksIn("Laptop")).toEqual([
      [laptopSize.url, `Example Feature Guide: laptop size source for the ${model.name}, checked 27 Nov 2026`],
      ...(note
        ? []
        : [[laptopFit.url, `Example Feature Guide: laptop fit source for the ${model.name}, checked 27 Nov 2026`]]),
      [laptopAccess.url, `Example Feature Guide: laptop access source for the ${model.name}, checked 27 Nov 2026`],
    ]);
    expect(linksIn("Maker’s maximum load")).toEqual([
      [maxLoadSource.url, `Example Feature Guide: maximum load source for the ${model.name}, checked 27 Nov 2026`],
      [
        maxLoadSource.archived,
        `archived copy of Example Feature Guide: maximum load source for the ${model.name}, checked 27 Nov 2026`,
      ],
    ]);
    const zipEntries: { text: string; links: [string | null, string | null][] }[] = [];
    let words = "";
    for (const node of row(bag, "Zips")?.querySelector("dd")?.childNodes ?? []) {
      if (node.nodeType === node.ELEMENT_NODE && (node as Element).matches(".sub")) {
        zipEntries.push({
          text: words.replace(/\s+/g, " ").trim(),
          links: [...(node as Element).querySelectorAll("a")].map((a) => [
            a.getAttribute("href"),
            a.getAttribute("aria-label"),
          ]),
        });
        words = "";
      } else words += node.textContent ?? "";
    }
    expect(zipEntries).toEqual([
      {
        text: "YKK RC",
        links: [
          [zip1.url, `Example Feature Guide: zips source for the ${model.name}, checked 27 Nov 2026`],
          [
            zip1.archived,
            `archived copy of Example Feature Guide: zips source for the ${model.name}, checked 27 Nov 2026`,
          ],
        ],
      },
      {
        text: "YKK RC coated zips",
        links: [[zip2.url, `Example Feature Guide: zips source for the ${model.name}, checked 27 Nov 2026`]],
      },
      {
        text: "Zips with cord pulls",
        links: [[zip3.url, `Example Feature Guide: zips source for the ${model.name}, checked 27 Nov 2026`]],
      },
    ]);
    expect(cardHrefs(model)).toEqual(
      expect.arrayContaining([
        openingOld.url,
        openingCard.url,
        openingCard.archived,
        laptopSize.url,
        laptopAccess.url,
        ...(note ? [] : [laptopFit.url]),
        zip1.url,
        zip1.archived,
        zip2.url,
        zip3.url,
        maxLoadSource.url,
        maxLoadSource.archived,
      ]),
    );
  } finally {
    disposeBag();
    disposeListing();
  }
  const blankCard: NonNullable<PublicModel["builds"][number]["card"]> = {
    opens: null,
    laptopAccess: null,
    laptopFits: null,
    zips: [],
    maxLoad: null,
    hipBelt: null,
    loadLifters: null,
    frameSheet: null,
    bottlePockets: null,
    hiddenPocket: null,
    luggagePassThrough: null,
  };
  expect(
    specFacts({ ...b, card: { ...blankCard, laptopAccess: { value: "own_compartment", source: laptopAccess } } })
      .laptopAccess?.text,
  ).toBe("Own compartment");
  expect(
    specFacts({ ...b, card: { ...blankCard, laptopAccess: { value: "inside_main", source: laptopAccess } } })
      .laptopAccess?.text,
  ).toBe("Inside main compartment");
  expect(
    openingFact({
      ...b,
      opening: null,
      openingSource: null,
      card: { ...blankCard, opens: { value: "front_panel", words: "U-shaped zip", source: openingCard } },
    }),
  ).toEqual({ text: "Front panel · U-shaped zip", sources: [openingCard] });
});

it.each([
  ["Clamshell", "Full clamshell opening", "Full clamshell opening"],
  ["Full clamshell opening", "Clamshell", "Full clamshell opening"],
  ["Clamshell", "Clamshell that opens flat like a suitcase", "Clamshell that opens flat like a suitcase"],
  [
    "Main compartment opens flat, up to 180°; separate Plus compartment",
    "opens flat, up to 180 degrees",
    "Main compartment opens flat, up to 180°; separate Plus compartment",
  ],
] as const)("keeps the more specific Opening wording (%s, %s)", (opening, words, expected) => {
  const base = CATALOGUE.models[1]?.builds[0];
  if (!base) throw new Error("No single-build fixture");
  const oldSource = { ...source, url: "https://example.org/old" };
  const result = openingFact({
    ...base,
    opening,
    openingSource: oldSource,
    card: {
      opens: { value: "clamshell", words, source },
      laptopAccess: null,
      laptopFits: null,
      zips: [],
      maxLoad: null,
      hipBelt: null,
      loadLifters: null,
      frameSheet: null,
      bottlePockets: null,
      hiddenPocket: null,
      luggagePassThrough: null,
    },
  });
  expect(result).toEqual({ text: expected, sources: [oldSource, source] });
});

it("names a maker once when two of its pages give the same opening", () => {
  const base = CATALOGUE.models[1];
  const b = base?.builds[0];
  if (!base || !b) throw new Error("No single-build fixture");
  const maker = { ...source, name: "Example Maker", archived: undefined };
  const card = {
    opens: { value: "clamshell", words: "Suitcase-style zip", source: { ...maker, url: "https://example.org/us" } },
    laptopAccess: null,
    laptopFits: null,
    zips: [],
    maxLoad: null,
    hipBelt: null,
    loadLifters: null,
    frameSheet: null,
    bottlePockets: null,
    hiddenPocket: null,
    luggagePassThrough: null,
  } satisfies PublicModel["builds"][number]["card"];
  const build = {
    ...b,
    opening: "Suitcase-style zip",
    openingSource: { ...maker, url: "https://example.org/jp" },
    card,
  };
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={{ ...base, builds: [build] }} drawing={undefined} />, root);
  try {
    const row = [...root.querySelectorAll("dt")].find((dt) => dt.textContent === "Opening")?.nextElementSibling;
    expect(row?.textContent).toBe("Suitcase-style zip per Example Maker (second page)");
    const name = `Example Maker: opening source for the ${base.name}, checked 27 Nov 2026`;
    const links = [...(row?.querySelectorAll("a") ?? [])];
    expect(links.map((a) => [a.getAttribute("href"), a.getAttribute("aria-label")])).toEqual([
      ["https://example.org/jp", name],
      ["https://example.org/us", `second page of ${name}`],
    ]);
  } finally {
    dispose();
  }
});

it("puts each opening's source straight after its own words on a bag page, and shares one line on a list card", () => {
  const base = CATALOGUE.models[1];
  const b = base?.builds[0];
  if (!base || !b) throw new Error("No single-build fixture");
  const maker = { ...source, name: "Example Maker", url: "https://example.org/maker", archived: undefined };
  const review = { ...source, name: "Example Review", url: "https://example.org/review", archived: undefined };
  const card = {
    opens: { value: "clamshell", words: "Clamshell", source: review },
    laptopAccess: null,
    laptopFits: null,
    zips: [],
    maxLoad: null,
    hipBelt: null,
    loadLifters: null,
    frameSheet: null,
    bottlePockets: null,
    hiddenPocket: null,
    luggagePassThrough: null,
  } satisfies PublicModel["builds"][number]["card"];
  const build = { ...b, opening: "Rear hatch", openingSource: maker, card };
  expect(openingFact(build).text).toBe("Rear hatch · Clamshell");
  const model: PublicModel = { ...base, builds: [build] };
  const roots = [document.createElement("div"), document.createElement("div")] as const;
  const disposeListing = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, roots[0]);
  const disposeBag = render(() => <BagCard model={model} drawing={undefined} />, roots[1]);
  try {
    const [listing, bag] = roots.map(
      (root) => [...root.querySelectorAll("dt")].find((dt) => dt.textContent === "Opening")?.nextElementSibling,
    );
    expect(listing?.textContent).toBe("Rear hatch · Clamshell");
    expect(bag?.textContent).toBe("Rear hatch per Example Maker Clamshell per Example Review");
    expect([...(bag?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"))).toEqual([maker.url, review.url]);
  } finally {
    disposeBag();
    disposeListing();
  }
});

it("marks our own opening as our assessment, and keeps a credited one ahead of it", () => {
  const base = CATALOGUE.models[1];
  const b = base?.builds[0];
  if (!base || !b) throw new Error("No single-build fixture");
  const card = {
    opens: { value: "top", words: "Opens from the top", source: null },
    laptopAccess: null,
    laptopFits: null,
    zips: [],
    maxLoad: null,
    hipBelt: null,
    loadLifters: null,
    frameSheet: null,
    bottlePockets: null,
    hiddenPocket: null,
    luggagePassThrough: null,
  } satisfies PublicModel["builds"][number]["card"];
  const credited = openingFact({ ...b, opening: "Clamshell", openingSource: source, card });
  expect(credited).toEqual({ text: "Clamshell", sources: [source] });
  const model: PublicModel = { ...base, builds: [{ ...b, opening: null, openingSource: null, card }] };
  const roots = [document.createElement("div"), document.createElement("div")] as const;
  const disposeListing = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, roots[0]);
  const disposeBag = render(() => <BagCard model={model} drawing={undefined} />, roots[1]);
  try {
    for (const root of roots) {
      const row = [...root.querySelectorAll("dt")].find((dt) => dt.textContent === "Opening");
      expect(row?.nextElementSibling?.textContent).toBe("Opens from the top our assessment");
    }
  } finally {
    disposeBag();
    disposeListing();
  }
});

it("shows the pitch on both cards, with its source and archived copy on the bag page only", () => {
  const base = CATALOGUE.models[1];
  if (!base) throw new Error("fixture model missing");
  const pitchSource = {
    ...source,
    name: "Example Maker",
    url: "https://example.org/pitch",
    archived: "https://archive.example.org/pitch",
  };
  const model: PublicModel = { ...base, pitch: { text: "A bag for a day's gear.", source: pitchSource } };
  const roots = [document.createElement("div"), document.createElement("div")] as const;
  const disposeListing = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, roots[0]);
  const disposeBag = render(() => <BagCard model={model} drawing={undefined} />, roots[1]);
  try {
    const hrefs = roots.map((root) => [...root.querySelectorAll(".pitch a")].map((a) => a.getAttribute("href")));
    expect(hrefs).toEqual([[], [pitchSource.url, pitchSource.archived]]);
    expect(roots[0].querySelector(".pitch-by")).toBeNull();
    expect(roots[1].querySelectorAll(".pitch-by")).toHaveLength(1);
    for (const root of roots) expect(root.querySelector(".pitch")?.textContent).toContain("A bag for a day’s gear.");
    expect(cardHrefs(model)).toEqual(expect.arrayContaining([pitchSource.url, pitchSource.archived]));
  } finally {
    disposeBag();
    disposeListing();
  }
});

// The fixture model's product link.
const productPage = "https://second.example.org/test-bag";

it("uses the EVERGOODS product-page attribution on bag pages", () => {
  const base = CATALOGUE.models[1];
  if (!base) throw new Error("fixture model missing");
  const model: PublicModel = {
    ...base,
    brand: "EVERGOODS",
    pitch: { text: "A travel bag.", source: { ...source, name: "EVERGOODS", url: productPage } },
  };
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
  try {
    expect(root.querySelector(".pitch-by a")?.textContent).toBe("From the EVERGOODS product page");
  } finally {
    dispose();
  }
});

it.each([
  ["Example Maker", "From Example Maker", productPage],
  ["Example Journal (collaboration partner)", "From Example Journal (collaboration partner)"],
  ["EVERGOODS", "From EVERGOODS"],
  ["EVERGOODS", "From EVERGOODS", "https://campaigns.example.org/pack", "EVERGOODS"],
  ["EVERGOODS", "From EVERGOODS", "https://second.example.org/blogs/launch", "EVERGOODS"],
  ["ALPAKA on Kickstarter", "From ALPAKA on Kickstarter"],
  ["Example Maker", "From Example Maker", "https://campaigns.example.org/example-bag"],
])("attributes a pitch from %s as “%s”", (publisher, expected, url = source.url, brand = "Example Maker") => {
  const base = CATALOGUE.models[1];
  if (!base) throw new Error("fixture model missing");
  const model: PublicModel = {
    ...base,
    brand,
    pitch: { text: "A travel bag.", source: { ...source, name: publisher, url } },
  };
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
  try {
    const link = root.querySelector(".pitch-by a");
    expect(link?.textContent).toBe(expected);
    expect(link?.getAttribute("aria-label")).toBe(`${expected} for the ${model.name}`);
  } finally {
    dispose();
  }
});

it("shows packed figures and their credits only on the bag, with pounds marked converted", () => {
  const base = CATALOGUE.models[1];
  const b = base?.builds[0];
  if (!base || !b) throw new Error("No single-build fixture");
  const model: PublicModel = {
    ...base,
    builds: [
      {
        ...b,
        packedSize: {
          mm: { height: 165, width: 225, depth: 65 },
          inches: { height: 6.5, width: 8.9, depth: 2.6 },
          source,
        },
        packedWeight: { grams: 470, pounds: 1.04, converted: true, source },
        shoulderStrap: { minMm: 740, maxMm: 1400, minInches: 29.1, maxInches: 55.1, source },
        waistFit: { minMm: 680, maxMm: 1050, minInches: 27, maxInches: 41.5, source },
      },
    ],
  };
  const listing = document.createElement("div");
  const bag = document.createElement("div");
  const disposeListing = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, listing);
  const disposeBag = render(() => <BagCard model={model} drawing={undefined} />, bag);
  try {
    expect(listing.innerHTML).not.toMatch(/Packed|Shoulder strap|Waist|example.org\/features/);
    for (const [label, metric, imperial] of [
      ["Packed, H × W × D", "16.5 × 22.5 × 6.5 cm", "6.5 × 8.9 × 2.6 in"],
      ["Packed weight", "470 g with the cord", "1.04 lb with the cord"],
      ["Shoulder strap", "74–140 cm", "29.1–55.1 in"],
      ["Waist", "68–105 cm", "27–41.5 in"],
    ] as const) {
      const dd = [...bag.querySelectorAll(".specs dt")].find((dt) => dt.textContent === label)?.nextElementSibling;
      expect(dd?.querySelector(".u-m")?.textContent?.replace(/\s/g, " ")).toBe(metric);
      expect(dd?.querySelector(".u-i")?.textContent?.replace(/\s/g, " ")).toBe(imperial);
      expect([...(dd?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"))).toEqual([
        source.url,
        source.archived,
      ]);
    }
    expect([...bag.querySelectorAll(".specs .sub.u-i")].map((el) => el.textContent)).toContain(
      "converted from the maker’s grams",
    );
    for (const href of [source.url, source.archived])
      expect(cardHrefs(model).filter((h) => h === href)).toHaveLength(4);
  } finally {
    disposeBag();
    disposeListing();
  }
});

const makerPage = { ...source, name: "Maker page", url: "https://example.org/maker", archived: undefined };
const makerPageArchived = { ...makerPage, archived: "https://archive.example.org/maker" };
const fitGuide = { ...source, name: "Fit guide", url: "https://example.org/fit", archived: undefined };

it.each([
  {
    name: "the same size from the same source",
    size: [16, makerPage],
    fits: [16, "laptop", makerPage],
    listing: "16″",
    bag: "16″ per Maker page",
    links: [makerPage.url],
  },
  {
    name: "the same size from the same source with an archived copy",
    size: [16, makerPageArchived],
    fits: [16, "laptop", makerPageArchived],
    listing: "16″",
    bag: "16″ per Maker page (archived copy)",
    links: [makerPageArchived.url, makerPageArchived.archived],
  },
  {
    name: "the same size from two sources",
    size: [16, makerPage],
    fits: [16, "laptop", fitGuide],
    listing: "16″",
    bag: "16″ per Maker page per Fit guide",
    links: [makerPage.url, fitGuide.url],
  },
  {
    name: "two sizes from one source",
    size: [15, makerPage],
    fits: [16, "laptop", makerPage],
    listing: "15″ · 16″ laptop",
    bag: "15″ per Maker page 16″ laptop per Maker page",
    links: [makerPage.url, makerPage.url],
  },
  {
    name: "the same size and source with a named laptop",
    size: [16, makerPage],
    fits: [16, "Test Book Pro", makerPage],
    listing: "16″ Test Book Pro",
    bag: "16″ Test Book Pro per Maker page",
    links: [makerPage.url],
  },
  {
    name: "the same size with a laptop only the second source names",
    size: [16, makerPage],
    fits: [16, "Test Book Pro", fitGuide],
    listing: "16″ · 16″ Test Book Pro",
    bag: "16″ per Maker page 16″ Test Book Pro per Fit guide",
    links: [makerPage.url, fitGuide.url],
  },
] as const)("prints a laptop size once unless its facts differ: $name", ({ size, fits, listing, bag, links }) => {
  const base = CATALOGUE.models[1];
  const b = base?.builds[0];
  if (!base || !b) throw new Error("No single-build fixture");
  const model: PublicModel = {
    ...base,
    builds: [
      {
        ...b,
        laptopInches: size[0],
        laptopSource: size[1],
        card: {
          opens: null,
          laptopAccess: null,
          laptopFits: { value: { inches: fits[0], device: fits[1] }, source: fits[2] },
          zips: [],
          maxLoad: null,
          hipBelt: null,
          loadLifters: null,
          frameSheet: null,
          bottlePockets: null,
          hiddenPocket: null,
          luggagePassThrough: null,
        },
      },
    ],
  };
  const root = document.createElement("div");
  const laptop = () =>
    [...root.querySelectorAll(".specs > div")].find((row) => row.querySelector("dt")?.textContent === "Laptop");
  const text = () => laptop()?.querySelector("dd")?.textContent?.replace(/\s+/g, " ").trim();
  const disposeListing = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, root);
  expect(text()).toBe(listing);
  disposeListing();
  root.replaceChildren();
  const disposeBag = render(() => <BagCard model={model} drawing={undefined} />, root);
  expect(text()).toBe(bag);
  expect([...(laptop()?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"))).toEqual(links);
  for (const href of links) expect(cardHrefs(model)).toContain(href);
  disposeBag();
});

it.each([
  { name: "fit", size: "2026-12-16", fits: "2026-12-10" },
  { name: "size", size: "2026-12-10", fits: "2026-12-16" },
])("dates a laptop size and fit from one page by the earlier check, here the $name's", ({ size, fits }) => {
  const base = CATALOGUE.models[1];
  const b = base?.builds[0];
  if (!base || !b) throw new Error("No single-build fixture");
  for (const device of ["laptop", "Test Book Pro"]) {
    const facts = laptopFacts({
      ...b,
      laptopInches: 16,
      laptopSource: { ...makerPage, checked: size },
      card: {
        opens: null,
        laptopAccess: null,
        laptopFits: { value: { inches: 16, device }, source: { ...makerPage, checked: fits } },
        zips: [],
        maxLoad: null,
        hipBelt: null,
        loadLifters: null,
        frameSheet: null,
        bottlePockets: null,
        hiddenPocket: null,
        luggagePassThrough: null,
      },
    });
    expect(facts.map(({ credits }) => credits.map(({ source }) => source))).toEqual([
      [{ ...makerPage, checked: "2026-12-10" }],
    ]);
  }
});
