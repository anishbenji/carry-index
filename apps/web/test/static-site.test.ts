// @vitest-environment node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PublicCatalogue } from "@cj/schema";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chartReferenceLabelFindings } from "../../../packages/checks/src/chart-labels.ts";
import { inCi } from "../../../packages/checks/src/ci-log.ts";
import { hasCopyProblem, hasProcessVoice, readerText } from "../../../packages/deploy/src/copy-voice.ts";
import { checkHeaders } from "../../../packages/deploy/src/headers.ts";
import { baseAlignCss, listingGeometryCss, loadDrawings } from "../build/drawings.ts";
import { SECURITY_TXT_EXPIRES } from "../build/notes.ts";
import { usesUnits } from "../build/site.ts";
import { bootSnippetsOverBudget, staticSite } from "../build/static-site.ts";
import { bagStylesheet, buildSwitchCss, listingStylesheet } from "../src/build-switch.ts";
import { cardHrefs } from "../src/Card.tsx";
import { GRAMS_PER_POUND, IMPERIAL_RATES } from "../src/chart.ts";
import { pagePath } from "../src/content-routes.ts";
import { drawingScaleCss, drawingScales } from "../src/drawing-scale.ts";
import { DRAWINGS, drawingFile } from "../src/drawings.ts";
import { bagReferences, externalHref, formatDate, groupReferences, referenceName } from "../src/listing-view.ts";
import { FAMILIES } from "../src/pages.tsx";
import { photoRules } from "../src/photos.ts";
import { BOOT_SCRIPT_MAX_BYTES, bootScript, footerBootScript } from "../src/scripts/boot.ts";
import { approvedCardTests } from "./approved-cards.ts";
import { nounUses, wordingReport } from "./noun-uses.ts";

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

type Emitted = { fileName: string; source?: string };
type Started = {
  /** What the build start emitted, which each caller's own record begins with. */
  atStart: readonly Emitted[];
  configure: (out: string) => void;
  generate: (context: unknown, bundle: Bundle) => unknown;
};
const startedPlugins = new Map<string, Promise<Started>>();

function outFolder(): string {
  const out = mkdtempSync(join(tmpdir(), "cj-static-site-"));
  dirs.push(out);
  return out;
}

async function buildStarted(allowedScripts?: readonly string[]): Promise<Started> {
  const plugin = staticSite({
    root: app,
    exporter: `${repo}packages/pipeline/src/cli/export.ts`,
    headers: `${app}public/_headers`,
    repo,
    ...(allowedScripts ? { allowedScripts } : {}),
    notes: `${repo}content/materials`,
  });
  const atStart: Emitted[] = [];
  const context = {
    addWatchFile() {},
    emitFile(file: Emitted) {
      atStart.push(file);
    },
    error(message: string): never {
      throw new Error(message);
    },
  };
  const configure = (out: string) =>
    void (plugin.configResolved as Hook).call(context, { root: app, build: { outDir: join(out, "client") } });
  configure(outFolder());
  await (plugin.buildStart as Hook).call(context);
  return { atStart, configure, generate: (own, bundle) => (plugin.generateBundle as Hook).call(own, {}, bundle) };
}

/**
 * The plugin after its build-start step, which each list of allowed scripts runs once for the whole file: it is most of
 * a build's time, and `generateBundle` only reads what it made. Each call has its own record of emitted files and its
 * own output folder, set again before each bundle, so no test sees another's.
 */
async function started(allowedScripts?: readonly string[]) {
  const key = JSON.stringify(allowedScripts ?? null);
  const ready = startedPlugins.get(key) ?? buildStarted(allowedScripts);
  startedPlugins.set(key, ready);
  const plugin = await ready;
  const out = outFolder();
  const emitted: string[] = [];
  const sources = new Map<string, string>();
  const context = {
    emitFile(file: Emitted) {
      emitted.push(file.fileName);
      if (typeof file.source === "string") sources.set(file.fileName, file.source);
    },
    error(message: string): never {
      throw new Error(message);
    },
  };
  for (const file of plugin.atStart) context.emitFile(file);
  const generate = (bundle: Bundle) => {
    plugin.configure(out);
    return plugin.generate(context, bundle);
  };
  return { emitted, sources, generate, out };
}

const sha = (text: string) => `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;

const sheet = { type: "asset" as const, fileName: "assets/styles-AbCdEfGh.css", source: "p{margin:0}" };

/** The most builds a listing card switches between, read from the cards' own switches (`.bsw input[value]`). */
const switchBuilds = (html: string): number =>
  Math.max(1, ...[...html.matchAll(/<input[^>]*\bvalue="(\d+)"/g)].map((m) => Number(m[1])));

/** The base alignment rules for the drawings a build emitted (those the catalogue approved). */
function emittedDrawingRules(emitted: readonly string[]): string {
  const view = { front: "front", side: "side", back: "back", iso: "three-quarter" } as const;
  const approved = Object.entries(DRAWINGS).map(([slug, code]) => ({
    slug,
    drawings: (["front", "side", "back", "iso"] as const)
      .filter((v) => emitted.includes(drawingFile(code, v)))
      .map((v) => ({ view: view[v], file: drawingFile(code, v) })),
  }));
  return baseAlignCss(loadDrawings(repo, approved).sets);
}

// Keep the bytes, so each test gets an independent object even after the temporary folder is gone.
let exported: string | undefined;
function realCatalogue(): PublicCatalogue {
  if (exported === undefined) {
    const catFile = join(outFolder(), "export.catalogue.json");
    execFileSync("bun", [join(repo, "packages/pipeline/src/cli/export.ts"), catFile], { cwd: repo });
    exported = readFileSync(catFile, "utf8");
  }
  return JSON.parse(exported) as PublicCatalogue;
}

/** The scale table is computed from the same complete export that both listings receive. */
function emittedDrawingScaleRules(): string {
  const catalogue = realCatalogue();
  const sets = loadDrawings(repo, catalogue.models).sets;
  const scales = drawingScales(catalogue.models, sets);
  return drawingScaleCss(scales) + listingGeometryCss(catalogue.models, sets, scales);
}

/** The text of each link in a card's Fabric row: the grades that link to a fabric note (Card.tsx). */
function fabricLinks(html: string): string[] {
  const doc = new new Window().DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll("dt")]
    .filter((dt) => dt.textContent === "Fabric" && dt.nextElementSibling?.tagName === "DD")
    .flatMap((dt) => [...(dt.nextElementSibling?.querySelectorAll("a") ?? [])].map((a) => a.textContent.trim()));
}

// settle-r1 F10: the build checks the boot snippets it ships, with the controls path written in, against the budget.
describe("bootSnippetsOverBudget", () => {
  it("passes both snippets as the build makes them, and anything strictly under the budget", () => {
    const controls = "/assets/controls-AbCdEfGh.js";
    expect(bootSnippetsOverBudget({ boot: bootScript(controls), "footer boot": footerBootScript(controls) })).toBe(
      undefined,
    );
    expect(bootSnippetsOverBudget({ boot: "x".repeat(BOOT_SCRIPT_MAX_BYTES - 1), other: undefined })).toBe(undefined);
  });

  it("stops the build at the budget itself, counting bytes, not characters", () => {
    expect(bootSnippetsOverBudget({ boot: "x".repeat(BOOT_SCRIPT_MAX_BYTES) })).toBe(
      "cj-static-site: the boot snippet is 1000 B, not under the 1000 B budget (ADR-0015)",
    );
    // 500 two-byte characters: 1000 bytes.
    expect(bootSnippetsOverBudget({ boot: "ok", "footer boot": "\u00e9".repeat(500) })).toMatch(
      /the footer boot snippet is 1000 B/,
    );
  });
});

describe("approved cards", () => {
  approvedCardTests(async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet });
    return { sources, catalogue: realCatalogue() };
  });
});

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
    expect(emitted).toContain("index.html");
    expect(emitted).toContain("uhmwpe-backpacks.html");
    expect(emitted).toContain("404.html");
    expect(emitted).toContain("_headers");
    expect(emitted).toContain("_redirects");
    for (const file of ["fabrics.html", "fabrics/ultra.html", "fabrics/compare.html", "glossary.html", "about.html"]) {
      expect(emitted).toContain(file);
    }
    expect(emitted).toContain("sources.html");
    expect(emitted).toContain("sitemap.xml");
    expect(emitted).toContain("robots.txt");
    expect(emitted).toContain(".well-known/security.txt");
  }, 30_000);

  it("emits one page, card and table row per exported bag, with its versions", async () => {
    const { emitted, sources, generate } = await started();
    generate({ [sheet.fileName]: sheet });
    const { models, listing } = realCatalogue();
    const byName = (a: string, b: string) => a.localeCompare(b);
    const slugs = models.map((m) => m.slug).sort(byName);
    expect(emitted.filter((file) => file.startsWith("bags/")).sort(byName)).toEqual(
      slugs.map((slug) => `bags/${slug}.html`).sort(byName),
    );
    expect(Object.keys(DRAWINGS).sort(byName)).toEqual(slugs);
    const win = new Window();
    try {
      const parse = (file: string) => new win.DOMParser().parseFromString(sources.get(file) ?? "", "text/html");
      for (const [file, bags] of [
        ["backpacks.html", models],
        ["uhmwpe-backpacks.html", listing],
      ] as const) {
        const doc = parse(file);
        const expected = bags.map((m) => m.slug).sort(byName);
        for (const selector of [".cards > li.card", "#table tbody tr"]) {
          const names = [...doc.querySelectorAll(selector)]
            .map((el) => el.getAttribute("data-model") ?? "")
            .sort(byName);
          expect(names, `${file} ${selector}`).toEqual(expected);
        }
        for (const bag of bags) {
          const card = doc.getElementById(`bag-${bag.slug}`);
          expect(card?.querySelectorAll(".bp"), bag.slug).toHaveLength(bag.builds.length);
        }
      }
      for (const { slug, builds } of models) {
        const doc = parse(`bags/${slug}.html`);
        const versions = [...doc.querySelectorAll("tr[id^='v-']")].map((row) => row.id).sort(byName);
        expect(versions, slug).toEqual(builds.length > 1 ? builds.map((b) => `v-${b.slug}`).sort(byName) : []);
        expect(doc.querySelectorAll(".spec-sheet .bp"), slug).toHaveLength(builds.length);
      }
    } finally {
      win.close();
    }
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
    // here before the privacy-wall checks have seen it. `bun run copy-check` prints the detail locally.
    const has = (page: string, words: string) => (sources.get(page) ?? "").includes(words);
    expect(has("uhmwpe-backpacks.html", "My running list of EDC and travel packs"), "the listing's subtitle").toBe(
      true,
    );
    expect(has("fabrics/x-pac.html", "sold out on 23 Oct 2026"), "the X-Pac note's body").toBe(true);
    const failing = pages.filter((page) => hasProcessVoice(sources.get(page) ?? "")).length;
    expect(failing, "pages that narrate the research or the selection; run bun run copy-check locally").toBe(0);
    // All three copy-check groups (process voice, AI idiom, claim tags) on the same real pages.
    const breaking = pages.filter((page) => hasCopyProblem(sources.get(page) ?? "")).length;
    expect(breaking, "pages that break a copy-check rule; run bun run copy-check locally").toBe(0);
    // `hasCopyProblem` passes a page it could not read whole (the gate lists those as unread, apart from failing), so
    // the same pages are also held to being read: none may come back with no reader text.
    const unread = pages.filter((page) => readerText(sources.get(page) ?? "") === "").length;
    expect(unread, "pages copy-check could not read whole; run bun run copy-check locally").toBe(0);
  }, 30_000);

  it("puts data-quoted only on table cells, the one place the renderer marks a maker's own words (F11)", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } });
    const html = [...sources.entries()].filter(([file]) => file.endsWith(".html")).map(([, page]) => page);
    // Counts only, with fixed messages: a failure prints no page name or text.
    const marks = html.reduce((n, page) => n + (page.match(/\sdata-quoted\b/g) ?? []).length, 0);
    // A body cell is a `td`, or a `th` when it is the row header in the first column.
    const onCells = html.reduce((n, page) => n + (page.match(/<t[dh]\s[^>]*\bdata-quoted\b[^>]*>/g) ?? []).length, 0);
    expect(marks > 0, "the ULTRA note's spec table marks its quoted column").toBe(true);
    expect(onCells === marks, "data-quoted on an element other than a table cell").toBe(true);
  }, 30_000);

  it("keeps the other sourced classes on the one element each is made for, and renders no quotation element (G8)", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } });
    const html = [...sources.entries()].filter(([file]) => file.endsWith(".html")).map(([, page]) => page);
    // Counts and booleans only, with fixed messages: a failure prints no page name or text.
    const tagsWithClass = (token: string): string[] =>
      html.flatMap((page) =>
        [...page.matchAll(/\sclass="([^"]*)"/g)]
          .filter((m) => (m[1] ?? "").split(/\s+/).includes(token))
          // Built pages escape `<` in attribute values, so the last `<` before the attribute opens its tag.
          .map(
            (m) => /^<([a-z][a-z0-9-]*)/i.exec(page.slice(page.lastIndexOf("<", m.index)))?.[1]?.toLowerCase() ?? "",
          ),
      );
    for (const [token, tag] of [
      ["refs", "ul"],
      ["srclist", "ol"],
      ["maker-says", "div"],
    ] as const) {
      const tags = tagsWithClass(token);
      expect(tags.length > 0, `the built pages use the ${token} class`).toBe(true);
      expect(
        tags.every((t) => t === tag),
        `the ${token} class on an element other than ${tag}`,
      ).toBe(true);
    }
    const quotations = html.reduce((n, page) => n + (page.match(/<(?:blockquote|q)[\s>/]/gi) ?? []).length, 0);
    expect(quotations === 0, "a built page renders a blockquote or q element").toBe(true);
  }, 30_000);

  it("opens a part at every section heading of every article (the fabric notes, hub and glossary), which the notes' sheet lays out late (#85)", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } });
    // Every article carries its own contents nav; the about and sources pages do not.
    const notes = [...sources].filter(([name, html]) => name.endsWith(".html") && html.includes('<nav class="toc"'));
    expect(notes.map(([name]) => name)).toEqual(
      expect.arrayContaining(["fabrics.html", "fabrics/ultra.html", "glossary.html"]),
    );
    for (const [name, html] of notes) {
      const headings = [...html.matchAll(/(<section class="part">)?<h2 id="([^"]+)"/g)].filter(
        (m) => m[2] !== "sources",
      );
      expect(headings.length, name).toBeGreaterThan(0);
      expect(
        headings.every((m) => m[1] !== undefined),
        name,
      ).toBe(true);
    }
  }, 30_000);

  it("reads only the linked grades in a card's Fabric row, not plain-text grades (gate r2 P3)", () => {
    const html =
      '<dl><div><dt>Fabric</dt><dd><a href="/fabrics/ultra">ULTRA 400X</a> · Synthetic plain</dd></div>' +
      '<div><dt>Opening</dt><dd><a href="/fabrics/ultra">Not a fabric</a></dd></div></dl>' +
      "<dl><div><dt>Fabric</dt><dd>ULTRA 100X</dd></div></dl>";
    expect(fabricLinks(html)).toEqual(["ULTRA 400X"]);
  });

  it("puts every fabric grade a listing card links to a fabric note in one of the listing's family cards (D-12)", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } });
    // The listing page only: bag pages keep builds the section rule leaves off the listing (docs/public-site.md,
    // catalogue step 2), and a grade only they name needs no family card.
    const linked = new Set(fabricLinks(sources.get("uhmwpe-backpacks.html") ?? ""));
    expect(linked.size).toBeGreaterThan(0);
    const covered = new Set<string>(FAMILIES.flatMap((f) => f.styles));
    // A count with a fixed message: a raw grade label would reach the public CI log before the deploy privacy scan.
    const uncovered = [...linked].filter((grade) => !covered.has(grade)).length;
    expect(uncovered, "linked fabric grades missing from FAMILIES styles in src/pages.tsx").toBe(0);
  }, 30_000);

  it("covers every live backpack shell fabric in the /backpacks family cards", () => {
    const builds = realCatalogue()
      .models.filter((model) => model.category === "backpack")
      .flatMap((model) => model.builds);
    expect(builds.length).toBeGreaterThan(0);
    const covered = new Set<string>(FAMILIES.flatMap((family) => family.styles));
    const missing = builds.filter(
      (build) => build.shellFabrics.length === 0 || build.shellFabrics.some(({ style }) => !covered.has(style)),
    );
    expect(
      missing.length,
      "Every live backpack build needs shell fabrics with matching styles in FAMILIES in src/pages.tsx",
    ).toBe(0);
  }, 30_000);

  it("marks only quoted citation titles with data-cite, the copy-voice exemption (security review r4 + security-sol P2)", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } });
    const links = (html: string) => [...html.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
    const within = (html: string, open: string, close: string) => {
      const start = html.indexOf(open);
      return start === -1 ? "" : html.slice(start, html.indexOf(close, start));
    };
    const cited = (tag: string) => /\sdata-cite(?:=""|\s|>)/.test(tag);
    // A link with its closing tag, so a source's archived copy ("archived copy", the site's own words) is told apart.
    const anchors = (html: string) => [...html.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/g)];
    const isCopy = (anchor: RegExpMatchArray) => anchor[2]?.trim() === "archived copy";
    // Ordinary unquoted links in a fabric note's source list are NOT marked data-cite, so copy-voice scans them.
    const sourceList = links(within(sources.get("fabrics/x-pac.html") ?? "", '<ol class="srclist">', "</ol>"));
    expect(sourceList.length).toBeGreaterThan(0);
    expect(sourceList.some(cited)).toBe(false);
    // The listing's reference lists carry structured titles from data/sources.yaml: every title link marked, and
    // never a source's archived copy, whose text is the site's own.
    const listing = sources.get("uhmwpe-backpacks.html") ?? "";
    const refLinks = listing
      .split('<ul class="refs"')
      .slice(1)
      .flatMap((part) => anchors(part.slice(0, part.indexOf("</ul>"))));
    const copies = refLinks.filter(isCopy);
    const titles = refLinks.filter((anchor) => !isCopy(anchor));
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.every((anchor) => cited(anchor[1] ?? ""))).toBe(true);
    // (No reference-list entry on file has a copy yet; edx-makers.test.tsx renders one.)
    expect(copies.some((anchor) => cited(anchor[1] ?? ""))).toBe(false);
    // Everything else (ordinary unquoted source links and archived copies included) is read: only the title links of
    // structured reference lists carry data-cite.
    const marked = [...sources.entries()]
      .filter(([file]) => file.endsWith(".html"))
      .flatMap(([, html]) => links(html).filter(cited)).length;
    const sourcePages = [...sources.entries()].filter(([file]) => file.endsWith(".html"));
    const expected = sourcePages
      .map(([, html]) => {
        const refLists = html
          .split('<ul class="refs"')
          .slice(1)
          .map((part) => part.slice(0, part.indexOf("</ul>")));
        return refLists.flatMap(anchors).filter((anchor) => !isCopy(anchor)).length;
      })
      .reduce((a, b) => a + b, 0);
    expect(marked).toBe(expected);
  }, 30_000);

  it("lists Carryology as a maker of the EDX, gives Matador's page its archived copy and counts no makers (F-8)", async () => {
    const { emitted, sources, generate } = await started();
    generate({ [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } });
    const listing = sources.get("uhmwpe-backpacks.html") ?? "";
    // The listing's Makers list: every exported model's brand and collaborator, by name.
    const makersList = /<h3>Makers<\/h3>\s*<ul[^>]*>(.*?)<\/ul>/s.exec(listing)?.[1] ?? "";
    const makers = [...makersList.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [m[2], m[1]]);
    // Each check is a boolean with a fixed message, so a failure prints no page text: this log is public, and a built
    // page is read here before the privacy-wall checks have seen it.
    const expectedMakers = realCatalogue().references.makers.map((m) => m.name);
    expect(
      makers.length === expectedMakers.length && makers.every(([name], i) => name === expectedMakers[i]),
      "the listing's Makers list should match the exported makers in order",
    ).toBe(true);
    // Links are written in the URL parser's form, so the bare site gains its "/".
    expect(
      makers.some(([name, url]) => name === "Carryology" && url === "https://www.carryology.com/"),
      "the Makers list should link Carryology to https://www.carryology.com/",
    ).toBe(true);
    // The EDX's maker line on its card and its bag page.
    expect(
      /<span class="brand"[^>]*>Matador × Carryology · /.test(listing),
      "the listing's EDX card should show Matador × Carryology",
    ).toBe(true);
    expect(
      /<p class="maker kicker"[^>]*>Matador × Carryology<\/p>/.test(sources.get("bags/matador-edx.html") ?? ""),
      "the EDX bag page should show Matador × Carryology",
    ).toBe(true);
    const parseHtml = (html: string) => {
      const win = new Window();
      const doc = new win.DOMParser().parseFromString(html, "text/html");
      return { doc, close: () => win.close() };
    };
    // /sources lists the EDX under both makers.
    const sourcesPage = sources.get("sources.html") ?? "";
    const parsedSources = parseHtml(sourcesPage);
    try {
      const makerItems = [...parsedSources.doc.querySelectorAll("ul.makers li")];
      for (const maker of ["Matador", "Carryology"]) {
        const item = makerItems.find((li) => (li.textContent ?? "").trimStart().startsWith(`${maker}:`));
        expect(
          item?.querySelector('a[href="/bags/matador-edx"]') !== null && item !== undefined,
          `/sources should list the EDX under ${maker}`,
        ).toBe(true);
      }
    } finally {
      parsedSources.close();
    }
    // Every link to Matador's EDX page is followed by its archived copy, with that link text exactly, and no reason
    // given. Only the links that follow the EDX page are read, so another source's archived copy does not count here.
    const page = "https://www.matadorequipment.com/products/matador-x-carryology-edx-ultra-backpack";
    const waybackPrefix = "https://web.archive.org/web/";
    const waybackSuffix = `/${page}`;
    const isWaybackCopy = (href: string | null): boolean => {
      if (!href?.startsWith(waybackPrefix) || !href.endsWith(waybackSuffix)) return false;
      const stamp = href.slice(waybackPrefix.length, href.length - waybackSuffix.length);
      return /^\d{14}$/.test(stamp);
    };
    const expectEdxArchivedCopies = (html: string, pageLabel: string) => {
      const parsed = parseHtml(html);
      try {
        const citations = [...parsed.doc.querySelectorAll("a")].filter((a) => a.getAttribute("href") === page);
        expect(citations.length, `${pageLabel} should cite Matador's EDX page`).toBeGreaterThan(0);
        for (const link of citations) {
          // Walk past DOM comment nodes (Solid hydration markers) to verify the exact ` (<a ...>archived copy</a>)` sequence.
          let cursor = link.nextSibling;
          let openText = "";
          while (cursor && (cursor.nodeType === 8 || cursor.nodeType === 3)) {
            if (cursor.nodeType === 3) openText += cursor.textContent ?? "";
            cursor = cursor.nextSibling;
          }
          const copyLink = cursor?.nodeType === 1 && cursor.nodeName === "A" ? (cursor as unknown as Element) : null;
          let closeText = "";
          let afterCopy = copyLink?.nextSibling ?? null;
          while (afterCopy && (afterCopy.nodeType === 8 || afterCopy.nodeType === 3)) {
            if (afterCopy.nodeType === 3) closeText += afterCopy.textContent ?? "";
            afterCopy = afterCopy.nextSibling;
          }
          expect(
            openText === " (" &&
              copyLink !== null &&
              copyLink.textContent === "archived copy" &&
              isWaybackCopy(copyLink.getAttribute("href")) &&
              closeText.startsWith(")"),
            `${pageLabel}: each link to Matador's EDX page should be followed by its Wayback Machine copy`,
          ).toBe(true);
          // Only this citation is read for a reason: the source link and its copy (text and accessible names) and what
          // follows them up to the end of the citation's element, never the rest of the page.
          const container = link.closest("span, dd, li");
          const citation = [
            container?.textContent ?? "",
            link.getAttribute("aria-label") ?? "",
            copyLink?.getAttribute("aria-label") ?? "",
            copyLink?.getAttribute("title") ?? "",
          ].join(" ");
          expect(
            /redirects|in India|unavailable/i.test(citation),
            `${pageLabel}: an archived copy of Matador's EDX page should give no reason for itself`,
          ).toBe(false);
        }
      } finally {
        parsed.close();
      }
    };
    expectEdxArchivedCopies(sources.get("bags/matador-edx.html") ?? "", "bags/matador-edx.html");
    // No count of the catalogue's makers or brands on a page built from the catalogue: a count could disagree with the Makers
    // lists. (The fabric notes' prose about fabric makers in general, "Two makers were less keen", is not one.)
    const cataloguePages = emitted.filter((f) =>
      /^(?:uhmwpe-backpacks|about|sources|404|bags\/[a-z0-9-]+)\.html$/.test(f),
    );
    expect(cataloguePages.length).toBeGreaterThan(10);
    for (const file of cataloguePages) {
      const parsed = parseHtml(sources.get(file) ?? "");
      try {
        const text = parsed.doc.body?.textContent ?? "";
        expect(
          /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:makers|brands)\b/i.test(text),
          `${file} should not count makers or brands`,
        ).toBe(false);
      } finally {
        parsed.close();
      }
    }
  }, 60_000);

  it("puts the boot snippet, which loads each page family's controls module after the first paint, on every page when the controls script is built", async () => {
    const { sources, generate } = await started(["controls", "listing"]);
    const controls = "assets/controls-AbCdEfGh.js";
    const bagControls = "assets/controls-bag-AbCdEfGh.js";
    const listingControls = "assets/listing-controls-AbCdEfGh.js";
    const full = bootScript(`/${bagControls}`);
    const theme = footerBootScript(`/${controls}`);
    const listing = bootScript(`/${listingControls}`);
    const bundle: Bundle = {
      [sheet.fileName]: sheet,
      [controls]: { type: "chunk", code: "go();\n" },
      [bagControls]: { type: "chunk", code: "bag();\n" },
      [listingControls]: { type: "chunk", code: 'import("./listing-AbCdEfGh.js");\n' },
      "assets/listing-AbCdEfGh.js": { type: "chunk", code: "list();\n" },
    };
    generate(bundle);
    expect(new Set(Object.keys(bundle))).toEqual(
      new Set([controls, bagControls, listingControls, "assets/listing-AbCdEfGh.js"]),
    );
    for (const [page, expected] of [
      ["uhmwpe-backpacks.html", listing],
      ["index.html", full],
      ["404.html", theme],
    ] as const) {
      const html = sources.get(page) ?? "";
      expect(
        [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]),
        page,
      ).toEqual(["<script>"]);
      // ADR-0051: no script file is named in the markup; the inline snippet requests it once the page has painted.
      expect(html, page).toContain(`<script>${expected}</script>`);
    }
    // The boot snippets' hashes (bag, footer and the listing's) and nothing else (ADR-0015 amendment, 2026-11-30).
    const scriptSrc = /script-src ([^;]*);/.exec(sources.get("_headers") ?? "")?.[1]?.split(" ");
    expect(new Set(scriptSrc)).toEqual(new Set(["'self'", sha(full), sha(theme), sha(listing)]));
    expect(scriptSrc).toHaveLength(4);
    // No page's HTML names the lazy listing island directly.
    for (const [file, html] of sources) {
      if (file.endsWith(".html")) expect(html.includes("/assets/listing-AbCdEfGh.js"), file).toBe(false);
    }
  }, 30_000);

  it("loads interactive units on measured pages and reads footer units on content pages", async () => {
    const { sources, generate } = await started(["controls", "listing"]);
    const controls = "assets/controls-AbCdEfGh.js";
    const bagControls = "assets/controls-bag-AbCdEfGh.js";
    const listingControls = "assets/listing-controls-AbCdEfGh.js";
    const full = bootScript(`/${bagControls}`);
    const theme = footerBootScript(`/${controls}`);
    const listing = bootScript(`/${listingControls}`);
    generate({
      [sheet.fileName]: sheet,
      [controls]: { type: "chunk", code: "go();\n" },
      [bagControls]: { type: "chunk", code: "bag();\n" },
      [listingControls]: { type: "chunk", code: 'import("./listing-AbCdEfGh.js");\n' },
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
      const hasUnits = usesUnits(body);
      expect(snippet(html), file).toBe(
        ["uhmwpe-backpacks.html", "backpacks.html"].includes(file) ? listing : hasUnits ? full : theme,
      );
      counts[hasUnits ? "full" : "theme"]++;
    }
    expect(counts.full).toBeGreaterThan(0);
    expect(counts.theme).toBeGreaterThan(0);
    // The listing and the Dragonfly’s version table show measurements; the notes, glossary, compare, about, sources and 404
    // pages do not.
    expect(snippet(sources.get("uhmwpe-backpacks.html") ?? "")).toBe(listing);
    expect(snippet(sources.get("bags/ula-dragonfly-30l.html") ?? "")).toBe(full);
    for (const file of [
      "fabrics.html",
      "fabrics/ultra.html",
      "fabrics/compare.html",
      "glossary.html",
      "about.html",
      "sources.html",
      "404.html",
    ]) {
      expect(snippet(sources.get(file) ?? ""), file).toBe(theme);
    }
  }, 30_000);

  it("keeps the one hashed font file, preloads it on no page and allows same-origin fonts (ADR-0050 amendment)", async () => {
    const { sources, generate } = await started();
    const font = "assets/archivo-latin-AbCd_9-z.woff2";
    const bundle: Bundle = { [sheet.fileName]: sheet, [font]: { type: "asset", fileName: font, source: "wOF2" } };
    generate(bundle);
    // The font stays in the bundle at its hashed path (the immutable cache rule covers /assets/); the sheet is inlined.
    expect(Object.keys(bundle)).toEqual([font]);
    for (const page of ["uhmwpe-backpacks.html", "fabrics/ultra.html", "404.html"]) {
      expect(sources.get(page), page).toContain("<style>");
      expect(sources.get(page), page).not.toContain("preload");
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
    const build = (day: Date) => {
      vi.useFakeTimers({ toFake: ["Date"], now: day });
      try {
        generate({ [sheet.fileName]: { ...sheet } });
        return new Map(sources);
      } finally {
        vi.useRealTimers();
      }
    };
    // Two days the build may run on: security.txt's Expires date must be at least 60 days ahead of the clock
    // (`crawlerFiles`), so a day after that window stops the build instead.
    const expires = Date.parse(SECURITY_TXT_EXPIRES);
    const day = 86_400_000;
    const first = build(new Date(expires - 365 * day));
    const later = build(new Date(expires - 61 * day + 12 * 3_600_000));
    expect(later.get("sitemap.xml")).toBe(first.get("sitemap.xml"));
    expect(later).toEqual(first);
    expect(() => build(new Date(expires - 60 * day + 1))).toThrow(/security\.txt.*SECURITY_TXT_EXPIRES/);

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
    // The eleven fabric notes pages show their date. The listing shows none (owner, 9 Dec 2026) but keeps its data
    // date in the sitemap. Bag, about and sources pages have no date of their own.
    expect(shown.size).toBe(11);
    const listingUrl = "https://carryjournal.com/uhmwpe-backpacks";
    expect(shown.has(listingUrl)).toBe(false);
    const catalogue = realCatalogue();
    expect(dated.get(listingUrl)).toBe(catalogue.section.updated);
    expect(new Map([...dated].filter(([url]) => url !== listingUrl))).toEqual(shown);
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
    // The listing sheet carries the build switch rules the build writes (src/build-switch.ts), the drawings' base
    // alignment rules (build/drawings.ts) and, after them, one angle rule for each of the chart's line slots
    // (src/chart.ts).
    const drawingRules = emittedDrawingRules(emitted);
    expect(drawingRules).not.toBe("");
    const listingHtml = sources.get("uhmwpe-backpacks.html") ?? "";
    const styleStart = listingHtml.indexOf("<style>") + "<style>".length;
    const inlined = listingHtml.slice(styleStart, listingHtml.indexOf("</style>", styleStart));
    // The build switch rules go as far as the listing's largest model (#52).
    const builds = switchBuilds(listingHtml);
    expect(builds).toBeGreaterThanOrEqual(2);
    const head = listingStylesheet(listingSheet.source, emittedDrawingScaleRules(), "", builds);
    expect(inlined.startsWith(head)).toBe(true);
    expect(inlined).toContain(`.card:has(.bsw input[value="${builds}"]:checked) .bp[data-bp="${builds}"]`);
    expect(inlined).not.toContain(`[value="${builds + 1}"]`);
    const slots = [...listingHtml.matchAll(/<g class="r\d+ s(\d+)[^"]*"/g)].map((m) => m[1]);
    expect(slots.length).toBeGreaterThanOrEqual(5);
    for (const slot of slots)
      expect(inlined).toMatch(new RegExp(`\\.chart \\.s${slot}\\{--a-m:-[\\d.]+deg;--ai:-[\\d.]+deg\\}`));
    expect(inlined.slice(head.length).trim().split("\n")).toHaveLength(slots.length);
    for (const [file, html] of sources) {
      if (file.startsWith("bags/")) expect(html.includes(`<style>${inlined}</style>`), file).toBe(true);
    }
    for (const page of ["404.html", "fabrics/ultra.html", "glossary.html"]) {
      expect(sources.get(page), page).toContain(`<style>${sheet.source}</style>`);
    }
  }, 30_000);

  it("draws every built chart with round reference values (site audit 0.18, F-3)", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } });
    const pages = [...sources].filter(([file]) => file.endsWith(".html"));
    expect(pages.length).toBeGreaterThan(5);
    // Counts and booleans with fixed messages only, as above: a failure prints no page text. Run
    // `chartReferenceLabelFindings` from packages/checks over the built page locally to see which label failed.
    const failing = pages.filter(([, html]) => chartReferenceLabelFindings(html).length > 0).length;
    expect(failing, "built pages with a chart label that shows a converted value").toBe(0);
    // Not vacuous: the listing's chart is scanned, its pound ticks include a half pound written with the raw narrow
    // space (the allowed decimal), and the same tick moved off the half pound is caught.
    const listing = sources.get("uhmwpe-backpacks.html") ?? "";
    const halfPound = /(<text class="tick u-i"[^>]*>)\d+\.5\u202flb(<\/text>)/.exec(listing);
    expect(halfPound !== null, "the listing chart has a half-pound tick").toBe(true);
    const off = listing.replace(halfPound?.[0] ?? "", `${halfPound?.[1]}1.3\u202flb${halfPound?.[2]}`);
    expect(chartReferenceLabelFindings(off).length, "a tick off the half pound is caught").toBe(1);
  }, 30_000);

  it("gives each chart line slot the angles of the chart the listing page draws", async () => {
    const { sources, generate } = await started();
    const listingSheet = {
      type: "asset" as const,
      fileName: "assets/styles-listing-AbCdEfGh.css",
      source: "p{margin:0}",
      names: ["styles-listing.css"],
    };
    generate({ [sheet.fileName]: sheet, [listingSheet.fileName]: listingSheet });
    const html = sources.get("uhmwpe-backpacks.html") ?? "";
    const svgStart = html.indexOf('class="chart"');
    expect(svgStart).toBeGreaterThan(-1);
    const svg = html.slice(svgStart, html.indexOf("</svg>", svgStart));
    // The scale as the page draws it, read from its own tick labels: the first and last ticks sit on the plot's edges.
    const attr = (attributes: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(attributes)?.[1] ?? "";
    const ticks = (kind: string, unit: string, coordinate: "x" | "y", offset: number) =>
      [...svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)]
        .filter(([, attributes = ""]) => attr(attributes, "class") === kind)
        .flatMap(([, attributes = "", label = ""]) => {
          const value = new RegExp(`^([\\d\u202f]+)\u202f${unit}$`).exec(label)?.[1];
          return value === undefined
            ? []
            : [{ value: Number(value.replaceAll("\u202f", "")), at: Number(attr(attributes, coordinate)) - offset }];
        });
    const scale = (list: { value: number; at: number }[]) => {
      expect(list.length).toBeGreaterThanOrEqual(2);
      const [first, last] = [list[0], list[list.length - 1]] as [
        { value: number; at: number },
        { value: number; at: number },
      ];
      return Math.abs((last.at - first.at) / (last.value - first.value));
    };
    const pxPerLitre = scale(ticks("tick", "L", "x", 0));
    // A weight tick's text sits 4 units below its gridline.
    const pxPerGram = scale(ticks("tick u-m", "g", "y", 4));
    const angle = (gramsPerLitre: number) => (-Math.atan((gramsPerLitre * pxPerGram) / pxPerLitre) * 180) / Math.PI;
    const style = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));
    const slots = svg.split('<g class="r').slice(1);
    expect(slots.length).toBeGreaterThanOrEqual(5);
    for (const part of slots) {
      const [, metric = "", index = ""] = /^(\d+) s(\d+)/.exec(part) ?? [];
      const litresPerPound =
        /class="ray-l u-i"[^>]*>(\d+)\u202fL\/lb</.exec(part)?.[1] ??
        IMPERIAL_RATES[Number(index)] ??
        IMPERIAL_RATES[IMPERIAL_RATES.length - 1];
      const rule = new RegExp(`\\.chart \\.s${index}\\{--a-m:(-[\\d.]+)deg;--ai:(-[\\d.]+)deg\\}`).exec(style);
      expect(rule, `slot ${index} has its angle rule`).not.toBeNull();
      expect(Math.abs(Number(rule?.[1]) - angle(Number(metric))), `slot ${index} metric angle`).toBeLessThan(0.01);
      expect(
        Math.abs(Number(rule?.[2]) - angle(GRAMS_PER_POUND / Number(litresPerPound))),
        `slot ${index} imperial angle`,
      ).toBeLessThan(0.01);
    }
  }, 30_000);

  it("ships the drawings' cache rule, keeps every security header as it was, and passes the deploy gate's header check", async () => {
    const { sources, generate } = await started(["controls", "listing"]);
    const font = "assets/archivo-latin-AbCd_9-z.woff2";
    generate({
      [sheet.fileName]: sheet,
      "assets/controls-AbCdEfGh.js": { type: "chunk", code: "go();\n" },
      "assets/controls-bag-AbCdEfGh.js": { type: "chunk", code: "bag();\n" },
      "assets/listing-controls-AbCdEfGh.js": { type: "chunk", code: 'import("./listing-AbCdEfGh.js");\n' },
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

  it("gives every drawing address in the built site the hash of the file it points to", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet });
    const addresses = new Set<string>();
    for (const [name, text] of sources) {
      if (name === "_headers" || name.endsWith(".svg")) continue;
      for (const [address] of text.matchAll(/\/drawings\/[^"'()\s<>&]+/g)) addresses.add(address);
    }
    const expected = [...sources]
      .filter(([name]) => name.startsWith("drawings/"))
      .map(([name, svg]) => `/${name}?v=${createHash("sha256").update(svg).digest("hex").slice(0, 6)}`);
    expect(expected.length).toBeGreaterThan(0);
    expect(addresses).toEqual(new Set(expected));
  }, 30_000);

  it("inlines the bag sheet into bag pages and writes every sheet as served beside the output folder (P-8)", async () => {
    const { emitted, sources, generate, out } = await started();
    const bagSheet = {
      type: "asset" as const,
      fileName: "assets/styles-bag-AbCdEfGh.css",
      source: "p{margin:0}.card{margin:1px}",
      names: ["styles-bag.css"],
    };
    const listingSheet = {
      type: "asset" as const,
      fileName: "assets/styles-listing-AbCdEfGh.css",
      source: "p{margin:0}.card{margin:1px}.chart{margin:2px}",
      names: ["styles-listing.css"],
    };
    generate({ [sheet.fileName]: sheet, [bagSheet.fileName]: bagSheet, [listingSheet.fileName]: listingSheet });
    const drawingRules = emittedDrawingRules(emitted);
    expect(drawingRules).not.toBe("");
    // Both sheets carry the build switch rules, up to the highest version a switch on their pages has, and the drawings'
    // base alignment rules; only the listing's takes the chart's line slot angles (src/chart.ts), which the bag pages
    // never draw.
    const bagPages = [...sources].filter(([file]) => file.startsWith("bags/")).map(([, html]) => html);
    const bagBuilds = Math.max(...bagPages.map(switchBuilds));
    expect(bagBuilds).toBeGreaterThanOrEqual(2);
    const bagInlined = bagStylesheet(bagSheet.source, drawingRules, bagBuilds);
    expect(bagInlined).toBe(`${bagSheet.source}\n${buildSwitchCss(bagBuilds)}${drawingRules}`);
    expect(bagInlined).toContain(`.card:has(.bsw input[value="${bagBuilds}"]:checked) .bp[data-bp="${bagBuilds}"]`);
    expect(bagInlined).not.toContain(`[value="${bagBuilds + 1}"]`);
    const listingHtml = sources.get("uhmwpe-backpacks.html") ?? "";
    const styleStart = listingHtml.indexOf("<style>") + "<style>".length;
    const listingInlined = listingHtml.slice(styleStart, listingHtml.indexOf("</style>", styleStart));
    const head = listingStylesheet(listingSheet.source, emittedDrawingScaleRules(), "", switchBuilds(listingHtml));
    expect(listingInlined.startsWith(head)).toBe(true);
    const slotRules = listingInlined.slice(head.length).trim().split("\n");
    expect(slotRules.length).toBeGreaterThanOrEqual(5);
    for (const rule of slotRules) expect(rule).toMatch(/^\.chart \.s\d+\{--a-m:-[\d.]+deg;--ai:-[\d.]+deg\}$/);
    const { models } = realCatalogue();
    expect(models).toHaveLength(bagPages.length);
    const bagSheets = models.map((model) => {
      const html = sources.get(`bags/${model.slug}.html`) ?? "";
      const servedBag = bagInlined + photoRules([model]);
      expect(html.includes(`<style>${servedBag}</style>`), model.slug).toBe(true);
      expect(html.includes("--a-m:")).toBe(false);
      return servedBag;
    });
    // Not in the served folder: a build artefact for the size rows only.
    const dir = join(out, "client.sheets");
    expect(readdirSync(dir).sort()).toEqual(["bag.css", "home.css", "listing.css", "notes.css", "shared.css"]);
    expect(readFileSync(join(dir, "bag.css"), "utf8")).toBe(bagSheets.toSorted((a, b) => b.length - a.length)[0]);
    expect(readFileSync(join(dir, "listing.css"), "utf8")).toBe(listingInlined);
    expect([...sources.keys()].filter((file) => file.endsWith(".css"))).toEqual([]);
  }, 30_000);

  it("moves review and launch lists off the listing and lists every one on a bag page, archived copies included", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet });
    const raw = realCatalogue();
    const LAUNCH_TITLE = "Launch coverage behind “Maker says” lines";
    /** A page's reference links, by group title: each link's address and visible text (without `.sr-only`). */
    const groups = (html: string) => {
      const win = new Window();
      try {
        const doc = new win.DOMParser().parseFromString(html, "text/html");
        return [...doc.querySelectorAll(".refs-g")].map((group) => ({
          title: group.querySelector("h3")?.textContent?.trim() ?? "",
          links: [...group.querySelectorAll("ul.refs a")].map((a) => {
            const visible = [...a.childNodes]
              .filter((n) => !(n.nodeType === 1 && (n as unknown as Element).classList.contains("sr-only")))
              .map((n) => n.textContent ?? "")
              .join("");
            return `${a.getAttribute("href") ?? ""} ${visible}`;
          }),
        }));
      } finally {
        win.close();
      }
    };
    const listingHtml = sources.get("uhmwpe-backpacks.html") ?? "";
    const listingGroups = groups(listingHtml);
    expect(listingGroups.map((g) => g.title)).toEqual(["Makers"]);
    expect(listingHtml).toMatch(/Reviews, videos and owner posts are linked on each bag(?:’|&#8217;)s page\./);
    const reviewed = raw.listing.filter(
      ({ claims, makerSays }) =>
        claims.for.length > 0 || claims.against.length > 0 || claims.notes.length > 0 || makerSays.length > 0,
    );
    expect(reviewed.length).toBeGreaterThan(0);
    // Every bag with points has the `#reviews` section on its own page.
    const withSection = raw.listing.filter(({ slug }) => sources.get(`bags/${slug}.html`)?.includes('id="reviews"'));
    expect(withSection.map(({ slug }) => slug)).toEqual(reviewed.map(({ slug }) => slug));
    const onBags = new Map<string, Set<string>>();
    const byBag = new Map<string, Map<string, string[]>>();
    for (const [file, html] of sources) {
      if (!file.startsWith("bags/")) continue;
      const bagGroups = new Map<string, string[]>();
      for (const { title, links } of groups(html)) {
        bagGroups.set(title, links);
        const seen = onBags.get(title) ?? new Set();
        for (const link of links) seen.add(link);
        onBags.set(title, seen);
      }
      byBag.set(file, bagGroups);
    }
    const entriesOf = (
      items: readonly { name: string; title: string | null; url: string; archived?: string | undefined }[],
    ) =>
      items.flatMap((item) => [
        `${externalHref(item.url)} ${referenceName(item)}`,
        ...(item.archived === undefined ? [] : [`${externalHref(item.archived)} archived copy`]),
      ]);
    // Per bag: exact group titles, addresses, visible titles and archived copies match the catalogue export
    // (including maker pages that belong under "Other sources" when not every link is on the bag page's card).
    for (const model of raw.models) {
      const cited = bagReferences(model, raw.references);
      const expected = [
        ...groupReferences(cited.reviews, new Set(cardHrefs(model))),
        ...(cited.launchCoverage.length > 0 ? [{ title: LAUNCH_TITLE, items: cited.launchCoverage }] : []),
      ];
      const rendered = byBag.get(`bags/${model.slug}.html`) ?? new Map<string, string[]>();
      expect([...rendered.keys()], model.slug).toEqual(expected.map((g) => g.title));
      for (const group of expected) {
        expect(rendered.get(group.title), `${model.slug} / ${group.title}`).toEqual(entriesOf(group.items));
      }
    }
    // Catalogue-wide: every grouped review, maker page not fully on cards ("Other sources"), and launch story appears
    // under the exact same group title with the exact address and visible title on at least one bag page.
    const allCardHrefs = new Set(raw.models.flatMap(cardHrefs));
    const expectedAll = [
      ...groupReferences(raw.references.reviews, allCardHrefs),
      ...(raw.references.launchCoverage.length > 0
        ? [{ title: LAUNCH_TITLE, items: raw.references.launchCoverage }]
        : []),
    ];
    expect(expectedAll.length).toBeGreaterThanOrEqual(4);
    for (const group of expectedAll) {
      const expectedLinks = entriesOf(group.items);
      expect(expectedLinks.length, group.title).toBeGreaterThan(0);
      expect(
        expectedLinks.filter((link) => !onBags.get(group.title)?.has(link)),
        group.title,
      ).toEqual([]);
    }
  }, 30_000);

  it("holds the exact three listing-card points for every side with more than three, in order (task 92)", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet });
    const html = sources.get("uhmwpe-backpacks.html") ?? "";
    const decode = (s: string) => {
      const win = new Window();
      try {
        return new win.DOMParser().parseFromString(s, "text/html").body.textContent ?? "";
      } finally {
        win.close();
      }
    };
    const cardHtml = (slug: string): string => {
      const start = html.indexOf(`id="bag-${slug}"`);
      expect(start, slug).toBeGreaterThan(-1);
      const next = html.indexOf('<li class="card"', start + 1);
      return next === -1 ? html.slice(start) : html.slice(start, next);
    };
    const side = (slug: string, kind: "for" | "against") => {
      const chunk = cardHtml(slug);
      const start = chunk.indexOf(`<div class="pc ${kind}">`);
      expect(start, `${slug} ${kind}`).toBeGreaterThan(-1);
      const end = chunk.indexOf("</div>", start);
      const block = chunk.slice(start, end);
      const items = [...block.matchAll(/<li>(.*?)<\/li>/gs)].map((m) => decode(m[1] ?? ""));
      const rest = /<p class="rest"><a[^>]*>(.*?)<\/a><\/p>/s.exec(block)?.[1];
      return { items, rest: rest ? decode(rest) : null };
    };
    const expected: Record<string, { for?: [string[], string]; against?: [string[], string | null] }> = {
      "aer-city-pack-pro-2-24l": {
        for: [
          [
            "Comfortable to carry.",
            "Stands up on its own, loaded or empty.",
            "The laptop compartment stayed dry in a sudden downpour.",
          ],
          "… 2 more points for the City Pack Pro 2 24L",
        ],
        against: [
          [
            "The main zip doesn’t run as smoothly as the laptop and top-pocket zips.",
            "Front pockets get snug once the main compartment is packed.",
            "The ULTRA fabric’s light crinkle and papery feel won’t suit everyone.",
          ],
          "… 1 more point against the City Pack Pro 2 24L",
        ],
      },
      "aer-travel-pack-4-28l": {
        for: [
          [
            "Plenty of pocket space for travel.",
            "Very comfortable to carry.",
            "A false bottom keeps the laptop above the base.",
          ],
          "… 2 more points for the Travel Pack 4 28L",
        ],
        against: [
          [
            "Feels smaller than the listed 28 L once loaded.",
            "Lower front pocket gets tight and hard to reach when the bag is full.",
            "It’s bulky and can feel awkward to carry on a smaller frame.",
          ],
          "… 2 more points against the Travel Pack 4 28L",
        ],
      },
      "ctactical-ct15-plus": {
        for: [
          [
            "Comfortable harness, with an air channel down the back panel.",
            "The right bottle pocket fits a 46 U.S. fl oz (1.4 L) YETI bottle. The left pocket is smaller to make room for the side handle.",
            "The top quick-access pocket is wide and deep.",
          ],
          "… 2 more points for the CT15 Plus",
        ],
      },
      "ctactical-ct21-plus": {
        for: [
          [
            "Roomy enough for several days of one-bag travel. – waxed canvas version",
            "The hidden back pocket suits a passport or slim wallet. – waxed canvas version",
            "Well made.",
          ],
          "… 1 more point for the CT21 Plus",
        ],
      },
      "evergoods-civic-travel-bag-26l": {
        for: [
          [
            "Plenty of well-organised pockets.",
            "Useful external bottle pockets.",
            "Feels roomier than the 26 L figure suggests.",
          ],
          "… 1 more point for the CIVIC Travel Bag 26L",
        ],
        against: [
          [
            "The stiff back panel’s bottom edges can dig into the lower back.",
            "Can lean forward and tip over if not packed correctly.",
            "The back panel could breathe better; some owners report a sweaty back. – 420D nylon version",
          ],
          "… 1 more point against the CIVIC Travel Bag 26L",
        ],
      },
      "tortuga-superlite-backpack": {
        for: [
          [
            "Comfortable harness, with a channelled back panel.",
            "The laptop sleeve has a false bottom.",
            "The uncoated YKK zips run smoothly.",
          ],
          "… 2 more points for the Superlite Backpack",
        ],
        against: [
          [
            "Does not stand fully upright on its own.",
            "Not much organisation beyond the two main compartments.",
            "Admin and main zip tracks sit together, so the wrong one often gets opened.",
          ],
          null,
        ],
      },
      "ula-cicada-22l": {
        for: [
          [
            "Very light to carry.",
            "Comfortable to wear with light everyday loads.",
            "The EWP’s water bottle pockets sit flush with the sides when empty.",
          ],
          "… 1 more point for the Cicada 22L",
        ],
      },
      "ula-dragonfly-30l": {
        for: [
          [
            "Comfortable to wear.",
            "A 64 U.S. fl oz (1.9 L) water bottle slips easily into either tall mesh side pocket.",
            "Enough pockets to keep gear in order.",
          ],
          "… 2 more points for the Dragonfly 30L",
        ],
        against: [
          [
            "The zipped front mesh pocket has a narrow opening and is hard to use on a full pack. In Jun 2025, an owner called it nearly unusable in that condition.",
            "Zips can feel stiff or sticky.",
            "Not suited to heavy packers or those who want maximum organisation.",
          ],
          "… 2 more points against the Dragonfly 30L",
        ],
      },
    };
    for (const [slug, sides] of Object.entries(expected)) {
      if (sides.for) expect(side(slug, "for"), `${slug} for`).toEqual({ items: sides.for[0], rest: sides.for[1] });
      if (sides.against) {
        expect(side(slug, "against"), `${slug} against`).toEqual({ items: sides.against[0], rest: sides.against[1] });
      }
    }
    expect(side("matador-edx", "for").items).toContain("Comfortable to wear around. – first EDX");
    expect(side("ctactical-ct15-lite", "for").items).toContain(
      "Comfortable harness, with a somewhat airy back panel. – CT15 Plus - ULTRA200X",
    );
    // No listing card renders inline .sup source links under its points.
    expect(html).not.toContain('<span class="sup">');
  }, 30_000);

  it("replaces only known sheet files in <outDir>.sheets and leaves pre-existing unrelated files untouched", async () => {
    const { generate, out } = await started();
    const dir = join(out, "client.sheets");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "unrelated.txt"), "keep me", "utf8");
    // A stale generated sheet from an earlier build should still be cleaned when the new build omits it.
    writeFileSync(join(dir, "bag.css"), "stale{}", "utf8");
    generate({ [sheet.fileName]: sheet });
    expect(readdirSync(dir).sort()).toEqual(["home.css", "notes.css", "shared.css", "unrelated.txt"]);
    expect(readFileSync(join(dir, "unrelated.txt"), "utf8")).toBe("keep me");
  }, 30_000);

  it("keeps allow-listed hashed script chunks and refuses unexpected chunks", async () => {
    const { generate } = await started(["controls", "listing"]);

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

  it("shows no page's reader the noun build or builds (docs/writing.md, S-10)", async () => {
    const { sources, generate } = await started();
    generate({ [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } });
    const pages = [...sources].filter(([file]) => file.endsWith(".html"));
    for (const file of ["uhmwpe-backpacks.html", "bags/aer-travel-pack-4-28l.html", "about.html", "fabrics/ultra.html"])
      expect(sources.has(file), file).toBe(true);
    const texts = pages.map(([file, html]) => ({ file, text: readerText(html) }));
    const unread = texts.filter((page) => page.text === "").map((page) => page.file);
    const uses = texts.flatMap(({ file, text }) => nounUses(text).map((use) => ({ file, use })));
    expect(uses.length + unread.length, wordingReport(uses, unread, inCi(process.env))).toBe(0);
  }, 30_000);
});
