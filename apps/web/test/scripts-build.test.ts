// @vitest-environment node
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { checkHeaders } from "../../../packages/deploy/src/headers.ts";
import { cspPolicy, hasExternalScripts } from "../build/csp.ts";
import { assembleSite, documentHtml, hasListingSurface, sitePages, usesUnits } from "../build/site.ts";
import {
  controlsChunkProblem,
  PRELOAD_HELPER_VITE_VERSION,
  preloadHelperOverride,
  staticSite,
} from "../build/static-site.ts";
import type { StaticPage } from "../src/render.tsx";
import { BOOT_SCRIPT, bootScript, footerBootScript } from "../src/scripts/boot.ts";
import { CATALOGUE } from "./fixtures.ts";

const hash = (text: string) => `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;
const fakeRender = (page: StaticPage) => `<main>${page.kind}</main>`;
const HEADERS = [
  "/*",
  "  Content-Security-Policy: default-src 'none'",
  "  Strict-Transport-Security: max-age=31536000; includeSubDomains",
  "  X-Content-Type-Options: nosniff",
  "  Referrer-Policy: strict-origin-when-cross-origin",
  "  Permissions-Policy: camera=()",
  "  Cross-Origin-Opener-Policy: same-origin",
  "  Cross-Origin-Resource-Policy: same-origin",
  "",
].join("\n");

const app = fileURLToPath(new URL("../", import.meta.url));
const repo = fileURLToPath(new URL("../../../", import.meta.url));
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("CSP and documentHtml script support", () => {
  it("adds 'self' to script-src only when selfScripts is set", () => {
    expect(cspPolicy({ scripts: ["'sha256-a='"], styles: ["'sha256-b='"], selfScripts: true })).toContain(
      "script-src 'self' 'sha256-a='",
    );
    expect(hasExternalScripts('<script type="module" src="/assets/controls-AbCdEf12.js"></script>')).toBe(true);
    expect(hasExternalScripts('<script data-src="x">go()</script>')).toBe(false);
  });

  it("embeds the inline boot snippet in <head>, names no script file there (ADR-0051), and rejects unsafe inputs", () => {
    const boot = bootScript("/assets/controls-AbCdEf12.js");
    const html = documentHtml({
      title: "Test",
      description: "Desc",
      body: "<main>ok</main>",
      css: "p{}",
      inlineScript: boot,
    });
    expect(html).toContain(`<script>${boot}</script><style>p{}</style>`);
    // The controls module is requested by the boot snippet after the first paint, never by a tag the parser sees.
    expect(hasExternalScripts(html)).toBe(false);
    expect(html).not.toMatch(/<script[^>]*type="module"/);
    expect(html).not.toContain("modulepreload");

    expect(() =>
      documentHtml({ title: "t", description: "d", body: "", css: "", inlineScript: "x()</script>" }),
    ).toThrow(/script/);
    expect(() =>
      documentHtml({ title: "t", description: "d", body: "", css: "", inlineScript: "a".repeat(1000) }),
    ).toThrow(/1 KB/);
  });

  it("assembles a site whose boot snippet loads the 'self' module, with _headers that pass deploy checkHeaders", () => {
    const boot = bootScript("/assets/controls-AbCdEf12.js");
    const site = assembleSite({
      pages: sitePages(CATALOGUE),
      renderBody: fakeRender,
      css: "p{}",
      headers: HEADERS,
      inlineScript: boot,
      scriptSrc: "/assets/controls-AbCdEf12.js",
    });
    // No page names the module in its markup, yet every page loads it: the policy allows same-origin scripts.
    expect([...site.files].filter(([file, html]) => file.endsWith(".html") && hasExternalScripts(html))).toEqual([]);
    expect(site.policy).toContain(`script-src 'self' ${hash(boot)}`);
    expect(site.policy).toContain(`style-src ${hash("p{}")}`);
    const tmp = mkdtempSync(join(tmpdir(), "cj-scripts-csp-"));
    dirs.push(tmp);
    const headersText = site.files.get("_headers") ?? "";
    writeFileSync(join(tmp, "_headers"), headersText, "utf8");
    expect(checkHeaders(tmp, { requireFile: true })).toEqual([]);
  });
  it("refuses a module path that is not hashed and same-origin, or one the boot snippet does not load", () => {
    const base = { pages: sitePages(CATALOGUE), renderBody: fakeRender, css: "p{}", headers: HEADERS };
    const src = "/assets/controls-AbCdEf12.js";
    expect(() => assembleSite({ ...base, inlineScript: BOOT_SCRIPT, scriptSrc: "https://example.com/a.js" })).toThrow(
      /hashed/,
    );
    expect(() => assembleSite({ ...base, inlineScript: BOOT_SCRIPT, scriptSrc: src })).toThrow(/does not load/);
    expect(() =>
      assembleSite({ ...base, inlineScript: bootScript(src), themeScript: BOOT_SCRIPT, scriptSrc: src }),
    ).toThrow(/does not load/);
  });
});

/** The text between the first `<script>` and the next `</script>`, without a regular expression over HTML. */
const firstInlineScript = (html: string): string | undefined => {
  const start = html.indexOf("<script>");
  if (start < 0) return undefined;
  const end = html.indexOf("</script>", start);
  return end < 0 ? undefined : html.slice(start + "<script>".length, end);
};

// Pages with footer units carry the light boot snippet.
describe("the two boot snippets", () => {
  const LABEL = '<span data-unit="g" data-v="340">340 g</span>';
  /** Bag pages and the listing render a measurement; the 404 page renders none. */
  const render = (page: StaticPage) => `<main>${page.kind === "notFound" ? "Not found" : LABEL}</main>`;
  const snippetOf = firstInlineScript;
  const scriptSrc = (policy: string) => /script-src ([^;]*)/.exec(policy)?.[1]?.split(" ") ?? [];

  it("tells pages with unit labels from pages without, by what they render", () => {
    expect(usesUnits(LABEL)).toBe(true);
    expect(usesUnits('<p>Base <span class="u-m">g/L</span><span class="u-i">L/lb</span></p>')).toBe(true);
    expect(usesUnits('<svg><text class="tick u-i" x="1">2</text></svg>')).toBe(true);
    expect(usesUnits('<button type="button" data-units-set="metric" aria-pressed="true">Metric</button>')).toBe(true);
    expect(usesUnits('<select data-units-select><option value="metric">Metric</option></select>')).toBe(true);
    expect(usesUnits('<main><h1>Ultra</h1><p class="u-mid">200 g/m² is a fabric weight</p></main>')).toBe(false);
    expect(usesUnits('<button type="button" class="theme" data-theme-cycle>Theme</button>')).toBe(false);
    expect(usesUnits('<p>data-unit="g" in prose</p>')).toBe(false);
  });

  it("gives a page with unit labels the full snippet and one without the footer one, both hashes in script-src", () => {
    const src = "/assets/controls-AbCdEf12.js";
    const full = bootScript(src);
    const theme = footerBootScript(src);
    const site = assembleSite({
      pages: sitePages(CATALOGUE),
      renderBody: render,
      css: "p{}",
      headers: HEADERS,
      inlineScript: full,
      themeScript: theme,
      scriptSrc: src,
    });
    expect(snippetOf(site.files.get("uhmwpe-backpacks.html") ?? "")).toBe(full);
    const bag = [...site.files.keys()].find((file) => file.startsWith("bags/")) ?? "";
    expect(snippetOf(site.files.get(bag) ?? ""), bag).toBe(full);
    expect(snippetOf(site.files.get("404.html") ?? "")).toBe(theme);
    expect(new Set(scriptSrc(site.policy))).toEqual(new Set(["'self'", hash(full), hash(theme)]));
    const tmp = mkdtempSync(join(tmpdir(), "cj-two-snippets-"));
    dirs.push(tmp);
    writeFileSync(join(tmp, "_headers"), site.files.get("_headers") ?? "", "utf8");
    expect(checkHeaders(tmp, { requireFile: true })).toEqual([]);
  });

  it("gives the listing's own boot snippet to the page with a listing, and to no other", () => {
    const src = "/assets/controls-bag-AbCdEf12.js";
    const themeSrc = "/assets/controls-AbCdEf12.js";
    const listingSrc = "/assets/listing-controls-AbCdEf12.js";
    const listing = bootScript(listingSrc);
    const options = {
      pages: sitePages(CATALOGUE),
      renderBody: (page: StaticPage) =>
        page.kind === "listing" ? `<main>${LABEL}<table data-sortable=""></table></main>` : render(page),
      css: "p{}",
      headers: HEADERS,
      inlineScript: bootScript(src),
      themeScript: footerBootScript(themeSrc),
      scriptSrc: src,
      themeScriptSrc: themeSrc,
      listingScriptSrc: listingSrc,
    };
    const site = assembleSite({ ...options, listingScript: listing });
    for (const [file, html] of site.files) {
      if (file.endsWith(".html")) expect(snippetOf(html) === listing, file).toBe(file === "uhmwpe-backpacks.html");
    }
    expect(scriptSrc(site.policy)).toContain(hash(listing));
    expect(() => assembleSite({ ...options, listingScript: BOOT_SCRIPT })).toThrow(
      /listing's boot snippet does not load/,
    );
    expect(() =>
      assembleSite({ pages: options.pages, renderBody: render, css: "p{}", headers: HEADERS, listingScript: listing }),
    ).toThrow(/needs the full one/);
  });

  it("tells a page with a listing by its list of builds or its sortable table", () => {
    expect(hasListingSurface('<ol class="cards" data-list="builds">')).toBe(true);
    expect(hasListingSurface('<table class="t" data-sortable="">')).toBe(true);
    expect(hasListingSurface("<table><tr><td>data-sortable</td></tr></table>")).toBe(false);
    expect(hasListingSurface('<ol data-list="other">')).toBe(false);
  });

  it("fails the build when either snippet's hash would be unused", () => {
    const base = {
      pages: sitePages(CATALOGUE),
      css: "p{}",
      headers: HEADERS,
      inlineScript: BOOT_SCRIPT,
      themeScript: footerBootScript("/assets/controls-AbCdEf12.js"),
    };
    // No page without unit labels: the footer hash would be unused.
    expect(() => assembleSite({ ...base, renderBody: () => `<main>${LABEL}</main>` })).toThrow(
      `hashes no page uses: ${hash(footerBootScript("/assets/controls-AbCdEf12.js"))}`,
    );
    // No page with unit labels: the full snippet's hash would be unused.
    expect(() => assembleSite({ ...base, renderBody: () => "<main>Notes</main>" })).toThrow(
      `hashes no page uses: ${hash(BOOT_SCRIPT)}`,
    );
  });

  it("refuses a footer snippet without the full one", () => {
    expect(() =>
      assembleSite({
        pages: sitePages(CATALOGUE),
        renderBody: render,
        css: "p{}",
        headers: HEADERS,
        themeScript: footerBootScript("/assets/controls-AbCdEf12.js"),
      }),
    ).toThrow(/needs the full one/);
  });

  it("holds the 1 KB inline snippet budget for the footer snippet too", () => {
    expect(() =>
      assembleSite({
        pages: sitePages(CATALOGUE),
        renderBody: render,
        css: "p{}",
        headers: HEADERS,
        inlineScript: BOOT_SCRIPT,
        themeScript: `/*${"a".repeat(1000)}*/`,
      }),
    ).toThrow(/1 KB/);
  });
});

describe("the controls script every page loads", () => {
  it("passes with its own code alone, and fails with the listing's code, Vite's preload helper or any import", () => {
    expect(
      controlsChunkProblem({
        code: "go();",
        imports: [],
        dynamicImports: [],
        moduleIds: ["/r/src/scripts/controls-dom.ts", "/r/src/scripts/listing-loader.ts"],
      }),
    ).toBeUndefined();
    expect(controlsChunkProblem({ code: "go();", moduleIds: ["/r/src/scripts/listing-dom.ts"] })).toMatch(
      /listing-dom/,
    );
    expect(controlsChunkProblem({ code: "go();", moduleIds: ["/r/src/scripts/sort-filter.ts"] })).toMatch(
      /sort-filter/,
    );
    expect(controlsChunkProblem({ code: "go();", moduleIds: ["\0vite/preload-helper.js"] })).toMatch(/preload-helper/);
    expect(controlsChunkProblem({ code: 'new Event("vite:preloadError")' })).toMatch(/preload helper/);
    expect(controlsChunkProblem({ code: "go();", imports: ["assets/shared-AbCdEf12.js"] })).toMatch(/imports assets/);
    expect(controlsChunkProblem({ code: "go();", dynamicImports: ["assets/listing-AbCdEf12.js"] })).toMatch(
      /imports assets/,
    );
    expect(controlsChunkProblem({ code: "import(`./listing-AbCdEf12.js`)" })).toMatch(/import\(\)/);
    expect(controlsChunkProblem({ code: 'sessionStorage.getItem("cj-island-reload")' }, "controls-bag")).toMatch(
      /listing island loader/,
    );
    expect(controlsChunkProblem({ code: 'const p = "#place;";' }, "controls-bag")).toMatch(/return-to-bag/);
    expect(controlsChunkProblem({ code: 'doc.querySelector(".sheet-nav")' }, "controls-bag")).toMatch(
      /fabric-note nav/,
    );
    expect(controlsChunkProblem({ code: 'localStorage.getItem("cj-units")' }, "controls")).toMatch(/unit-switching/);
  });

  it("applies the preload-helper override only on the verified Vite version and refuses any other", () => {
    expect(preloadHelperOverride(PRELOAD_HELPER_VITE_VERSION)).toBe("export const __vitePreload = (base) => base();");
    expect(() => preloadHelperOverride("8.3.9")).toThrow(/checked only against Vite 8\.3\.8, not 8\.3\.9/);
  });
});

describe("staticSite allow-listed script chunks", () => {
  type Hook = (this: unknown, ...args: unknown[]) => unknown;
  type Bundle = Record<string, { type: "asset"; fileName: string; source: string } | { type: "chunk"; code: string }>;

  it("keeps allow-listed hashed script chunks and refuses unexpected chunks", async () => {
    const out = mkdtempSync(join(tmpdir(), "cj-static-scripts-"));
    dirs.push(out);
    const plugin = staticSite({
      root: app,
      exporter: `${repo}packages/pipeline/src/cli/export.ts`,
      headers: `${app}public/_headers`,
      allowedScripts: ["controls", "listing"],
    });
    const emitted: string[] = [];
    const context = {
      addWatchFile() {},
      emitFile(file: { fileName: string }) {
        emitted.push(file.fileName);
      },
      error(message: string): never {
        throw new Error(message);
      },
    };
    (plugin.configResolved as Hook).call(context, { root: app, build: { outDir: join(out, "client") } });
    await (plugin.buildStart as Hook).call(context);
    const generate = (bundle: Bundle) => (plugin.generateBundle as Hook).call(context, {}, bundle);

    const sheet = { type: "asset" as const, fileName: "assets/styles-AbCdEf12.css", source: "p{margin:0}" };
    const goodBundle: Bundle = {
      [sheet.fileName]: sheet,
      "assets/styles-AbCdEf12.js": { type: "chunk", code: "" },
      "assets/controls-AbCdEf12.js": { type: "chunk", code: "console.log(1);" },
      "assets/controls-bag-AbCdEf12.js": { type: "chunk", code: "console.log(2);" },
      "assets/listing-controls-AbCdEf12.js": { type: "chunk", code: 'import("./listing-12345678.js");' },
      "assets/listing-12345678.js": { type: "chunk", code: "console.log(3);" },
    };
    generate(goodBundle);
    expect(Object.keys(goodBundle).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual([
      "assets/controls-AbCdEf12.js",
      "assets/controls-bag-AbCdEf12.js",
      "assets/listing-12345678.js",
      "assets/listing-controls-AbCdEf12.js",
    ]);

    expect(() =>
      generate({
        ...goodBundle,
        [sheet.fileName]: sheet,
        "assets/controls-AbCdEf12.js": { type: "chunk", code: "import(`./listing-12345678.js`)" },
      }),
    ).toThrow(/the controls script, which non-listing pages load/);
    expect(() =>
      generate({
        ...goodBundle,
        [sheet.fileName]: sheet,
        "assets/controls-bag-AbCdEf12.js": { type: "chunk", code: "import(`./listing-12345678.js`)" },
      }),
    ).toThrow(/the controls-bag script, which non-listing pages load/);
    expect(() =>
      generate({
        [sheet.fileName]: sheet,
        "assets/controls-AbCdEf12.js": { type: "chunk", code: "go();" },
        "assets/controls-bag-AbCdEf12.js": { type: "chunk", code: "bag();" },
        "assets/listing-controls-AbCdEf12.js": { type: "chunk", code: "list();" },
      }),
    ).toThrow(/the listing script was not built/);
    expect(() =>
      generate({
        [sheet.fileName]: sheet,
        "assets/controls-AbCdEf12.js": { type: "chunk", code: "go();" },
        "assets/listing-controls-AbCdEf12.js": { type: "chunk", code: "list();" },
        "assets/listing-12345678.js": { type: "chunk", code: "island();" },
      }),
    ).toThrow(/the controls-bag script was not built/);
    expect(() =>
      generate({
        [sheet.fileName]: sheet,
        "assets/controls-AbCdEf12.js": { type: "chunk", code: "go();" },
        "assets/controls-bag-AbCdEf12.js": { type: "chunk", code: "bag();" },
        "assets/listing-12345678.js": { type: "chunk", code: "island();" },
      }),
    ).toThrow(/the listing-controls script was not built/);

    const badBundle: Bundle = {
      [sheet.fileName]: sheet,
      "assets/unknown-AbCdEf12.js": { type: "chunk", code: "bad();" },
    };
    expect(() => generate(badBundle)).toThrow(/ships no script/);
  }, 30_000);
});
