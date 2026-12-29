// @vitest-environment node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PublicBuild, PublicCatalogue, PublicModel, WeightChart } from "@cj/schema";
import type { Element } from "happy-dom";
import { Window as HappyWindow } from "happy-dom";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { chartReferenceLabelFindings } from "../../../packages/checks/src/chart-labels.ts";
import { inCi } from "../../../packages/checks/src/ci-log.ts";
import type { CardNode } from "../../../packages/deploy/src/card-tree.ts";
import { hasCopyProblem, hasProcessVoice, readerText } from "../../../packages/deploy/src/copy-voice.ts";
import { FABRIC_PAGES } from "../../../packages/deploy/src/fabric-pages.ts";
import { checkHeaders } from "../../../packages/deploy/src/headers.ts";
import { loadDrawings } from "../build/drawings.ts";
import { BAGS_PAGE_LINKS_CSS, CARDS_IN_HTML, laterPath } from "../build/later-cards.ts";
import * as inputs from "../build/load-site.ts";
import { SECURITY_TXT_EXPIRES } from "../build/notes.ts";
import { edgeBytes, sitePages, usesUnits } from "../build/site.ts";
import { bootSnippetsOverBudget, staticSite } from "../build/static-site.ts";
import { weightAssets } from "../build/weight-chart.ts";
import { chartScale, light, night } from "../build/weight-scale.ts";
import { bagStylesheet, buildSwitchCss, hasScopedSources, maxBuilds } from "../src/build-switch.ts";
import { cardHrefs } from "../src/Card.tsx";
import { pagePath } from "../src/content-routes.ts";
import { combinedListings, directoryPages, directorySections, TYPE_SECTIONS } from "../src/directory.ts";
import { drawingViews, viewHang } from "../src/drawing-scale.ts";
import { openingKey } from "../src/drawing-sets.ts";
import { DRAWINGS, DRAWN_HEIGHTS, tiltedCss } from "../src/drawings.ts";
import { approvals, approvedDrawing } from "../src/HomePage.tsx";
import {
  bagFabricPath,
  bagReferences,
  covers,
  externalHref,
  formatDate,
  groupReferences,
  referenceName,
} from "../src/listing-view.ts";
import { FAMILIES } from "../src/pages.tsx";
import { panelRules, photoRules } from "../src/photos.ts";
import { BACKPACK_FALLBACK_FILE } from "../src/routes.ts";
import { BOOT_SCRIPT_MAX_BYTES, bootScript, footerBootScript } from "../src/scripts/boot.ts";
import { applyUnits } from "../src/scripts/controls-dom.ts";
import { EARLY_ROWS } from "../src/scripts/early-rows.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import { GRAMS_PER_POUND } from "../src/scripts/units.ts";
import { modelsByLightest } from "../src/view.ts";
import type { Shape } from "../src/weight/draw.ts";
import { draw, records } from "../src/weight/draw.ts";
import { crossedCaptions, guidesFor } from "./density-guides.ts";
import { drawingKeys } from "./drawing-keys.ts";
import { CATALOGUE } from "./fixtures.ts";
import { nounUses, wordingReport } from "./noun-uses.ts";
import { shareDrawings } from "./share-drawings.ts";
import { paneOf } from "./switch-to.ts";

// Placing every name on a full chart is slow work, and these tests check where names land, not how fast. On a busy
// machine the usual 5 s limit fails them for no fault in the chart.
vi.setConfig({ testTimeout: 20_000 });

const app = fileURLToPath(new URL("../", import.meta.url));
const repo = fileURLToPath(new URL("../../../", import.meta.url));
const REAL_EXPORT = `${repo}packages/pipeline/src/cli/export.ts`;
// The drawings are read and checked but not redrawn for download, which took half this file's setup: `drawings.test.ts`
// loads every mapped bag the site's way and checks each file it serves and the hash in its address.
const sharedDrawings = shareDrawings((cleaned) => cleaned);
// Most tests below read this one build of the real site. Its export, drawings and pages together get the 30 s that a
// test which builds the site itself has, so it runs before any test can do part of that work.
beforeAll(async () => void (await siteOf()), 30_000);
afterAll(() => sharedDrawings.mockRestore());
// happy-dom keeps every page a window has read until `happyDOM.close()`: `win.close()` closes nothing on a window no
// script opened. Left open, the site's pages fill Node's memory before the last test.
const windows: HappyWindow[] = [];
class Window extends HappyWindow {
  constructor() {
    super();
    windows.push(this);
  }
}
afterEach(() => Promise.all(windows.splice(0).map((win) => win.happyDOM.close())));
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const isBagPage = (file: string) => file.startsWith("bags/") && !file.startsWith("bags/page/");
/** The files of /bags: one, or its numbered pages. */
const bagsFiles = () =>
  directoryPages(realCatalogue().models).map((_, at) => (at === 0 ? "bags.html" : `bags/page/${at + 1}.html`));

type Hook = (this: unknown, ...args: unknown[]) => unknown;
type Bundle = Record<
  string,
  { type: "asset"; fileName: string; source: string; names?: string[] } | { type: "chunk"; code: string }
>;

type Emitted = { fileName: string; source?: string };
type Started = {
  atStart: readonly Emitted[];
  configure: (out: string) => void;
  generate: (context: unknown, bundle: Bundle) => Promise<unknown>;
};
const startedPlugins = new Map<string, Promise<Started>>();

function outFolder(): string {
  const out = mkdtempSync(join(tmpdir(), "cj-static-site-"));
  dirs.push(out);
  return out;
}

/** `content` is what a build reads besides its catalogue; the notes link to real bags, so other catalogues leave them out. */
type StartOptions = { production?: boolean; exporter?: string; content?: "all" | "drawings" | "none" };
/** A few made-up bags: for tests of what the build refuses or writes whatever the catalogue holds. */
const MADE_UP: StartOptions = { exporter: `${app}test/made-up-export.ts`, content: "none" };

async function buildStarted(
  allowedScripts?: readonly string[],
  { production = false, exporter = REAL_EXPORT, content = "all" }: StartOptions = {},
): Promise<Started> {
  const plugin = staticSite({
    root: app,
    exporter,
    headers: `${app}public/_headers`,
    ...(allowedScripts ? { allowedScripts } : {}),
    ...(content === "none" ? {} : { repo }),
    ...(content === "all" ? { notes: `${repo}content/materials` } : {}),
    // Most of these builds give no bag sheet (a stylesheet-only bundle); the production build never may.
    ...(production ? {} : { testWithoutBagSheet: true as const }),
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
  const generate: Started["generate"] = async (own, bundle) => (plugin.generateBundle as Hook).call(own, {}, bundle);
  return { atStart, configure, generate };
}

async function started(allowedScripts?: readonly string[], options: StartOptions = {}) {
  const key = JSON.stringify([allowedScripts ?? null, options]);
  const ready = startedPlugins.get(key) ?? buildStarted(allowedScripts, options);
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
const listingSheet = {
  type: "asset" as const,
  fileName: "assets/styles-listing-AbCdEfGh.css",
  source: "p{margin:0}.card{margin:1px}.chart{margin:2px}",
  names: ["styles-listing.css"],
};
const PLAIN: Bundle = { [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } };
const WITH_SCRIPTS: Bundle = {
  [sheet.fileName]: sheet,
  "assets/controls-AbCdEfGh.js": { type: "chunk", code: "go();\n" },
  "assets/bag-controls-AbCdEfGh.js": { type: "chunk", code: "bag();\n" },
  "assets/listing-controls-AbCdEfGh.js": { type: "chunk", code: 'import("./listing-AbCdEfGh.js");\n' },
  "assets/listing-AbCdEfGh.js": { type: "chunk", code: "list();\n" },
};
const WITH_LISTING: Bundle = { [sheet.fileName]: sheet, [listingSheet.fileName]: listingSheet };

type Site = { emitted: string[]; sources: Map<string, string>; kept: string[] };
const sites = new Map<string, Promise<Site>>();
/**
 * The finished site of a bundle, and the bundle's files the build kept. Tests that give the same input share one build,
 * and each gets a copy, so none can change another's.
 */
async function siteOf(bundle: Bundle = PLAIN, allowedScripts?: readonly string[]): Promise<Site> {
  const key = JSON.stringify([bundle, allowedScripts ?? null]);
  const build = async () => {
    const { emitted, sources, generate } = await started(allowedScripts);
    const own = structuredClone(bundle);
    await generate(own);
    return { emitted, sources, kept: Object.keys(own) };
  };
  const ready = sites.get(key) ?? build();
  sites.set(key, ready);
  return structuredClone(await ready);
}

/** The most versions of one listed backpack, which the version rules in either backpack list's sheet cover. */
const backpackBuilds = () => Math.max(1, ...backpacksIn(realCatalogue()).map((m) => m.builds.length));

/** The longest fabric list on one page, and the most versions of one bag its switches show. */
function onePageList() {
  const [longest] = FABRIC_PAGES.map(({ id }) => ({ id, models: fabricIn(realCatalogue(), id) }))
    .filter(({ models }) => models.length <= CARDS_IN_HTML)
    .sort((a, b) => b.models.length - a.models.length);
  if (!longest) throw new Error("no fabric list fits on one page");
  return { file: `backpacks/${longest.id}.html`, builds: Math.max(1, ...longest.models.map((m) => m.builds.length)) };
}

/** The UHMWPE list's page, followed by its numbered pages when it is long enough to have them. */
const uhmwpePages = (sources: Map<string, string>) =>
  [...sources]
    .filter(([file]) => file === "backpacks/uhmwpe.html" || file.startsWith("backpacks/uhmwpe/page/"))
    .map(([, html]) => html)
    .join("");

/** The bags on each page of a list, in reading order, and in the table on its own page and on /compare. */
function listedBags(sources: Map<string, string>, list: string) {
  const { DOMParser } = new Window();
  const bags = (file: string, selector: string) =>
    [...new DOMParser().parseFromString(sources.get(file) ?? "", "text/html").querySelectorAll(selector)].map(
      (el) => el.getAttribute("data-model") ?? "",
    );
  const number = (file: string) => Number(/\/page\/(\d+)\.html$/.exec(file)?.[1]);
  const later = [...sources.keys()].filter((file) => file.startsWith(`${list}/page/`));
  const pages = [`${list}.html`, ...later.sort((a, b) => number(a) - number(b))];
  const rows = "#table tbody tr[data-model]";
  return {
    pages: pages.map((file) => bags(file, ".cards > .card")),
    table: bags(`${list}.html`, rows),
    compare: bags(`${list}/compare.html`, rows),
  };
}

const switchBuilds = (html: string): number =>
  Math.max(1, ...[...html.matchAll(/<input[^>]*\bvalue="(\d+)"/g)].map((m) => Number(m[1])));

let exported: string | undefined;
function realCatalogue(): PublicCatalogue {
  if (exported === undefined) {
    const catFile = join(outFolder(), "export.catalogue.json");
    execFileSync("bun", [join(repo, "packages/pipeline/src/cli/export.ts"), catFile], { cwd: repo });
    exported = readFileSync(catFile, "utf8");
  }
  return JSON.parse(exported) as PublicCatalogue;
}

/** What a listing card shows while `version` is chosen: each part marked for other versions (`data-bp`) is hidden. */
function shownFor(card: Element, version: string, selector: string) {
  const all = [...card.querySelectorAll(selector)];
  if (!card.querySelector(".bsw")) return all;
  const pane = paneOf(card, version);
  if (!pane || !card.querySelector(`.bsw input[value="${pane}"]`))
    throw new Error(`${card.id} has no switch for ${version}`);
  const shown = (el: Element | null): boolean =>
    !el || (el.getAttribute("data-bp")?.split(" ").includes(pane) !== false && shown(el.parentElement));
  return all.filter(shown);
}

// Worked out from catalogue membership, not from the build's own helpers.
const backpacksIn = ({ models }: PublicCatalogue): PublicModel[] =>
  models.filter((model) => model.category === "backpack" && model.builds.length > 0);

const fabricIn = (catalogue: PublicCatalogue, fabric: string): PublicModel[] =>
  backpacksIn(catalogue)
    .map((model) => ({ ...model, builds: model.builds.filter((build) => build.fabric === fabric) }))
    .filter((model) => model.builds.length > 0);

// Record after inspecting the two stills. Each pair is one intersection of painted outlines. The owner approved those of
// the marks at a bag's other volumes on 27 Dec 2026.
const reviewedPhonePairs = [
  "able-carry-daily-backpack-20l / aer-city-pack-pro-2-20l",
  "able-carry-daily-backpack-20l / aer-duffel-pack-3",
  "able-carry-daily-plus-21l / aer-city-pack-pro-2-20l",
  "able-carry-daily-plus-21l / black-ember-citadel-r3-20",
  "able-carry-daily-plus-21l / ctactical-ct15-lite",
  "able-carry-daily-plus-21l / ctactical-ct15-lite",
  "able-carry-daily-plus-21l / goruck-gr1-21l",
  "able-carry-daily-plus-21l / pioneer-carry-threshold-pack",
  "able-carry-daily-plus-21l / troubadour-apex-backpack-4-0-22l",
  "able-carry-daybreaker-2 / topo-designs-commuter-backpack-25l",
  "able-carry-max-backpack-30l / aer-travel-pack-4-remix",
  "able-carry-max-backpack-30l / mystery-ranch-rip-ruck-32",
  "able-carry-max-backpack-30l / nomatic-system-travel-backpack-31l",
  "able-carry-max-backpack-32l / black-ember-forge-30",
  "able-carry-max-edc / aer-travel-pack-4-28l",
  "able-carry-max-edc / ctactical-ct15-plus",
  "able-carry-max-edc / dsptch-ruckpack",
  "able-carry-max-edc / evergoods-civic-travel-bag-26l",
  "able-carry-thirteen-daybag-13l / tom-bihn-luminary-15",
  "aer-city-pack-2 / goruck-bullet-ruck-laptop-16l",
  "aer-city-pack-2 / goruck-gr0-x-pac-16l",
  "aer-city-pack-2 / peak-design-outdoor-backpack-18l",
  "aer-city-pack-2 / troubadour-apex-slim-backpack-16l",
  "aer-city-pack-2 / waterfield-shinjuku-laptop-backpack",
  "aer-city-pack-pro-2-20l / aer-duffel-pack-3",
  "aer-city-pack-pro-2-20l / aer-fit-pack-3",
  "aer-city-pack-pro-2-20l / black-ember-citadel-r3-20",
  "aer-city-pack-pro-2-20l / evergoods-civic-half-zip-22l",
  "aer-city-pack-pro-2-20l / rework-toshi-pack-20l-v2",
  "aer-city-pack-pro-2-20l / tom-bihn-synik-22",
  "aer-city-pack-pro-2-24l / alpaka-elements-backpack-pro-24l",
  "aer-city-pack-pro-2-24l / ctactical-ct15-lite",
  "aer-city-pack-pro-2-24l / ctactical-ct15-lite",
  "aer-city-pack-pro-2-24l / ctactical-ct15-lite",
  "aer-city-pack-pro-2-24l / ctactical-ct15-lite",
  "aer-city-pack-pro-2-24l / ctactical-ct15-lite",
  "aer-city-pack-pro-2-24l / dsptch-gym-work-pack-ballistic-nylon",
  "aer-city-pack-pro-2-24l / matador-24l-adventure-pack",
  "aer-city-pack-pro-2-24l / peak-design-travel-backpack-20l",
  "aer-city-pack-pro-2-24l / pioneer-carry-panda-pack",
  "aer-city-pack-pro-2-24l / pioneer-carry-panda-pack",
  "aer-city-pack-pro-2-24l / pioneer-carry-threshold-pack",
  "aer-city-pack-pro-2-24l / scarters-terminal-backpack-t2",
  "aer-city-pack-pro-2-24l / thule-subterra-2-travel-backpack-26l",
  "aer-city-pack-pro-2-24l / tom-bihn-synik-22",
  "aer-city-pack-pro-2-24l / troubadour-apex-backpack-4-0-22l",
  "aer-duffel-pack-3 / alpaka-bravo-backpack-23l",
  "aer-duffel-pack-3 / ctactical-ct15-lite",
  "aer-duffel-pack-3 / ctactical-ct15-lite",
  "aer-duffel-pack-3 / dsptch-daypack",
  "aer-duffel-pack-3 / fyro-tenax-22l",
  "aer-duffel-pack-3 / peak-design-everyday-backpack-zip-20l",
  "aer-duffel-pack-3 / pioneer-carry-threshold-pack",
  "aer-duffel-pack-3 / tom-bihn-synik-22",
  "aer-duffel-pack-3 / troubadour-apex-backpack-4-0-22l",
  "aer-fit-pack-3 / peak-design-outdoor-backpack-25l",
  "aer-fit-pack-3 / peak-design-travel-backpack-20l",
  "aer-flight-pack-3 / waterfield-tech-folio-backpack",
  "aer-go-pack-2 / osprey-daylite-plus-20l",
  "aer-go-pack-2 / osprey-daylite-plus-20l",
  "aer-slim-pack-2 / alpaka-metro-backpack-12l",
  "aer-slim-pack-2 / alpaka-metro-backpack-12l",
  "aer-tech-pack-3 / evergoods-civic-panel-loader-16l",
  "aer-tech-pack-3 / evergoods-civic-panel-loader-16l",
  "aer-travel-pack-4-28l / ctactical-ct15-plus",
  "aer-travel-pack-4-28l / ctactical-ct15-plus",
  "aer-travel-pack-4-28l / ctactical-ct15-plus",
  "aer-travel-pack-4-28l / ctactical-ct15-plus",
  "aer-travel-pack-4-28l / ctactical-ct15-plus",
  "aer-travel-pack-4-28l / ctactical-ct21-lite",
  "aer-travel-pack-4-28l / tomtoc-techpack-t73-x-pac-28l",
  "aer-travel-pack-4-28l / tortuga-expandable-backpack",
  "aer-travel-pack-4-35l / tortuga-travel-backpack-34l",
  "almond-oak-25l-v1 / tom-bihn-synapse-25",
  "almond-oak-25l-v1 / ula-dragonfly-30l",
  "almond-oak-25l-v2 / bellroy-transit-workpack-26l",
  "almond-oak-25l-v2 / bellroy-venture-ready-pack-26l",
  "almond-oak-25l-v2 / heimplanet-transit-line-daypack-24l",
  "almond-oak-25l-v2 / osprey-transporter-expandable-travel-pack-26-6",
  "almond-oak-25l-v2 / tom-bihn-smart-alec-2",
  "almond-oak-25l-v2 / topo-designs-klettersack-25l",
  "almond-oak-25l-v2 / topo-designs-klettersack-25l",
  "alpaka-bravo-backpack-23l / ctactical-ct15-lite",
  "alpaka-bravo-backpack-23l / fyro-tenax-22l",
  "alpaka-bravo-backpack-23l / pioneer-carry-panda-pack",
  "alpaka-bravo-backpack-23l / pioneer-carry-threshold-pack",
  "alpaka-bravo-backpack-23l / rework-toshi-pack-25l-v2",
  "alpaka-bravo-backpack-23l / tom-bihn-synik-22",
  "alpaka-bravo-backpack-23l / tortuga-daily-carry-pro",
  "alpaka-bravo-backpack-23l / troubadour-apex-backpack-4-0-22l",
  "alpaka-elements-backpack-pro-24l / scarters-terminal-backpack-t2",
  "alpaka-elements-backpack-pro-24l / thule-subterra-2-travel-backpack-26l",
  "alpaka-essential-backpack-16l / goruck-bullet-ruck-classic-15l",
  "alpaka-essential-backpack-16l / tom-bihn-luminary-15",
  "alpaka-essential-backpack-pro-22l / evergoods-mountain-panel-loader-22l",
  "alpaka-essential-backpack-pro-22l / peak-design-city-backpack-22l",
  "alpaka-essential-backpack-pro-22l / thule-subterra-2-backpack-21l",
  "alpaka-essential-backpack-pro-22l / topo-designs-rover-pack-tech-24-3l",
  "alpaka-metro-backpack-12l / mystery-ranch-rip-ruck-15",
  "alpaka-metro-backpack-pro-v2 / bellroy-venture-travel-pack-26l",
  "alpaka-metro-backpack-pro-v2 / tom-bihn-synik-22",
  "alpaka-metro-backpack-pro-v2 / tomtoc-urbanex-t77-26l",
  "alpaka-momentum-backpack / arcteryx-verro-20-backpack",
  "alpaka-momentum-backpack / bellroy-classic-backpack-20l",
  "alpaka-momentum-backpack / topo-designs-daypack-classic-21-6l",
  "alpaka-momentum-backpack / tortuga-superlite-daily",
  "alpaka-pivot-backpack-18l / bellroy-lite-daypack-20l",
  "alpaka-pivot-backpack-18l / bellroy-lite-ready-pack-18l",
  "alpaka-traverse-backpack-30l / heimplanet-transit-line-travel-pack-28l",
  "alpaka-traverse-backpack-30l / mystery-ranch-2-day-assault",
  "alpaka-traverse-backpack-30l / topo-designs-global-travel-bag-30l",
  "arcteryx-verro-20-backpack / bellroy-classic-backpack-20l",
  "bagsmart-blast-28l / bagsmart-faro-29l",
  "bagsmart-blast-28l / bellroy-classic-rolltop-26l",
  "bagsmart-blast-38l / cotopaxi-allpa-28l-travel-pack",
  "bagsmart-blast-38l / dsptch-rollpack-rnd-edition",
  "bagsmart-blast-pro-40l / osprey-farpoint-40",
  "bagsmart-blast-pro-40l / thule-aion-travel-backpack-40l",
  "bellroy-classic-backpack-20l / topo-designs-daypack-classic-21-6l",
  "bellroy-classic-backpack-20l / topo-designs-rover-pack-classic-20l",
  "bellroy-classic-backpack-20l / tortuga-superlite-daily",
  "bellroy-classic-daypack-21l / evergoods-mountain-panel-loader-22l",
  "bellroy-classic-daypack-21l / matador-18l-personal-item-travel-pack",
  "bellroy-classic-daypack-21l / ula-cicada-22l",
  "bellroy-classic-rolltop-26l / tom-bihn-synapse-25",
  "bellroy-classic-rolltop-26l / topo-designs-rover-pack-tech-24-3l",
  "bellroy-lite-daypack-20l / bellroy-lite-ready-pack-18l",
  "bellroy-lite-travel-pack-30l / osprey-transporter-roll-top-pack-30l",
  "bellroy-transit-travel-pack-pro / tomtoc-navigator-t67-38l",
  "bellroy-transit-workpack-26l / fjallraven-raven-28",
  "bellroy-transit-workpack-26l / heimplanet-transit-line-daypack-24l",
  "bellroy-transit-workpack-26l / thule-subterra-2-backpack-27l",
  "bellroy-transit-workpack-pro-22l / heimplanet-transit-line-daypack-24l",
  "bellroy-transit-workpack-pro-28l / bellroy-venture-travel-pack-26l",
  "bellroy-transit-workpack-pro-28l / dsptch-rollpack-rnd-edition",
  "bellroy-transit-workpack-pro-28l / moment-everything-travel-pack-28l",
  "bellroy-transit-workpack-pro-28l / tomtoc-urbanex-t77-26l",
  "bellroy-venture-grab-pack-27l / cotopaxi-allpa-26l-daypack",
  "bellroy-venture-grab-pack-27l / osprey-daylite-expandable-travel-pack-26-6",
  "bellroy-venture-ready-pack-26l / osprey-transporter-expandable-travel-pack-26-6",
  "bellroy-venture-ready-pack-26l / tom-bihn-smart-alec-2",
  "bellroy-venture-ready-pack-26l / topo-designs-klettersack-25l",
  "bellroy-venture-ready-pack-26l / topo-designs-klettersack-25l",
  "bellroy-venture-travel-pack-26l / dsptch-rollpack-rnd-edition",
  "bellroy-venture-travel-pack-26l / moment-everything-travel-pack-28l",
  "bellroy-venture-travel-pack-26l / tomtoc-urbanex-t77-26l",
  "black-ember-citadel-h2-25l / black-ember-citadel-r3-25",
  "black-ember-citadel-h2-25l / evergoods-civic-panel-loader-24l",
  "black-ember-citadel-h2-25l / evergoods-civic-travel-bag-26l",
  "black-ember-citadel-h2-25l / tortuga-expandable-backpack",
  "black-ember-citadel-r3-20 / goruck-gr1-21l",
  "black-ember-citadel-r3-25 / evergoods-civic-panel-loader-24l",
  "black-ember-citadel-r3-25 / evergoods-civic-travel-bag-26l",
  "black-ember-citadel-r3-25 / tortuga-expandable-backpack",
  "boundary-supply-arris-hauler-35l / goruck-gr2-34l",
  "boundary-supply-errant-mkii-x-pac-20l / fyro-citta-backpack-18l",
  "boundary-supply-errant-mkii-x-pac-20l / rework-toshi-pack-20l-v2",
  "cotopaxi-allpa-26l-daypack / osprey-daylite-expandable-travel-pack-26-6",
  "cotopaxi-allpa-26l-daypack / tom-bihn-smart-alec-2",
  "cotopaxi-allpa-26l-daypack / topo-designs-global-pro-backpack-24l",
  "cotopaxi-allpa-28l-travel-pack / ctactical-ct21-lite",
  "cotopaxi-allpa-28l-travel-pack / dsptch-rollpack-rnd-edition",
  "cotopaxi-allpa-28l-travel-pack / dsptch-rollpack-rnd-edition",
  "cotopaxi-allpa-28l-travel-pack / fjallraven-raven-28",
  "cotopaxi-allpa-28l-travel-pack / rework-outbound-travel-pack-30l",
  "cotopaxi-allpa-28l-travel-pack / thule-subterra-2-backpack-27l",
  "cotopaxi-allpa-28l-travel-pack / tom-bihn-synik-26",
  "cotopaxi-allpa-28l-travel-pack / tomtoc-navigator-t66-liteway-28l",
  "cotopaxi-allpa-35l-travel-pack / fyro-levo-36l",
  "ctactical-ct15-lite / dsptch-daypack",
  "ctactical-ct15-lite / fyro-tenax-22l",
  "ctactical-ct15-lite / matador-24l-adventure-pack",
  "ctactical-ct15-lite / mission-workshop-rhake-ls",
  "ctactical-ct15-lite / pioneer-carry-threshold-pack",
  "ctactical-ct15-lite / pioneer-carry-threshold-pack",
  "ctactical-ct15-lite / tom-bihn-synik-22",
  "ctactical-ct15-lite / troubadour-apex-backpack-4-0-22l",
  "ctactical-ct15-lite / troubadour-apex-backpack-4-0-22l",
  "ctactical-ct15-plus / ctactical-ct21-lite",
  "ctactical-ct15-plus / evergoods-civic-travel-bag-26l",
  "ctactical-ct15-plus / evergoods-civic-travel-bag-26l",
  "ctactical-ct15-plus / evergoods-civic-travel-bag-26l",
  "ctactical-ct15-plus / heimplanet-transit-line-travel-pack-28l",
  "ctactical-ct15-plus / peak-design-travel-backpack-30l",
  "ctactical-ct15-plus / tomtoc-techpack-t73-x-pac-28l",
  "ctactical-ct15-plus / tortuga-expandable-backpack",
  "ctactical-ct21-lite / dsptch-gym-work-pack-ballistic-nylon",
  "ctactical-ct21-lite / dsptch-rollpack-rnd-edition",
  "ctactical-ct21-lite / evergoods-civic-half-zip-26l",
  "ctactical-ct21-lite / fyro-tenax-22l",
  "ctactical-ct21-lite / mission-workshop-meridian-ls",
  "ctactical-ct21-lite / peak-design-outdoor-backpack-25l",
  "ctactical-ct21-lite / pioneer-carry-panda-pack-xl",
  "ctactical-ct21-lite / rework-toshi-pack-25l-v2",
  "ctactical-ct21-lite / thule-aion-travel-backpack-28l",
  "ctactical-ct21-lite / tom-bihn-synik-26",
  "ctactical-ct21-lite / tom-bihn-synik-26",
  "ctactical-ct21-lite / tom-bihn-synik-26",
  "ctactical-ct21-lite / tomtoc-urbanex-t77-26l",
  "ctactical-ct21-lite / tortuga-daily-carry-pro",
  "ctactical-ct21-plus / goruck-gr2-34l",
  "ctactical-ct21-plus / peak-design-travel-backpack-30l",
  "ctactical-ct21-plus / tortuga-expandable-backpack",
  "ctactical-ct21-plus / troubadour-apex-travel-backpack-33l",
  "dsptch-daypack / mission-workshop-rhake-ls",
  "dsptch-daypack / peak-design-everyday-backpack-zip-20l",
  "dsptch-gym-work-pack-ballistic-nylon / mission-workshop-meridian-ls",
  "dsptch-gym-work-pack-ballistic-nylon / tom-bihn-synik-26",
  "dsptch-rollpack-rnd-edition / moment-everything-travel-pack-28l",
  "dsptch-rollpack-rnd-edition / tom-bihn-synik-26",
  "dsptch-rollpack-rnd-edition / tomtoc-urbanex-t77-26l",
  "dsptch-ruckpack / evergoods-civic-travel-bag-26l",
  "evergoods-civic-half-zip-22l / peak-design-travel-backpack-20l",
  "evergoods-civic-half-zip-22l / peak-design-travel-backpack-20l",
  "evergoods-civic-half-zip-26l / fyro-tenax-22l",
  "evergoods-civic-half-zip-26l / mission-workshop-meridian-ls",
  "evergoods-civic-half-zip-26l / pioneer-carry-panda-pack",
  "evergoods-civic-half-zip-26l / rework-toshi-pack-25l-v2",
  "evergoods-civic-half-zip-26l / thule-aion-travel-backpack-28l",
  "evergoods-civic-half-zip-26l / tom-bihn-synik-26",
  "evergoods-civic-half-zip-26l / tortuga-daily-carry-pro",
  "evergoods-civic-panel-loader-16l / goruck-bullet-ruck-double-compartment-18l",
  "evergoods-civic-panel-loader-24l / goruck-gr1-26l",
  "evergoods-civic-panel-loader-24l / mission-workshop-rhake-ls",
  "evergoods-civic-travel-bag-20l / goruck-bullet-ruck-double-compartment-18l",
  "evergoods-civic-travel-bag-26l / peak-design-travel-backpack-30l",
  "evergoods-civic-travel-bag-26l / tortuga-expandable-backpack",
  "evergoods-civic-travel-bag-35l / peak-design-outdoor-backpack-45l",
  "evergoods-element-weathershed-22l / pioneer-carry-duration-pack",
  "evergoods-element-weathershed-22l / tomtoc-urbanex-t77-22l",
  "evergoods-mountain-panel-loader-22l / patagonia-black-hole-micro-mlc-22l",
  "evergoods-mountain-panel-loader-22l / peak-design-city-backpack-22l",
  "evergoods-mountain-panel-loader-22l / thule-subterra-2-backpack-21l",
  "evergoods-mountain-panel-loader-22l / ula-cicada-22l",
  "fjallraven-farden-carry-on-pack-42 / troubadour-apex-travel-backpack-33l",
  "fjallraven-raven-28 / thule-subterra-2-backpack-27l",
  "fjallraven-raven-28 / tomtoc-navigator-t66-liteway-28l",
  "fjallraven-skule-28 / ula-dragonfly-30l",
  "fyro-citta-backpack-18l / pioneer-carry-savant-pack",
  "fyro-citta-backpack-18l / rework-toshi-pack-20l-v2",
  "fyro-tenax-22l / pioneer-carry-threshold-pack",
  "fyro-tenax-22l / rework-toshi-pack-25l-v2",
  "fyro-tenax-22l / thule-aion-travel-backpack-28l",
  "fyro-tenax-22l / tom-bihn-synik-22",
  "fyro-tenax-22l / tom-bihn-synik-26",
  "fyro-tenax-22l / tomtoc-urbanex-t77-26l",
  "fyro-tenax-22l / tortuga-daily-carry-pro",
  "fyro-tenax-22l / troubadour-apex-backpack-4-0-22l",
  "goruck-bullet-ruck-classic-15l / peak-design-city-backpack-15l",
  "goruck-bullet-ruck-laptop-16l / goruck-gr0-x-pac-16l",
  "goruck-bullet-ruck-laptop-16l / piorama-delta",
  "goruck-bullet-ruck-laptop-16l / waterfield-shinjuku-laptop-backpack",
  "goruck-gr1-26l / mystery-ranch-2-day-assault",
  "gossamer-gear-aero-jet / tortuga-superlite-backpack",
  "heimplanet-carry-essentials-commuter-pack-18l / matador-18l-personal-item-travel-pack",
  "heimplanet-transit-line-travel-pack-28l / tomtoc-techpack-t73-x-pac-28l",
  "matador-24l-adventure-pack / peak-design-outdoor-backpack-25l",
  "matador-24l-adventure-pack / peak-design-travel-backpack-20l",
  "matador-24l-adventure-pack / rework-toshi-pack-25l-v2",
  "matador-24l-adventure-pack / tom-bihn-synik-26",
  "matador-45l-global-travel-pack / peak-design-outdoor-backpack-45l",
  "mission-workshop-meridian-ls / tom-bihn-synik-26",
  "moment-everything-backpack-17l / tom-bihn-luminary-15",
  "mystery-ranch-rip-ruck-32 / nomatic-system-travel-backpack-31l",
  "osprey-daylite-carry-on-travel-pack-35l / ula-dragonfly-36l",
  "osprey-fairview-40 / osprey-farpoint-40",
  "osprey-fairview-70 / osprey-farpoint-70",
  "osprey-farpoint-40 / thule-aion-travel-backpack-40l",
  "osprey-transporter-expandable-travel-pack-26-6 / tom-bihn-smart-alec-2",
  "osprey-transporter-expandable-travel-pack-26-6 / topo-designs-klettersack-25l",
  "osprey-transporter-expandable-travel-pack-26-6 / topo-designs-klettersack-25l",
  "patagonia-black-hole-micro-mlc-22l / peak-design-city-backpack-22l",
  "patagonia-black-hole-micro-mlc-22l / topo-designs-global-pro-backpack-24l",
  "patagonia-black-hole-micro-mlc-22l / ula-cicada-22l",
  "peak-design-city-backpack-22l / thule-subterra-2-backpack-21l",
  "peak-design-city-backpack-22l / topo-designs-rover-pack-tech-24-3l",
  "peak-design-city-backpack-22l / ula-cicada-22l",
  "peak-design-everyday-backpack-zip-20l / waterfield-tech-folio-backpack",
  "peak-design-outdoor-backpack-18l / waterfield-shinjuku-laptop-backpack",
  "peak-design-outdoor-backpack-25l / peak-design-travel-backpack-20l",
  "peak-design-outdoor-backpack-25l / rework-toshi-pack-25l-v2",
  "peak-design-outdoor-backpack-25l / tom-bihn-synik-26",
  "pioneer-carry-duration-pack / tomtoc-urbanex-t77-22l",
  "pioneer-carry-panda-pack / rework-toshi-pack-25l-v2",
  "pioneer-carry-panda-pack / tom-bihn-synik-26",
  "pioneer-carry-panda-pack / tortuga-daily-carry-pro",
  "pioneer-carry-panda-pack-xl / scarters-terminal-backpack-v1",
  "pioneer-carry-panda-pack-xl / thule-subterra-2-travel-backpack-26l",
  "pioneer-carry-savant-pack / rework-toshi-pack-20l-v2",
  "pioneer-carry-threshold-pack / troubadour-apex-backpack-4-0-22l",
  "piorama-delta / waterfield-shinjuku-laptop-backpack",
  "rework-toshi-pack-25l-v2 / tom-bihn-synik-26",
  "rework-toshi-pack-25l-v2 / tom-bihn-synik-26",
  "rework-toshi-pack-25l-v2 / tomtoc-urbanex-t77-26l",
  "rework-toshi-pack-25l-v2 / tortuga-daily-carry-pro",
  "scarters-terminal-backpack-t2 / scarters-terminal-backpack-v1",
  "scarters-terminal-backpack-t2 / thule-subterra-2-travel-backpack-26l",
  "scarters-terminal-backpack-v1 / thule-subterra-2-travel-backpack-26l",
  "six-moon-designs-all-day-carry-v2-35l / troubadour-apex-travel-backpack-33l",
  "six-moon-designs-all-day-carry-v2-35l / troubadour-apex-travel-backpack-33l",
  "six-moon-designs-all-day-carry-v2-35l / troubadour-apex-travel-backpack-33l",
  "six-moon-designs-all-day-carry-v2-45l / tom-bihn-techonaut-45",
  "thule-aion-travel-backpack-28l / tom-bihn-synik-26",
  "thule-aion-travel-backpack-28l / tomtoc-urbanex-t77-26l",
  "thule-aion-travel-backpack-28l / tortuga-daily-carry-pro",
  "thule-subterra-2-backpack-27l / tomtoc-navigator-t66-liteway-28l",
  "tom-bihn-smart-alec-2 / topo-designs-klettersack-25l",
  "tom-bihn-smart-alec-2 / topo-designs-klettersack-25l",
  "tom-bihn-synapse-25 / topo-designs-rover-pack-tech-24-3l",
  "tom-bihn-synik-26 / tomtoc-urbanex-t77-26l",
  "tom-bihn-synik-26 / tortuga-daily-carry-pro",
  "tomtoc-urbanex-t77-26l / tortuga-daily-carry-pro",
  "topo-designs-daypack-classic-21-6l / topo-designs-rover-pack-classic-20l",
  "topo-designs-daypack-classic-21-6l / tortuga-superlite-daily",
  "topo-designs-global-pro-backpack-24l / ula-cicada-22l",
  "topo-designs-rover-pack-classic-20l / tortuga-superlite-daily",
  "tortuga-expandable-backpack / tortuga-travel-backpack-34l",
];
const reviewedWidePairs = [
  "able-carry-daily-backpack-20l / aer-city-pack-pro-2-20l",
  "able-carry-daily-plus-21l / aer-city-pack-pro-2-20l",
  "able-carry-daily-plus-21l / goruck-gr1-21l",
  "able-carry-daybreaker-2 / topo-designs-commuter-backpack-25l",
  "able-carry-max-backpack-32l / black-ember-forge-30",
  "able-carry-max-edc / evergoods-civic-travel-bag-26l",
  "aer-city-pack-2 / goruck-bullet-ruck-laptop-16l",
  "aer-city-pack-2 / goruck-gr0-x-pac-16l",
  "aer-city-pack-2 / troubadour-apex-slim-backpack-16l",
  "aer-city-pack-2 / waterfield-shinjuku-laptop-backpack",
  "aer-city-pack-pro-2-20l / black-ember-citadel-r3-20",
  "aer-city-pack-pro-2-24l / alpaka-elements-backpack-pro-24l",
  "aer-city-pack-pro-2-24l / matador-24l-adventure-pack",
  "aer-city-pack-pro-2-24l / scarters-terminal-backpack-t2",
  "aer-duffel-pack-3 / dsptch-daypack",
  "aer-go-pack-2 / osprey-daylite-plus-20l",
  "aer-go-pack-2 / osprey-daylite-plus-20l",
  "aer-tech-pack-3 / evergoods-civic-panel-loader-16l",
  "aer-travel-pack-4-28l / ctactical-ct15-plus",
  "aer-travel-pack-4-28l / ctactical-ct15-plus",
  "aer-travel-pack-4-28l / ctactical-ct15-plus",
  "aer-travel-pack-4-28l / tomtoc-techpack-t73-x-pac-28l",
  "aer-travel-pack-4-35l / tortuga-travel-backpack-34l",
  "almond-oak-25l-v1 / tom-bihn-synapse-25",
  "almond-oak-25l-v1 / ula-dragonfly-30l",
  "almond-oak-25l-v2 / topo-designs-klettersack-25l",
  "alpaka-bravo-backpack-23l / fyro-tenax-22l",
  "alpaka-elements-backpack-pro-24l / scarters-terminal-backpack-t2",
  "alpaka-essential-backpack-16l / goruck-bullet-ruck-classic-15l",
  "alpaka-essential-backpack-pro-22l / evergoods-mountain-panel-loader-22l",
  "alpaka-essential-backpack-pro-22l / peak-design-city-backpack-22l",
  "alpaka-momentum-backpack / topo-designs-daypack-classic-21-6l",
  "arcteryx-verro-20-backpack / bellroy-classic-backpack-20l",
  "bagsmart-blast-38l / cotopaxi-allpa-28l-travel-pack",
  "bagsmart-blast-38l / dsptch-rollpack-rnd-edition",
  "bagsmart-blast-pro-40l / thule-aion-travel-backpack-40l",
  "bellroy-classic-backpack-20l / topo-designs-rover-pack-classic-20l",
  "bellroy-classic-backpack-20l / tortuga-superlite-daily",
  "bellroy-transit-travel-pack-pro / tomtoc-navigator-t67-38l",
  "bellroy-transit-workpack-pro-28l / dsptch-rollpack-rnd-edition",
  "bellroy-transit-workpack-pro-28l / moment-everything-travel-pack-28l",
  "bellroy-venture-ready-pack-26l / osprey-transporter-expandable-travel-pack-26-6",
  "bellroy-venture-ready-pack-26l / tom-bihn-smart-alec-2",
  "bellroy-venture-travel-pack-26l / tomtoc-urbanex-t77-26l",
  "black-ember-citadel-h2-25l / black-ember-citadel-r3-25",
  "boundary-supply-arris-hauler-35l / goruck-gr2-34l",
  "boundary-supply-errant-mkii-x-pac-20l / rework-toshi-pack-20l-v2",
  "cotopaxi-allpa-26l-daypack / osprey-daylite-expandable-travel-pack-26-6",
  "cotopaxi-allpa-26l-daypack / tom-bihn-smart-alec-2",
  "cotopaxi-allpa-28l-travel-pack / dsptch-rollpack-rnd-edition",
  "cotopaxi-allpa-28l-travel-pack / dsptch-rollpack-rnd-edition",
  "cotopaxi-allpa-28l-travel-pack / fjallraven-raven-28",
  "cotopaxi-allpa-28l-travel-pack / tomtoc-navigator-t66-liteway-28l",
  "ctactical-ct15-lite / dsptch-daypack",
  "ctactical-ct15-lite / fyro-tenax-22l",
  "ctactical-ct15-lite / mission-workshop-rhake-ls",
  "ctactical-ct15-lite / pioneer-carry-threshold-pack",
  "ctactical-ct15-lite / pioneer-carry-threshold-pack",
  "ctactical-ct15-lite / tom-bihn-synik-22",
  "ctactical-ct15-lite / troubadour-apex-backpack-4-0-22l",
  "ctactical-ct15-lite / troubadour-apex-backpack-4-0-22l",
  "ctactical-ct15-plus / peak-design-travel-backpack-30l",
  "ctactical-ct21-plus / peak-design-travel-backpack-30l",
  "dsptch-daypack / mission-workshop-rhake-ls",
  "dsptch-gym-work-pack-ballistic-nylon / evergoods-civic-half-zip-26l",
  "dsptch-gym-work-pack-ballistic-nylon / tom-bihn-synik-26",
  "evergoods-civic-half-zip-26l / tortuga-daily-carry-pro",
  "evergoods-civic-travel-bag-35l / peak-design-outdoor-backpack-45l",
  "evergoods-element-weathershed-22l / pioneer-carry-duration-pack",
  "evergoods-element-weathershed-22l / tomtoc-urbanex-t77-22l",
  "evergoods-mountain-panel-loader-22l / patagonia-black-hole-micro-mlc-22l",
  "evergoods-mountain-panel-loader-22l / peak-design-city-backpack-22l",
  "evergoods-mountain-panel-loader-22l / ula-cicada-22l",
  "fjallraven-farden-carry-on-pack-42 / troubadour-apex-travel-backpack-33l",
  "fjallraven-raven-28 / tomtoc-navigator-t66-liteway-28l",
  "fyro-citta-backpack-18l / pioneer-carry-savant-pack",
  "fyro-tenax-22l / tom-bihn-synik-26",
  "fyro-tenax-22l / tomtoc-urbanex-t77-26l",
  "fyro-tenax-22l / tortuga-daily-carry-pro",
  "fyro-tenax-22l / troubadour-apex-backpack-4-0-22l",
  "goruck-bullet-ruck-laptop-16l / goruck-gr0-x-pac-16l",
  "goruck-bullet-ruck-laptop-16l / piorama-delta",
  "goruck-bullet-ruck-laptop-16l / waterfield-shinjuku-laptop-backpack",
  "heimplanet-carry-essentials-commuter-pack-18l / matador-18l-personal-item-travel-pack",
  "heimplanet-transit-line-travel-pack-28l / tomtoc-techpack-t73-x-pac-28l",
  "matador-45l-global-travel-pack / peak-design-outdoor-backpack-45l",
  "osprey-farpoint-40 / thule-aion-travel-backpack-40l",
  "osprey-transporter-expandable-travel-pack-26-6 / tom-bihn-smart-alec-2",
  "osprey-transporter-expandable-travel-pack-26-6 / topo-designs-klettersack-25l",
  "osprey-transporter-expandable-travel-pack-26-6 / topo-designs-klettersack-25l",
  "patagonia-black-hole-micro-mlc-22l / peak-design-city-backpack-22l",
  "patagonia-black-hole-micro-mlc-22l / ula-cicada-22l",
  "peak-design-city-backpack-22l / ula-cicada-22l",
  "peak-design-outdoor-backpack-25l / peak-design-travel-backpack-20l",
  "peak-design-outdoor-backpack-25l / rework-toshi-pack-25l-v2",
  "pioneer-carry-duration-pack / tomtoc-urbanex-t77-22l",
  "pioneer-carry-threshold-pack / troubadour-apex-backpack-4-0-22l",
  "piorama-delta / waterfield-shinjuku-laptop-backpack",
  "rework-toshi-pack-25l-v2 / tortuga-daily-carry-pro",
  "tom-bihn-synapse-25 / topo-designs-rover-pack-tech-24-3l",
  "tom-bihn-synik-26 / tomtoc-urbanex-t77-26l",
  "tomtoc-urbanex-t77-26l / tortuga-daily-carry-pro",
];
const reviewedSlingPairs = {
  348: [
    "able-carry-core-sling / aer-day-sling-4",
    "able-carry-core-sling / aer-day-sling-4",
    "able-carry-core-sling / alpaka-flight-sling-pro-2-5l",
    "able-carry-core-sling / alpaka-metro-sling-max",
    "able-carry-core-sling / evergoods-civic-access-sling-2l",
    "able-carry-core-sling / rework-toshi-sling-2-5l-v2",
    "able-carry-core-sling / tomtoc-aviator-t33-2-5l",
    "able-carry-core-sling / tomtoc-aviator-t35-2-5l",
    "able-carry-core-sling / tomtoc-aviator-t35-2-5l",
    "able-carry-core-sling-mini / tom-bihn-side-effect",
    "able-carry-core-sling-mini / tom-bihn-side-effect",
    "aer-city-sling-3 / alpaka-flow-satchel-2l",
    "aer-city-sling-3 / alpaka-flow-satchel-2l",
    "aer-city-sling-3 / evergoods-civic-access-sling-2l",
    "aer-day-sling-4 / alpaka-metro-sling-max",
    "aer-day-sling-4 / alpaka-metro-sling-max",
    "aer-day-sling-4 / evergoods-civic-access-sling-2l",
    "aer-day-sling-4 / rework-toshi-sling-2-5l-v2",
    "aer-day-sling-4 / rework-toshi-sling-2-5l-v2",
    "aer-day-sling-4 / rework-toshi-sling-2-5l-v2",
    "aer-day-sling-4 / tomtoc-aviator-t35-2-5l",
    "aer-day-sling-4-max / rework-toshi-sling-6l-v2",
    "aer-day-sling-4-max / rework-toshi-sling-6l-v2",
    "aer-street-sling / bellroy-classic-sling-3l",
    "aer-street-sling / fyro-citta-sling-3l",
    "aer-street-sling / pioneer-carry-a4u-sling-2-0",
    "aer-street-sling / waterfield-traverse-sling",
    "alpaka-flight-sling-2l / tomtoc-aviator-t33-1-5l",
    "alpaka-flight-sling-2l / tomtoc-aviator-t35-1-5l",
    "alpaka-flight-sling-2l / waterfield-shinjuku-sling",
    "alpaka-flight-sling-pro-2-5l / alpaka-metro-sling-max",
    "alpaka-flight-sling-pro-2-5l / rework-toshi-sling-2-5l-v2",
    "alpaka-flow-satchel-2l / alpaka-metro-sling-v2",
    "alpaka-flow-satchel-2l / evergoods-civic-access-sling-2l",
    "alpaka-flow-satchel-2l / evergoods-civic-access-sling-2l",
    "alpaka-flow-satchel-2l / minaal-crossbody-2-0",
    "alpaka-flow-satchel-4l / evergoods-mountain-hip-pack-3-5l",
    "alpaka-flow-satchel-4l / evergoods-mountain-hip-pack-3-5l",
    "alpaka-flow-satchel-4l / moment-everything-sling-4l",
    "alpaka-metro-sling-max / rework-toshi-sling-2-5l-v2",
    "alpaka-metro-sling-max / rework-toshi-sling-2-5l-v2",
    "alpaka-metro-sling-max / tomtoc-explorer-t21-s",
    "alpaka-metro-sling-v2 / alpaka-momentum-sling",
    "alpaka-metro-sling-v2 / alpaka-momentum-sling",
    "bellroy-classic-sling-3l / bellroy-venture-travel-crossbody-3l",
    "bellroy-classic-sling-3l / nomatic-system-hybrid-sling-3l",
    "bellroy-classic-sling-3l / waterfield-traverse-sling",
    "bellroy-tokyo-side-bag-1l / evergoods-civic-access-sling-1l",
    "bellroy-tokyo-side-bag-1l / evergoods-civic-access-sling-1l",
    "bellroy-transit-sling-5l / boundary-supply-rift-sling-4-5l",
    "bellroy-venture-hip-pack-1-5l / peak-design-outdoor-sling-2l",
    "bellroy-venture-ready-sling-2-5l / orbitkey-urban-sling-mini-2l",
    "bellroy-venture-ready-sling-2-5l / peak-design-city-sling-2l",
    "bellroy-venture-travel-crossbody-3l / nomatic-system-hybrid-sling-3l",
    "black-ember-grip-sling-06 / rework-toshi-sling-6l-v2",
    "dsptch-mono-sling / mission-workshop-spar-ultra-8l",
    "dsptch-unit-sling-bag / tom-bihn-side-hustle",
    "evergoods-civic-access-sling-1l / tomtoc-aviator-t33-1-5l",
    "evergoods-civic-access-sling-1l / tomtoc-aviator-t35-1-5l",
    "evergoods-civic-access-sling-1l / tomtoc-aviator-t35-1-5l",
    "evergoods-civic-access-sling-1l / tomtoc-aviator-t37-1-3l",
    "evergoods-civic-access-sling-1l / tomtoc-aviator-t37-1-3l",
    "evergoods-civic-access-sling-1l / tomtoc-aviator-t37-1-3l",
    "nomatic-system-hybrid-sling-3l / waterfield-traverse-sling",
    "orbitkey-urban-sling-mini-2l / peak-design-city-sling-2l",
    "orbitkey-urban-sling-mini-2l / thule-aion-sling-2l",
    "orbitkey-urban-sling-mini-2l / tom-bihn-side-effect",
    "patagonia-atom-sling-8l / peak-design-outdoor-sling-7l",
    "peak-design-city-sling-2l / thule-aion-sling-2l",
    "peak-design-city-sling-2l / tom-bihn-side-effect",
    "rework-toshi-sling-2-5l-v2 / tomtoc-aviator-t35-2-5l",
    "thule-aion-sling-2l / tom-bihn-side-effect",
    "tomtoc-aviator-t33-1-5l / tomtoc-aviator-t37-1-3l",
    "tomtoc-aviator-t33-1-5l / tomtoc-aviator-t37-1-3l",
    "tomtoc-aviator-t33-2-5l / waterfield-traverse-sling",
    "tomtoc-aviator-t35-1-5l / tomtoc-aviator-t37-1-3l",
    "tomtoc-aviator-t35-1-5l / waterfield-shinjuku-sling",
  ],
  1082: [
    "able-carry-core-sling / aer-day-sling-4",
    "able-carry-core-sling / aer-day-sling-4",
    "able-carry-core-sling / alpaka-flight-sling-pro-2-5l",
    "able-carry-core-sling / tomtoc-aviator-t33-2-5l",
    "aer-day-sling-4 / tomtoc-aviator-t33-2-5l",
    "aer-day-sling-4-max / rework-toshi-sling-6l-v2",
    "aer-street-sling / pioneer-carry-a4u-sling-2-0",
    "alpaka-flow-satchel-10l / peak-design-everyday-sling-10l",
    "bellroy-classic-sling-3l / nomatic-system-hybrid-sling-3l",
    "dsptch-unit-sling-bag / tom-bihn-side-hustle",
    "orbitkey-urban-sling-mini-2l / peak-design-city-sling-2l",
    "peak-design-city-sling-2l / thule-aion-sling-2l",
    "rework-toshi-sling-2-5l-v2 / tomtoc-aviator-t35-2-5l",
    "tomtoc-aviator-t33-2-5l / waterfield-traverse-sling",
    "tomtoc-aviator-t35-1-5l / waterfield-shinjuku-sling",
    "tomtoc-explorer-t21-10l / tomtoc-urbanex-t30-10l",
  ],
};
const reviewedOtherPhonePairs: Partial<Record<string, string[]>> = {
  pouches: ["aer-simple-pouch / evergoods-civic-access-pouch-0-5l"],
  totes: ["bellroy-tokyo-totepack-20l / orbitkey-daily-tote-21l"],
  duffels: ["matador-30l-packable-duffel / matador-freefly-packable-duffle"],
};
const reviewedOtherWidePairs: Partial<Record<string, string[]>> = {
  pouches: ["alpaka-elements-tech-case-mini / black-ember-tkx"],
};
/** The bags on a list's weight chart. */
function weighed(list: "backpacks" | "slings" | "pouches" | "totes" | "duffels") {
  const catalogue = realCatalogue();
  if (list === "backpacks") return backpacksIn(catalogue);
  const types: readonly string[] = {
    slings: ["sling", "crossbody", "hip-pack"],
    pouches: ["pouch"],
    totes: ["tote"],
    duffels: ["duffel", "weekender"],
  }[list];
  return catalogue.models.filter((m) => types.includes(m.category) && m.builds.length > 0);
}
it("pins the owner's volume breaks on the real catalogue", async () => {
  const breaks: Record<string, [number, number] | null> = {};
  for (const { file, page } of sitePages(realCatalogue())) {
    if (page.kind !== "backpacks" || !page.models.length || page.fallback) continue;
    const { files, frame } = await weightAssets(page.models, page.group?.scale, page.fabric?.id);
    const {
      scale: { from, skip },
    }: WeightChart = JSON.parse(files.get(frame.url.slice(1)) ?? "");
    breaks[file] = skip ? [from, from + skip + 2] : null;
  }
  expect(breaks, "Changing a volume break needs the owner's decision. Keep the smaller gap or remove it?").toEqual({
    "backpacks.html": null,
    "backpacks/canvas.html": null,
    "backpacks/ecopak.html": null,
    "backpacks/nylon.html": null,
    "backpacks/uhmwpe.html": [47, 65],
    "backpacks/x-pac.html": null,
    "duffels.html": [82, 95],
    "pouches.html": null,
    "slings.html": null,
    "totes.html": [34, 55],
  });
});

it("gives lists of 13 bags or fewer the half-height chart", async () => {
  const short: string[] = [];
  for (const { file, page } of sitePages(realCatalogue())) {
    if (page.kind !== "backpacks" || !page.models.length || page.fallback) continue;
    const { files, frame } = await weightAssets(page.models, page.group?.scale, page.fabric?.id);
    const { models }: WeightChart = JSON.parse(files.get(frame.url.slice(1)) ?? "");
    expect(frame.short, `${file}: ${models.length} bags`).toBe(models.length <= 13);
    if (frame.short) short.push(file);
  }
  expect(
    short.sort((a, b) => a.localeCompare(b)),
    "The owner chose 13 as the most bags on the half-height chart (26 Dec 2026).",
  ).toEqual(["backpacks/ecopak.html"]);
});

/** Two duffels whose marks overlap on a phone, so neither has a name there. */
const MATADOR_DUFFELS = ["matador-30l-packable-duffel", "matador-freefly-packable-duffle"];

// The owner accepted these without a name on a 320 px page (26 Dec 2026), and left those of later bags to the content
// director. The last list is for a 390 px page.
it.each([
  [
    "full",
    "duffels.html",
    false,
    [
      "aer-travel-weekender",
      "evergoods-transit-duffel-25l",
      ...MATADOR_DUFFELS,
      "patagonia-black-hole-duffel-100l",
      "peak-design-travel-weekender-25l",
    ],
    [...MATADOR_DUFFELS, "peak-design-travel-weekender-25l"],
  ],
  [
    "full",
    "duffels.html",
    true,
    [
      "aer-travel-weekender",
      "evergoods-transit-duffel-25l",
      ...MATADOR_DUFFELS,
      "patagonia-black-hole-duffel-100l",
      "peak-design-travel-weekender-25l",
    ],
    [...MATADOR_DUFFELS, "peak-design-travel-weekender-25l"],
  ],
  ["full", "backpacks/canvas.html", false, [], []],
  ["full", "backpacks/canvas.html", true, [], []],
  ["half", "backpacks/ecopak.html", false, ["aer-city-pack-pro-2-24l"], []],
  ["half", "backpacks/ecopak.html", true, [], []],
] as const)(
  "names every bag on the %s-height chart of %s but the accepted ones (imperial: %s)",
  async (size, file, imperial, accepted, onPhone) => {
    const page = sitePages(realCatalogue()).find((spec) => spec.file === file)?.page;
    if (page?.kind !== "backpacks") throw new Error(`no ${file}`);
    const { files, frame } = await weightAssets(page.models, page.group?.scale, page.fabric?.id);
    const { models, scale }: WeightChart = JSON.parse(files.get(frame.url.slice(1)) ?? "");
    expect(frame.short).toBe(size === "half");
    const height = frame.short ? 560 : 1000;
    const bags = records(models);
    const unnamed = async (width: number) => {
      const { packed } = await draw(bags, width, height, null, imperial, false, async () => {}, undefined, scale);
      const named = new Set(packed.map(([i]) => i));
      return bags.flatMap(({ slug }, i) => (named.has(i) ? [] : slug)).sort((a, b) => a.localeCompare(b));
    };
    // The widths the page gives the drawing at 320 and 390 px.
    expect(await unnamed(278)).toEqual(accepted);
    expect(await unnamed(348)).toEqual(onPhone);
    const { shapes } = await draw(bags, 348, height, null, imperial, false, async () => {}, undefined, scale);
    expect(crossedCaptions(shapes)).toEqual([]);
  },
);

it.each([
  ["backpacks", 348],
  ["backpacks", 1082],
  ["slings", 348],
  ["slings", 1082],
  ["pouches", 348],
  ["pouches", 1082],
  ["totes", 348],
  ["totes", 1082],
  ["duffels", 348],
  ["duffels", 1082],
] as const)("reviews overlapping %s marks and saved labels at %i drawing pixels", async (list, width) => {
  const models = weighed(list);
  const builds = models.flatMap((m) => m.builds);
  // Pouches, totes and duffels share the slings' axes and guides.
  const axes = list === "backpacks" ? list : "slings";
  const { files, frame } = await weightAssets(models, axes);
  const data: WeightChart = JSON.parse(files.get(frame.url.slice(1)) ?? "");
  const bags = records(data.models);
  const scale = data.scale;
  expect(scale).toEqual(chartScale(bags, axes));
  const height = frame.short ? 560 : width === 348 ? 1000 : 1120;
  const result = await draw(bags, width, height, null, false, false, async () => {}, undefined, scale);
  expect(result.packed).toEqual(width === 348 ? data.phone : data.wide);
  const densities = bags.flatMap((b) => b.builds.map((d) => d.grams / d.litres));
  for (const imperial of [false, true]) {
    const drawing = imperial
      ? await draw(bags, width, height, null, true, false, async () => {}, undefined, scale)
      : result;
    const values = densities.map((k) => (imperial ? GRAMS_PER_POUND / k : k));
    const captions = [...JSON.stringify(drawing.shapes).matchAll(/"(\d+) (?:g\/L|L\/lb)"/g)].map((m) => Number(m[1]));
    const guides = guidesFor(axes, imperial ? "L/lb" : "g/L", builds);
    expect(captions.toSorted((a, b) => a - b)).toEqual(guides.toSorted((a, b) => a - b));
    const [low, high] = [Math.min(...values), Math.max(...values)];
    // One guide lies past each end. Only two may instead pass through the densest mark: slings' 200 and duffels' 50 g/L.
    const atEdge = (v: number) => (list === "slings" || list === "duffels") && v === (imperial ? low : high);
    // The densest pouch holds under a litre per pound, and no whole number of litres per pound lies past 1.
    const first = list === "pouches" && imperial ? 0 : 1;
    expect(captions.filter((v) => atEdge(v) || (imperial ? v < low : v > high))).toHaveLength(first);
    expect(captions.filter((v) => (imperial ? v > high : v < low))).toHaveLength(1);
  }
  if (width === 348) {
    // Caption placement is independent of names. Skip name layout for the width sweep.
    for (let w = 278; w <= 558; w++)
      for (const imperial of [false, true]) {
        const { unplaced } = await draw(bags, w, height, null, imperial, false, async () => {}, [], scale);
        expect(unplaced, `${w}px ${imperial ? "imperial" : "metric"}`).toEqual([]);
      }
  }
  const dots = result.screen.flatMap((s) =>
    s.dots.map((d) => ({
      x: d.x,
      y: d.y,
      square: s.bag.classIdx === 1,
      model: s.bag.slug,
      r: s.bag.classIdx === 2 ? d.r + 0.6 : s.bag.classIdx ? d.r * 0.81 + 0.65 : d.r + 0.65,
    })),
  );
  const overlappingPairs: string[] = [];
  for (const a of dots)
    for (const b of dots) {
      if (a.model >= b.model) continue;
      const dx = Math.abs(a.x - b.x),
        dy = Math.abs(a.y - b.y);
      const [box, round] = a.square ? [a.r, b.r] : [b.r, a.r];
      if (
        a.square && b.square
          ? Math.max(dx, dy) < a.r + b.r
          : a.square || b.square
            ? Math.hypot(Math.max(dx - box, 0), Math.max(dy - box, 0)) < round
            : Math.hypot(dx, dy) < a.r + b.r
      )
        overlappingPairs.push(`${a.model} / ${b.model}`);
    }
  const reviewed =
    list === "slings"
      ? reviewedSlingPairs[width]
      : list !== "backpacks"
        ? ((width === 348 ? reviewedOtherPhonePairs : reviewedOtherWidePairs)[list] ?? [])
        : width === 348
          ? reviewedPhonePairs
          : reviewedWidePairs;
  expect(overlappingPairs.sort((a, b) => a.localeCompare(b))).toEqual(reviewed);
  // A bag with no stated volume has no place on the chart.
  const placed = models.filter((m) => m.builds.some((b) => b.capacityLitres !== null));
  // The owner accepted the Access Pouch without a name on a phone (27 Dec 2026: "Yes for 1-9"), and left later bags to
  // the content director.
  const accepted: Partial<Record<typeof list, string[]>> = {
    pouches: [
      "alpaka-flight-pouch",
      "bellroy-lite-tech-kit",
      "bellroy-tech-kit-compact",
      "evergoods-civic-access-pouch-0-5l",
      "tomtoc-light-t12-accessory-pouch-1l",
    ],
    totes: ["alpaka-flight-tote-m"],
    duffels: [...MATADOR_DUFFELS, "peak-design-travel-weekender-25l"],
  };
  const unnamed = (width === 348 && accepted[list]) || [];
  if (list !== "backpacks" && list !== "slings")
    expect(new Set(result.packed.map(([i]) => bags[i]?.slug))).toEqual(
      new Set(placed.map((m) => m.slug).filter((slug) => !unnamed.includes(slug))),
    );
  const active = new Set(bags.slice(0, 12).map((b) => b.slug));
  const filtered = await draw(bags, width, height, active, false, false, async () => {}, undefined, scale);
  expect(filtered.screen.map((s) => s.dots)).toEqual(result.screen.map((s) => s.dots));
  for (const [i] of filtered.packed) expect(active.has(bags[i]?.slug ?? "")).toBe(true);
  // Every fabric a filter can match is on the bag's marks, so no bag is left in another fabric's colour alone.
  for (const { bag, dots } of result.screen)
    expect(new Set(dots.flatMap((d) => d.fabrics)), bag.slug).toEqual(new Set(bag.builds.map((b) => b.fabricIdx)));
});

it.each(["backpacks", "slings", "pouches"] as const)(
  "tells the two ends of the closest views of %s apart",
  async (list) => {
    const axes = list === "backpacks" ? list : "slings";
    const { files, frame } = await weightAssets(weighed(list), axes);
    const bags = records((JSON.parse(files.get(frame.url.slice(1)) ?? "") as WeightChart).models);
    for (const imperial of [false, true])
      for (let edge = 0; edge < 16; edge++) {
        const view = { x: edge / 16, y: edge / 16, kx: 16, ky: 16 };
        const { seen } = await draw(
          bags,
          348,
          1000,
          null,
          imperial,
          false,
          async () => {},
          [],
          chartScale(bags, axes),
          view,
        );
        const ends = [...seen.matchAll(/([\d.]+) to ([\d.]+) (?:L|g|lb)/g)].map((m) => m.slice(1).map(Number));
        expect(ends, seen).toHaveLength(2);
        for (const [low = 0, high = 0] of ends) expect(low, seen).toBeLessThan(high);
      }
  },
);

it.each([
  ["a filled dot", 0, "fill"],
  ["a square", 1, "fill"],
  ["a ring", 2, "stroke"],
] as const)(
  "splits %s equally between fabrics at one volume and weight, in the same outline",
  async (_, kind, paint) => {
    for (const dark of [false, true]) {
      const marks = async (...builds: [number, number][]) => {
        const bags = records([
          ["bag", "Bag", "Bag", kind, builds.map(([grams, fabric]) => [10, grams, fabric, "1 lb"])],
          ["other", "Other", "Other", 0, [[20, 900, 4, "2 lb"]]],
        ]);
        const text = JSON.stringify(
          (await draw(bags, 348, 1000, null, false, dark, async () => {}, undefined, chartScale(bags))).shapes,
        );
        const all: Shape[] = [];
        const walk = (shape: Shape) => {
          all.push(shape);
          if (Array.isArray(shape[2])) shape[2].forEach(walk);
        };
        (JSON.parse(text) as Shape[]).forEach(walk);
        const group = all.find(([, attrs]) => attrs["data-m"] === "bag")?.[2] as Shape[];
        return { all, dots: group.filter(([, attrs]) => attrs.class === "build-dot") };
      };
      const palette = dark ? night : light;
      const plain = await marks([500, 0]);
      expect(plain.dots.map(([, attrs]) => attrs[paint])).toEqual([palette[0]]);
      const split = await marks([500, 0], [500, 1], [500, 1]);
      expect(split.dots).toHaveLength(1);
      const id = /^url\(#(.+)\)$/.exec(String(split.dots[0]?.[1][paint]))?.[1];
      const stops = split.all.find(([tag, attrs]) => tag === "linearGradient" && attrs.id === id)?.[2] as Shape[];
      expect(stops.map(([, attrs]) => [attrs.offset, attrs["stop-color"]])).toEqual([
        [0, palette[0]],
        [0.5, palette[0]],
        [0.5, palette[1]],
        [1, palette[1]],
      ]);
      const outline = ([tag, attrs]: Shape) => [tag, { ...attrs, [paint]: "" }];
      expect(split.dots.map(outline)).toEqual(plain.dots.map(outline));
    }
  },
);

/**
 * A real backpack's own name, and the pictures of its list's weight chart with that bag alone: a full list names only
 * the bags with room, so whether it names this one changes as bags are added.
 */
async function chartedAlone(slug: string) {
  const model = backpacksIn(realCatalogue()).find((m) => m.slug === slug);
  if (!model) throw new Error(`Missing backpack ${slug}`);
  const { files, frame } = await weightAssets([model]);
  return { name: model.name, pictures: [frame.phone, frame.wide].map((url) => files.get(url.slice(1))) };
}

it("shortens ReFraction Pro on the chart alone", async () => {
  const { name, pictures } = await chartedAlone("matador-x-pack-hacker-refraction-pro-packable-backpack");
  expect(name).toBe("ReFraction Pro Packable Backpack");
  for (const picture of pictures) expect(picture).toContain(">ReFraction Pro</text>");
});

it.each(["V1", "V2"])(
  "charts the real Almond Oak Travel Backpack %s under its maker's name and keeps its own name elsewhere",
  async (v) => {
    const { name, pictures } = await chartedAlone(`almond-oak-25l-${v.toLowerCase()}`);
    expect(name).toBe(`Travel Backpack ${v} 25L`);
    // The name can take two lines.
    for (const picture of pictures)
      expect(picture?.replace(/<\/text><text [^>]*>/g, " ")).toContain(`>Almond Oak Travel Backpack ${v}</text>`);
  },
);

/**
 * Checks the head of the short fabric lists' sheet: the source, the build switch and a tilted bag's rules, which name
 * no bag. Returns where the chart rules start.
 */
function expectFabricListHead(inlined: string, source: string, builds: number): number {
  const catalogue = realCatalogue();
  const sets = loadDrawings(repo, catalogue.models).sets;
  const short = FABRIC_PAGES.map(({ id }) => fabricIn(catalogue, id)).filter((list) => list.length <= CARDS_IN_HTML);
  const tilted = tiltedCss(short.flat().map((model) => sets[openingKey(model)]));
  expect(tilted).not.toContain("data-model");
  const head = `${source}\n${buildSwitchCss(builds)}${tilted}`;
  expect(inlined.startsWith(head)).toBe(true);
  return head.length;
}

function fabricLinks(html: string): string[] {
  const doc = new new Window().DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll("dt")]
    .filter((dt) => dt.textContent === "Fabric" && dt.nextElementSibling?.tagName === "DD")
    .flatMap((dt) => [...(dt.nextElementSibling?.querySelectorAll("a") ?? [])].map((a) => a.textContent.trim()));
}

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
    expect(bootSnippetsOverBudget({ boot: "ok", "footer boot": "\u00e9".repeat(500) })).toMatch(
      /the footer boot snippet is 1000 B/,
    );
  });
});

type Parse = (file: string) => ReturnType<InstanceType<Window["DOMParser"]>["parseFromString"]>;

/**
 * Each listing has a table row and card per bag, every version's pane on its full cards, and each later bag's full card
 * in the deferred data and on its numbered page. Returns how many later cards with more than one version it checked.
 */
function checkListings(
  parse: Parse,
  sources: ReadonlyMap<string, string>,
  { models }: Pick<PublicCatalogue, "models">,
): number {
  const byName = (a: string, b: string) => a.localeCompare(b);
  let laterVersions = 0;
  // The version panes in a card's markup as the deferred data holds it.
  const panes = (node: CardNode | string): number => {
    if (typeof node === "string") return 0;
    const [, attributes, ...children] = node;
    const inInfo = (attributes.class ?? "").split(" ").includes("card-info");
    return children.reduce<number>(
      (sum, child) =>
        sum +
        panes(child) +
        (inInfo && typeof child !== "string" && (child[1].class ?? "").split(" ").includes("bp") ? 1 : 0),
      0,
    );
  };
  // The cards a page's deferred data holds: every card its HTML leaves out.
  const deferredOf = (doc: ReturnType<Parse>): CardNode[] | undefined => {
    const build = doc.querySelector("[data-later]")?.getAttribute("data-later") ?? "";
    return (JSON.parse(sources.get(laterPath("data", build)) ?? "{}") as { cards?: CardNode[] }).cards;
  };
  for (const [file, bags] of [
    ["backpacks.html", models.filter((model) => model.category === "backpack")],
    [
      "backpacks/uhmwpe.html",
      models
        .filter((m) => m.category === "backpack")
        .map((m) => ({ ...m, builds: m.builds.filter((b) => b.fabric === "uhmwpe") }))
        .filter((m) => m.builds.length > 0),
    ],
    ...combinedListings(models).map((group) => [`${group.path.slice(1)}.html`, group.models] as const),
  ] as const) {
    const doc = parse(file);
    const expected = bags.map((m) => m.slug).sort(byName);
    const builds = (id: string) => bags.find((model) => id === `bag-${model.slug}`)?.builds.length ?? -1;
    // Past one page, each list keeps its table on its own /compare page and its full cards on numbered pages.
    if (bags.length > CARDS_IN_HTML) {
      const base = file.slice(0, -5);
      const table = parse(`${base}/compare.html`).querySelectorAll("#table tbody tr");
      const rows = [...table].map((el) => el.getAttribute("data-model") ?? "");
      expect(rows.sort(byName), `${base}/compare.html #table tbody tr`).toEqual(expected);
      const pages = Array.from({ length: Math.ceil(bags.length / CARDS_IN_HTML) }, (_, i) => {
        const page = i === 0 ? file : `${base}/page/${i + 1}.html`;
        const html = parse(page);
        return {
          page,
          cards: [...html.querySelectorAll(".cards > li.card")],
          other: [...html.querySelectorAll("[data-other] > li")].map((el) => el.id),
          deferred: deferredOf(html),
        };
      });
      pages.forEach(({ page, cards, other, deferred }, i) => {
        expect(cards, `${page} cards`).toHaveLength(Math.min(CARDS_IN_HTML, bags.length - i * CARDS_IN_HTML));
        for (const card of cards) {
          expect(card.id, `${page} full card`).toBe(`bag-${card.getAttribute("data-model")}`);
          expect(card.querySelectorAll(".card-info > .bp"), `${page} ${card.id}`).toHaveLength(builds(card.id));
          if (i > 0 && builds(card.id) > 1) laterVersions++;
        }
        // Its links to the other pages' bags name every bag it leaves out, and its deferred data holds their cards in
        // the same order, each with every version's pane.
        const here = new Set(cards.map((card) => card.id));
        const others = expected.map((slug) => `bag-${slug}`).filter((id) => !here.has(id));
        expect([...other].sort(byName), `${page} [data-other]`).toEqual(others);
        expect(
          deferred?.map(([, attributes]) => attributes.id ?? ""),
          `${page} deferred cards`,
        ).toEqual(other);
        for (const data of deferred ?? []) {
          const id = data[1].id ?? "";
          expect(panes(data), `${page} deferred ${id}`).toBe(builds(id));
        }
      });
      const paged = pages.flatMap(({ cards }) => cards.map((el) => el.id.replace(/^bag-/, "")));
      expect(paged.sort(byName), `${file} numbered pages`).toEqual(expected);
      continue;
    }
    const rows = [...doc.querySelectorAll("#table tbody tr")].map((el) => el.getAttribute("data-model") ?? "");
    expect(rows.sort(byName), `${file} #table tbody tr`).toEqual(expected);
    const cards = [...doc.querySelectorAll(".cards > li.card")];
    expect(cards.map((el) => el.id.replace(/^bag-/, "")).sort(byName), `${file} cards`).toEqual(expected);
    for (const card of cards) {
      expect(card.id, `${file} full card`).toBe(`bag-${card.getAttribute("data-model")}`);
      expect(card.querySelectorAll(".card-info > .bp"), card.id).toHaveLength(builds(card.id));
    }
  }
  return laterVersions;
}

describe("staticSite", () => {
  it("refuses a bundle with any script chunk: the site ships no script (N2 JavaScript budgets)", async () => {
    const { emitted, generate } = await started(undefined, MADE_UP);
    const bundle: Bundle = { [sheet.fileName]: sheet, "assets/main-AbCdEfGh.js": { type: "chunk", code: "go();\n" } };
    await expect(generate(bundle)).rejects.toThrow(/ships no script/);
    expect(emitted).toEqual([]);
  }, 30_000);

  it("stops a production build whose bundle has no bag sheet while it has bag pages", async () => {
    const { emitted, generate } = await started(undefined, { ...MADE_UP, production: true });
    const bundle: Bundle = { [sheet.fileName]: sheet, "assets/styles-AbCdEfGh.js": { type: "chunk", code: "" } };
    await expect(generate(bundle)).rejects.toThrow(/bag pages but no bag stylesheet/);
    expect(emitted.filter((file) => file.startsWith("bags/"))).toEqual([]);
  }, 30_000);

  it("stops a build of the real catalogue that writes a page at an unpublished address, and names each one", async () => {
    const original = inputs.loadSite;
    const spy = vi.spyOn(inputs, "loadSite").mockImplementation((...args) => {
      const site = original(...args);
      const about = site.pages.find(({ file }) => file === "about.html");
      if (!about) throw new Error("the site has no about page");
      site.pages.push({ ...about, file: "backpacks/page/99.html" }, { ...about, file: "example-page.html" });
      return site;
    });
    try {
      const { atStart, configure, generate } = await buildStarted();
      configure(outFolder());
      const emitted = atStart.map((file) => file.fileName);
      const context = {
        emitFile: (file: Emitted) => void emitted.push(file.fileName),
        error(message: string): never {
          throw new Error(message);
        },
      };
      await expect(generate(context, { [sheet.fileName]: sheet })).rejects.toThrow(
        /published-addresses\.json does not list: \/backpacks\/page\/99, \/example-page\. /,
      );
      expect(emitted).not.toContain("index.html");
    } finally {
      spy.mockRestore();
    }
  }, 30_000);

  it("stops at a list page too heavy to ship before it emits a page or writes a sheet", async () => {
    const original = inputs.loadSite;
    const spy = vi.spyOn(inputs, "loadSite").mockImplementation((...args) => {
      const site = original(...args);
      const list = site.pages.find(({ file }) => file === "backpacks.html");
      if (!list) throw new Error("the site has no backpack list");
      list.description = Array.from({ length: 1500 }, (_, i) =>
        createHash("sha256").update(`${i}`).digest("base64"),
      ).join("");
      return site;
    });
    try {
      const { atStart, configure, generate } = await buildStarted(undefined, MADE_UP);
      const out = outFolder();
      configure(out);
      const emitted = atStart.map((file) => file.fileName);
      const context = {
        emitFile: (file: Emitted) => void emitted.push(file.fileName),
        error(message: string): never {
          throw new Error(message);
        },
      };
      await expect(generate(context, { [sheet.fileName]: sheet })).rejects.toThrow(
        /^backpacks\.html: the HTML is \d+ B gzip and \d+ B Brotli, limit 39999 B$/,
      );
      expect(emitted).toEqual([]);
      expect(readdirSync(out)).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  }, 30_000);

  it("emits the pages, _headers and _redirects for a stylesheet-only bundle (positive control)", async () => {
    const { emitted, sources, kept } = await siteOf();
    expect(kept).toEqual([]);
    expect(emitted).toContain("index.html");
    expect(emitted).toContain("backpacks/uhmwpe.html");
    expect(emitted).toContain("404.html");
    expect(emitted).toContain("_headers");
    expect(emitted).toContain("_redirects");
    expect(sources.get("_redirects")?.split("\n")).toEqual(
      expect.arrayContaining(["/uhmwpe-backpacks /backpacks/uhmwpe 301", "/uhmwpe-backpacks/ /backpacks/uhmwpe 301"]),
    );
    for (const file of ["fabrics.html", "fabrics/ultra.html", "fabrics/compare.html", "glossary.html", "about.html"]) {
      expect(emitted).toContain(file);
    }
    expect(emitted).toContain("sources.html");
    expect(emitted).toContain("sources/makers.html");
    expect(emitted).toContain("sitemap.xml");
    expect(emitted).toContain("robots.txt");
    expect(emitted).toContain(".well-known/security.txt");
  }, 30_000);

  it("emits one page per exported bag, a card and table row per backpack, with its versions", async () => {
    const { emitted, sources } = await siteOf();
    const { models } = realCatalogue();
    const byName = (a: string, b: string) => a.localeCompare(b);
    const slugs = models.map((m) => m.slug).sort(byName);
    expect(emitted.filter(isBagPage).sort(byName)).toEqual(slugs.map((slug) => `bags/${slug}.html`).sort(byName));
    expect(Object.keys(DRAWINGS).sort(byName)).toEqual(drawingKeys(models).sort(byName));
    const win = new Window();
    try {
      const parse = (file: string) => new win.DOMParser().parseFromString(sources.get(file) ?? "", "text/html");
      checkListings(parse, sources, { models });
      for (const { slug, builds } of models) {
        const doc = parse(`bags/${slug}.html`);
        const versions = [...doc.querySelectorAll("tr[id^='v-']")].map((row) => row.id).sort(byName);
        expect(versions, slug).toEqual(builds.length > 1 ? builds.map((b) => `v-${b.slug}`).sort(byName) : []);
        expect(doc.querySelectorAll(".spec-sheet .card-info > .bp"), slug).toHaveLength(builds.length);
      }
    } finally {
      win.close();
    }
  }, 30_000);

  it("puts every version's pane on each later bag's deferred and numbered-page card", async () => {
    const exporter = `${app}test/later-export.ts`;
    const { sources, generate } = await started(undefined, { ...MADE_UP, exporter });
    await generate({ ...PLAIN });
    const catFile = join(outFolder(), "later.catalogue.json");
    execFileSync("bun", [exporter, catFile], { cwd: repo });
    const catalogue = JSON.parse(readFileSync(catFile, "utf8")) as PublicCatalogue;
    const win = new Window();
    try {
      const parse = (file: string) => new win.DOMParser().parseFromString(sources.get(file) ?? "", "text/html");
      // The made-up catalogue and enough two-version bags, heavier than its own, for some to be later cards.
      const backpack = (model: PublicModel) => model.category === "backpack" && model.builds.length > 0;
      const own = CATALOGUE.models.filter(backpack).length;
      const expected = Math.max(3, CARDS_IN_HTML + 2 - own);
      const added = catalogue.models.filter((model) => model.slug.startsWith("synthetic-later-")).length;
      expect(added, "synthetic bags").toBe(expected);
      const total = own + expected;
      expect(total, "backpacks").toBeGreaterThan(CARDS_IN_HTML);
      expect(checkListings(parse, sources, catalogue), "later cards with more than one version").toBeGreaterThanOrEqual(
        Math.max(1, Math.min(expected, total - CARDS_IN_HTML)),
      );
    } finally {
      win.close();
    }
  }, 60_000);

  it("renders every exported bag's claims, pitch and fact sources in the right version pane", async () => {
    const { sources } = await siteOf();
    const catalogue = realCatalogue();
    const normUrl = (u: string) => new URL(u).href;
    const normText = (t: string) => t.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
    const urlsOf = (src?: { url: string; archived?: string | undefined } | null) =>
      src ? [normUrl(src.url), ...(src.archived ? [normUrl(src.archived)] : [])] : [];
    const hrefsIn = (
      el: { querySelectorAll(s: string): Iterable<{ getAttribute(n: string): string | null }> } | null,
    ) => [...(el?.querySelectorAll("a[href]") ?? [])].map((a) => normUrl(a.getAttribute("href") ?? ""));
    const stripText = (el: { cloneNode(deep: boolean): unknown }, drop: string) => {
      const copy = el.cloneNode(true) as {
        querySelectorAll(s: string): Iterable<{ remove(): void }>;
        textContent: string | null;
      };
      for (const node of copy.querySelectorAll(drop)) node.remove();
      return normText(copy.textContent ?? "");
    };
    const win = new Window();
    try {
      const parse = (file: string) => new win.DOMParser().parseFromString(sources.get(file) ?? "", "text/html");
      for (const model of catalogue.models) {
        const card = parse(`bags/${model.slug}.html`).querySelector(".spec-sheet > .card");
        if (!card) throw new Error(`Missing bag card for ${model.slug}`);
        if (model.pitch) {
          const pitch = card.querySelector(".pitch");
          expect(pitch ? stripText(pitch, ".pitch-by") : "", `${model.slug} pitch`).toBe(normText(model.pitch.text));
          expect(hrefsIn(pitch?.querySelector(".pitch-by") ?? null), `${model.slug} pitch`).toEqual(
            expect.arrayContaining(urlsOf(model.pitch.source)),
          );
        }
        for (const [sel, lines] of [
          [".pc.for li", model.claims.for],
          [".pc.against li", model.claims.against],
          [".pc.good li", model.claims.notes],
        ] as const) {
          const items = [...card.querySelectorAll(sel)];
          expect(items, `${model.slug} ${sel}`).toHaveLength(lines.length);
          for (const [i, line] of lines.entries()) {
            const item = items[i];
            expect(item ? stripText(item, ".sup") : "", `${model.slug} ${sel}[${i}]`).toBe(normText(line.text));
            expect(hrefsIn(item?.querySelector(".sup") ?? null), `${model.slug} ${sel}[${i}]`).toEqual(
              expect.arrayContaining(line.sources.flatMap(urlsOf)),
            );
          }
        }
        const multi = model.builds.length > 1;
        for (const build of model.builds) {
          const bp = multi
            ? card.querySelector(`input[type="radio"][data-version="v-${build.slug}"]`)?.getAttribute("value")
            : null;
          const statements = model.makerSays
            .filter((line) => line.appliesTo.includes(build.slug))
            .sort((a, b) => Number(a.notMaker ?? false) - Number(b.notMaker ?? false));
          const items = [...card.querySelectorAll(".said li")].filter((item) => {
            const scope = item.closest("[data-bp]");
            return !scope || scope.getAttribute("data-bp") === bp;
          });
          expect(items, build.slug).toHaveLength(statements.length);
          for (const [i, line] of statements.entries()) {
            const item = items[i];
            expect(item ? stripText(item, ".sup") : "", build.slug).toBe(normText(line.text));
            expect(hrefsIn(item?.querySelector(".sup") ?? null), build.slug).toEqual(
              expect.arrayContaining(line.sources.flatMap(urlsOf)),
            );
          }
          const pane = multi ? (bp ? card.querySelector(`.bp[data-bp="${bp}"]`) : null) : card.querySelector(".bp");
          if (!pane) throw new Error(`Missing pane for ${model.slug}/${build.slug}`);
          const rowsIn = (sel: string) =>
            new Map(
              [...pane.querySelectorAll(sel)].flatMap((row) => {
                const label = normText(row.querySelector("dt")?.textContent ?? "");
                const dd = row.querySelector("dd");
                return label && dd ? [[label, dd] as const] : [];
              }),
            );
          const specs = rowsIn(".specs:not(.card-checklist) > div");
          const checklist = rowsIn(".card-checklist > div");
          const ctx = `${model.slug}/${build.slug}`;
          const expectRowUrls = (map: Map<string, typeof pane>, label: string, urls: readonly string[]) => {
            if (urls.length === 0) return;
            expect(hrefsIn(map.get(label) ?? null), `${ctx} ${label}`).toEqual(expect.arrayContaining([...urls]));
          };
          expectRowUrls(specs, "Weight", urlsOf(build.weightSource));
          if (build.dimensionsMm) expectRowUrls(specs, "H × W × D", urlsOf(build.dimensionsSource));
          if (build.madeIn?.source) expectRowUrls(specs, "Made in", urlsOf(build.madeIn.source));
          const opens = build.card?.opens ?? null;
          if (!opens || (build.opening && !opens.source)) {
            if (build.opening && build.openingSource) expectRowUrls(specs, "Opening", urlsOf(build.openingSource));
          } else if (!build.opening || !build.openingSource) {
            if (opens.source) expectRowUrls(specs, "Opening", urlsOf(opens.source));
            expect(normText(specs.get("Opening")?.textContent ?? ""), `${ctx} Opening`).toContain(
              normText(opens.words),
            );
          } else {
            expectRowUrls(specs, "Opening", [...urlsOf(build.openingSource), ...urlsOf(opens.source)]);
          }
          expectRowUrls(specs, "Laptop", [
            ...(build.laptopInches ? urlsOf(build.laptopSource) : []),
            ...urlsOf(build.card?.laptopFits?.source),
            ...urlsOf(build.card?.laptopAccess?.source),
          ]);
          const shownZips = (build.card?.zips ?? []).filter((z) => z.source);
          if (shownZips.length > 0) {
            const entries: { text: string; hrefs: string[] }[] = [];
            let words = "";
            for (const node of specs.get("Zips")?.childNodes ?? []) {
              if (node.nodeType === 1 && (node as unknown as typeof pane).matches(".sub:has(a)")) {
                entries.push({
                  text: normText(words).replace(/^· /, ""),
                  hrefs: hrefsIn(node as unknown as typeof pane),
                });
                words = "";
              } else words += node.textContent ?? "";
            }
            expect(entries, `${ctx} Zips`).toHaveLength(shownZips.length);
            for (const [j, zip] of shownZips.entries()) {
              expect(entries[j]?.text, `${ctx} Zips[${j}]`).toBe(
                normText(zip.words.replace(/\b(zip)per(s?)\b/gi, "$1$2")),
              );
              expect(entries[j]?.hrefs ?? [], `${ctx} Zips[${j}]`).toEqual(expect.arrayContaining(urlsOf(zip.source)));
            }
          }
          if (build.card?.maxLoad?.source) {
            expectRowUrls(specs, "Maker's maximum load", urlsOf(build.card.maxLoad.source));
          }
          for (const [label, fact] of [
            ["Hip belt", build.card?.hipBelt],
            ["Load lifters", build.card?.loadLifters],
            ["Frame sheet", build.card?.frameSheet],
            ["Bottle pockets", build.card?.bottlePockets],
            ["Hidden pocket", build.card?.hiddenPocket],
            ["Luggage pass-through", build.card?.luggagePassThrough],
          ] as const) {
            if (!fact) continue;
            const dd = checklist.get(label) ?? null;
            expect(dd, `${ctx} ${label}`).not.toBeNull();
            if (fact.source) expectRowUrls(checklist, label, urlsOf(fact.source));
            else expect(normText(dd?.textContent ?? ""), `${ctx} ${label}`).toContain("our assessment");
          }
        }
      }
      const listing = new win.DOMParser().parseFromString(uhmwpePages(sources), "text/html");
      for (const model of catalogue.listing) {
        const card = listing.querySelector(`#packs .card[id="bag-${model.slug}"]`);
        if (!card) throw new Error(`Missing listing card for ${model.slug}`);
        if (model.pitch) {
          expect(normText(card.querySelector(".pitch")?.textContent ?? ""), `${model.slug} listing pitch`).toBe(
            normText(model.pitch.text),
          );
        }
        for (const [sel, lines] of [
          [".pc.for li", model.claims.for],
          [".pc.against li", model.claims.against],
        ] as const) {
          const listed = new Set<(typeof lines)[number]>();
          for (const build of model.builds) {
            const ctx = `${model.slug}/${build.slug} listing ${sel}`;
            const expected = lines.filter((line) => line.appliesTo?.includes(build.slug) ?? true).slice(0, 3);
            const items = shownFor(card, build.slug, sel);
            expect(items, ctx).toHaveLength(expected.length);
            for (const [i, line] of expected.entries()) {
              listed.add(line);
              const rendered = normText(items[i]?.textContent ?? "");
              const versions = [...new Set(line.sources.map((s) => s.version).filter((v): v is string => v !== null))];
              const allTagged = line.sources.length > 0 && line.sources.every((s) => s.version !== null);
              const expectedText = allTagged ? `${normText(line.text)} – ${versions.join(", ")}` : normText(line.text);
              expect(rendered, `${ctx}[${i}]`).toBe(expectedText);
            }
          }
          expect(card.querySelectorAll(sel), `${model.slug} listing ${sel} in the markup`).toHaveLength(listed.size);
        }
      }
    } finally {
      win.close();
    }
  }, 30_000);

  it("builds every page from the real data and notes without research or selection narration (copy-voice)", async () => {
    const { sources } = await siteOf();
    const pages = [...sources.keys()].filter((file) => file.endsWith(".html"));
    for (const page of ["backpacks/uhmwpe.html", "about.html", "fabrics/graflyte.html", "fabrics/x-pac.html"]) {
      expect(pages).toContain(page);
    }
    expect((sources.get("backpacks/uhmwpe.html") ?? "").includes('<p class="thin">'), "the listing's subtitle").toBe(
      true,
    );
    const failing = pages.filter((page) => hasProcessVoice(sources.get(page) ?? "")).length;
    expect(failing, "pages that narrate the research or the selection; run bun run copy-check locally").toBe(0);
    const breaking = pages.filter((page) => hasCopyProblem(sources.get(page) ?? "")).length;
    expect(breaking, "pages that break a copy-check rule; run bun run copy-check locally").toBe(0);
    const unread = pages.filter((page) => readerText(sources.get(page) ?? "") === "").length;
    expect(unread, "pages copy-check could not read whole; run bun run copy-check locally").toBe(0);
  }, 30_000);

  it("matches every drawing approved for the home line-up to a published version", () => {
    const builds = realCatalogue().models.flatMap((model) => model.builds.map((build) => ({ model, build })));
    const unmatched = Object.keys(approvals).filter(
      (slug) => !builds.some(({ model, build }) => build.slug === slug && approvedDrawing(model.slug, build)),
    );
    expect(unmatched).toEqual([]);
  });

  it("links the live slings at /slings from the home page and every footer, and each type's heading on /bags to its list", async () => {
    const { sources } = await siteOf();
    const parse = (file: string) => new new Window().DOMParser().parseFromString(sources.get(file) ?? "", "text/html");
    const live = directorySections(realCatalogue().models).map(({ id }) => id);
    expect(live).toContain(TYPE_SECTIONS.sling.id);
    const pouches = live.includes(TYPE_SECTIONS.pouch.id);
    expect(sources.has("pouches.html")).toBe(pouches);
    expect(sources.get("sitemap.xml")?.includes("/pouches</loc>")).toBe(pouches);
    const home = parse("index.html");
    expect(home.querySelector('.counts a[href="/pouches"] span')?.textContent).toBe(pouches ? "Pouches" : undefined);
    expect(home.querySelector('.counts a[href="/slings"]')?.textContent).toMatch(/^\d+ Slings$/);
    for (const file of ["index.html", "bags.html", "about.html", "fabrics/ultra.html"]) {
      const doc = parse(file);
      expect(doc.querySelectorAll('nav[aria-label="Footer"] a[href="/pouches"]').length, file).toBe(pouches ? 1 : 0);
      expect(doc.querySelectorAll('nav[aria-label="Site"] a[href="/pouches"]').length, file).toBe(0);
      expect(doc.querySelectorAll('nav[aria-label="Footer"] a[href="/slings"]').length, file).toBe(1);
      expect(doc.querySelectorAll('nav[aria-label="Site"] a[href="/slings"]').length, file).toBe(0);
    }
    const lists = bagsFiles().map(parse);
    const bags = { querySelector: (at: string) => lists.map((page) => page.querySelector(at)).find(Boolean) ?? null };
    expect(bags.querySelector("#backpacks-h a")?.getAttribute("href")).toBe("/backpacks");
    expect(bags.querySelector("#slings-h")?.textContent).toBe("Slings");
    expect(bags.querySelector("#slings-h a")?.getAttribute("href")).toBe("/slings");
    const crossbodies = bags.querySelector("#crossbodies-h a");
    expect(crossbodies?.getAttribute("href")).toBe("/slings#type=crossbody");
    expect(crossbodies?.textContent).toBe("Crossbodies");
    expect(crossbodies?.getAttribute("aria-label")).toBe("Crossbodies, on the Slings, crossbodies and hip packs page");
    const hipPacks = bags.querySelector("#hip-packs-h a");
    expect(hipPacks?.getAttribute("href")).toBe("/slings#type=hip-pack");
    expect(hipPacks?.textContent).toBe("Hip packs");
    expect(bags.querySelector("#totes-h")?.innerHTML).toBe('<a href="/totes">Totes</a>');
    expect(bags.querySelector("#duffels-h")?.innerHTML).toBe('<a href="/duffels">Duffels</a>');
    const weekenders = bags.querySelector("#weekenders-h a");
    expect(weekenders?.getAttribute("href")).toBe("/duffels#type=weekender");
    expect(weekenders?.textContent).toBe("Weekenders");
    expect(weekenders?.getAttribute("aria-label")).toBe("Weekenders, on the Duffels and weekenders page");
    for (const type of ["messengers", "briefcases"]) {
      expect(bags.querySelector(`#${type}-h`), type).not.toBeNull();
      expect(bags.querySelector(`#${type}-h a`), type).toBeNull();
    }
  }, 30_000);

  it.each([
    [["tote"], "totes", "Totes", "Totes and totepacks"],
    [["duffel", "weekender"], "duffels", "Duffels", "Duffels and weekenders"],
  ])(
    "lists exactly the live bags of types %s at /%s, reached from /bags, the home page and the sitemap but not a footer",
    async (types, list, name, title) => {
      const { sources } = await siteOf();
      const parse = (file: string) =>
        new new Window().DOMParser().parseFromString(sources.get(file) ?? "", "text/html");
      const live = realCatalogue().models.filter((m) => types.includes(m.category) && m.builds.length > 0);
      expect(live.length).toBeGreaterThan(0);
      const page = parse(`${list}.html`);
      const slugs = modelsByLightest(live).map(({ slug }) => slug);
      expect(slugs).toHaveLength(live.length);
      const split = slugs.length > CARDS_IN_HTML;
      expect(listedBags(sources, list)).toEqual({
        pages: Array.from({ length: Math.ceil(slugs.length / CARDS_IN_HTML) }, (_, i) =>
          slugs.slice(i * CARDS_IN_HTML, (i + 1) * CARDS_IN_HTML),
        ),
        table: split ? [] : slugs,
        compare: split ? slugs : [],
      });
      const heading = split ? `${title} · Page 1` : title;
      expect(page.querySelector("h1")?.textContent?.trim()).toBe(heading);
      expect(page.querySelector("link[rel=canonical]")?.getAttribute("href")).toBe(`https://carryjournal.com/${list}`);
      expect(sources.get("sitemap.xml")).toContain(`<loc>https://carryjournal.com/${list}</loc>`);
      expect(sources.get("_redirects")).not.toMatch(new RegExp(`^/${list}`, "m"));
      for (const file of ["index.html", "bags.html", "slings.html", "totes.html", "duffels.html"])
        expect(parse(file).querySelector(`footer a[href="/${list}"]`), file).toBeNull();
      const count = parse("index.html").querySelector(`.counts a[href="/${list}"]`);
      expect(count?.textContent).toBe(`${live.length} ${name}`);
    },
    30_000,
  );

  it("shows on the home page the very totals its linked list pages show beside their filters", async () => {
    const { sources } = await siteOf();
    const parse = (file: string) => new new Window().DOMParser().parseFromString(sources.get(file) ?? "", "text/html");
    const links = [...parse("index.html").querySelectorAll(".counts a")];
    const pouches = directorySections(realCatalogue().models).some(({ id }) => id === TYPE_SECTIONS.pouch.id);
    expect(links.map((a) => [a.getAttribute("href"), a.querySelector("span")?.textContent])).toEqual([
      ["/backpacks", "Backpacks"],
      ["/slings", "Slings"],
      ...(pouches ? [["/pouches", "Pouches"]] : []),
      ["/totes", "Totes"],
      ["/duffels", "Duffels"],
      ["/bags", "All bags"],
    ]);
    for (const a of links) {
      const href = a.getAttribute("href") ?? "";
      const shown = parse(`${href.slice(1)}.html`).querySelectorAll("[data-count]");
      expect(shown.length, href).toBe(1);
      const total = shown[0]?.textContent?.match(/^(\d+) (?:backpacks?|bags?)$/)?.[1];
      expect(total, `${href} shows its total`).toMatch(/^\d+$/);
      expect(a.querySelector("b")?.textContent, `the home number for ${href}`).toBe(total);
      expect(a.textContent).toBe(`${total} ${a.querySelector("span")?.textContent}`);
    }
  }, 30_000);

  it("lists every bag in each fabric on its note, and points a fabric with a backpack page to it and to every bag in it (D115)", async () => {
    const { sources } = await siteOf();
    const parse = (file: string) => new new Window().DOMParser().parseFromString(sources.get(file) ?? "", "text/html");
    const { models } = realCatalogue();
    const bagHref = ({ slug }: { slug: string }) => `/bags/${slug}`;
    const inFabric = (fabric: RegExp) =>
      models.filter((m) => m.builds.some((b) => b.shellFabrics.some((f) => fabric.test(f.style))));
    const aToZ = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });
    // Read off each version's main fabrics, so a mistake in the site's own fabric filter shows here.
    const dcfBags = inFabric(/\b(?:DCF|Dyneema Composite Fabric)\b/i).length > 0;
    const families: Record<string, RegExp> = {
      canvas: /^canvas$/,
      ...(dcfBags && { dcf: /^Dyneema Composite$/ }),
      ecopak: /^ECOPAK$/,
      graflyte: /^ALUULA$/,
      nylon: /^nylon$/,
      polyester: /^polyester$/,
      uhmwpe: /^(?:ULTRA(?: T?X)?|ALUULA|Axodyne|Ultradyne|Dyneema Composite)$/,
      "x-pac": /^X-Pac$/,
      ultra: /^ULTRA(?: T?X)?$/,
    };
    const STATUS = /(?:^|, )(limited edition|discontinued)(?=, |$)/g;
    const listedOn = new Map<string, string[]>();
    const sections = new Map<string, string[]>();
    for (const [id, family] of Object.entries(families)) {
      // These bags have a page of their own.
      const own = id === "nylon" || id === "x-pac" || id === "ultra" || id === "polyester";
      const doc = parse(`fabrics/${id}${own ? "-makers" : ""}.html`);
      const list = [...doc.querySelectorAll(own ? "main h2, main li" : "section:has(> h2#fabric-bags) :is(h3, li)")];
      const makers: string[] = [];
      const rows: { row: string; text: string; label: string | null; before: string; after: string }[] = [];
      for (const el of list) {
        if (el.id === "fabric-bags") break;
        if (el.tagName !== "LI") {
          makers.push(el.textContent ?? "");
          continue;
        }
        const style = el.querySelector("strong")?.textContent?.replace(/:$/, "");
        // Nylon's bullets start with a written note, which has links of its own.
        const nodes = [...el.childNodes];
        const bags = nodes.slice(
          nodes.findIndex((node) => node.nodeType === 3 && node.textContent?.includes(" Used on ")) + 1,
        );
        for (const a of bags.filter((node) => node.nodeName === "A") as Element[]) {
          rows.push({
            row: `${makers.at(-1)} | ${style} | ${a.getAttribute("href")}`,
            text: a.textContent ?? "",
            label: a.getAttribute("aria-label"),
            before: el.textContent ?? "",
            after: a.nextSibling?.textContent ?? "",
          });
        }
      }
      const expected = models.flatMap((m) => {
        const used = m.builds.filter((b) => b.shellFabrics.some((f) => family.test(f.family)));
        const styleOf = (b: PublicBuild) => [...new Set(b.shellFabrics.map((f) => f.style))].join(" and ");
        return [...new Set(used.map(styleOf))].flatMap((style) => {
          const builds = used.filter((b) => styleOf(b) === style);
          const href = `${bagHref(m)}${builds.length === 1 && m.builds.length > 1 ? `#v-${builds[0]?.slug}` : ""}`;
          return [m.brand, ...(m.collab ? [m.collab] : [])].map((maker) => ({
            maker,
            row: `${maker} | ${style} | ${href}`,
            name: m.name,
            builds,
          }));
        });
      });
      expect(expected.length, id).toBeGreaterThan(0);
      expect(rows.map(({ row }) => row).sort(aToZ), id).toEqual(expected.map(({ row }) => row).sort(aToZ));
      expect(makers, id).toEqual([...new Set(expected.map(({ maker }) => maker))].sort(aToZ));
      for (const { row, name, builds } of expected) {
        const shown = rows.find((r) => r.row === row);
        if (!shown) throw new Error(row);
        // The whole name, or only its size after the name the sizes share. Read on its own, the link still names the bag.
        expect(name.endsWith(shown.text), row).toBe(true);
        expect(shown.label ?? shown.text, row).toBe(name);
        expect(shown.before, row).toContain(name.slice(0, name.length - shown.text.length));
        // Every status the row gives, on the versions it names or on all of them, is what each version's record says.
        const parts = (/^ \((.*?)\)(?=, | and |\.$)/.exec(shown.after)?.[1] ?? "").split("; ").filter(Boolean);
        const named = parts.map((part) => ({
          names: part
            .replace(STATUS, "")
            .split(/, | and /)
            .filter(Boolean),
          words: [...part.matchAll(STATUS)].map((match) => match[1]),
        }));
        const versions = builds.map((b) => b.shortName ?? b.name);
        for (const { names, words } of named) {
          expect(words.length, row).toBeGreaterThan(0);
          expect(
            names.filter((version) => !versions.includes(version)),
            row,
          ).toEqual([]);
        }
        for (const b of builds) {
          const said = named.filter(({ names }) => !names.length || names.includes(b.shortName ?? b.name));
          expect(
            said.flatMap(({ words }) => words),
            `${row} ${b.slug}`,
          ).toEqual([...(b.limited ? ["limited edition"] : []), ...(b.discontinued ? ["discontinued"] : [])]);
        }
      }
      for (const { row } of rows) {
        const [path, anchor] = row.split(" | ")[2]?.split("#") ?? [];
        if (anchor) expect(sources.get(`${path?.slice(1)}.html`)?.includes(`id="${anchor}"`), row).toBe(true);
      }
      listedOn.set(id, [...new Set(rows.map(({ row }) => row.split(" | ")[2]?.replace(/#.*/, "") ?? ""))]);
      if (!own) continue;
      for (const h2 of doc.querySelectorAll("main h2:not(#fabric-bags, #sources)")) {
        const under = rows.filter(({ row }) => row.startsWith(`${h2.textContent} | `));
        const hrefs = under.map(({ row }) => row.split(" | ")[2]?.replace(/#.*/, "") ?? "");
        sections.set(`/fabrics/${id}-makers#${h2.id}`, hrefs);
      }
      // The note names each maker, and each name opens that maker on the page.
      const links = [...parse(`fabrics/${id}.html`).querySelectorAll("h2:is(#makers, #house) + p a")];
      expect(
        links.map((a) => [a.textContent, a.getAttribute("href")]),
        id,
      ).toEqual(
        [...doc.querySelectorAll("main h2:not(#fabric-bags, #sources)")].map((h2) => [
          h2.textContent,
          `/fabrics/${id}-makers#${h2.id}`,
        ]),
      );
    }
    // A bag page's fabric opens a note that lists the bag, itself or on its makers page, or its maker's section there.
    for (const m of models) {
      for (const b of m.builds) {
        for (const f of b.shellFabrics) {
          const path = bagFabricPath(f.style, b);
          const id = path?.match(/^\/fabrics\/([a-z-]+)/)?.[1];
          if (path === undefined || id === undefined) continue;
          const bags = id.endsWith("-makers") ? sections.get(path) : listedOn.get(id);
          expect(bags, `${m.slug} ${b.slug} ${id}`).toContain(bagHref(m));
        }
      }
    }
    for (const [id, name] of [
      ["ultra", "ULTRA"],
      ["polyester", "polyester"],
    ]) {
      for (const page of [id, `${id}-makers`]) {
        const line = parse(`fabrics/${page}.html`).querySelector("h2#fabric-bags + p");
        expect(line?.textContent, page).toBe(`See every bag in ${name}.`);
        expect(line?.querySelector("a")?.getAttribute("href"), page).toBe(`/bags?fabric=${id}`);
      }
    }
    const pages: Record<string, string> = {
      uhmwpe: "UHMWPE",
      nylon: "nylon",
      "x-pac": "X-Pac",
      canvas: "canvas",
      ecopak: "ECOPAK",
    };
    for (const id of [
      "nylon",
      "polyester",
      "x-pac",
      "ecopak",
      "uhmwpe",
      "ultra",
      "graflyte",
      "dcf",
      "canvas",
      "compare",
    ]) {
      const doc = parse(`fabrics/${id}.html`);
      const name = pages[id];
      const listsBags =
        id === "graflyte" || id === "polyester" || id === "ultra" || (id === "dcf" && dcfBags) || name !== undefined;
      expect(doc.querySelector("h2#fabric-bags") !== null, id).toBe(listsBags);
      expect(doc.querySelector('nav.toc a[href="#fabric-bags"]') !== null, id).toBe(listsBags);
      const said = [...doc.querySelectorAll("h2#fabric-bags + p")].filter(
        (p) => p.textContent === `See ${name} backpacks or every bag in ${name}.`,
      );
      expect(
        said.map((p) => [...p.querySelectorAll("a")].map((a) => a.getAttribute("href"))),
        id,
      ).toEqual(name ? [[`/backpacks/${id}`, `/bags?fabric=${id}`]] : []);
    }
  }, 30_000);

  it("puts data-quoted only on table cells, the one place the renderer marks a maker's own words (F11)", async () => {
    const { sources } = await siteOf();
    const html = [...sources.entries()].filter(([file]) => file.endsWith(".html")).map(([, page]) => page);
    // Assert counts with fixed messages so failures never print page text to public CI logs.
    const marks = html.reduce((n, page) => n + (page.match(/\sdata-quoted\b/g) ?? []).length, 0);
    const onCells = html.reduce((n, page) => n + (page.match(/<t[dh]\s[^>]*\bdata-quoted\b[^>]*>/g) ?? []).length, 0);
    expect(marks > 0, "the ULTRA note's spec table marks its quoted column").toBe(true);
    expect(onCells === marks, "data-quoted on an element other than a table cell").toBe(true);
  }, 30_000);

  it("keeps the other sourced classes on the one element each is made for, and renders no quotation element (G8)", async () => {
    const { sources } = await siteOf();
    const html = [...sources.entries()].filter(([file]) => file.endsWith(".html")).map(([, page]) => page);
    // Assert counts/booleans with fixed messages so failures never print page text to public CI logs.
    const tagsWithClass = (token: string): string[] =>
      html.flatMap((page) =>
        [...page.matchAll(/\sclass="([^"]*)"/g)]
          .filter((m) => (m[1] ?? "").split(/\s+/).includes(token))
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

  it("opens a part at every section heading of every article (the fabric notes, hub and glossary)", async () => {
    const { sources } = await siteOf();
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
    const { sources } = await siteOf();
    expect(fabricLinks(sources.get("backpacks/uhmwpe.html") ?? "").length).toBeGreaterThan(0);
    const linked = new Set(fabricLinks(uhmwpePages(sources)));
    const covered = new Set<string>(FAMILIES.flatMap((f) => f.styles));
    // Assert a count with a fixed message so failures never print grade text to public CI logs.
    const uncovered = [...linked].filter((grade) => !covered.has(grade)).length;
    expect(uncovered, "linked fabric grades missing from FAMILIES styles in src/pages.tsx").toBe(0);
  }, 30_000);

  it("has a family card for every shell fabric on the pages that show the cards", () => {
    const catalogue = realCatalogue();
    const lists = [
      ["/backpacks", backpacksIn(catalogue)],
      ...combinedListings(catalogue.models).map(({ path, models }) => [path, models] as const),
    ] as const;
    expect(lists.map(([path]) => path)).toEqual(["/backpacks", "/slings", "/pouches", "/totes", "/duffels"]);
    const missing = lists.flatMap(([path, models]) => {
      const builds = models.flatMap((model) => model.builds);
      expect(builds.length, path).toBeGreaterThan(0);
      expect(builds.filter((build) => build.shellFabrics.length === 0).length, `${path}: no shell fabric`).toBe(0);
      const shells = builds.flatMap((build) => build.shellFabrics);
      const bare = shells.filter((fabric) => !FAMILIES.some((family) => covers(family, fabric)));
      return [...new Set(bare.map((fabric) => `${path}: ${fabric.family}`))];
    });
    expect(missing, "families with no card in FAMILIES in src/listing-view.ts").toEqual([]);
  }, 30_000);

  it("gives each family card the fabric its live builds map to, so the UHMWPE pages show only UHMWPE cards", () => {
    const builds = realCatalogue().models.flatMap((model) => model.builds);
    const mismatched = FAMILIES.flatMap((family) =>
      builds.filter(
        (build) =>
          build.shellFabrics.some((fabric) => covers(family, fabric)) &&
          ![build.fabric, ...(build.alsoFabrics ?? [])].includes(family.fabric),
      ),
    ).length;
    expect(mismatched, "builds whose fabric differs from their family card's fabric in src/listing-view.ts").toBe(0);
  }, 30_000);

  it("marks only quoted citation titles with data-cite, the copy-voice exemption (security review r4 + security-sol P2)", async () => {
    const { sources } = await siteOf();
    const links = (html: string) => [...html.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
    const within = (html: string, open: string, close: string) => {
      const start = html.indexOf(open);
      return start === -1 ? "" : html.slice(start, html.indexOf(close, start));
    };
    const cited = (tag: string) => /\sdata-cite(?:=""|\s|>)/.test(tag);
    const anchors = (html: string) => [...html.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/g)];
    const isCopy = (anchor: RegExpMatchArray) => anchor[2]?.replace("<wbr>", "").trim() === "archived copy";
    const sourceList = links(within(sources.get("fabrics/x-pac.html") ?? "", '<ol class="srclist">', "</ol>"));
    expect(sourceList.length).toBeGreaterThan(0);
    expect(sourceList.some(cited)).toBe(false);
    const listing = sources.get("backpacks/uhmwpe.html") ?? "";
    const refLinks = listing
      .split('<ul class="refs"')
      .slice(1)
      .flatMap((part) => anchors(part.slice(0, part.indexOf("</ul>"))));
    const copies = refLinks.filter(isCopy);
    const titles = refLinks.filter((anchor) => !isCopy(anchor));
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.every((anchor) => cited(anchor[1] ?? ""))).toBe(true);
    expect(copies.some((anchor) => cited(anchor[1] ?? ""))).toBe(false);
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

  it("lists the exported makers in order, each model under every maker it has, and counts no makers or brands (F-8)", async () => {
    const { emitted, sources } = await siteOf();
    const listing = sources.get("backpacks/uhmwpe.html") ?? "";
    const makersList = /<h3>Makers<\/h3>\s*<ul[^>]*>(.*?)<\/ul>/s.exec(listing)?.[1] ?? "";
    const makers = [...makersList.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [m[2], m[1]]);
    // Assert booleans with fixed messages so failures never print built page text to public CI logs.
    const catalogue = realCatalogue();
    const listedMakers = new Set(
      catalogue.models
        .filter((m) => m.category === "backpack" && m.builds.some((b) => b.fabric === "uhmwpe"))
        .flatMap((m) => [m.brand, m.collab]),
    );
    const expectedMakers = catalogue.references.makers.filter((m) => listedMakers.has(m.name));
    expect(
      makers.length === expectedMakers.length &&
        makers.every(
          ([name, href], i) =>
            name === expectedMakers[i]?.name && href === externalHref(expectedMakers[i]?.url ?? "missing"),
        ),
      "the listing's Makers list should match the exported makers in order",
    ).toBe(true);
    const parseHtml = (html: string) => {
      const win = new Window();
      const doc = new win.DOMParser().parseFromString(html, "text/html");
      return { doc, close: () => win.close() };
    };
    const bySource = parseHtml(sources.get("sources/makers.html") ?? "");
    try {
      const listed = [...bySource.doc.querySelectorAll("ul.makers li")].flatMap((li) =>
        [...li.querySelectorAll("a")].map(
          (a) => `${(li.textContent ?? "").trimStart().split(":")[0]} ${a.getAttribute("href")}`,
        ),
      );
      const expected = catalogue.models.flatMap((m) =>
        [m.brand, m.collab].filter(Boolean).map((maker) => `${maker} /bags/${m.slug}`),
      );
      expect(
        listed.length === expected.length && expected.every((line) => listed.includes(line)),
        "/sources/makers should list every model under its maker, and under both makers of a collaboration",
      ).toBe(true);
    } finally {
      bySource.close();
    }
    const cataloguePages = emitted.filter((f) =>
      /^(?:backpacks\/uhmwpe|about|sources|sources\/makers|404|bags\/[a-z0-9-]+)\.html$/.test(f),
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

  it("keeps every note's source count and link, the hub's citations and the thanks on /sources, with a link to the makers page and back", async () => {
    const { sources, emitted } = await siteOf();
    const html = (file: string) => sources.get(file) ?? "";
    // One window: a parsed copy of every page is more memory than a test process has.
    const page = new new Window().DOMParser().parseFromString(html("sources.html"), "text/html");
    const has = (file: string, id: string) => new RegExp(`\\sid="?${id}[" >]`).test(html(file));
    const citations = (file: string) => html(file).match(/<li id="?src-\d+[" >]/g)?.length ?? 0;
    const listed = [...page.querySelectorAll("main .note-links li")].map((li) => {
      const [path = "", id = ""] = (li.querySelector("a")?.getAttribute("href") ?? "").split("#");
      const file = path === "" ? "sources.html" : `${path.slice(1)}.html`;
      expect(has(file, id), `${file}#${id}`).toBe(true);
      expect(li.querySelector(".sources-count")?.textContent?.trim(), file).toBe(`${citations(file)} sources`);
      return file;
    });
    const cited = emitted.filter((file) => file.endsWith(".html") && citations(file) > 0);
    expect(cited.length).toBeGreaterThan(10);
    expect(listed).toEqual(expect.arrayContaining(cited));

    // Every link into the page from a fabric note lands on it.
    const inbound = emitted
      .filter((file) => /^fabrics(?:\/|\.html$)/.test(file))
      .flatMap((file) => [...html(file).matchAll(/href="\/sources#([^"]+)"/g)].map((m) => m[1] ?? ""));
    expect(inbound).toContain("hub-sources");
    expect(inbound).toContain("src-1");
    expect([...new Set(inbound)].filter((id) => !page.getElementById(id))).toEqual([]);
    const thanks = [...page.querySelectorAll("main h2")].find((h) => h.textContent === "Thanks");
    expect(thanks?.nextElementSibling?.textContent).toMatch(/^Thanks to u\/strandedvariable /);

    const makers = [...page.querySelectorAll("main h2")][0];
    expect(makers?.textContent).toBe("Makers");
    expect(makers?.nextElementSibling?.querySelector("a")?.getAttribute("href")).toBe("/sources/makers");
    expect(/<main.*<\/main>/s.exec(html("sources/makers.html"))?.[0]).toMatch(/<a href="?\/sources"?>/);
  }, 60_000);

  it("puts the boot snippet, which loads each page family's controls module after the first paint, on every page when the controls script is built", async () => {
    const controls = "assets/controls-AbCdEfGh.js";
    const bagControls = "assets/bag-controls-AbCdEfGh.js";
    const listingControls = "assets/listing-controls-AbCdEfGh.js";
    const full = bootScript(`/${bagControls}`);
    const theme = footerBootScript(`/${controls}`);
    const listing = bootScript(`/${listingControls}`);
    const { sources, kept } = await siteOf(WITH_SCRIPTS, ["controls", "listing"]);
    expect(new Set(kept)).toEqual(new Set([controls, bagControls, listingControls, "assets/listing-AbCdEfGh.js"]));
    for (const [page, expected] of [
      ["backpacks/uhmwpe.html", listing],
      ["index.html", full],
      ["404.html", theme],
    ] as const) {
      const html = sources.get(page) ?? "";
      expect(
        [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]),
        page,
      ).toEqual(["<script>"]);
      expect(html, page).toContain(`<script>${expected}</script>`);
    }
    const scriptSrc = /script-src ([^;]*);/.exec(sources.get("_headers") ?? "")?.[1]?.split(" ");
    // A numbered /bags asks for its other pages from the head of each when its address has filters.
    const early = bagsFiles().length > 1 ? [sha(EARLY_ROWS)] : [];
    expect(new Set(scriptSrc)).toEqual(new Set(["'self'", sha(full), sha(theme), sha(listing), ...early]));
    expect(scriptSrc).toHaveLength(4 + early.length);
    for (const file of bagsFiles())
      expect(sources.get(file)?.includes(EARLY_ROWS) ?? false, file).toBe(early.length > 0);
    for (const [file, html] of sources) {
      if (file.endsWith(".html")) expect(html.includes("/assets/listing-AbCdEfGh.js"), file).toBe(false);
    }
  }, 30_000);

  it("loads interactive units on measured pages and reads footer units on content pages", async () => {
    const controls = "assets/controls-AbCdEfGh.js";
    const bagControls = "assets/bag-controls-AbCdEfGh.js";
    const listingControls = "assets/listing-controls-AbCdEfGh.js";
    const full = bootScript(`/${bagControls}`);
    const theme = footerBootScript(`/${controls}`);
    const listing = bootScript(`/${listingControls}`);
    const { sources } = await siteOf(WITH_SCRIPTS, ["controls", "listing"]);
    const snippet = (html: string): string | undefined => {
      const start = html.indexOf("<script>");
      const end = start < 0 ? -1 : html.indexOf("</script>", start);
      return end < 0 ? undefined : html.slice(start + "<script>".length, end);
    };
    const pages = [...sources].filter(([file]) => file.endsWith(".html"));
    const counts = { full: 0, theme: 0 };
    const numbered = (list: string) =>
      Number(/data-count>(\d+) (?:backpack|bag)s?</.exec(sources.get(`${list}.html`) ?? "")?.[1]) > CARDS_IN_HTML;
    for (const [file, html] of pages) {
      const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";
      const hasUnits = usesUnits(body);
      const fallback = BACKPACK_FALLBACK_FILE.exec(file);
      expect(snippet(html), file).toBe(
        // A long list's compare page holds its sortable table, and each numbered page is a list of its own.
        [
          "backpacks.html",
          "backpacks/uhmwpe.html",
          "backpacks/nylon.html",
          "backpacks/x-pac.html",
          "backpacks/canvas.html",
          "backpacks/ecopak.html",
          "slings.html",
          "pouches.html",
          "totes.html",
          "duffels.html",
        ].includes(file) ||
          fallback?.[2] === "compare" ||
          (fallback !== null && fallback[1] !== "bags" && numbered(fallback[1] ?? ""))
          ? listing
          : hasUnits
            ? full
            : theme,
      );
      counts[hasUnits ? "full" : "theme"]++;
    }
    expect(counts.full).toBeGreaterThan(0);
    expect(counts.theme).toBeGreaterThan(0);
    expect(snippet(sources.get("backpacks/uhmwpe.html") ?? "")).toBe(listing);
    const bagFile = pages.find(([file]) => isBagPage(file))?.[0];
    expect(bagFile).toBeDefined();
    expect(snippet(sources.get(bagFile ?? "") ?? "")).toBe(full);
    for (const file of [
      "fabrics.html",
      "fabrics/ultra.html",
      "fabrics/compare.html",
      "glossary.html",
      "about.html",
      "sources.html",
      "sources/makers.html",
      "404.html",
    ]) {
      expect(snippet(sources.get(file) ?? ""), file).toBe(theme);
    }
  }, 30_000);

  it("keeps the one hashed font file, preloads it on no page and allows same-origin fonts (ADR-0050 amendment)", async () => {
    const font = "assets/archivo-latin-AbCd_9-z.woff2";
    const { sources, kept } = await siteOf({
      [sheet.fileName]: sheet,
      [font]: { type: "asset", fileName: font, source: "wOF2" },
    });
    expect(kept).toEqual([font]);
    for (const page of ["backpacks/uhmwpe.html", "fabrics/ultra.html", "404.html"]) {
      expect(sources.get(page), page).toContain("<style>");
      expect(sources.get(page), page).not.toContain("preload");
    }
    expect(sources.get("_headers")).toContain("; font-src 'self';");
  }, 30_000);

  it("ships no font and no font-src without a font file, and refuses a second font file", async () => {
    const none = await siteOf();
    expect(none.sources.get("_headers")).not.toContain("font-src");
    expect(none.sources.get("404.html")).not.toContain("preload");

    const two = await started(undefined, MADE_UP);
    const fonts = ["assets/a-AbCdEfGh.woff2", "assets/b-AbCdEfGh.woff2"];
    const bundle: Bundle = { [sheet.fileName]: sheet };
    for (const font of fonts) bundle[font] = { type: "asset", fileName: font, source: "wOF2" };
    await expect(two.generate(bundle)).rejects.toThrow(/one font file/);
    expect(two.emitted).toEqual([]);
  }, 60_000);

  /** Runs a build as if on a day this many days before security.txt expires. */
  async function daysBeforeExpiry(days: number, build: () => Promise<unknown>) {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(SECURITY_TXT_EXPIRES) - days * 86_400_000 });
    try {
      await build();
    } finally {
      vi.useRealTimers();
    }
  }

  it.each([365, 60.5])(
    "builds the same files %d days before security.txt expires as today",
    async (days) => {
      const { sources: today } = await siteOf();
      const { sources, generate } = await started();
      await daysBeforeExpiry(days, () => generate({ ...PLAIN }));
      expect(sources.get("sitemap.xml")).toBe(today.get("sitemap.xml"));
      expect(sources).toEqual(today);
    },
    30_000,
  );

  it("stops the build when security.txt has under 60 days left", async () => {
    const { generate } = await started(undefined, MADE_UP);
    const build = () => generate({ ...PLAIN });
    await expect(daysBeforeExpiry(60, build)).resolves.toBeUndefined();
    await expect(daysBeforeExpiry(60 - 1 / 86_400_000, build)).rejects.toThrow(/security\.txt.*SECURITY_TXT_EXPIRES/);
  }, 30_000);

  it("shows every Updated date as <time>, and gives the sitemap those data dates", async () => {
    const { sources: first } = await siteOf();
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
    expect(shown.size).toBeGreaterThan(0);
    const listingUrl = "https://carryjournal.com/backpacks/uhmwpe";
    expect(shown.has(listingUrl)).toBe(false);
    const catalogue = realCatalogue();
    expect(dated.get(listingUrl)).toBe(catalogue.section.updated);
    expect(new Map([...dated].filter(([url]) => url !== listingUrl))).toEqual(shown);
    expect(entries.length).toBeGreaterThan(dated.size);
  }, 30_000);

  it("fails when the controls script is allowed but was not built", async () => {
    const { generate } = await started(["controls"], MADE_UP);
    await expect(generate({ [sheet.fileName]: sheet })).rejects.toThrow(/controls script was not built/);
  }, 30_000);

  it("inlines the listing sheet into the listing and bag pages and the shared sheet into the others", async () => {
    const { sources, generate, out } = await started();
    await generate(structuredClone(WITH_LISTING));
    const list = onePageList();
    const listingHtml = sources.get(list.file) ?? "";
    const styleStart = listingHtml.indexOf("<style>") + "<style>".length;
    const inlined = listingHtml.slice(styleStart, listingHtml.indexOf("</style>", styleStart));
    const builds = backpackBuilds();
    expect(switchBuilds(listingHtml)).toBe(list.builds);
    expect(builds).toBeGreaterThanOrEqual(2);
    expectFabricListHead(inlined, listingSheet.source, builds);
    expect(inlined).toContain(`.card:has(.bsw input[value="${builds}"]:checked) [data-bp]:not([data-bp~="${builds}"])`);
    expect(inlined).not.toContain(`[value="${builds + 1}"]`);
    // The fabric lists on one page share a sheet of their own, and those split into numbered pages take /backpacks'.
    const sheetOf = (file: string) => /<style>([\s\S]*?)<\/style>/.exec(sources.get(file) ?? "")?.[1];
    for (const { id } of FABRIC_PAGES) {
      const split = fabricIn(realCatalogue(), id).length > CARDS_IN_HTML;
      expect(sheetOf(`backpacks/${id}.html`), id).toBe(split ? sheetOf("backpacks.html") : inlined);
    }
    // /bags takes the listing sheet without the rules added for its cards, and with those of its page links.
    const bagsSheet = bagsFiles().length > 1 ? `${listingSheet.source}${BAGS_PAGE_LINKS_CSS}` : listingSheet.source;
    for (const file of bagsFiles()) expect(sheetOf(file), file).toBe(bagsSheet);
    const shared = readFileSync(join(out, "client.sheets/listing.css"), "utf8");
    expect(shared).toContain(listingSheet.source);
    expect(shared).toContain(".card:has(.bsw input");
    for (const [file, html] of sources) {
      if (isBagPage(file)) expect(html.includes(`<style>${shared}</style>`), file).toBe(true);
    }
    for (const page of ["404.html", "fabrics/ultra.html", "glossary.html"]) {
      expect(sources.get(page), page).toContain(`<style>${sheet.source}</style>`);
    }
  }, 30_000);

  it("draws every built chart with round reference values (site audit 0.18, F-3)", async () => {
    const { sources } = await siteOf();
    const pages = [...sources].filter(([file]) => file.endsWith(".html"));
    expect(pages.length).toBeGreaterThan(5);
    // Assert counts/booleans with fixed messages so failures never print page text to public CI logs.
    const failing = pages.filter(([file, html]) => chartReferenceLabelFindings(html, file).length > 0).length;
    expect(failing, "built pages with a chart label that shows a converted value").toBe(0);
    for (const list of ["backpacks", "slings", "pouches", "totes", "duffels"] as const) {
      const { files, frame } = await weightAssets(weighed(list), list === "backpacks" ? list : "slings");
      // Without the bags: a name can hold a figure of its own, as in "CIVIC Access Pouch 0.5L".
      const still = (files.get(frame.phone.slice(1)) ?? "").replace(/<g data-point=.*?<\/g>/g, "");
      expect(chartReferenceLabelFindings(still), list).toEqual([]);
      const off = still.replace(/>\d+ g\/L</, ">40.5 g/L<");
      expect(chartReferenceLabelFindings(off).length, `${list}: a line off its round value is caught`).toBe(1);
    }
  }, 30_000);

  it("ships the drawings' cache rule, keeps every security header as it was, and passes the deploy gate's header check", async () => {
    const font = "assets/archivo-latin-AbCd_9-z.woff2";
    const bundle: Bundle = { ...WITH_SCRIPTS, [font]: { type: "asset", fileName: font, source: "wOF2" } };
    const { sources } = await siteOf(bundle, ["controls", "listing"]);
    const built = sources.get("_headers") ?? "";
    expect(built).toContain("\n/drawings/*\n  Cache-Control: public, max-age=86400, stale-while-revalidate=604800\n");
    expect(built).toContain("\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n");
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
      ...["css", "ico", "js", "json", "png", "svg", "txt", "woff2", "xml"].map((extension) => `/*.${extension}`),
      "https://:version.:subdomain.workers.dev/*",
      "https://:subdomain.workers.dev/*",
      "/assets/*",
      "/drawings/*",
      "/bags/*",
    ]);
    const site = mkdtempSync(join(tmpdir(), "cj-static-site-headers-"));
    dirs.push(site);
    writeFileSync(join(site, "_headers"), built);
    expect(checkHeaders(site, { requireFile: true })).toEqual([]);
  }, 30_000);

  it("gives every drawing address in the built site the hash of the file it points to", async () => {
    const { sources } = await siteOf();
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
    // A bag page with photos keeps the sheet's photo block (`withBagBlocks`); the others go without it.
    const plainBag = "p{margin:0}.card{margin:1px}.dviews{margin:3px}";
    const photoBlock = ".media-col .dviews{margin:3px}";
    const bagSheet = {
      type: "asset" as const,
      fileName: "assets/styles-bag-AbCdEfGh.css",
      source: `${plainBag}@supports (--bag-photos: 1){${photoBlock}}`,
      names: ["styles-bag.css"],
    };
    await generate({ [sheet.fileName]: sheet, [bagSheet.fileName]: bagSheet, [listingSheet.fileName]: listingSheet });
    const { sets, files } = loadDrawings(repo, realCatalogue().models);
    expect(new Set(emitted.filter((file) => /^drawings\/.+-sketch-/.test(file)))).toEqual(new Set(files.keys()));
    const bagPages = [...sources].filter(([file]) => isBagPage(file)).map(([, html]) => html);
    const bagBuilds = Math.max(...bagPages.map(switchBuilds));
    expect(bagBuilds).toBeGreaterThanOrEqual(2);
    const bagInlined = bagStylesheet(plainBag, bagBuilds);
    expect(bagInlined).toBe(`${plainBag}\n${buildSwitchCss(bagBuilds)}`);
    expect(bagInlined).toContain(
      `.card:has(.bsw input[value="${bagBuilds}"]:checked) [data-bp]:not([data-bp~="${bagBuilds}"])`,
    );
    expect(bagInlined).not.toContain(`[value="${bagBuilds + 1}"]`);
    const listingHtml = sources.get(onePageList().file) ?? "";
    const styleStart = listingHtml.indexOf("<style>") + "<style>".length;
    const listingInlined = listingHtml.slice(styleStart, listingHtml.indexOf("</style>", styleStart));
    expectFabricListHead(listingInlined, listingSheet.source, backpackBuilds());
    const { models } = realCatalogue();
    expect(models).toHaveLength(bagPages.length);
    const plainSheets = new Map<string, string>();
    const photoSheets: string[] = [];
    const bagSheets = models.map((model) => {
      const html = sources.get(`bags/${model.slug}.html`) ?? "";
      // A reference needs switching only if no shared claim cites its URL.
      const claims = Object.values(model.claims).flat();
      const citations = [...claims, ...model.makerSays].flatMap((line) =>
        line.sources.map(({ url }) => ({
          url,
          restricted: (line.appliesTo?.length ?? model.builds.length) < model.builds.length,
        })),
      );
      const scoped =
        claims.some((line) => line.appliesTo) &&
        citations.some((c) => !citations.some((other) => other.url === c.url && !other.restricted));
      const most = maxBuilds(models.filter((other) => hasScopedSources(other) === scoped));
      const count = model.builds.length === 1 ? 1 : model.builds.length > 6 ? most : Math.min(6, most);
      expect(count, model.slug).toBeGreaterThanOrEqual(model.builds.length);
      // A bag with a second drawing set shows each in a panel, in the photo block's column.
      const panelKeys = drawingKeys([model]);
      const panels = panelKeys.length > 1;
      const sheet = bagStylesheet(model.photos?.length || panels ? plainBag + photoBlock : plainBag, count, scoped);
      const tiltRules = tiltedCss(panelKeys.map((key) => sets[key]));
      const servedBag =
        sheet +
        (sets[model.slug] || model.photos?.length ? tiltRules + photoRules([model], count) : "") +
        (panels ? panelRules(model) : "");
      const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((match) => match[1]);
      expect(styles, model.slug).toEqual([servedBag]);
      expect(html.includes("--a-m:")).toBe(false);
      for (const { slug } of models) expect(servedBag).not.toContain(slug);
      if (model.photos?.length) photoSheets.push(servedBag);
      else {
        // Two sizes add the rules of the airline check's choice (`panelRules`).
        const sizes = model.builds.some((build) => build.expandsTo?.size);
        const key = [model.drawings.length > 0, tiltRules !== "", panels, sizes, count, scoped].join("/");
        if (plainSheets.has(key)) expect(servedBag, model.slug).toBe(plainSheets.get(key));
        plainSheets.set(key, servedBag);
      }
      return servedBag;
    });
    expect(plainSheets.size).toBeGreaterThan(1);
    expect(plainSheets.size).toBeLessThan(models.length - photoSheets.length);
    expect(new Set(plainSheets.values()).size).toBe(plainSheets.size);
    expect(new Set(photoSheets).size).toBeLessThan(photoSheets.length);
    const dir = join(out, "client.sheets");
    const inlinedIn = (file: string) => /<style>([\s\S]*?)<\/style>/.exec(sources.get(file) ?? "")?.[1];
    expect(readdirSync(dir).sort()).toEqual([
      "bag.css",
      "bags.css",
      "duffels.css",
      "fabric-list.css",
      "home.css",
      "large-list.css",
      "listing.css",
      "notes.css",
      ...(models.some((m) => m.category === "pouch" && m.builds.length) ? ["pouches.css"] : []),
      "shared.css",
      "slings.css",
      "totes.css",
    ]);
    const slings = sources.get("slings.html") ?? "";
    expect(slings).toContain('<link rel="canonical" href="https://carryjournal.com/slings">');
    const css = readFileSync(join(dir, "slings.css"), "utf8");
    expect(slings).toContain(`<style>${css}</style>`);
    expect(sources.get("sitemap.xml")?.match(/<loc>https:\/\/carryjournal\.com\/slings<\/loc>/g)).toHaveLength(1);
    expect(sources.get("_redirects")).toContain(
      "/crossbodies /slings#type=crossbody 302\n/crossbodies/ /slings#type=crossbody 302",
    );
    expect(readFileSync(join(dir, "large-list.css"), "utf8")).toBe(inlinedIn("backpacks.html"));
    expect(readFileSync(join(dir, "bag.css"), "utf8")).toBe(
      bagSheets.toSorted((a, b) => edgeBytes(b) - edgeBytes(a))[0],
    );
    expect(readFileSync(join(dir, "bags.css"), "utf8")).toBe(inlinedIn("bags.html"));
    expect(readFileSync(join(dir, "fabric-list.css"), "utf8")).toBe(listingInlined);
    expect([...sources.keys()].filter((file) => file.endsWith(".css"))).toEqual([]);
  }, 30_000);

  it("moves review and launch lists off the listing and lists every one on a bag page, archived copies included", async () => {
    const { sources } = await siteOf();
    const raw = realCatalogue();
    const LAUNCH_TITLE = "Launch coverage behind “Maker says” lines";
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
    const listingHtml = sources.get("backpacks/uhmwpe.html") ?? "";
    const listingGroups = groups(listingHtml);
    expect(listingGroups.map((g) => g.title)).toEqual(["Makers"]);
    const reviewed = raw.listing.filter(
      ({ claims, makerSays }) =>
        claims.for.length > 0 || claims.against.length > 0 || claims.notes.length > 0 || makerSays.length > 0,
    );
    expect(reviewed.length).toBeGreaterThan(0);
    const withSection = raw.listing.filter(({ slug }) => sources.get(`bags/${slug}.html`)?.includes('id="reviews"'));
    expect(withSection.map(({ slug }) => slug)).toEqual(reviewed.map(({ slug }) => slug));
    const onBags = new Map<string, Set<string>>();
    const byBag = new Map<string, Map<string, string[]>>();
    for (const [file, html] of sources) {
      if (!isBagPage(file)) continue;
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
    const allCardHrefs = new Set(raw.models.flatMap(cardHrefs));
    const expectedAll = [
      ...groupReferences(raw.references.reviews, allCardHrefs),
      ...(raw.references.launchCoverage.length > 0
        ? [{ title: LAUNCH_TITLE, items: raw.references.launchCoverage }]
        : []),
    ];
    expect(expectedAll.length).toBeGreaterThan(0);
    for (const group of expectedAll) {
      const expectedLinks = entriesOf(group.items);
      expect(expectedLinks.length, group.title).toBeGreaterThan(0);
      expect(
        expectedLinks.filter((link) => !onBags.get(group.title)?.has(link)),
        group.title,
      ).toEqual([]);
    }
  }, 30_000);

  it("caps listing-card points at three per side with a bag-page link on overflow and no inline source links", async () => {
    const { sources } = await siteOf();
    const html = uhmwpePages(sources);
    const { listing, models } = realCatalogue();
    const win = new Window();
    try {
      const doc = new win.DOMParser().parseFromString(html, "text/html");
      for (const model of listing) {
        const card = doc.querySelector(`#packs .card[id="bag-${model.slug}"]`);
        if (!card) throw new Error(`Missing listing card for ${model.slug}`);
        // The bag may have versions this list leaves out, so the link names the version when any of its points do.
        const scoped = Object.values(models.find(({ slug }) => slug === model.slug)?.claims ?? {})
          .flat()
          .some((line) => line.appliesTo);
        for (const kind of ["for", "against"] as const) {
          const points = new Set<unknown>();
          const links = new Set<string>();
          for (const build of model.builds) {
            const ctx = `${model.slug}/${build.slug} ${kind}`;
            const applicable = model.claims[kind].filter((line) => line.appliesTo?.includes(build.slug) ?? true);
            const total = applicable.length;
            for (const line of applicable.slice(0, 3)) points.add(line);
            expect(shownFor(card, build.slug, `.pc.${kind}`), ctx).toHaveLength(total === 0 ? 0 : 1);
            expect(shownFor(card, build.slug, `.pc.${kind} li`), ctx).toHaveLength(Math.min(total, 3));
            const href = scoped ? `/bags/${model.slug}#v-${build.slug}` : `/bags/${model.slug}#reviews`;
            if (total > 3) links.add(href);
            const rest = shownFor(card, build.slug, `.pc.${kind} p.rest a`);
            expect(
              rest.map((a) => a.getAttribute("href")),
              ctx,
            ).toEqual(total > 3 ? [href] : []);
          }
          // The markup holds each part once, so no copy or stray part hides behind the version switch.
          const inMarkup = (sel: string) => card.querySelectorAll(`.pc.${kind}${sel}`).length;
          expect([inMarkup(""), inMarkup(" li")], model.slug).toEqual([points.size > 0 ? 1 : 0, points.size]);
          const anchors = [...card.querySelectorAll(`.pc.${kind} p.rest`)].map((p) => p.querySelectorAll("a").length);
          expect(anchors, `${model.slug} ${kind} links in each "more" line`).toEqual(Array(links.size).fill(1));
        }
      }
    } finally {
      win.close();
    }
    expect(html).not.toContain('<span class="sup">');
  }, 30_000);

  it("replaces only known sheet files in <outDir>.sheets and leaves pre-existing unrelated files untouched", async () => {
    const { generate, out } = await started(undefined, MADE_UP);
    const dir = join(out, "client.sheets");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "unrelated.txt"), "keep me", "utf8");
    writeFileSync(join(dir, "bag.css"), "stale{}", "utf8");
    await generate({ [sheet.fileName]: sheet });
    expect(readdirSync(dir).sort()).toEqual(["home.css", "notes.css", "shared.css", "unrelated.txt"]);
    expect(readFileSync(join(dir, "unrelated.txt"), "utf8")).toBe("keep me");
  }, 30_000);

  it("keeps allow-listed hashed script chunks and refuses unexpected chunks", async () => {
    const { generate } = await started(["controls", "listing"], MADE_UP);

    const sheet = { type: "asset" as const, fileName: "assets/styles-AbCdEf12.css", source: "p{margin:0}" };
    const goodBundle: Bundle = {
      [sheet.fileName]: sheet,
      "assets/styles-AbCdEf12.js": { type: "chunk", code: "" },
      "assets/controls-AbCdEf12.js": { type: "chunk", code: "console.log(1);" },
      "assets/bag-controls-AbCdEf12.js": { type: "chunk", code: "console.log(2);" },
      "assets/listing-controls-AbCdEf12.js": { type: "chunk", code: 'import("./listing-12345678.js");' },
      "assets/listing-12345678.js": { type: "chunk", code: "console.log(3);" },
    };
    await generate(goodBundle);
    expect(Object.keys(goodBundle).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual([
      "assets/bag-controls-AbCdEf12.js",
      "assets/controls-AbCdEf12.js",
      "assets/listing-12345678.js",
      "assets/listing-controls-AbCdEf12.js",
    ]);

    await expect(
      generate({
        ...goodBundle,
        [sheet.fileName]: sheet,
        "assets/controls-AbCdEf12.js": { type: "chunk", code: "import(`./listing-12345678.js`)" },
      }),
    ).rejects.toThrow(/the controls script, which non-listing pages load/);
    await expect(
      generate({
        ...goodBundle,
        [sheet.fileName]: sheet,
        "assets/bag-controls-AbCdEf12.js": { type: "chunk", code: "import(`./listing-12345678.js`)" },
      }),
    ).rejects.toThrow(/the bag-controls script, which non-listing pages load/);
    await expect(
      generate({
        [sheet.fileName]: sheet,
        "assets/controls-AbCdEf12.js": { type: "chunk", code: "go();" },
        "assets/bag-controls-AbCdEf12.js": { type: "chunk", code: "bag();" },
        "assets/listing-controls-AbCdEf12.js": { type: "chunk", code: "list();" },
      }),
    ).rejects.toThrow(/the listing script was not built/);
    await expect(
      generate({
        [sheet.fileName]: sheet,
        "assets/controls-AbCdEf12.js": { type: "chunk", code: "go();" },
        "assets/listing-controls-AbCdEf12.js": { type: "chunk", code: "list();" },
        "assets/listing-12345678.js": { type: "chunk", code: "island();" },
      }),
    ).rejects.toThrow(/the bag-controls script was not built/);
    await expect(
      generate({
        [sheet.fileName]: sheet,
        "assets/controls-AbCdEf12.js": { type: "chunk", code: "go();" },
        "assets/bag-controls-AbCdEf12.js": { type: "chunk", code: "bag();" },
        "assets/listing-12345678.js": { type: "chunk", code: "island();" },
      }),
    ).rejects.toThrow(/the listing-controls script was not built/);

    const badBundle: Bundle = {
      [sheet.fileName]: sheet,
      "assets/unknown-AbCdEf12.js": { type: "chunk", code: "bad();" },
    };
    await expect(generate(badBundle)).rejects.toThrow(/ships no script/);
  }, 30_000);

  it("shows no page's reader the noun build or builds (docs/writing.md, S-10)", async () => {
    const { sources } = await siteOf();
    const pages = [...sources].filter(([file]) => file.endsWith(".html"));
    expect(pages.some(([file]) => file.startsWith("bags/"))).toBe(true);
    for (const file of ["backpacks/uhmwpe.html", "about.html", "fabrics/ultra.html"])
      expect(sources.has(file), file).toBe(true);
    const texts = pages.map(([file, html]) => ({ file, text: readerText(html) }));
    const unread = texts.filter((page) => page.text === "").map((page) => page.file);
    const uses = texts.flatMap(({ file, text }) => nounUses(text).map((use) => ({ file, use })));
    expect(uses.length + unread.length, wordingReport(uses, unread, inCi(process.env))).toBe(0);
  }, 30_000);

  it("sorts and marks converted single-weight rows (Tortuga Superlite Daily) accurately on built /backpacks markup", async () => {
    const { sources } = await siteOf();
    // Past CARDS_IN_HTML bags the table has a page of its own.
    const html =
      ["backpacks.html", "backpacks/compare.html"]
        .map((file) => sources.get(file) ?? "")
        .find((page) => page.includes('<section id="table"')) ?? "";
    expect(html).toContain('data-model="tortuga-superlite-daily"');
    const win = new Window();
    vi.stubGlobal("Element", win.Element);
    vi.stubGlobal("HTMLElement", win.HTMLElement);
    try {
      const doc = new win.DOMParser().parseFromString(html, "text/html") as unknown as Document;
      initListing(doc);
      const weights = realCatalogue()
        .models.filter((model) => model.category === "backpack" && model.builds.length)
        .map(({ slug, name, builds }) => {
          const grams = builds.map((build) => build.weightGrams);
          return { slug, name, low: Math.min(...grams), high: Math.max(...grams) };
        });
      // Descending compares the heaviest version. Equal maxima retain the initial row order.
      const ascending = weights.sort(
        (a, b) => a.low - b.low || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.slug.localeCompare(b.slug)),
      );
      const descending = [...ascending].sort((a, b) => b.high - a.high);
      const rows = () => [...doc.querySelectorAll<HTMLTableRowElement>("#table tbody tr")];
      const visible = () =>
        rows()
          .filter((row) => !row.hidden)
          .map((row) => row.dataset.model);
      const weightBtn = doc.querySelector<HTMLButtonElement>('#table th[data-sort-key="weight"] button');
      expect(weightBtn).not.toBeNull();
      const pair = ["db-weigh-lighter-hugger-30l", "tortuga-superlite-daily"];
      const filter = (active: boolean) => {
        for (const row of rows()) row.hidden = active && !pair.includes(row.dataset.model ?? "");
        doc
          .querySelector("#table table")
          ?.dispatchEvent(new win.Event("comparison-filter", { bubbles: true }) as never);
      };
      for (const unit of ["metric", "imperial"] as const) {
        applyUnits(doc, unit);
        expect(visible()).toEqual(ascending.map((row) => row.slug));
        weightBtn?.click();
        expect(visible()).toEqual(descending.map((row) => row.slug));
        weightBtn?.click();
        expect(visible()).toEqual(ascending.map((row) => row.slug));
        filter(true);
        expect(visible()).toEqual(pair);
        const dbWeight = doc.querySelector('#table tbody tr[data-model="db-weigh-lighter-hugger-30l"] td:nth-child(4)');
        const tortugaWeight = doc.querySelector(
          '#table tbody tr[data-model="tortuga-superlite-daily"] td:nth-child(4)',
        );
        expect(dbWeight?.querySelector(".figure.best .mk")?.textContent).toBe("●");
        expect(tortugaWeight?.querySelector(".figure.worst .mk")?.textContent).toBe("○");
        filter(false);
      }
    } finally {
      vi.unstubAllGlobals();
      win.close();
    }
  }, 30_000);

  /**
   * Checks each drawn card on the lists: its height line is a version's height, or the bag's `DRAWN_HEIGHTS` row, at its
   * class's scale, every body is that tall, or as tall as the version's width makes a wide bag's, and stands on one line
   * with the others of its row, and on the phone's strip with every other. Returns the pages checked.
   */
  function cardHeights(sources: ReadonlyMap<string, string>, { models } = realCatalogue()): string[] {
    const seen = new Set<string>();
    const sets = Object.values(loadDrawings(repo, models).sets);
    const drawn = new Map(sets.flatMap((set) => drawingViews(set).map(([, drawing]) => [drawing.src, drawing])));
    const setOf = new Map(sets.map((set) => [set.front.src, set]));
    for (const [file, html] of sources) {
      if (
        !/^(backpacks(\/(uhmwpe|nylon|x-pac|canvas|ecopak))?|slings|pouches|totes|duffels)(\/page\/\d+)?\.html$/.test(
          file,
        )
      )
        continue;
      const doc = new new Window().DOMParser().parseFromString(html, "text/html");
      for (const card of doc.querySelectorAll(".card[data-model]")) {
        // A tilted bag's lines lean with it (`e2e/tilted-lines.ts`).
        if (!card.querySelector(".listing-draw img") || card.querySelector(".tilted")) continue;
        const px = (el: Element | null | undefined) => Number(el?.getAttribute("height") ?? 0);
        const line = px(card.querySelector(".dh > span > svg"));
        expect(line, `${file}: ${card.id}`).toBeGreaterThan(0);
        const front = card.querySelector(".view-front .im img");
        const { limit = 0, front: shape } = setOf.get(front?.getAttribute("src") ?? "") ?? {};
        const slug = card.getAttribute("data-model") ?? "";
        const versions = (models.find((model) => model.slug === slug)?.builds ?? []).flatMap(({ dimensionsMm: mm }) => {
          if (!mm) return [];
          // From the table, not the set's `drawnMm`, so a set that lost or changed its row fails.
          const height = DRAWN_HEIGHTS[slug] ?? mm.height;
          const tall = (height * 192) / limit;
          const wide = shape?.aspect && mm.width > height && (mm.width * 192) / limit / shape.aspect;
          return [{ line: Math.round(tall), body: Math.round(wide || tall) }];
        });
        const bodies = versions.filter((version) => version.line === line).map(({ body }) => body);
        const body = versions.length
          ? bodies.find((most) => Math.abs(px(front) / (shape?.scale ?? 1) - most) <= 0.5)
          : line;
        if (!body) throw new Error(`${file}: ${card.id} is not drawn at a version's size`);
        const strip = new Set<number>();
        for (const row of card.querySelectorAll(".dviews")) {
          const feet = new Set<number>();
          for (const view of row.querySelectorAll(".view-front, .view-side, .view-back")) {
            const image = view.querySelector(".im img");
            const drawing = drawn.get(image?.getAttribute("src") ?? "");
            if (!drawing) throw new Error(`${file}: ${card.id} draws a view that is in no set`);
            const name = `${file}: ${card.id} ${view.className}`;
            expect(Math.abs(px(image) / (drawing.scale ?? 1) - body), name).toBeLessThanOrEqual(0.5);
            const room = [...view.querySelectorAll(":scope > svg")];
            const under = viewHang(drawing, body) + px(room.find((svg) => !svg.classList.contains("on-strip")));
            feet.add(under);
            strip.add(under + px(room.find((svg) => svg.classList.contains("on-strip"))));
            const offset = view.querySelector(".dh > svg");
            if (view.querySelector(".dh")) expect(px(offset), name).toBe(viewHang(drawing, body));
          }
          expect(feet.size, `${file}: ${card.id}`).toBeLessThanOrEqual(1);
        }
        expect(strip.size, `${file}: ${card.id}`).toBe(1);
        seen.add(file.replace(/\.html$/, ""));
      }
    }
    return [...seen];
  }

  it("stands every drawn listing card's bodies on one line, each as tall as its height line", async () => {
    const seen = cardHeights((await siteOf(WITH_LISTING)).sources);
    expect(seen).toEqual(
      expect.arrayContaining([
        "slings",
        "pouches",
        ...["uhmwpe", "nylon", "nylon/page/2", "x-pac", "canvas", "ecopak"].map((page) => `backpacks/${page}`),
      ]),
    );
  }, 30_000);

  it("gives a list page the chart's stylesheet without its comments", async () => {
    const scripts = ["bags", "large-list", "large-combined", "weight-chart"];
    const chunks = scripts.map((name) => [`assets/${name}-AbCdEfGh.js`, { type: "chunk" as const, code: "go();\n" }]);
    const { sources, generate } = await started(["bags"], MADE_UP);
    await generate({ ...WITH_LISTING, ...Object.fromEntries(chunks) });
    const css = /<style>([\s\S]*?)<\/style>/.exec(sources.get("backpacks.html") ?? "")?.[1] ?? "";
    expect(css).toContain("#vplot");
    expect(css).not.toContain("/*");
  }, 30_000);

  it("reads a version only the UHMWPE list draws at its height, when that list takes the backpacks' sheet", async () => {
    const exporter = `${app}test/restricted-height-export.ts`;
    const { sources, generate } = await started(undefined, { exporter, content: "drawings" });
    await generate({ ...WITH_LISTING });
    const file = join(outFolder(), "restricted.catalogue.json");
    execFileSync("bun", [exporter, file], { cwd: repo });
    const seen = cardHeights(sources, JSON.parse(readFileSync(file, "utf8")) as PublicCatalogue);
    expect(seen).toEqual(expect.arrayContaining(["backpacks", "backpacks/uhmwpe"]));
  }, 30_000);
});
