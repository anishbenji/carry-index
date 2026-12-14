import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { PublicCatalogue } from "@cj/schema";
import solid from "@solidjs/vite-plugin";
import type { Plugin } from "vite";
import { createRunnableDevEnvironment, resolveConfig, version as viteVersion } from "vite";
import { bagStylesheet, listingStylesheet, maxBuilds } from "../src/build-switch.ts";
import { chartRules } from "../src/chart.ts";
import { pagePath } from "../src/content-routes.ts";
import { shortAddressRules } from "../src/directory.ts";
import { drawingScaleCss, drawingScales } from "../src/drawing-scale.ts";
import type { renderBody } from "../src/render.tsx";
import { BOOT_SCRIPT_MAX_BYTES, bootScript, footerBootScript } from "../src/scripts/boot.ts";
import { baseAlignCss, listingGeometryCss, loadDrawings } from "./drawings.ts";
import type { LoadedJournal } from "./journal.ts";
import { journalPages, loadJournal } from "./journal.ts";
import { CARDS_IN_HTML, isBackpack, LATER_CSS, listingSheetBags, uhmwpeBackpacks } from "./later-cards.ts";
import type { LoadedContent } from "./notes.ts";
import { checkLinks, contentPages, crawlerFiles, loadContent, pageDates } from "./notes.ts";
import {
  assembleSite,
  CONTENT_JS_BUDGET_BYTES,
  cataloguePath,
  edgeBytes,
  LISTING_JS_BUDGET_BYTES,
  SERVED_SHEET_NAMES,
  sheetsDir,
  sitePages,
  withJournalRules,
} from "./site.ts";

export interface StaticSiteOptions {
  /** The Vite root, `apps/web`. */
  root: string;
  /** That export script; the build runs it with Bun (apps/web may not import the pipeline's code). */
  exporter: string;
  /** The `_headers` source, `public/_headers`; the build replaces its CSP line. */
  headers: string;
  /**
   * The repository root, where the committed drawings are (`drawings/<code>/sketch/`). Without it the site ships no
   * drawings and every card says so (the deploy package's graph tests build a stub site that way).
   */
  repo?: string;
  /**
   * Entry/chunk base names allowed to emit as hashed `assets/<name>-<hash8>.js` files (e.g. `["controls", "listing"]`).
   * Defaults to empty (the build refuses any non-empty script chunk).
   */
  allowedScripts?: readonly string[];
  /** The most bags `/backpacks` may list; only the large-list tests' site raises it (`MAX_PUBLISHED`). */
  maxBackpacks?: number;
  /**
   * `content/materials`, the fabric notes' articles and research notes (`build/notes.ts` reads only the files it
   * names, and fails on a same-site link to a page or anchor the site does not build). Without it the
   * build has no fabric notes, about or sources pages (the deploy package's temp-repository builds).
   */
  notes?: string;
  /**
   * The pipeline's journal command, run with Bun as `exporter` is; needs `repo` and `notes`. Without it, or with no post
   * in `content/journal`, the site has no journal page, menu item or home page line.
   */
  journal?: string;
}

const HASHED_SCRIPT = /^assets\/([a-z0-9_-]+)-[A-Za-z0-9_-]{8}\.js$/;
/** The site's one font file (ADR-0050), emitted by Vite from the stylesheet's `url()` with a content hash. */
const HASHED_FONT = /^assets\/[a-z0-9_-]+-[A-Za-z0-9_-]{8}\.woff2$/;

/**
 * The static-first site (ADR-0015's fallback, as spike PR 8 built it), written by the client build itself so the
 * build-graph report (`moduleGraph`) lists every page with its SHA-256.
 *
 * - `buildStart` runs the pipeline's catalogue export, then loads `src/render.tsx` through Vite's module runner, compiled by the Solid plugin for the server in
 *   its non-hydratable mode, and passes it and every file it loaded to `addWatchFile`: `moduleGraph` records watched files,
 *   so the build fails if the page code reached anything private, as it does for the bundle's own modules. It also
 *   reads the fabric notes' articles and research notes (`build/notes.ts`) and watches those files, so the report
 *   lists them too.
 * - The build's inputs are the three stylesheets (`src/styles.css`, `src/bag.css` for the bag pages and
 *   `src/listing.css` for the listing) and the controls script. `generateBundle` takes Vite's processed CSS out of the
 *   bundle, renders every page with its stylesheet inlined (ADR-0018) and an inline boot snippet (the full one on pages
 *   with unit labels, the footer one on the rest), and emits the pages, `_redirects`, `sitemap.xml`,
 *   `robots.txt`, and `_headers` with the site's one CSP hash set. The only script chunks kept are the allow-listed
 *   `controls` and `listing` ones; any other chunk with code fails the build. The one hashed font file the stylesheets
 *   name (ADR-0050) stays in the bundle, and no page preloads it; a second font file fails the build.
 */
/**
 * Loads `src/render.tsx` under `root` through a Vite module runner, set up as Vite's `runnerImport` sets one up, with
 * the Solid plugin compiling for the server in its non-hydratable mode. Returns its `renderBody` and every file the
 * runner evaluated, the entry included.
 *
 * Nothing is external (N3), but a specifier built at run time (`import("@cj/" + name)`) cannot be rewritten by Vite,
 * and the runner hands it to Node as an external module, which `runnerImport` leaves out of its file list (N9). So
 * every evaluated module is inspected, and an externalized one that is not a Node built-in (by `isBuiltin` on its
 * specifier, so a `data:` URL module fails too) fails the build: the graph check could not vouch for it.
 */
export async function loadRenderer(root: string): Promise<{ render: typeof renderBody; files: string[] }> {
  const entry = `${root}src/render.tsx`;
  const config = await resolveConfig(
    {
      configFile: false,
      envDir: false,
      cacheDir: process.cwd(),
      root,
      mode: "production",
      logLevel: "warn",
      environments: {
        inline: {
          consumer: "server",
          dev: { moduleRunnerTransform: true },
          resolve: { noExternal: true, mainFields: [], conditions: ["node"] },
        },
      },
      // The config resolves as `serve`, where the Solid plugin would otherwise pick development builds (N6).
      plugins: [solid({ dev: false })],
    },
    "serve",
  );
  const environment = createRunnableDevEnvironment("inline", config, {
    runnerOptions: { hmr: { logger: false } },
    hot: false,
  });
  await environment.init();
  try {
    const module = (await environment.runner.import(entry)) as { renderBody: typeof renderBody };
    const files = [entry];
    const external: string[] = [];
    for (const evaluated of environment.runner.evaluatedModules.urlToIdModuleMap.values()) {
      const meta = evaluated.meta;
      if (meta && "externalize" in meta) {
        // Only a Node built-in may load outside the graph; Vite also marks data: URL modules "builtin" (N16).
        if (!isBuiltin(meta.externalize)) {
          external.push(meta.externalize.startsWith("file:") ? fileURLToPath(meta.externalize) : meta.externalize);
        }
      } else if (evaluated.file && evaluated.file !== entry) {
        files.push(evaluated.file);
      }
    }
    if (external.length > 0) {
      throw new Error(
        `cj-static-site: the page code loaded ${external.length} module(s) outside the build graph: ${external.join(", ")}`,
      );
    }
    return { render: module.renderBody, files };
  } finally {
    await environment.close();
  }
}

/**
 * Why the build must stop over a boot snippet as it will be inlined (the controls path written into it), or undefined
 * when each is strictly under `BOOT_SCRIPT_MAX_BYTES` (ADR-0015 / ADR-0017). The unit tests check the snippets built
 * with a sample path; this checks the ones the build ships.
 */
export function bootSnippetsOverBudget(snippets: Readonly<Record<string, string | undefined>>): string | undefined {
  for (const [name, snippet] of Object.entries(snippets)) {
    if (snippet === undefined) continue;
    const bytes = Buffer.byteLength(snippet, "utf8");
    if (bytes >= BOOT_SCRIPT_MAX_BYTES) {
      return `cj-static-site: the ${name} snippet is ${bytes} B, not under the ${BOOT_SCRIPT_MAX_BYTES} B budget (ADR-0015)`;
    }
  }
  return undefined;
}

/** A built script chunk, as far as `controlsChunkProblem` reads it. */
interface ScriptChunk {
  code: string;
  imports?: readonly string[];
  dynamicImports?: readonly string[];
  moduleIds?: readonly string[];
}

/** The listing island's own modules and Vite's preload helper, by module id. */
const NOT_IN_CONTROLS = /\/src\/scripts\/(?:listing|listing-dom|sort-filter)\.ts(?:\?|$)|vite\/preload-helper/;

/**
 * Why the build must stop over a non-listing controls chunk (`controls` on fabric/site pages, `controls-bag` on bag
 * pages), or undefined: it imports another chunk (the listing's, or any shared chunk that would add a request chain),
 * or holds the listing's code, return-to-bag state, or Vite's preload helper.
 */
export function controlsChunkProblem(chunk: ScriptChunk, name = "controls"): string | undefined {
  const imports = [...(chunk.imports ?? []), ...(chunk.dynamicImports ?? [])];
  const modules = (chunk.moduleIds ?? []).filter((id) => NOT_IN_CONTROLS.test(id));
  const found = [
    ...imports.map((file) => `imports ${file}`),
    ...modules.map((id) => `holds ${id.replace(/^\0/, "")}`),
    ...(/\bimport\s*\(/.test(chunk.code) ? ["calls import()"] : []),
    ...(chunk.code.includes("vite:preloadError") ? ["holds Vite's preload helper"] : []),
    ...(chunk.code.includes("cj-island-reload") ? ["holds the listing island loader"] : []),
    ...(chunk.code.includes("#place;") ? ["holds the listing's return-to-bag code"] : []),
    ...(name === "controls" && chunk.code.includes("cj-units") ? ["holds unit-switching code"] : []),
    ...(name === "controls-bag" && chunk.code.includes(".sheet-nav") ? ["holds fabric-note nav code"] : []),
  ];
  return found.length === 0
    ? undefined
    : `cj-static-site: the ${name} script, which non-listing pages load, ${found.join("; ")}`;
}

const ENTRY_QUERY = /\?entry=(bag|listing|large)$/;

/** The exact Vite version whose `\0vite/preload-helper.js` contract has been verified for our pass-through override. */
export const PRELOAD_HELPER_VITE_VERSION = "8.3.8";

/**
 * Pass-through replacement for Vite's `\0vite/preload-helper.js` (safe while `modulePreload: false` and the lazy
 * listing island has no CSS deps). Pinned to `PRELOAD_HELPER_VITE_VERSION` so a Vite upgrade fails closed instead of
 * silently retaining an unreviewed override.
 */
export function preloadHelperOverride(currentViteVersion: string = viteVersion): string {
  if (currentViteVersion !== PRELOAD_HELPER_VITE_VERSION) {
    throw new Error(
      `cj-static-site: the Vite preload-helper override was checked only against Vite ${PRELOAD_HELPER_VITE_VERSION}, not ${currentViteVersion}`,
    );
  }
  return "export const __vitePreload = (base) => base();";
}

export function staticSite(options: StaticSiteOptions): Plugin {
  const scriptsDir = resolve(options.root, "src/scripts");
  const listingModule = resolve(scriptsDir, "listing.ts");
  const entryTagByFile = new Map([
    [resolve(scriptsDir, "controls-bag.ts"), "bag"],
    [resolve(scriptsDir, "controls-listing.ts"), "listing"],
    [resolve(scriptsDir, "large-list.ts"), "large"],
  ]);
  let catalogue: PublicCatalogue | undefined;
  let drawings: ReturnType<typeof loadDrawings> | undefined;
  let render: typeof renderBody | undefined;
  let notes: LoadedContent | undefined;
  let journal: LoadedJournal = { posts: [], files: [] };
  let headers = "";
  let published: string[] = [];
  let exportPath = "";
  let servedSheets = "";
  return {
    name: "cj-static-site",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      exportPath = cataloguePath(resolve(config.root, config.build.outDir));
      servedSheets = sheetsDir(resolve(config.root, config.build.outDir));
    },
    resolveId: {
      // Tag relative imports inside `src/scripts/` per entry (`?entry=bag` / `?entry=listing`) so Rolldown keeps each
      // page-type controls bundle self-contained with zero shared chunks and zero extra request chains.
      order: "pre",
      handler(source, importer) {
        if (!importer || !source.startsWith("./")) return null;
        const match = ENTRY_QUERY.exec(importer);
        const importerPath = match ? importer.slice(0, match.index) : importer;
        const tag = match?.[1] ?? entryTagByFile.get(importerPath);
        if (!tag) return null;
        // The large list's filters take the parts every other page is built without.
        const part = tag === "large" && source === "./later-off.ts" ? "./later-on.ts" : source;
        const target = resolve(dirname(importerPath), part);
        if (target === listingModule || !target.startsWith(`${scriptsDir}/`) || !target.endsWith(".ts")) return null;
        return `${target}?entry=${tag}`;
      },
    },
    load: {
      order: "pre",
      handler(id) {
        // The build sets `modulePreload: false` and the lazy listing island has no CSS deps, so Vite's ~750 B preload
        // helper is dead weight; replacing it with a pass-through (pinned to the verified Vite version) lets Rolldown
        // inline raw `import("./listing-*.js")`.
        if (id === "\0vite/preload-helper.js") return preloadHelperOverride(viteVersion);
        const match = ENTRY_QUERY.exec(id);
        if (!match) return null;
        const realPath = id.slice(0, match.index);
        if (!realPath.startsWith(`${scriptsDir}/`) || !realPath.endsWith(".ts")) return null;
        this.addWatchFile(realPath);
        return readFileSync(realPath, "utf8");
      },
    },
    async buildStart() {
      // Dedicated self-contained entries per page family when controls are built: bag pages (`controls-bag`) and the
      // listing (`listing-controls`, which lazily imports `listing.ts`); `controls` itself serves non-unit pages.
      if (options.allowedScripts?.includes("controls")) {
        this.emitFile({ type: "chunk", id: resolve(scriptsDir, "controls-bag.ts"), name: "controls-bag" });
        this.emitFile({ type: "chunk", id: resolve(scriptsDir, "controls-listing.ts"), name: "listing-controls" });
      }
      // A fresh export for every build, beside this build's output folder (N4), read once and removed, so a page can
      // never be made from a stale, shared or hand-edited file.
      // The exporter also writes the data files it read, so the build graph's private-path check sees them (35 r9).
      const inputsPath = `${exportPath}.inputs.json`;
      const exported = spawnSync("bun", [options.exporter, exportPath, inputsPath], { stdio: "inherit" });
      if (exported.status !== 0) this.error("cj-static-site: the catalogue export failed (see above)");
      let dataFiles: unknown;
      try {
        catalogue = JSON.parse(readFileSync(exportPath, "utf8")) as PublicCatalogue;
        dataFiles = JSON.parse(readFileSync(inputsPath, "utf8"));
      } catch {
        // Its own output, but never print a parser's message or excerpt (35 r9).
        this.error("cj-static-site: the catalogue export's output is not valid JSON");
      } finally {
        rmSync(exportPath, { force: true });
        rmSync(inputsPath, { force: true });
      }
      if (!Array.isArray(dataFiles) || !dataFiles.every((file) => typeof file === "string")) {
        this.error("cj-static-site: the catalogue export's list of data files is malformed");
      }
      // Only a build with a list that needs it makes the large list's script, so no other build ships or changes a file.
      if (options.allowedScripts?.includes("bags") && catalogue.models.filter(isBackpack).length > CARDS_IN_HTML)
        this.emitFile({ type: "chunk", id: resolve(scriptsDir, "large-list.ts"), name: "large-list" });
      const loaded = await loadRenderer(options.root);
      render = loaded.render;
      // Only the drawings the validated catalogue approves are read, emitted and shown (35 r8).
      drawings = options.repo
        ? loadDrawings(options.repo, catalogue.models)
        : { sets: {}, files: new Map(), sources: [] };
      // The notes are read through the guarded reader from the repository root down (35 r9).
      notes = options.notes === undefined ? undefined : loadContent(options.notes, options.repo ?? options.notes);
      if (options.journal !== undefined && options.repo !== undefined)
        journal = loadJournal(options.journal, options.repo);
      for (const file of [
        ...loaded.files,
        ...(notes?.files ?? []),
        ...journal.files,
        options.headers,
        ...drawings.sources,
        ...(dataFiles as string[]),
      ]) {
        this.addWatchFile(file);
      }
      headers = readFileSync(options.headers, "utf8");
      if (options.repo !== undefined) {
        const addresses = join(options.repo, "data/published-addresses.json");
        this.addWatchFile(addresses);
        published = JSON.parse(readFileSync(addresses, "utf8")) as string[];
        if (!Array.isArray(published) || !published.every((address) => typeof address === "string")) {
          this.error("cj-static-site: data/published-addresses.json is not a list of addresses");
        }
      }
    },
    generateBundle(_output, bundle) {
      if (!catalogue || !render || !drawings)
        this.error("cj-static-site: buildStart did not load the catalogue and renderer");
      if (options.notes !== undefined && !notes) this.error("cj-static-site: buildStart did not load the notes");
      const sheets = Object.values(bundle).filter((file) => file.type === "asset" && file.fileName.endsWith(".css"));
      // The shared sheet (`src/styles.css`) and, when built, the bag pages' sheet (`src/bag.css`, entry `styles-bag`),
      // which composes the shared, gallery and card rules, and the listing's (`src/listing.css`, entry
      // `styles-listing`), which composes shared and card rules before its own.
      const isSheet = (entry: string, source: string) => (file: (typeof sheets)[number]) =>
        file.type === "asset" &&
        // Both lists can be absent on an asset another plugin emits; then it is not that sheet.
        ((file.names ?? []).some((name) => name.startsWith(entry)) ||
          (file.originalFileNames ?? []).some((name) => name.endsWith(source)));
      const isHomeSheet = isSheet("styles-home", "/src/landing.css");
      const isListingSheet = isSheet("styles-listing", "/src/listing.css");
      const isBagSheet = isSheet("styles-bag", "/src/bag.css");
      const homeSheets = sheets.filter(isHomeSheet);
      const listingSheets = sheets.filter(isListingSheet);
      const bagSheets = sheets.filter(isBagSheet);
      const sharedSheets = sheets.filter((file) => !isHomeSheet(file) && !isListingSheet(file) && !isBagSheet(file));
      const [sheet] = sharedSheets;
      const [homeSheet] = homeSheets;
      const [listingSheet] = listingSheets;
      const [bagSheet] = bagSheets;
      if (
        sharedSheets.length !== 1 ||
        homeSheets.length > 1 ||
        listingSheets.length > 1 ||
        bagSheets.length > 1 ||
        sheet?.type !== "asset"
      ) {
        this.error(
          `cj-static-site: expected the shared stylesheet and at most one each for home, bag and listing, found ${sheets.length}`,
        );
      }
      const text = (source: string | Uint8Array) =>
        withJournalRules(
          (typeof source === "string" ? source : new TextDecoder().decode(source)).trim(),
          journal.posts.length > 0,
        );
      const css = text(sheet.source);
      // The listing and bag pages' sheets both take the drawings' base alignment rules and build switch rules; the bag sheet is finished here,
      // the listing sheet below, once the listing's chart models are known.
      const drawingRules = baseAlignCss(drawings.sets);
      const bagCss =
        bagSheet?.type === "asset"
          ? bagStylesheet(text(bagSheet.source), drawingRules, maxBuilds(catalogue.models))
          : undefined;
      const allowed = new Set(options.allowedScripts ?? []);
      if (allowed.has("controls")) {
        allowed.add("controls-bag");
        allowed.add("listing-controls");
      }
      if (allowed.has("bags")) allowed.add("large-list");
      const keptScripts = new Map<string, number>();
      const scriptFiles = new Map<string, string>();
      const fonts: string[] = [];
      for (const [name, file] of Object.entries(bundle)) {
        // The font the stylesheets name stays in the bundle, at its hashed path.
        if (file.type === "asset" && HASHED_FONT.test(name)) {
          fonts.push(name);
          continue;
        }
        if (file.type === "chunk" && file.code.trim() !== "") {
          const match = HASHED_SCRIPT.exec(name);
          const base = match?.[1];
          if (base !== undefined && allowed.has(base)) {
            const problem =
              base === "controls" || base === "controls-bag" ? controlsChunkProblem(file, base) : undefined;
            if (problem !== undefined) this.error(problem);
            keptScripts.set(base, edgeBytes(file.code));
            scriptFiles.set(base, name);
            continue;
          }
          this.error(`cj-static-site: the public build ships no script, but it emitted ${name}`);
        }
        // The stylesheet is inlined into every page, and an empty chunk is only the stylesheet entry's shell.
        delete bundle[name];
      }
      // Every page carries an inline boot snippet (the full one on bag pages and the listing, the lightweight controls on
      // pages with only a footer unit label, ADR-0015 amendment 2026-11-30), which loads that page family's controls entry after first paint
      // (ADR-0051). Only `controls-listing` imports the lazy `listing` island.
      const controls = scriptFiles.get("controls");
      if (allowed.has("controls") && !controls) this.error("cj-static-site: the controls script was not built");
      const directory = scriptFiles.get("bags");
      if (allowed.has("bags") && !directory) this.error("cj-static-site: the directory script was not built");
      const largeList = scriptFiles.get("large-list");
      const listing = scriptFiles.get("listing");
      if (allowed.has("listing") && !listing) this.error("cj-static-site: the listing script was not built");
      const bagControls = scriptFiles.get("controls-bag");
      if (allowed.has("controls-bag") && !bagControls) {
        this.error("cj-static-site: the controls-bag script was not built");
      }
      const listingControls = scriptFiles.get("listing-controls");
      if (allowed.has("listing-controls") && !listingControls) {
        this.error("cj-static-site: the listing-controls script was not built");
      }
      const listingControlsChunk = listingControls ? bundle[listingControls] : undefined;
      if (listingControlsChunk?.type === "chunk" && listingControlsChunk.code.includes("vite:preloadError")) {
        this.error("cj-static-site: listing-controls holds Vite's preload helper");
      }
      const boot = bagControls ? bootScript(`/${bagControls}`) : undefined;
      const listingBoot = listingControls ? bootScript(`/${listingControls}`) : undefined;
      // Content pages apply saved footer units at first paint using their existing lightweight controls.
      const themeBoot = controls ? footerBootScript(`/${controls}`) : undefined;
      const overBudget = bootSnippetsOverBudget({ boot, "content boot": themeBoot, "listing boot": listingBoot });
      if (overBudget !== undefined) this.error(overBudget);
      if (keptScripts.size > 0) {
        const bootEdge = boot === undefined ? 0 : edgeBytes(boot);
        const themeBootEdge = themeBoot === undefined ? 0 : edgeBytes(themeBoot);
        const bagBytes = keptScripts.get("controls-bag") ?? keptScripts.get("controls") ?? 0;
        const themeBytes = keptScripts.get("controls") ?? 0;
        const maxContentJs = Math.max(bagBytes + bootEdge, themeBytes + themeBootEdge);
        if (maxContentJs > CONTENT_JS_BUDGET_BYTES) {
          this.error(
            `cj-static-site: content JS is ${maxContentJs} B at edge compression, over the 8 KB budget (ADR-0017)`,
          );
        }
        const listingBootEdge = listingBoot === undefined ? bootEdge : edgeBytes(listingBoot);
        const listingBytes =
          (keptScripts.get("listing-controls") ?? keptScripts.get("controls") ?? 0) +
          (keptScripts.get("listing") ?? 0) +
          listingBootEdge;
        if (listingBytes > LISTING_JS_BUDGET_BYTES) {
          this.error(
            `cj-static-site: listing JS is ${listingBytes} B at edge compression, over the 15 KB budget (ADR-0017)`,
          );
        }
      }
      if (fonts.length > 1) {
        this.error(
          `cj-static-site: the site ships one font file (ADR-0050), but the build emitted ${fonts.join(", ")}`,
        );
      }
      const [font] = fonts;
      const base = sitePages(catalogue, drawings.sets);
      // The listing sheet takes the build switch rules, written for as many builds as the listing's largest model has,
      // the drawings' base alignment rules and the listing chart's line angles, all worked out from the same models the
      // listing page draws.
      let listingCss: string | undefined;
      let largeListCss: string | undefined;
      if (listingSheet?.type === "asset") {
        const makers = catalogue.references?.makers;
        if (!Array.isArray(makers)) {
          this.error("cj-static-site: the catalogue export is missing its maker references");
        }
        const onBackpacks = catalogue.models.filter(isBackpack);
        const onUhmwpe = uhmwpeBackpacks(catalogue.models);
        const large = onBackpacks.length > CARDS_IN_HTML;
        const largeUhmwpe = onUhmwpe.length > CARDS_IN_HTML;
        const { sets } = drawings;
        const scales = drawingScales(catalogue.models, sets);
        const builds = maxBuilds(catalogue.models);
        const sheet = (models: PublicCatalogue["listing"], chartCss: string, rules = "") =>
          listingStylesheet(
            text(listingSheet.source),
            drawingScaleCss(scales) + listingGeometryCss(models, sets, scales) + rules,
            chartCss,
            builds,
          );
        // Each listed bag costs the sheet a rule, so a large list has one of its own, with its bags' rules alone.
        listingCss = sheet(
          listingSheetBags(catalogue),
          chartRules(catalogue.listing, [
            [large ? [] : onBackpacks, ".bc"],
            [largeUhmwpe ? [] : onUhmwpe, ".uc"],
          ]),
        );
        if (large)
          largeListCss = sheet(onBackpacks, chartRules(onBackpacks, [[largeUhmwpe ? onUhmwpe : [], ".uc"]]), LATER_CSS);
      }
      if (notes)
        checkLinks(
          notes.articles,
          base.map((page) => pagePath(page.file)),
          journal.posts,
        );
      const pages = [...base, ...(notes ? contentPages(notes, catalogue) : []), ...journalPages(journal.posts)];
      const renderPage = render;
      const site = assembleSite({
        pages,
        renderBody: (page) => renderPage(page, journal.posts[0]),
        css,
        ...(homeSheet?.type === "asset" ? { homeCss: text(homeSheet.source) } : {}),
        ...(listingCss === undefined ? {} : { listingCss }),
        ...(largeListCss === undefined ? {} : { largeListCss }),
        ...(bagCss === undefined ? {} : { bagCss }),
        headers,
        ...(directory ? { directorySrc: `/${directory}` } : {}),
        ...(largeList ? { largeListSrc: `/${largeList}` } : {}),
        ...(options.maxBackpacks === undefined ? {} : { maxBackpacks: options.maxBackpacks }),
        redirects: shortAddressRules(
          catalogue.models,
          published,
          pages.map((page) => page.file),
        ),
        // The bag drawings and the fabric notes' figures, each a cleaned file served from the site's own origin.
        assets: new Map([...drawings.files, ...(notes?.figures ?? [])]),
        ...(controls && bagControls && boot && themeBoot
          ? {
              inlineScript: boot,
              themeScript: themeBoot,
              scriptSrc: `/${bagControls}`,
              themeScriptSrc: `/${controls}`,
            }
          : {}),
        ...(listingBoot && listingControls
          ? { listingScript: listingBoot, listingScriptSrc: `/${listingControls}` }
          : {}),
        ...(font ? { fontHref: `/${font}` } : {}),
      });
      // Each sheet as pages are given it, beside the output folder (never served), for the size check's rows. Only the
      // known generated sheets are written or removed, so unrelated files beside a custom `--outDir` are untouched.
      mkdirSync(servedSheets, { recursive: true });
      for (const name of SERVED_SHEET_NAMES) {
        const file = join(servedSheets, `${name}.css`);
        const content = site.served.get(name);
        if (content !== undefined) writeFileSync(file, content);
        else rmSync(file, { force: true });
      }
      const crawler = crawlerFiles(
        pages.filter((page) => page.canonical === undefined).map((page) => page.file),
        pageDates(catalogue, notes?.articles ?? [], journal.posts),
      );
      for (const [fileName, source] of [...site.files, ...crawler]) this.emitFile({ type: "asset", fileName, source });
    },
  };
}
