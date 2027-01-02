// @vitest-environment node
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PublicModel } from "@cj/schema";
import { build } from "vite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { BROTLI_EDGE_MARGIN_BYTES } from "../../../packages/checks/src/edge.ts";
import {
  AIRLINE_SUMMARY_LIMIT,
  compressed,
  largestPassingSize,
  loadRouteBudgets,
} from "../../../packages/checks/src/route-budgets.ts";
import * as everyBag from "../build/every-bag.ts";
import { postOf } from "../build/journal.ts";
import { CARDS_IN_HTML, fabricLists, isBackpack } from "../build/later-cards.ts";
import * as inputs from "../build/load-site.ts";
import { contentPages, loadContent } from "../build/notes.ts";
import { CSS_BUDGET_BYTES } from "../build/site.ts";
import { loadRenderer } from "../build/static-site.ts";
import { backpackFallbacks, versionId } from "../src/routes.ts";
import config, { siteOptions } from "../vite.config.ts";
import { shareDrawings } from "./share-drawings.ts";
import { sitePlugins } from "./site-plugins.ts";

// Cloudflare's edge Brotli output varies by ~80 B; keep at least 150 B under the 18,000 B learn budget.
const EDGE_MARGIN_LIMIT = 17_850;

const root = join(import.meta.dirname, "..");
let dir = "";
let outDir = "";
let spy: ReturnType<typeof vi.spyOn> | undefined;
let checked: ReturnType<typeof vi.spyOn> | undefined;
let left: ReadonlySet<string> = new Set();
let real: ReturnType<typeof inputs.loadSite> | undefined;
// Every build here has the same bags, so the same drawings. They are read and checked but not redrawn for download:
// nothing here measures a drawing's file, and `drawings.test.ts` checks each one the site serves.
const drawings = shareDrawings();

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "fabrics-budget-"));
  outDir = join(dir, "client");
  const original = inputs.loadSite;
  // Enable the real menu and stylesheet without publishing a synthetic route or needing its sharing card.
  spy = vi.spyOn(inputs, "loadSite").mockImplementation((...args) => {
    const site = original(...args);
    real ??= site;
    // The builds of made-up lists are measured on their lists alone, so of the bags' own pages they keep one, whose
    // scripts the security headers must name.
    left = new Set();
    if (args[0].exporter !== siteOptions.exporter) {
      const [, ...others] = site.pages.filter(({ page }) => page.kind === "bag");
      left = new Set(others.map(({ file }) => file));
      site.pages = site.pages.filter(({ file }) => !left.has(file));
    }
    if (!site.journal.posts.length) {
      site.journal.posts.push(
        postOf({
          slug: "example-post",
          title: "Example",
          date: "2026-12-23",
          description: "Example post.",
          body: "Text.",
        }),
      );
    }
    return site;
  });
  // Each bag's page left out above is stood in for by what the check looks for on one, so a link to any other missing page
  // still stops the build.
  const problemsOf = everyBag.everyBagProblems;
  checked = vi.spyOn(everyBag, "everyBagProblems").mockImplementation((files, models, others) => {
    const standIns = models.flatMap(({ slug, builds }) => {
      const file = `bags/${slug}.html`;
      if (!left.has(file)) return [];
      const places = ["reviews", ...builds.map((build) => versionId(build.slug))].map((id) => `<i id="${id}"></i>`);
      return [[file, `<a href="/"></a><p class="lede">${builds.length} versions ${places.join("")}`] as const];
    });
    return problemsOf(new Map([...files, ...standIns]), models, others);
  });
  await build({ ...config, root, configFile: false, logLevel: "error", build: { ...config.build, outDir } });
}, 60_000);

afterAll(() => {
  spy?.mockRestore();
  checked?.mockRestore();
  drawings.mockRestore();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

it("keeps /fabrics within the learn budget with Journal in both menus", () => {
  const result = loadRouteBudgets(join(root, "../.."));
  if (!result.ok) throw new Error(result.problems.join("\n"));
  const learn = result.budgets.routeTypes.learn;
  if (!learn) throw new Error("missing learn budget");
  const html = readFileSync(join(outDir, "fabrics.html"), "utf8");
  expect(html.match(/href="\/journal"/g)).toHaveLength(2);
  const { gzip, brotli } = compressed(html);
  expect(Math.max(gzip, brotli)).toBeLessThanOrEqual(largestPassingSize(learn));
});

it("keeps /fabrics at most 17,850 B in gzip and Brotli with Journal in both menus", () => {
  const html = readFileSync(join(outDir, "fabrics.html"), "utf8");
  expect(html.match(/href="\/journal"/g)).toHaveLength(2);
  const { gzip, brotli } = compressed(html);
  // compressed() already adds the edge margin to Brotli; the limit is on the built bytes.
  const built = brotli - BROTLI_EDGE_MARGIN_BYTES;
  expect(Math.max(gzip, built), `gzip ${gzip} B, built brotli ${built} B`).toBeLessThanOrEqual(EDGE_MARGIN_LIMIT);
});

it("keeps /fabrics/ultra at most 17,850 B in gzip and Brotli with Journal in both menus", () => {
  const html = readFileSync(join(outDir, "fabrics/ultra.html"), "utf8");
  expect(html.match(/href="\/journal"/g)).toHaveLength(2);
  const { gzip, brotli } = compressed(html);
  // compressed() already adds the edge margin to Brotli; the limit is on the built bytes.
  const built = brotli - BROTLI_EDGE_MARGIN_BYTES;
  expect(Math.max(gzip, built), `gzip ${gzip} B, built brotli ${built} B`).toBeLessThanOrEqual(EDGE_MARGIN_LIMIT);
});

// Reuse this production build so the extra asset budgets do not require a second catalogue export.
it("keeps both airline downloads and all four parts of the bag stylesheet within budget", () => {
  const assets = join(outDir, "assets");
  const asset = (prefix: string) => {
    const names = readdirSync(assets).filter((name) => name.startsWith(prefix));
    expect(names).toHaveLength(1);
    return readFileSync(join(assets, names[0] as string), "utf8");
  };
  const summary = asset("summary-");
  const rules = asset("rules-");
  const styles = [
    readFileSync(join(dir, "client.sheets", "bag.css"), "utf8"),
    asset("viewer-"),
    JSON.parse(summary).css as string,
    JSON.parse(rules).css as string,
  ].map(compressed);
  for (const encoding of ["gzip", "brotli"] as const) {
    expect(styles.reduce((sum, s) => sum + s[encoding], 0)).toBeLessThanOrEqual(10000);
    expect(compressed(summary)[encoding]).toBeLessThanOrEqual(AIRLINE_SUMMARY_LIMIT);
    expect(compressed(rules)[encoding]).toBeLessThanOrEqual(17000);
  }
});

// A script that named the summary would change whenever it does, and every reader would download it again.
it("names the airline summary and its digest on the pages that read it, not in a script", () => {
  const [file = ""] = readdirSync(join(outDir, "assets")).filter((name) => name.startsWith("summary-"));
  const digest = createHash("sha256")
    .update(readFileSync(join(outDir, "assets", file)))
    .digest("base64");
  const [bag = ""] = readdirSync(join(outDir, "bags")).filter((name) => name.endsWith(".html"));
  for (const page of [join("bags", bag), "backpacks.html"])
    expect(readFileSync(join(outDir, page), "utf8")).toContain(
      `data-summary="/assets/${file}" data-sri="sha256-${digest}"`,
    );
  for (const script of readdirSync(join(outDir, "assets")).filter((name) => name.endsWith(".js")))
    expect(readFileSync(join(outDir, "assets", script), "utf8")).not.toContain(file);
});

// The test uses 500 bags to check how the makers' page grows. The made-up bags repeat the real makers' ranges with new
// names and more collaborations. Longer names keep the cost per bag at least as high as for the real bags.
it("keeps /sources/makers within its budget at 500 bags, and lists each under every maker of it", async () => {
  const result = loadRouteBudgets(join(root, "../.."));
  if (!result.ok) throw new Error(result.problems.join("\n"));
  const budget = result.budgets.routeTypes.site;
  if (!real || !budget) throw new Error("the real site was not built first, or it has no budget");
  const { catalogue } = real;
  let seed = 1;
  const pick = (from: ArrayLike<string>): string => {
    seed = (seed * 48_271) % 2_147_483_647;
    return from[seed % from.length] ?? "";
  };
  const coined = (syllables: number) =>
    Array.from({ length: syllables }, () => pick("bcdfghklmnprstvwz") + pick("aeiou") + pick("lnrst"))
      .join("")
      .replace(/^./, (first) => first.toUpperCase());
  const words = new Map<string, string>();
  const renamed = (key: string, syllables: number): string => {
    const word = words.get(key) ?? coined(syllables);
    words.set(key, word);
    return word;
  };
  const published = catalogue.models.length;
  const models = Array.from({ length: 500 - published }, (_, n): PublicModel => {
    const base = catalogue.models[n % published];
    if (!base) throw new Error("no bags");
    const maker = `${Math.floor(n / published)} ${base.brand}`;
    const brand = renamed(maker, 3);
    const name = base.name.replace(/[A-Za-z]{3,}/g, (word) => renamed(`${maker} ${word}`, 4));
    const slug =
      `${brand} ${name}`
        .toLowerCase()
        .match(/[a-z0-9]+/g)
        ?.join("-") ?? "";
    return { ...base, brand, name, slug, ...(n % 10 === 0 && { collab: renamed(`partner ${n % 50}`, 3) }) };
  });
  const all = [...catalogue.models, ...models];
  const page = contentPages(loadContent(join(root, "../../content/materials")), { models: all, listing: all }).find(
    ({ file }) => file === "sources/makers.html",
  );
  if (!page) throw new Error("no makers page");
  const { render } = await loadRenderer(`${root}/`);
  const list = /<ul class="?makers"?>.*?<\/ul>/s;
  const full = list.exec(render(page.page))?.[0] ?? "";
  const pairs = new Set(all.flatMap((m) => [m.brand, m.collab].filter(Boolean).map((maker) => `${maker} ${m.slug}`)));
  expect(pairs.size).toBeGreaterThan(500);
  expect(full.match(/<a /g)).toHaveLength(pairs.size);

  const built = readFileSync(join(outDir, page.file), "utf8");
  expect(built).toMatch(list);
  const size = (html: string) => Math.max(...Object.values(compressed(html)));
  const now = size(built);
  // With 500 real bags there is nothing to add, and the built page is the one to measure.
  const at500 = models.length > 0 ? size(built.replace(list, () => full)) : now;
  const realBags = now - size(built.replace(list, ""));
  // Each side is a cost per bag times both counts, so nothing is divided or rounded.
  expect((at500 - now) * published, "a made-up bag costs less than a real one").toBeGreaterThanOrEqual(
    realBags * models.length,
  );
  expect(at500).toBeLessThanOrEqual(largestPassingSize(budget));
}, 60_000);

/**
 * The two real backpacks outside UHMWPE that add the most to a list: each one's card as built, with the sizes its
 * drawings are given in it, compressed.
 */
function heaviest(): string[] {
  if (!real) throw new Error("the real site was not built first");
  const { catalogue } = real;
  const all = catalogue.models.filter(isBackpack);
  const listed = new Set(fabricLists(catalogue.models)[0]?.models.map(({ slug }) => slug));
  const cards = new Map(
    ["", ...backpackFallbacks(all.length)]
      .filter((part) => part !== "compare")
      .flatMap((part) => {
        const html = readFileSync(join(outDir, `${join("backpacks", part)}.html`), "utf8");
        const list = html.slice(html.indexOf('<ol class="cards"'));
        return list
          .split(/(?=<li class="card")/)
          .slice(1)
          .map((card) => [/^<li class="card" id="bag-([^"]+)"/.exec(card)?.[1], card.split("</ol>")[0] ?? ""]);
      }),
  );
  const added = all
    .filter(({ slug }) => !listed.has(slug))
    .map((model) => {
      const card = cards.get(model.slug);
      if (!card) throw new Error(`${model.slug}: no card on the built backpacks pages`);
      return { slug: model.slug, size: compressed(card).gzip };
    })
    .sort((a, b) => b.size - a.size)
    .slice(0, 2)
    .map(({ slug }) => slug);
  if (added.length < 2) throw new Error("no backpack left to add");
  return added;
}

// The build stops when a whole sheet is over the limit as it measures them; the sheet is held here to the size check's
// own measure, which is stricter.
it.each([
  [CARDS_IN_HTML - 2, "fabric-list"],
  [CARDS_IN_HTML - 1, "fabric-list"],
  [CARDS_IN_HTML, "fabric-list"],
  [CARDS_IN_HTML + 1, "large-list"],
  [2 * CARDS_IN_HTML, "large-list"],
])(
  "builds with %i UHMWPE backpacks, the heaviest added first, on pages of 20 with the %s sheet",
  async (total, sheet) => {
    const base = join(dir, `uhmwpe-${total}`);
    mkdirSync(base);
    // The settings go in a file of this build's own. Set for the whole process, they would change under the next test's
    // build when this one runs past its limit and ends late.
    const exporter = join(base, "export.ts");
    const settings = { UHMWPE_TOTAL: String(total), UHMWPE_ADD: heaviest().join(",") };
    writeFileSync(
      exporter,
      `Object.assign(process.env, ${JSON.stringify(settings)});
await import(${JSON.stringify(join(root, "test/uhmwpe-export.ts"))});
`,
    );
    const { sharing: _, ...options } = siteOptions;
    await build({
      ...config,
      root,
      configFile: false,
      logLevel: "error",
      plugins: sitePlugins({ ...options, exporter }),
      build: { ...config.build, outDir: join(base, "client") },
    });
    const css = readFileSync(join(base, `client.sheets/${sheet}.css`), "utf8");
    expect(Math.max(...Object.values(compressed(css)))).toBeLessThanOrEqual(CSS_BUDGET_BYTES);
    const cards = ["", ...backpackFallbacks(total)]
      .filter((part) => part !== "compare")
      .map((part) => {
        const html = readFileSync(join(base, "client", `${join("backpacks/uhmwpe", part)}.html`), "utf8");
        expect(html).toContain(`<style>${css}</style>`);
        return html.match(/<li class="card"/g)?.length;
      });
    expect(cards).toEqual(Array.from({ length: Math.ceil(total / 20) }, (_, i) => Math.min(20, total - 20 * i)));
  },
  60_000,
);
