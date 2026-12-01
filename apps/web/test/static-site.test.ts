// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { baseAlignCss, loadDrawings } from "../build/drawings.ts";
import { staticSite } from "../build/static-site.ts";
import { listingStylesheet } from "../src/build-switch.ts";
import { pagePath } from "../src/content-routes.ts";
import { DRAWINGS, drawingFile } from "../src/drawings.ts";
import { formatDate } from "../src/listing-view.ts";

const app = fileURLToPath(new URL("../", import.meta.url));
const repo = fileURLToPath(new URL("../../../", import.meta.url));
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Hook = (this: unknown, ...args: unknown[]) => unknown;
type Bundle = Record<
  string,
  { type: "asset"; fileName: string; source: string; names?: string[] } | { type: "chunk"; code: string }
>;

/** The plugin after its build-start step, with a stand-in context that records emitted files. */
async function started(allowedScripts?: readonly string[]) {
  const out = mkdtempSync(join(tmpdir(), "cj-static-site-"));
  dirs.push(out);
  const plugin = staticSite({
    root: app,
    exporter: `${repo}packages/pipeline/src/cli/export.ts`,
    headers: `${app}public/_headers`,
    repo,
    ...(allowedScripts ? { allowedScripts } : {}),
    notes: `${repo}content/materials`,
  });
  const emitted: string[] = [];
  const sources = new Map<string, string>();
  const context = {
    addWatchFile() {},
    emitFile(file: { fileName: string; source?: string }) {
      emitted.push(file.fileName);
      if (typeof file.source === "string") sources.set(file.fileName, file.source);
    },
    error(message: string): never {
      throw new Error(message);
    },
  };
  (plugin.configResolved as Hook).call(context, { root: app, build: { outDir: join(out, "client") } });
  await (plugin.buildStart as Hook).call(context);
  const generate = (bundle: Bundle) => (plugin.generateBundle as Hook).call(context, {}, bundle);
  return { emitted, sources, generate };
}

const sheet = { type: "asset" as const, fileName: "assets/styles-AbCdEfGh.css", source: "p{margin:0}" };

describe("staticSite", () => {
  it("refuses a bundle with any script chunk: the site ships no script (N2 JavaScript budgets)", async () => {
    const { emitted, generate } = await started();
    const bundle: Bundle = { [sheet.fileName]: sheet, "assets/main-AbCdEfGh.js": { type: "chunk", code: "go();\n" } };
    expect(() => generate(bundle)).toThrow(/ships no script/);
    expect(emitted).toEqual([]);
  }, 30_000);

  it("emits the pages, _headers and _redirects for a stylesheet-only bundle (positive control)", async () => {
    const { emitted, generate } = await started();
    const bundle: Bundle = { [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } };
    generate(bundle);
    expect(Object.keys(bundle)).toEqual([]);
    expect(emitted).toContain("uhmwpe-backpacks.html");
    expect(emitted).toContain("404.html");
    expect(emitted.some((file) => /^bags\/[a-z0-9-]+\.html$/.test(file))).toBe(true);
    expect(emitted).toContain("_headers");
    expect(emitted).toContain("_redirects");
    for (const file of ["fabrics.html", "fabrics/ultra.html", "fabrics/compare.html", "glossary.html", "about.html"]) {
      expect(emitted).toContain(file);
    }
    expect(emitted).toContain("sources.html");
    expect(emitted).toContain("sitemap.xml");
    expect(emitted).toContain("robots.txt");
  }, 30_000);

  it("puts the boot snippet and the controls module on every page when the controls script is built", async () => {
    const { sources, generate } = await started(["controls", "listing"]);
    const controls = "assets/controls-AbCdEfGh.js";
    const bundle: Bundle = {
      [sheet.fileName]: sheet,
      [controls]: { type: "chunk", code: "go();\n" },
      "assets/listing-AbCdEfGh.js": { type: "chunk", code: "list();\n" },
    };
    generate(bundle);
    expect(new Set(Object.keys(bundle))).toEqual(new Set([controls, "assets/listing-AbCdEfGh.js"]));
    for (const page of ["uhmwpe-backpacks.html", "404.html"]) {
      const html = sources.get(page) ?? "";
      expect(
        [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]),
        page,
      ).toEqual(["<script>", `<script type="module" src="/${controls}">`]);
    }
    expect(sources.get("_headers")).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/]+={0,2}';/);
  }, 30_000);

  it("keeps the one hashed font file, preloads it on every page and allows same-origin fonts (ADR-0050)", async () => {
    const { sources, generate } = await started();
    const font = "assets/archivo-latin-AbCd_9-z.woff2";
    const bundle: Bundle = { [sheet.fileName]: sheet, [font]: { type: "asset", fileName: font, source: "wOF2" } };
    generate(bundle);
    // The font stays in the bundle at its hashed path (the immutable cache rule covers /assets/); the sheet is inlined.
    expect(Object.keys(bundle)).toEqual([font]);
    for (const page of ["uhmwpe-backpacks.html", "fabrics/ultra.html", "404.html"]) {
      expect(sources.get(page), page).toContain(
        `<link rel="preload" as="font" type="font/woff2" href="/${font}" crossorigin>`,
      );
    }
    expect(sources.get("_headers")).toContain("; font-src 'self';");
  }, 30_000);

  it("ships no font and no font-src without a font file, and refuses a second font file", async () => {
    const none = await started();
    none.generate({ [sheet.fileName]: sheet });
    expect(none.sources.get("_headers")).not.toContain("font-src");
    expect(none.sources.get("404.html")).not.toContain("preload");

    const two = await started();
    const fonts = ["assets/a-AbCdEfGh.woff2", "assets/b-AbCdEfGh.woff2"];
    const bundle: Bundle = { [sheet.fileName]: sheet };
    for (const font of fonts) bundle[font] = { type: "asset", fileName: font, source: "wOF2" };
    expect(() => two.generate(bundle)).toThrow(/one font file/);
    expect(two.emitted).toEqual([]);
  }, 60_000);

  it("shows every Updated date as <time>, and gives the sitemap those data dates, whatever the day", async () => {
    const { sources, generate } = await started();
    const build = (day: string) => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(day) });
      try {
        generate({ [sheet.fileName]: { ...sheet } });
        return new Map(sources);
      } finally {
        vi.useRealTimers();
      }
    };
    const first = build("2030-01-01T00:00:00Z");
    const later = build("2031-06-15T12:00:00Z");
    expect(later.get("sitemap.xml")).toBe(first.get("sitemap.xml"));

    // Each page that shows an updated date: its one <time> after "Updated", and the same day in the sitemap.
    const shown = new Map<string, string>();
    for (const [file, html] of first) {
      if (!file.endsWith(".html")) continue;
      expect(html, file).not.toMatch(/Rev [A-Z]{1,3}\b/);
      const updated = [...html.matchAll(/Updated (?:<!--[^>]*-->)*(<time datetime="([^"]*)">([^<]*)<\/time>)?/g)];
      for (const [, time, iso, label] of updated) {
        expect(time, file).toBeDefined();
        expect(label, file).toBe(formatDate(iso ?? ""));
        const path = pagePath(file);
        shown.set(`https://carryjournal.com${path}`, iso ?? "");
      }
    }
    const entries = [...(first.get("sitemap.xml") ?? "").matchAll(/<url>(.*?)<\/url>/g)].map((m) => m[1] ?? "");
    const dated = new Map<string, string>();
    for (const entry of entries) {
      const match = /^<loc>([^<]*)<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?$/.exec(entry);
      expect(match, entry).not.toBeNull();
      if (match?.[2] !== undefined) dated.set(match[1] ?? "", match[2]);
    }
    // The listing and the eleven fabric notes pages; bag, about and sources pages have no date of their own.
    expect(shown.size).toBe(12);
    expect(dated).toEqual(shown);
    expect(entries.length).toBeGreaterThan(dated.size);
  }, 30_000);

  it("fails when the controls script is allowed but was not built", async () => {
    const { generate } = await started(["controls"]);
    expect(() => generate({ [sheet.fileName]: sheet })).toThrow(/controls script was not built/);
  }, 30_000);

  it("inlines the listing sheet into the listing and bag pages and the shared sheet into the others", async () => {
    const { emitted, sources, generate } = await started();
    const listingSheet = {
      type: "asset" as const,
      fileName: "assets/styles-listing-AbCdEfGh.css",
      source: "p{margin:0}.card{margin:1px}",
      names: ["styles-listing.css"],
    };
    generate({ [sheet.fileName]: sheet, [listingSheet.fileName]: listingSheet });
    // The listing sheet carries the build switch rules the build writes (src/build-switch.ts) and the drawings' base
    // alignment rules (build/drawings.ts).
    // The drawings the build emitted are the ones the catalogue approved; load the same ones for the expected rules.
    const view = { front: "front", side: "side", back: "back", iso: "three-quarter" } as const;
    const approved = Object.entries(DRAWINGS).map(([slug, code]) => ({
      slug,
      drawings: (["front", "side", "back", "iso"] as const)
        .filter((v) => emitted.includes(drawingFile(code, v)))
        .map((v) => ({ view: view[v], file: drawingFile(code, v) })),
    }));
    const drawingRules = baseAlignCss(loadDrawings(repo, approved).sets);
    expect(drawingRules).not.toBe("");
    const inlined = `<style>${listingStylesheet(listingSheet.source, drawingRules)}</style>`;
    expect(sources.get("uhmwpe-backpacks.html")).toContain(inlined);
    const bag = [...sources.keys()].find((file) => file.startsWith("bags/")) ?? "";
    expect(sources.get(bag)).toContain(inlined);
    for (const page of ["404.html", "fabrics/ultra.html", "glossary.html"]) {
      expect(sources.get(page), page).toContain(`<style>${sheet.source}</style>`);
    }
  }, 30_000);
});
