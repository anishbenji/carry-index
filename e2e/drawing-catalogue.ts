import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDrawings, viewBoxOf } from "../apps/web/build/drawings.ts";
import { isBackpack } from "../apps/web/build/later-cards.ts";
import { PREPARED_ROWS, readRows } from "../apps/web/build/prepared-drawings.ts";
import { combinedListings } from "../apps/web/src/directory.ts";
import { drawingViews, pageScale } from "../apps/web/src/drawing-scale.ts";
import type { DrawingPanelSet } from "../apps/web/src/drawing-sets.ts";
import { openingKey, pagePanels, setKey } from "../apps/web/src/drawing-sets.ts";
import type { Drawing, PageSet, View, ViewBox } from "../apps/web/src/drawings.ts";
import { drawingFile } from "../apps/web/src/drawings.ts";
import { formatCapacity } from "../apps/web/src/format.ts";
import { FABRIC_PAGES, listPath } from "../apps/web/src/routes.ts";
import { modelSummary } from "../apps/web/src/view.ts";
import { realDrawings } from "../apps/web/test/real-drawings.ts";
import type { PublicBuild, PublicModel } from "../packages/schema/src/public.ts";

export const CATALOGUE_ENV = "CJ_E2E_CATALOGUE";
const REPO = fileURLToPath(new URL("../", import.meta.url));

let cachedPath: string | undefined;
let cachedModels: readonly PublicModel[] | undefined;
let cachedListing: readonly PublicModel[] | undefined;
let cachedSets: Readonly<Record<string, PageSet>> | undefined;

function parseModels(raw: string, source: string): readonly PublicModel[] {
  const parsed = JSON.parse(raw) as { models?: unknown; listing?: unknown };
  if (!Array.isArray(parsed.models)) {
    throw new Error(`${source}: expected a models array`);
  }
  cachedListing = Array.isArray(parsed.listing) ? (parsed.listing as PublicModel[]) : undefined;
  return parsed.models as PublicModel[];
}

export function exportedModels(): readonly PublicModel[] {
  const envPath = process.env[CATALOGUE_ENV];
  if (cachedModels !== undefined && cachedPath === envPath) return cachedModels;
  if (envPath !== undefined) {
    if (envPath === "") throw new Error(`${CATALOGUE_ENV} is empty`);
    cachedModels = parseModels(readFileSync(envPath, "utf8"), envPath);
    cachedPath = envPath;
    cachedSets = undefined;
    return cachedModels;
  }
  const dir = mkdtempSync(join(tmpdir(), "cj-e2e-export-"));
  try {
    const out = join(dir, "catalogue.json");
    execFileSync("bun", [`${REPO}packages/pipeline/src/cli/export.ts`, out], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    cachedModels = parseModels(readFileSync(out, "utf8"), out);
    cachedPath = undefined;
    cachedSets = undefined;
    return cachedModels;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The path of every list the site publishes, from its own data. */
export const publishedLists = (): string[] => [
  "/backpacks",
  ...FABRIC_PAGES.map((fabric) => listPath({ fabric })),
  ...combinedListings(exportedModels()).map(({ path }) => path),
];

/** The UHMWPE section's bags and versions, as the catalogue export lists them for `/backpacks/uhmwpe`. */
export function exportedListing(): readonly PublicModel[] {
  exportedModels();
  if (cachedListing === undefined) throw new Error("the catalogue export has no listing");
  return cachedListing;
}

/**
 * The card ids `/backpacks`, or its page for a fabric `family`, lists in order: by each bag's lightest version there, or
 * by its heaviest with the heaviest first. Bags of one weight go by their lightest version of any fabric, then by name.
 */
export function backpacksByWeight(family?: string, heaviestFirst = false): string[] {
  const bags = exportedModels()
    .filter(isBackpack)
    .map(({ slug, name, builds }) => {
      const listed = builds.filter((build) => !family || build.shellFabrics.some((fabric) => fabric.family === family));
      const grams = listed.map((build) => build.weightGrams);
      const lightest = Math.min(...builds.map((build) => build.weightGrams));
      return { id: `bag-${slug}`, name, lightest, low: Math.min(...grams), high: Math.max(...grams) };
    })
    .filter(({ low }) => Number.isFinite(low))
    .sort((a, b) => a.low - b.low || a.lightest - b.lightest || (a.name < b.name ? -1 : 1));
  if (heaviestFirst) bags.sort((a, b) => b.high - a.high);
  return bags.map(({ id }) => id);
}

/** The bag a set belongs to: its key is the bag's slug, or that, `#` and what the set is of (`setKey`). */
export function bagOfSet(key: string): PublicModel {
  const slug = key.replace(/#.*/, "");
  const model = exportedModels().find((each) => each.slug === slug);
  if (!model) throw new Error(`${slug}: not in the catalogue export`);
  return model;
}

/** The approved drawings of one set, open and packed views included. */
export function setDrawings(key: string): PublicModel["drawings"] {
  const { slug, drawings } = bagOfSet(key);
  const rows = drawings.filter((row) => setKey(slug, row) === key);
  if (!rows.length && key !== slug) throw new Error(`${key}: the catalogue has no drawings of this set`);
  return rows;
}

/** Whether a set is of the bag in another state, whose size no source gives: its panel draws no size line. */
export const isState = (key: string): boolean => setDrawings(key).some(({ state }) => state !== undefined);

/** The view a set opens with: its front, or a state's ¾ or side where that is its only drawing. */
export function firstView(key: string): "front" | "side" | "iso" {
  const [only, ...rest] = isState(key) ? recordedViews(key) : [];
  return !rest.length && (only === "iso" || only === "side") ? only : "front";
}

/** The panel a bag's page shows a set in; undefined for a bag with one set, whose panel names no version. */
export function setPanel(key: string): DrawingPanelSet | undefined {
  const panels = pagePanels(bagOfSet(key));
  const panel = panels.find((each) => each.key === key);
  if (panels.length && !panel) throw new Error(`${key}: its bag's page has no panel for it`);
  if (!panel) return undefined;
  // A bag's own set can show it fuller than its smallest volume, and is then named by that.
  const { folders, measures } = realDrawings().tables;
  const volume = measures[folders[key] ?? ""]?.volume;
  return volume ? { ...panel, name: formatCapacity(volume) } : panel;
}

/** The sets a bag's page shows along with this one, itself included, in its order: both sizes of an expanding bag, and its other states. */
export function setsShown(key: string): string[] {
  const place = setPanel(key)?.places[0];
  if (place === undefined) return [key];
  return pagePanels(bagOfSet(key))
    .filter(({ places }) => places.includes(place))
    .map((panel) => panel.key);
}

/** The drawings on a bag's listing card, which shows one set. */
export const cardDrawings = (slug: string): PublicModel["drawings"] => setDrawings(openingKey(bagOfSet(slug)));

/** The file paths of a drawing set's approved front, side, back and ¾. A bag's slug names its own set. */
export function approvedViews(key: string): string[] {
  const drawings = setDrawings(key);
  return ["front", "side", "back", "three-quarter"].flatMap((view) =>
    drawings.filter((drawing) => drawing.view === view).map((drawing) => `/${drawing.file}`),
  );
}

/** Which of the front, side, back and ¾ a set's record approves, by their sketch files' names. */
export const recordedViews = (key: string): string[] =>
  approvedViews(key).map((file) => /-sketch-(\w+)\.svg$/.exec(file)?.[1] ?? file);

/**
 * Whether a bag is shown by its front alone on purpose: its set's `measures.json` records the side, the back and the ¾ as
 * left out. A record that only lacks drawings, or has them unapproved, is not one.
 */
export function isFrontAlone(key: string): boolean {
  const { folders, measures } = realDrawings().tables;
  return !isState(key) && measures[folders[key] ?? ""]?.none?.join() === "side,back,iso";
}

/** Every set of the site, those of the bags' other states included. */
export function exportedDrawingSets(): Readonly<Record<string, PageSet>> {
  const models = exportedModels();
  if (cachedSets === undefined) {
    const { sets, states } = loadDrawings(REPO, [...models], realDrawings().tables);
    cachedSets = { ...sets, ...states };
  }
  return cachedSets;
}

/** The drawing an image's `src` shows. */
export function drawingAt(slug: string, src: string | null | undefined): Drawing {
  const drawing = drawingViews(exportedDrawingSets()[slug])
    .map(([, view]) => view)
    .find((each) => each.src === src);
  if (!drawing) throw new Error(`${slug}: no drawing ${src}`);
  return drawing;
}

/** A view's raw frame, which its body's figures are measured in, and that frame trimmed to its ink, as served. */
export function drawingFrames(code: string, view: View): { whole: ViewBox; trim: ViewBox } {
  const file = join(REPO, drawingFile(code, view));
  const row = readRows(code, readFileSync(join(dirname(file), PREPARED_ROWS), "utf8"))[basename(file)];
  if (!row) throw new Error(`${file} has no row`);
  const [x, y, width, height] = viewBoxOf(readFileSync(file, "utf8"));
  const { frame, grid } = row;
  return { whole: frame, trim: [x / grid, y / grid, width / grid, height / grid] };
}

/**
 * How tall a set's ¾ should be beside the views `painted` with it (ADR-0061): its longest side is as long as the
 * front's, or its body is as long as the front's body where its length is recorded. On a phone's row it is at most 1.75
 * times as tall as the tallest other view. A state's only view is as long as the length chosen for it at its page's
 * scale, times the `zoom` of the screen.
 */
export function drawnIsoHeight(
  slug: string,
  painted: readonly { src: string | null; height: number }[],
  phone: boolean,
  zoom = 1,
): number {
  const sets = exportedDrawingSets();
  const { front, iso, lengthMm, limit } = sets[slug] ?? {};
  if (!front && iso && lengthMm && limit) {
    const panels = pagePanels(bagOfSet(slug)).map((panel) => ({ ...panel, set: sets[panel.key] }));
    return (((192 * zoom * pageScale(panels)) / limit) * lengthMm * iso.height) / Math.max(iso.width, iso.height);
  }
  const others = painted.filter(({ src }) => src !== iso?.src).map(({ height }) => height);
  const drawn = painted.find(({ src }) => src === front?.src)?.height;
  if (!front || !iso || !drawn) throw new Error(`${slug}: no front and ¾ drawn`);
  const longest = Math.max(drawn, (drawn * front.width) / front.height);
  const body = (drawn / (front.scale ?? 1)) * Math.max(1, front.aspect ?? 1);
  const height = iso.body ? (body * iso.height) / iso.body : (longest * iso.height) / Math.max(iso.width, iso.height);
  return phone ? Math.min(height, 1.75 * Math.max(...others)) : height;
}

/** A list's scale for a set, in px on a desktop for each published mm: 192 px for its class's longest side. */
export const listScale = (key: string): number => 192 / (exportedDrawingSets()[key]?.limit ?? Number.NaN);

/** A published size of a set's bag, with the height the bag is drawn at: the one chosen for it, where it has one. */
export const sizeDrawn = <S extends { height: number }>(key: string, size: S): S => {
  const { folders, measures } = realDrawings().tables;
  return { ...size, height: measures[folders[key.replace(/#.*/, "")] ?? ""]?.chosen?.length ?? size.height };
};

// A converted label can round to a whole centimetre. The line still uses the exact millimetres.
const sizeOf = (key: string, { dimensionsMm: mm, converted }: PublicBuild) => ({
  mm: mm && sizeDrawn(key, mm),
  converted: converted.dimensions,
});
export const sizesOf = (models: readonly PublicModel[]) =>
  Object.fromEntries(models.map((model) => [model.slug, sizeOf(model.slug, modelSummary(model).versions[0])]));

/** The size a set is drawn at on its bag's page: that of the version `showSet` chooses. */
export const sizeOfSet = (key: string) =>
  sizeOf(key, setPanel(key)?.builds[0] ?? modelSummary(bagOfSet(key)).versions[0]);

/** A height line over the front's body: a bag wider than tall is drawn by its width, and its line by its height. */
export function heightLineShare(key: string, size: { height: number; width: number } | null | undefined): number {
  const aspect = exportedDrawingSets()[key]?.front?.aspect;
  if (!size || !aspect) return 1;
  const { height, width } = sizeDrawn(key, size);
  return width > height ? (height * aspect) / width : 1;
}
