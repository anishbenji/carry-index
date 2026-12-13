import type { PublicCatalogue } from "@cj/schema";
import type { Document, Element } from "happy-dom";
import { Window } from "happy-dom";
import { afterAll, beforeAll, expect, test } from "vitest";
import { checklistRows } from "../src/card-facts.ts";
import { versionName } from "../src/view.ts";
import checklistCredits from "./card-checklist-credits.ts";
import checklistEdits from "./card-edits-checklist.ts";
import specEdits from "./card-edits-specs.ts";
import baseline from "./card-original-citations.ts";
import sourcedSpecs from "./card-sourced-specs.ts";

type Source = { href: string; name: string };

interface Fact {
  row: string;
  text: string;
  urls: readonly string[];
  creditLabel?: string;
  imperial?: string;
}

interface RetainedCopy {
  section: string;
  text: string;
  urls: readonly string[];
  listing?: boolean | readonly string[];
  exactCopy?: boolean;
  sourceNote?: string;
}

interface Edit {
  id: string;
  bag: string;
  versions: Record<string, readonly Fact[]>;
  copy?: RetainedCopy;
  exactFacts?: boolean;
  cut?: Pick<RetainedCopy, "section" | "text" | "urls">;
}

const edits: readonly Edit[] = [
  ...checklistEdits,
  ...specEdits,
  ...sourcedSpecs.map((source) => ({ id: "#143", exactFacts: true, ...source })),
];
const checklistByBag: Record<string, Record<string, Record<string, string[]>>> = checklistCredits;
const reviewSection: Record<string, string> = {
  maker: ".maker-says li",
  for: ".pc.for li",
  against: ".pc.against li",
  pitch: ".pitch",
};
const comparableSpecs: readonly string[] = ["Opening", "Laptop", "Zips", "Maker’s maximum load"];

function one(doc: Document, selector: string) {
  const matches = doc.querySelectorAll(selector);
  const el = matches[0];
  if (!el || matches.length !== 1) throw new Error(`Expected one ${selector}, got ${matches.length}`);
  return el;
}
function readCard(el: Element) {
  const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
  const sources = (scope: Element) =>
    [...scope.querySelectorAll("a[href]")].map((a) => ({
      href: a.getAttribute("href") ?? "",
      name: a.getAttribute("aria-label") ?? "",
    }));
  const value = (at: Element, hide: string) => {
    const copy = at.cloneNode(true) as Element;
    for (const node of copy.querySelectorAll(hide)) node.remove();
    return normalize(copy.textContent ?? "");
  };
  const titles = new Map(
    [...el.querySelectorAll(".bsw label")].map((label) => [
      label.querySelector("input")?.value,
      normalize(label.textContent ?? ""),
    ]),
  );
  return {
    panes: Object.fromEntries(
      [...el.querySelectorAll(".bp")].map((pane) => [
        titles.get(pane.getAttribute("data-bp") ?? "") ?? "only",
        [...pane.querySelectorAll(".specs > div")].flatMap((row) => {
          const term = row.querySelector("dt");
          const description = row.querySelector("dd");
          if (!term || !description) return [];
          const segment = (unit: "i" | "m") => value(description, `.sub:has(a), .u-${unit}`);
          const entries: { text: string; credits: ReturnType<typeof sources> }[] = [];
          let words = "";
          for (const node of description.childNodes) {
            if (node.nodeType === node.ELEMENT_NODE && (node as Element).matches(".sub:has(a)")) {
              entries.push({ text: normalize(words).replace(/^· /, ""), credits: sources(node as Element) });
              words = "";
            } else words += node.textContent ?? "";
          }
          return [
            {
              label: normalize(term.textContent ?? ""),
              metric: segment("i"),
              imperial: segment("m"),
              credits: sources(description),
              checklist: Boolean(row.closest(".card-checklist")),
              entries,
            },
          ];
        }),
      ]),
    ),
    copy: Object.fromEntries(
      Object.entries(reviewSection).map(([section, selector]) => [
        section,
        [...el.querySelectorAll(selector)].map((line) => ({
          text: value(line, ".sup, .pitch-by"),
          note: normalize(line.textContent ?? ""),
          credits: sources(line),
        })),
      ]),
    ),
  };
}

type BuiltCard = ReturnType<typeof readCard>;

const hrefs = (links: readonly Source[]) => links.map(({ href }) => href);
const normalized = (text: string) => text.replace(/[‘’]/g, "'").toLowerCase();

function checkCopy(edit: Edit, bag: BuiltCard, listing: BuiltCard) {
  const copy = edit.copy;
  if (!copy) return;
  const hasCopy = (line: { text: string }) =>
    copy.exactCopy ? line.text === copy.text : normalized(line.text).includes(normalized(copy.text));
  const context = `${edit.id} ${edit.bag} ${copy.section}`;
  const line = bag.copy[copy.section]?.find(hasCopy);
  expect(line, context).toBeDefined();
  expect(hrefs(line?.credits ?? []), context).toEqual(expect.arrayContaining([...copy.urls]));
  if (copy.sourceNote) expect(line?.note, context).toContain(copy.sourceNote);
  if (copy.listing === true) {
    const shown = listing.copy[copy.section]?.find(hasCopy);
    expect(shown, context).toBeDefined();
  } else if (copy.listing) {
    expect(
      listing.copy[copy.section]?.map(({ text }) => text),
      context,
    ).toEqual(copy.listing);
  }
}

function checkEdit(edit: Edit, bag: BuiltCard, listing: BuiltCard) {
  for (const [version, needs] of Object.entries(edit.versions)) {
    const listingRows = listing.panes[version];
    const bagRows = bag.panes[version];
    expect(listingRows, `${edit.id} ${edit.bag} listing ${version}`).toBeDefined();
    expect(bagRows, `${edit.id} ${edit.bag} bag page ${version}`).toBeDefined();
    for (const fact of needs) {
      for (const [surface, rows] of [
        ["listing", listingRows],
        ["bag", bagRows],
      ] as const) {
        const context = `${edit.id} ${edit.bag} ${version} ${surface} ${fact.row}: ${fact.text}`;
        const row = rows?.find(({ label }) => label === fact.row);
        if (edit.exactFacts) {
          expect(row, context).toMatchObject({ metric: fact.text, imperial: fact.imperial ?? fact.text });
        } else {
          expect(normalized(row?.metric ?? ""), context).toContain(normalized(fact.text));
          expect(normalized(row?.imperial ?? ""), context).toContain(normalized(fact.imperial ?? fact.text));
        }
        if (surface === "listing" && fact.row !== "Fabric") continue;
        const credits =
          fact.row === "Zips"
            ? row?.entries.find(({ text }) => normalized(text) === normalized(fact.text))?.credits
            : row?.credits.filter(({ name }) => !fact.creditLabel || name.includes(`${fact.creditLabel} source for`));
        if (edit.exactFacts) {
          expect(hrefs(credits ?? []), context).toEqual(fact.urls);
        } else {
          expect(hrefs(credits ?? []), context).toEqual(expect.arrayContaining([...fact.urls]));
        }
      }
    }
  }
  checkCopy(edit, bag, listing);
  if (edit.cut) {
    const { section, text, urls } = edit.cut;
    for (const [surface, card] of [
      ["listing", listing],
      ["bag", bag],
    ] as const) {
      expect(
        card.copy[section]?.map((line) => line.text),
        `${edit.id} ${surface}`,
      ).not.toContain(text);
    }
    const credits = [...Object.values(bag.copy).flat(), ...Object.values(bag.panes).flat()].flatMap(({ credits }) =>
      hrefs(credits),
    );
    expect(credits, `${edit.id} original bag-page sources`).toEqual(expect.arrayContaining([...urls]));
  }
}

export function approvedCardTests(build: () => Promise<{ sources: Map<string, string>; catalogue: PublicCatalogue }>) {
  const win = new Window();
  let page: Document;
  const bags = new Map<string, Document>();
  let catalogue: PublicCatalogue;
  beforeAll(async () => {
    const built = await build();
    catalogue = built.catalogue;
    const parse = (file: string) => new win.DOMParser().parseFromString(built.sources.get(file) ?? "", "text/html");
    page = parse("uhmwpe-backpacks.html");
    for (const model of catalogue.models) bags.set(model.slug, parse(`bags/${model.slug}.html`));
  }, 30000);
  afterAll(() => win.close());
  function bagPage(slug: string) {
    const doc = bags.get(slug);
    if (!doc) throw new Error(`Missing bag page for ${slug}`);
    return doc;
  }
  test("the built cards preserve each task 112 edit's facts and sources in its version and surface", () => {
    const byBag = new Map<string, Edit[]>();
    for (const edit of edits) {
      const group = byBag.get(edit.bag) ?? [];
      group.push(edit);
      byBag.set(edit.bag, group);
    }
    for (const { slug } of catalogue.listing) if (!byBag.has(slug)) byBag.set(slug, []);
    const listing = new Map<string, BuiltCard>();
    for (const { slug, builds } of catalogue.listing) {
      const card = readCard(one(page, `#packs #bag-${slug}`));
      listing.set(slug, card);
      for (const build of builds) {
        const version = builds.length === 1 ? "only" : versionName(build);
        const rows = card.panes[version];
        expect(rows, `${slug} ${version}`).toBeDefined();
        for (const { label, text } of checklistRows(build)) {
          expect(
            rows?.find((row) => row.label === label),
            `${slug} ${version} ${label}`,
          ).toMatchObject({ metric: text, imperial: text });
        }
      }
      const tableOpening = one(page, `#table tr[data-model="${slug}"] td:last-child`);
      for (const rows of Object.values(card.panes)) {
        const opening = rows.find(({ label }) => label === "Opening")?.metric.replace(/ unverified$/, "");
        if (opening) expect(tableOpening.textContent.replace(/\s+/g, " ").trim(), slug).toContain(opening);
      }
    }

    for (const [slug, bagEdits] of byBag) {
      const card = listing.get(slug);
      if (!card) throw new Error(`Missing listing card for ${slug}`);

      const bag = readCard(one(bagPage(slug), ".spec-sheet > .card"));
      for (const edit of bagEdits) checkEdit(edit, bag, card);
      for (const [version, listingRows] of Object.entries(card.panes)) {
        const bagRows = bag.panes[version];
        const expected = checklistByBag[slug]?.[version] ?? {};
        // The exact labels and scoped credits are a tripwire for source-data changes.
        for (const [surface, rows] of [
          ["listing", listingRows],
          ["bag", bagRows],
        ] as const) {
          expect(
            rows
              ?.filter(({ checklist }) => checklist)
              .map(({ label }) => label)
              .sort((a, b) => a.localeCompare(b)),
            `${slug} ${version} ${surface} checklist`,
          ).toEqual(Object.keys(expected).sort((a, b) => a.localeCompare(b)));
        }
        for (const row of listingRows.filter(({ checklist, label }) => checklist || comparableSpecs.includes(label))) {
          const context = `${slug} ${version} ${row.label}`;
          const equivalent = bagRows?.find(({ label }) => label === row.label);
          expect(equivalent, context).toMatchObject({ metric: row.metric, imperial: row.imperial });
          expect(row.credits, context).toEqual([]);
          const urls = expected[row.label];
          if (urls) expect(hrefs(equivalent?.credits ?? []), context).toEqual(urls);
          if (row.label === "Zips") {
            expect(
              equivalent?.entries.map(({ text }) => text),
              context,
            ).toEqual(row.metric.split(" · "));
            for (const entry of equivalent?.entries ?? []) {
              expect(
                entry.credits.some(({ name }) => name.includes("zips source for")),
                context,
              ).toBe(true);
            }
          }
          if (row.label === "Maker’s maximum load") {
            expect(
              equivalent?.credits.some(({ name }) => name.includes("maximum load source for")),
              context,
            ).toBe(true);
          }
        }
      }
    }
  });

  test("C4 needs the complete zip sizes and a credit in each CT21 Lite pane", () => {
    const edit = edits.find(({ id }) => id === "C4");
    if (!edit) throw new Error("Missing zip dependency");

    const listing = readCard(one(page, `#packs #bag-${edit.bag}`));

    const original = readCard(one(bagPage(edit.bag), ".spec-sheet > .card"));
    for (const version of Object.keys(edit.versions)) {
      const bag = structuredClone(original);
      const zip = bag.panes[version]?.find(({ label }) => label === "Zips")?.entries[0];
      if (!zip) throw new Error(`Missing Zips in ${version}`);
      zip.credits = [];
      expect(() => checkEdit(edit, bag, listing)).toThrow(`C4 ${edit.bag} ${version} bag Zips`);

      const card = structuredClone(listing);
      const row = card.panes[version]?.find(({ label }) => label === "Zips");
      if (!row) throw new Error(`Missing Zips in ${version}`);
      row.metric = row.metric.replace(", #8RC and #5RC", "");
      expect(() => checkEdit(edit, original, card)).toThrow(`C4 ${edit.bag} ${version} listing Zips`);
    }
  });

  const pitchAttributions: Record<string, string> = {
    "alpaka-momentum-backpack": "From ALPAKA’s product page",
    "aer-city-pack-2": "From Aer’s product page",
    "aer-city-pack-pro-2-20l": "From Aer’s product page",
    "aer-city-pack-pro-2-24l": "From Aer’s product page",
    "aer-travel-pack-4-28l": "From Aer’s product page",
    "aer-travel-pack-4-35l": "From Aer’s product page",
    "ctactical-ct15-lite": "From Ctactical’s product page",
    "ctactical-ct15-plus": "From Ctactical’s product page",
    "ctactical-ct21-lite": "From Ctactical’s product page",
    "ctactical-ct21-plus": "From Ctactical’s product page",
    "db-weigh-lighter-hugger-30l": "From Db Journey’s product page",
    "evergoods-civic-travel-bag-26l": "From the Evergoods product page",
    "matador-edx": "From Carryology",
    "tortuga-superlite-backpack": "From Tortuga’s product page",
    "tortuga-superlite-daily": "From Tortuga’s product page",
    "ula-cicada-22l": "From ULA Equipment’s product page",
    "ula-dragonfly-30l": "From ULA Equipment’s product page",
    "ula-dragonfly-36l": "From ULA Equipment’s product page",
  };

  test("pitch attribution cases cover every real bag page", () => {
    const slugs = [...page.querySelectorAll("#packs .card")].map((card) => card.id.slice(4));
    expect(slugs.sort((a, b) => a.localeCompare(b))).toEqual(
      Object.keys(pitchAttributions).sort((a, b) => a.localeCompare(b)),
    );
  });

  for (const [slug, attribution] of Object.entries(pitchAttributions)) {
    test(`pitch attribution on ${slug}`, () => {
      const by = one(bagPage(slug), ".spec-sheet .pitch-by");
      const link = by.querySelector("a");
      expect(link?.textContent.trim()).toBe(attribution);
      expect(link?.getAttribute("aria-label")).toContain(`${attribution} for the `);
    });
  }
  test("each original listing or bag-card citation remains on the bag page in its scope", () => {
    for (const [bag, groups] of Object.entries(baseline)) {
      const links = bagPage(bag).querySelectorAll(".specs a.ext, .reviews a.ext, .bag-refs a.ext, .pitch a.ext");
      const actual = [...links].map((link) => ({
        href: link.getAttribute("href"),
        version: link.closest("[data-bp]")?.getAttribute("data-bp") ?? "*",
        unit: link.closest(".u-m") ? "m" : link.closest(".u-i") ? "i" : "*",
      }));
      for (const [scope, urls] of Object.entries(groups)) {
        const [version, unit] = scope.split(":");
        const inScope = actual.filter(
          (link) => [version, "*"].includes(link.version) && [unit, "*"].includes(link.unit),
        );
        expect(
          inScope.map(({ href }) => href),
          `${bag}, original pane and units ${scope}`,
        ).toEqual(expect.arrayContaining(urls));
      }
    }
  });
}
