import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanDrawing, inkFrame, loadDrawings, viewBoxOf } from "../apps/web/build/drawings.ts";
import { isBackpack } from "../apps/web/build/later-cards.ts";
import { combinedListings } from "../apps/web/src/directory.ts";
import {
  bagPxPerMm,
  drawingScales,
  drawingViews,
  listingDrawHeight,
  listingSet,
  listingViewBox,
} from "../apps/web/src/drawing-scale.ts";
import type { DrawingPanelSet } from "../apps/web/src/drawing-sets.ts";
import { drawingPanels, openingKey, setKey } from "../apps/web/src/drawing-sets.ts";
import type { Drawing, View, ViewBox } from "../apps/web/src/drawings.ts";
import { DRAWINGS, drawingFile, LISTING_FIT } from "../apps/web/src/drawings.ts";
import { FABRIC_PAGES, listPath } from "../apps/web/src/routes.ts";
import { modelSummary } from "../apps/web/src/view.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";

export const CATALOGUE_ENV = "CJ_E2E_CATALOGUE";
const REPO = fileURLToPath(new URL("../", import.meta.url));

let cachedPath: string | undefined;
let cachedModels: readonly PublicModel[] | undefined;
let cachedListing: readonly PublicModel[] | undefined;
let cachedSets: ReturnType<typeof loadDrawings>["sets"] | undefined;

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

/** The note above a list whose cards share one height scale: a listed bag drawn without a side has its own wording. */
export function heightScaleNote(cardIds: readonly string[]): string {
  const sideless = exportedModels().some(
    ({ slug, drawings }) =>
      cardIds.includes(`bag-${slug}`) && drawings.length > 0 && !cardDrawings(slug).some(({ view }) => view === "side"),
  );
  return sideless
    ? "The front drawings share one height scale across all cards. Each card lists height, width and depth."
    : "The front and side drawings share one height scale across all cards; read the dimension labels for width and depth.";
}

/** The bag a set in `DRAWINGS` belongs to: its key is the bag's slug, or `<slug>#<version>` for one version's own set. */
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
  if (!rows.length && key !== slug) throw new Error(`${key}: the catalogue has no drawings of this version`);
  return rows;
}

/** The panel a bag's page shows a set in; undefined for a bag with one set, whose panel names no version. */
export function setPanel(key: string): DrawingPanelSet | undefined {
  const panels = drawingPanels(bagOfSet(key));
  const panel = panels.find((each) => each.key === key);
  if (panels.length && !panel) throw new Error(`${key}: its bag's page has no panel for it`);
  return panel;
}

/** The drawings on a bag's listing card, which shows one set. */
export const cardDrawings = (slug: string): PublicModel["drawings"] => setDrawings(openingKey(bagOfSet(slug)));

/** The file paths of a drawing set's approved front, side, back and ¾. A bag's slug names its own set, as in `DRAWINGS`. */
export function approvedViews(key: string): string[] {
  const drawings = setDrawings(key);
  return ["front", "side", "back", "three-quarter"].flatMap((view) =>
    drawings.filter((drawing) => drawing.view === view).map((drawing) => `/${drawing.file}`),
  );
}

/** Which of the front, side, back and ¾ a set's record approves, by their sketch files' names. */
export const recordedViews = (key: string): string[] =>
  approvedViews(key).map((file) => /-sketch-(\w+)\.svg$/.exec(file)?.[1] ?? file);

export function exportedDrawingSets() {
  const models = exportedModels();
  if (cachedSets === undefined) cachedSets = loadDrawings(REPO, [...models]).sets;
  return cachedSets;
}

/** The drawing an image's `src` shows. */
export function drawingAt(slug: string, src: string | null | undefined): Drawing {
  const drawing = Object.values(exportedDrawingSets()[slug] ?? {})
    .flat()
    .find((each) => each?.src === src);
  if (!drawing) throw new Error(`${slug}: no drawing ${src}`);
  return drawing;
}

/** A committed view's frame, which its body's figures are measured in, and that frame trimmed to its ink, as served. */
export function drawingFrames(code: string, view: View): { whole: ViewBox; trim: ViewBox } {
  const cleaned = cleanDrawing(readFileSync(join(REPO, drawingFile(code, view)), "utf8"));
  return { whole: viewBoxOf(cleaned), trim: inkFrame(cleaned) };
}

/** A painted view's height times this is the height of its whole committed frame, which the pages fit their sizes to. */
export const framedShare = (drawing: Drawing | undefined): number =>
  (drawing?.framed?.scale ?? 1) / (drawing?.scale ?? 1);

/**
 * For a bag whose drawing set has an owner-approved `LISTING_FIT` row (D399): its listing ¾'s height over the mean of
 * its front, side and back, as the build sizes them on every listing, phone strip included, each in its committed frame
 * (`framedShare`). Undefined for every other
 * bag, whose ¾ the listings size to that mean on a desktop and to the side's footprint on a phone.
 */
export function listingFitIsoShare(slug: string): number | undefined {
  if (!LISTING_FIT[DRAWINGS[slug] ?? ""]) return undefined;
  const models = exportedModels();
  const model = models.find((each) => each.slug === slug);
  const sets = exportedDrawingSets();
  const set = model && listingSet(model, sets[slug]);
  if (!model || !set?.iso) throw new Error(`${slug}: a listing fit for a bag with no ¾ drawing`);
  const mm = modelSummary(model).versions[0]?.dimensionsMm?.height ?? 0;
  const height = listingDrawHeight(set, mm, bagPxPerMm(drawingScales(models.filter(isBackpack), sets), model));
  const views = drawingViews(set).filter(([view]) => view !== "iso");
  const framed = (view: string, drawing: Drawing) =>
    listingViewBox(set, view, drawing, height).height * framedShare(drawing);
  const mean = views.reduce((sum, [view, drawing]) => sum + framed(view, drawing), 0) / views.length;
  return framed("iso", set.iso) / mean;
}
