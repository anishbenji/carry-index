// @vitest-environment node
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasProcessVoice } from "../../../packages/deploy/src/copy-voice.ts";
import { checkHeaders } from "../../../packages/deploy/src/headers.ts";
import { baseAlignCss, loadDrawings } from "../build/drawings.ts";
import { usesUnits } from "../build/site.ts";
import { staticSite } from "../build/static-site.ts";
import { listingStylesheet } from "../src/build-switch.ts";
import { pagePath } from "../src/content-routes.ts";
import { DRAWINGS, drawingFile } from "../src/drawings.ts";
import { formatDate } from "../src/listing-view.ts";
import { BOOT_SCRIPT, THEME_BOOT_SCRIPT } from "../src/scripts/boot.ts";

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

const sha = (text: string) => `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;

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

  it("builds every page from the real data and notes without research or selection narration (copy-voice)", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } });
    const pages = [...sources.keys()].filter((file) => file.endsWith(".html"));
    for (const page of ["uhmwpe-backpacks.html", "about.html", "fabrics/graflyte.html", "fabrics/x-pac.html"]) {
      expect(pages).toContain(page);
    }
    // The real pages, not a stand-in: the listing's subtitle and a fabric note's body are there to be read. Each check
    // is a boolean with a fixed message, so a failure prints no page text: this log is public, and a built page is read
    // here before the privacy-wall checks have seen it. `bun run copy-voice` prints the detail locally.
    const has = (page: string, words: string) => (sources.get(page) ?? "").includes(words);
    expect(has("uhmwpe-backpacks.html", "My running list of EDC and travel packs"), "the listing's subtitle").toBe(
      true,
    );
    expect(has("fabrics/x-pac.html", "sold out on 23 Oct 2026"), "the X-Pac note's body").toBe(true);
    const failing = pages.filter((page) => hasProcessVoice(sources.get(page) ?? "")).length;
    expect(failing, "pages that narrate the research or the selection; run bun run copy-voice locally").toBe(0);
  }, 30_000);

  it("marks only quoted citation titles with data-cite, the copy-voice exemption (security review r4)", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } });
    const links = (html: string) => [...html.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
    const within = (html: string, open: string, close: string) => {
      const start = html.indexOf(open);
      return start === -1 ? "" : html.slice(start, html.indexOf(close, start));
    };
    const cited = (tag: string) => /\sdata-cite(?:=""|\s|>)/.test(tag);
    // A fabric note's numbered sources and the listing's reference lists are other publishers' titles: all marked.
    const sourceList = links(within(sources.get("fabrics/x-pac.html") ?? "", '<ol class="srclist">', "</ol>"));
    expect(sourceList.length).toBeGreaterThan(0);
    expect(sourceList.every(cited)).toBe(true);
    const listing = sources.get("uhmwpe-backpacks.html") ?? "";
    const refs = links(within(listing, '<ul class="refs"', "</ul>"));
    expect(refs.length).toBeGreaterThan(0);
    expect(refs.every(cited)).toBe(true);
    // Everything else is the site's own words and is read: no other link on any page carries the mark.
    const marked = [...sources.entries()]
      .filter(([file]) => file.endsWith(".html"))
      .flatMap(([, html]) => links(html).filter(cited)).length;
    const sourcePages = [...sources.entries()].filter(([file]) => file.endsWith(".html"));
    const expected = sourcePages
      .map(([, html]) => {
        const lists = html
          .split('<ol class="srclist">')
          .slice(1)
          .map((part) => part.slice(0, part.indexOf("</ol>")));
        const refLists = html
          .split('<ul class="refs"')
          .slice(1)
          .map((part) => part.slice(0, part.indexOf("</ul>")));
        return [...lists, ...refLists].flatMap(links).length;
      })
      .reduce((a, b) => a + b, 0);
    expect(marked).toBe(expected);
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
    // Both boot snippets' hashes and nothing else (ADR-0015 amendment, 2026-11-30).
    const scriptSrc = /script-src ([^;]*);/.exec(sources.get("_headers") ?? "")?.[1]?.split(" ");
    expect(new Set(scriptSrc)).toEqual(new Set(["'self'", sha(BOOT_SCRIPT), sha(THEME_BOOT_SCRIPT)]));
    expect(scriptSrc).toHaveLength(3);
  }, 30_000);

  it("gives the full boot snippet to every page with a unit label and the theme-only one to every other", async () => {
    const { sources, generate } = await started(["controls", "listing"]);
    generate({
      [sheet.fileName]: sheet,
      "assets/controls-AbCdEfGh.js": { type: "chunk", code: "go();\n" },
      "assets/listing-AbCdEfGh.js": { type: "chunk", code: "list();\n" },
    });
    // The page's inline script, found without a regular expression over HTML.
    const snippet = (html: string): string | undefined => {
      const start = html.indexOf("<script>");
      const end = start < 0 ? -1 : html.indexOf("</script>", start);
      return end < 0 ? undefined : html.slice(start + "<script>".length, end);
    };
    const pages = [...sources].filter(([file]) => file.endsWith(".html"));
    const counts = { full: 0, theme: 0 };
    for (const [file, html] of pages) {
      const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";
      const full = usesUnits(body);
      expect(snippet(html), file).toBe(full ? BOOT_SCRIPT : THEME_BOOT_SCRIPT);
      counts[full ? "full" : "theme"]++;
    }
    expect(counts.full).toBeGreaterThan(0);
    expect(counts.theme).toBeGreaterThan(0);
    // Named pages: the listing and a bag page show measurements; the notes, glossary, compare, about, sources and 404
    // pages do not.
    const bag = pages.find(([file]) => file.startsWith("bags/"))?.[0] ?? "";
    for (const file of ["uhmwpe-backpacks.html", bag]) expect(snippet(sources.get(file) ?? ""), file).toBe(BOOT_SCRIPT);
    for (const file of [
      "fabrics.html",
      "fabrics/ultra.html",
      "fabrics/compare.html",
      "glossary.html",
      "about.html",
      "sources.html",
      "404.html",
    ]) {
      expect(snippet(sources.get(file) ?? ""), file).toBe(THEME_BOOT_SCRIPT);
    }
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

  it("ships the drawings' cache rule, keeps every security header as it was, and passes the deploy gate's header check", async () => {
    const { sources, generate } = await started(["controls", "listing"]);
    const font = "assets/archivo-latin-AbCd_9-z.woff2";
    generate({
      [sheet.fileName]: sheet,
      "assets/controls-AbCdEfGh.js": { type: "chunk", code: "go();\n" },
      "assets/listing-AbCdEfGh.js": { type: "chunk", code: "list();\n" },
      [font]: { type: "asset", fileName: font, source: "wOF2" },
    });
    const built = sources.get("_headers") ?? "";
    // Owner-approved 29 Nov: a day fresh, then served stale for up to a week while the edge revalidates.
    expect(built).toContain("\n/drawings/*\n  Cache-Control: public, max-age=86400, stale-while-revalidate=604800\n");
    expect(built).toContain("\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n");
    // The security headers, every one but the CSP (which the build writes), exactly as they were before.
    const root = /^\/\*\n((?: {2}.+\n)+)/m.exec(built)?.[1] ?? "";
    expect(root.split("\n").filter((line) => line !== "" && !line.includes("Content-Security-Policy:"))).toEqual([
      "  Strict-Transport-Security: max-age=31536000; includeSubDomains",
      "  X-Content-Type-Options: nosniff",
      "  Referrer-Policy: strict-origin-when-cross-origin",
      "  Permissions-Policy: accelerometer=(), autoplay=(), camera=(), display-capture=(), encrypted-media=(), fullscreen=(), geolocation=(), gyroscope=(), hid=(), idle-detection=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()",
      "  Cross-Origin-Opener-Policy: same-origin",
      "  Cross-Origin-Resource-Policy: same-origin",
    ]);
    expect(built.match(/^[^\s#].*$/gm)).toEqual([
      "/*",
      "https://:version.:subdomain.workers.dev/*",
      "https://:subdomain.workers.dev/*",
      "/assets/*",
      "/drawings/*",
    ]);
    const site = mkdtempSync(join(tmpdir(), "cj-static-site-headers-"));
    dirs.push(site);
    writeFileSync(join(site, "_headers"), built);
    expect(checkHeaders(site, { requireFile: true })).toEqual([]);
  }, 30_000);
});
