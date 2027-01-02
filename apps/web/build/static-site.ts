import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import solid from "@solidjs/vite-plugin";
import type { Plugin } from "vite";
import { createRunnableDevEnvironment, resolveConfig, version as viteVersion } from "vite";
import { listingStylesheet, maxBuilds } from "../src/build-switch.ts";
import { pagePath } from "../src/content-routes.ts";
import { combinedListings, directoryPages, shortAddressRules, TYPE_SECTIONS } from "../src/directory.ts";
import type { renderBody } from "../src/render.tsx";
import { listPath, NOT_FOUND_FILE } from "../src/routes.ts";
import { BOOT_SCRIPT_MAX_BYTES, bootScript, footerBootScript } from "../src/scripts/boot.ts";
import { sizedModels } from "../src/view.ts";
import { backpacksPageChecks } from "./backpack-size.ts";
import { cardHeightsCss } from "./card-heights.ts";
import { everyBagProblems } from "./every-bag.ts";
import { fitAssets } from "./fit.ts";
import { CARDS_IN_HTML, fabricLists, isBackpack, LATER_CSS } from "./later-cards.ts";
import { loadSite } from "./load-site.ts";
import { minifyCss } from "./minify-css.ts";
import { crawlerFiles, pageDates } from "./notes.ts";
import { sharingCards, sharingImages } from "./sharing.ts";
import {
  assembleSite,
  CONTENT_JS_BUDGET_BYTES,
  cataloguePath,
  edgeBytes,
  LISTING_JS_BUDGET_BYTES,
  SERVED_SHEET_NAMES,
  sheetsDir,
  withJournalRules,
} from "./site.ts";
import { checkSourceNames, sourceNames } from "./source-names.ts";
import { detailsAsset, weightAssets } from "./weight-chart.ts";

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
  /** Minified styles packaged with the verified fit summary. */
  fitCss?: { summary: string; rules: string };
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
  /** Committed sharing PNGs. Omitted for synthetic sites without approved drawings. */
  sharing?: string;
  /** Tests only: a bundle without the bag sheet builds its bag pages on the shared one (`assembleSite`). */
  testWithoutBagSheet?: true;
}

const HASHED_SCRIPT = /^assets\/([a-z0-9_-]+)-[A-Za-z0-9_-]{8}\.js$/;
/** The site's one font file (ADR-0050), emitted by Vite from the stylesheet's `url()` with a content hash. */
const HASHED_FONT = /^assets\/[a-z0-9_-]+-[A-Za-z0-9_-]{8}\.woff2$/;

/** The most faults a stopped build lists: one mistake in a list can be a fault for every bag on it. */
const SHOWN_PROBLEMS = 30;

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
 *   `robots.txt`, and `_headers` with the pages' CSP hash sets. The only script chunks kept are the allow-listed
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
 * Why the build must stop over a non-listing controls chunk (`controls` on fabric/site pages, `bag-controls` on bag
 * pages), or undefined: it imports another chunk (the listing's, or any shared chunk that would add a request chain),
 * or holds the listing's code, return-to-bag state, or Vite's preload helper.
 */
export function controlsChunkProblem(chunk: ScriptChunk, name = "controls"): string | undefined {
  const imports = [
    ...(chunk.imports ?? []),
    ...(chunk.dynamicImports ?? []).filter(
      (file) => name !== "bag-controls" || !/^assets\/airlines-[\w-]{8}\.js$/.test(file),
    ),
  ];
  const modules = (chunk.moduleIds ?? []).filter((id) => NOT_IN_CONTROLS.test(id));
  const found = [
    ...imports.map((file) => `imports ${file}`),
    ...modules.map((id) => `holds ${id.replace(/^\0/, "")}`),
    ...(/\bimport\s*\(/.test(
      name === "bag-controls" ? chunk.code.replace(/import\(['"`]\.\/airlines-[\w-]{8}\.js['"`]\)/g, "") : chunk.code,
    )
      ? ["calls import()"]
      : []),
    ...(chunk.code.includes("vite:preloadError") ? ["holds Vite's preload helper"] : []),
    ...(chunk.code.includes("cj-island-reload") ? ["holds the listing island loader"] : []),
    ...(chunk.code.includes("#place;") ? ["holds the listing's return-to-bag code"] : []),
    ...(name === "controls" && chunk.code.includes("cj-units") ? ["holds unit-switching code"] : []),
    ...((name === "bag-controls" || name === "home-controls") && chunk.code.includes(".sheet-nav")
      ? ["holds fabric-note nav code"]
      : []),
    ...(name === "home-controls" && (chunk.code.includes("airlines-") || chunk.code.includes("Find an airline"))
      ? ["holds airline-fit code"]
      : []),
  ];
  return found.length === 0
    ? undefined
    : `cj-static-site: the ${name} script, which non-listing pages load, ${found.join("; ")}`;
}

const ENTRY_QUERY = /\?entry=(bag|home|listing|large|combined|directory|numbered)$/;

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
  /** The modules of the chart's script that load another with `import()`. */
  const chartImporters = new Set(["weight-chart.ts", "../weight/draw.ts"].map((file) => resolve(scriptsDir, file)));
  const entryTagByFile = new Map([
    [resolve(scriptsDir, "controls-bag.ts"), "bag"],
    [resolve(scriptsDir, "controls-home.ts"), "home"],
    [resolve(scriptsDir, "controls-listing.ts"), "listing"],
    [resolve(scriptsDir, "bags.ts"), "directory"],
    [resolve(scriptsDir, "numbered-bags.ts"), "numbered"],
    [resolve(scriptsDir, "large-list.ts"), "large"],
    [resolve(scriptsDir, "large-combined.ts"), "combined"],
  ]);
  let siteData: ReturnType<typeof loadSite> | undefined;
  let sharing: ReturnType<typeof sharingImages> | undefined;
  let render: typeof renderBody | undefined;
  let headers = "";
  let published: string[] = [];
  let fit: ReturnType<typeof fitAssets> | undefined;
  type Plot = Awaited<ReturnType<typeof weightAssets>> & { details: ReturnType<typeof detailsAsset> };
  /** The combined lists' interactive charts, by the list's file. */
  const plots = new Map<string, Plot>();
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
        // Another dynamic importer would otherwise turn the pass-through into a shared request.
        if (source === "\0vite/preload-helper.js") {
          if (importer?.endsWith("?entry=bag")) return "\0cj-bag-preload";
          if (importer && chartImporters.has(importer)) return "\0cj-chart-preload";
        }
        if (!importer || !source.startsWith(".")) return null;
        const match = ENTRY_QUERY.exec(importer);
        const importerPath = match ? importer.slice(0, match.index) : importer;
        const tag = match?.[1] ?? entryTagByFile.get(importerPath);
        // The combined list's script shares `routes.ts` and `card-tree.ts` with the large list's. It takes copies of its own,
        // since a shared chunk would be one more request for both and would change the large list's file.
        if (!tag || (tag !== "combined" && !source.startsWith("./"))) return null;
        // The large list's filters take the parts every other page is built without.
        const large = tag === "large" || tag === "combined";
        const part =
          large && source === "./later-off.ts"
            ? "./later-on.ts"
            : tag === "combined" && source === "./combined-off.ts"
              ? "./combined-on.ts"
              : tag === "numbered" && source === "./other-pages-off.ts"
                ? "./other-pages-on.ts"
                : source;
        const target = resolve(dirname(importerPath), part);
        if (
          target === resolve(scriptsDir, "airlines.ts") ||
          target === listingModule ||
          (tag !== "combined" && !target.startsWith(`${scriptsDir}/`)) ||
          !target.endsWith(".ts")
        )
          return null;
        return `${target}?entry=${tag}`;
      },
    },
    load: {
      order: "pre",
      handler(id) {
        // The build sets `modulePreload: false` and the lazy listing island has no CSS deps, so Vite's ~750 B preload
        // helper is dead weight; replacing it with a pass-through (pinned to the verified Vite version) lets Rolldown
        // inline raw `import("./listing-*.js")`.
        if (["\0vite/preload-helper.js", "\0cj-bag-preload", "\0cj-chart-preload"].includes(id))
          return preloadHelperOverride(viteVersion);
        const match = ENTRY_QUERY.exec(id);
        if (!match) return null;
        const realPath = id.slice(0, match.index);
        if ((match[1] !== "combined" && !realPath.startsWith(`${scriptsDir}/`)) || !realPath.endsWith(".ts"))
          return null;
        this.addWatchFile(realPath);
        return readFileSync(realPath, "utf8");
      },
    },
    async buildStart() {
      // Dedicated self-contained entries per page family when controls are built: bag pages (`bag-controls`), home
      // (`home-controls`) and the listing (`listing-controls`, which lazily imports `listing.ts`); `controls` itself
      // serves non-unit pages.
      if (options.allowedScripts?.includes("controls")) {
        this.emitFile({ type: "chunk", id: resolve(scriptsDir, "controls-bag.ts"), name: "bag-controls" });
        this.emitFile({ type: "chunk", id: resolve(scriptsDir, "controls-home.ts"), name: "home-controls" });
        this.emitFile({ type: "chunk", id: resolve(scriptsDir, "controls-listing.ts"), name: "listing-controls" });
      }
      if (options.fitCss) rmSync(`${exportPath}.fit`, { recursive: true, force: true });
      siteData = loadSite(options, exportPath);
      if (options.fitCss) fit = fitAssets(exportPath, options.fitCss);
      const { catalogue } = siteData;
      if (options.sharing) {
        const { cards, sources } = sharingCards(options.root, siteData.pages, siteData.drawings.pictures);
        sharing = sharingImages(options.sharing, cards);
        for (const file of [...sources, ...sharing.sources]) this.addWatchFile(file);
      }
      if (options.allowedScripts?.includes("bags") && directoryPages(catalogue.models).length > 1)
        this.emitFile({ type: "chunk", id: resolve(scriptsDir, "numbered-bags.ts"), name: "numbered-bags" });
      // Only a build with a list that needs it makes the large list's script, so no other build ships or changes a file.
      if (options.allowedScripts?.includes("bags") && catalogue.models.filter(isBackpack).length > CARDS_IN_HTML)
        this.emitFile({ type: "chunk", id: resolve(scriptsDir, "large-list.ts"), name: "large-list" });
      if (
        options.allowedScripts?.includes("bags") &&
        combinedListings(catalogue.models).some((group) => group.models.length > CARDS_IN_HTML)
      )
        this.emitFile({ type: "chunk", id: resolve(scriptsDir, "large-combined.ts"), name: "large-combined" });
      plots.clear();
      if (options.allowedScripts?.includes("bags"))
        for (const { file, page } of siteData.pages)
          if (page.kind === "backpacks" && sizedModels(page.models).length > 0 && !page.fallback)
            plots.set(file, {
              ...(await weightAssets(page.models, page.group?.scale, page.fabric?.id)),
              details: detailsAsset(page.models, siteData.drawings.sets, page.fabric?.id),
            });
      if (plots.size) {
        this.emitFile({ type: "chunk", id: resolve(scriptsDir, "weight-chart.ts"), name: "weight-chart" });
        this.addWatchFile(resolve(options.root, "src/weight/plot.css"));
      }
      const loaded = await loadRenderer(options.root);
      render = loaded.render;
      for (const file of [...loaded.files, options.headers, ...siteData.files]) this.addWatchFile(file);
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
    async generateBundle(_output, bundle) {
      if (!siteData || !render) this.error("cj-static-site: buildStart did not load the catalogue and renderer");
      const { catalogue, drawings, notes, journal, pages } = siteData;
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
      // Each bag page appends its own build-switch, drawing and photo rules in `assembleSite`.
      // The listing sheet is finished below, once the listing's chart models are known.
      const bagCss = bagSheet?.type === "asset" ? text(bagSheet.source) : undefined;
      const allowed = new Set(options.allowedScripts ?? []);
      if (allowed.has("controls")) {
        allowed.add("bag-controls");
        allowed.add("home-controls");
        allowed.add("airlines");
        allowed.add("listing-controls");
      }
      if (allowed.has("bags")) allowed.add("numbered-bags").add("large-list").add("large-combined");
      if (plots.size) allowed.add("weight-chart").add("popup").add("names");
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
              base === "controls" || base === "bag-controls" || base === "home-controls"
                ? controlsChunkProblem(file, base)
                : undefined;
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
      const numberedBags = scriptFiles.get("numbered-bags");
      const largeList = scriptFiles.get("large-list");
      const largeCombined = scriptFiles.get("large-combined");
      const listing = scriptFiles.get("listing");
      if (allowed.has("listing") && !listing) this.error("cj-static-site: the listing script was not built");
      const bagControls = scriptFiles.get("bag-controls");
      if (allowed.has("bag-controls") && !bagControls) {
        this.error("cj-static-site: the bag-controls script was not built");
      }
      const homeControls = scriptFiles.get("home-controls");
      const listingControls = scriptFiles.get("listing-controls");
      if (allowed.has("listing-controls") && !listingControls) {
        this.error("cj-static-site: the listing-controls script was not built");
      }
      const listingControlsChunk = listingControls ? bundle[listingControls] : undefined;
      if (listingControlsChunk?.type === "chunk" && listingControlsChunk.code.includes("vite:preloadError")) {
        this.error("cj-static-site: listing-controls holds Vite's preload helper");
      }
      const boot = bagControls ? bootScript(`/${bagControls}`) : undefined;
      const homeBoot = homeControls ? bootScript(`/${homeControls}`) : undefined;
      const listingBoot = listingControls ? bootScript(`/${listingControls}`) : undefined;
      // Content pages apply saved footer units at first paint using their existing lightweight controls.
      const themeBoot = controls ? footerBootScript(`/${controls}`) : undefined;
      const overBudget = bootSnippetsOverBudget({
        boot,
        "home boot": homeBoot,
        "content boot": themeBoot,
        "listing boot": listingBoot,
      });
      if (overBudget !== undefined) this.error(overBudget);
      if (keptScripts.size > 0) {
        const bootEdge = boot === undefined ? 0 : edgeBytes(boot);
        const homeBootEdge = homeBoot === undefined ? 0 : edgeBytes(homeBoot);
        const themeBootEdge = themeBoot === undefined ? 0 : edgeBytes(themeBoot);
        const bagBytes = keptScripts.get("bag-controls") ?? keptScripts.get("controls") ?? 0;
        const homeBytes = keptScripts.get("home-controls") ?? 0;
        const themeBytes = keptScripts.get("controls") ?? 0;
        const maxContentJs = Math.max(
          bagBytes + bootEdge + (keptScripts.get("airlines") ?? 0),
          homeBytes + homeBootEdge,
          themeBytes + themeBootEdge,
        );
        if (fit) {
          for (const [file, bytes] of fit.files) console.log(file, edgeBytes(bytes), "B at edge compression");
          console.log("Bag scripts at edge compression", {
            bagBytes,
            bootEdge,
            airlines: keptScripts.get("airlines"),
            maxContentJs,
          });
        }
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
      // The listing sheet takes the build switch rules, written for as many builds as the listing's largest model has,
      // the cards' heights and the chart's rules, all worked out from the same models the
      // listing page draws.
      let listingCss: string | undefined;
      let largeListCss: string | undefined;
      let fabricListCss: string | undefined;
      const combinedCss = new Map<string, string>();
      if (listingSheet?.type === "asset") {
        const makers = catalogue.references?.makers;
        if (!Array.isArray(makers)) {
          this.error("cj-static-site: the catalogue export is missing its maker references");
        }
        const onBackpacks = catalogue.models.filter(isBackpack);
        const onFabrics = fabricLists(catalogue.models);
        const short = onFabrics.filter((list) => list.models.length <= CARDS_IN_HTML);
        const long = onFabrics.filter((list) => list.models.length > CARDS_IN_HTML);
        const heightsOf = (lists: typeof onFabrics) =>
          lists.map(({ fabric }) => cardHeightsCss(listPath({ fabric }))).join("");
        const plotFile = resolve(options.root, "src/weight/plot.css");
        const plotCss = plots.size ? minifyCss(plotFile, readFileSync(plotFile)) : "";
        for (const { file, page } of pages) {
          if (page.kind !== "backpacks" || !page.group || page.fallback) continue;
          combinedCss.set(
            file,
            listingStylesheet(
              text(listingSheet.source),
              cardHeightsCss(page.group.path) + (page.models.length > CARDS_IN_HTML ? LATER_CSS : ""),
              plots.has(file) ? plotCss : "",
              maxBuilds(page.models),
            ),
          );
        }
        const builds = maxBuilds(onBackpacks);
        const sheet = (chartCss: string, rules = "") =>
          listingStylesheet(text(listingSheet.source), rules, chartCss, builds);
        listingCss = sheet("");
        // Two sheets however many fabric pages there are: the header names every sheet, and must stay one short line.
        if (short.length) fabricListCss = sheet(plotCss, heightsOf(short));
        if (onBackpacks.length)
          largeListCss = sheet(plotCss, heightsOf(long) + (onBackpacks.length > CARDS_IN_HTML ? LATER_CSS : ""));
      }
      const script = scriptFiles.get("weight-chart");
      if (script)
        for (const { file, page } of pages) {
          const own = plots.get(file);
          if (page.kind !== "backpacks" || !own) continue;
          const { details } = own;
          for (const [fileName, source] of [...own.files, [details.file, details.text] as const])
            this.emitFile({ type: "asset", fileName, source });
          page.plot = { ...own.frame, script: `/${script}`, details };
        }
      const renderPage = render;
      const sections = [
        TYPE_SECTIONS.backpack,
        ...pages.flatMap(({ page }) =>
          page.kind === "backpacks" && page.group && !page.fallback ? [TYPE_SECTIONS[page.group.types[0]]] : [],
        ),
      ];
      const lists = backpacksPageChecks();
      const names = sourceNames(catalogue);
      const site = assembleSite({
        checkList: lists.check,
        combinedCss,
        pages,
        ...(sharing ? { images: sharing.images } : {}),
        renderBody: (page) =>
          checkSourceNames(
            renderPage(page, journal.posts[0], sections, fit && { ...fit.summary, own: fit.own }),
            names,
          ),
        css,
        ...(homeSheet?.type === "asset" ? { homeCss: text(homeSheet.source) } : {}),
        ...(listingCss === undefined ? {} : { listingCss }),
        ...(largeListCss === undefined ? {} : { largeListCss }),
        ...(fabricListCss === undefined ? {} : { fabricListCss }),
        ...(listingSheet?.type === "asset" ? { compareCss: text(listingSheet.source) } : {}),
        ...(bagCss === undefined ? {} : { bagCss, perBagSwitch: true }),
        ...(options.testWithoutBagSheet ? { testWithoutBagSheet: true as const } : {}),
        headers,
        ...(directory ? { directorySrc: `/${directory}` } : {}),
        ...(numberedBags ? { numberedBagsSrc: `/${numberedBags}` } : {}),
        ...(largeList ? { largeListSrc: `/${largeList}` } : {}),
        ...(largeCombined ? { largeCombinedSrc: `/${largeCombined}` } : {}),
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
        ...(homeBoot && homeControls ? { homeScript: homeBoot, homeScriptSrc: `/${homeControls}` } : {}),
        ...(listingBoot && listingControls
          ? { listingScript: listingBoot, listingScriptSrc: `/${listingControls}` }
          : {}),
        ...(font ? { fontHref: `/${font}` } : {}),
      });
      // A public address is a promise, so a new one never ships unnoticed.
      if (siteData.real) {
        const unlisted = [...site.files.keys()]
          .filter((file) => file.endsWith(".html") && file !== NOT_FOUND_FILE)
          .map(pagePath)
          .filter((address) => !published.includes(address));
        if (unlisted.length > 0) {
          this.error(
            `cj-static-site: the build writes pages data/published-addresses.json does not list: ${unlisted.join(", ")}. Add each one there once it is approved; docs/deploy.md says who may add one`,
          );
        }
      }
      // Before a page is emitted or a sheet written, so a list page that cannot ship leaves nothing behind. Rolldown
      // writes the bundle only once this hook has settled.
      await lists.finish();
      // A build without the notes leaves out pages that every page links to.
      if (notes) {
        const others = new Set([
          ...Object.keys(bundle),
          ...(fit?.files.keys() ?? []),
          ...(sharing?.assets.keys() ?? []),
        ]);
        const problems = everyBagProblems(site.files, catalogue.models, others);
        if (problems.length > 0) {
          const more = problems.length > SHOWN_PROBLEMS ? `\n(${problems.length - SHOWN_PROBLEMS} more)` : "";
          this.error(
            `cj-static-site: the finished pages don't agree with the catalogue:\n${problems.slice(0, SHOWN_PROBLEMS).join("\n")}${more}`,
          );
        }
      }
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
      for (const [fileName, source] of [...site.files, ...(fit?.files ?? []), ...crawler, ...(sharing?.assets ?? [])])
        this.emitFile({ type: "asset", fileName, source });
    },
  };
}
