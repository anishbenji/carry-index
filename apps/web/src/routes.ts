import type { PublicModel } from "@cj/schema";
import type { FabricPage } from "../../../packages/deploy/src/fabric-pages.ts";

export { BACKPACK_FALLBACK_FILE, FABRIC_PAGES } from "../../../packages/deploy/src/fabric-pages.ts";
export type { FabricPage };

type Category = PublicModel["category"];
export interface TypeGroup {
  types: readonly [Category, ...Category[]];
  title: string;
  chart: "compact" | "standard";
  drawingScale: "common" | "bands";
  /** The interactive chart's axes and guides (`src/weight/draw.ts`). Without one the list has the still chart. */
  scale?: "slings";
  /** Counted on the home page and linked in every footer. Any other list is reached from its heading on `/bags`. */
  everyPage?: true;
}
export const TYPE_GROUPS: readonly TypeGroup[] = [
  {
    types: ["sling", "crossbody"],
    title: "Slings and crossbodies",
    chart: "compact",
    drawingScale: "common",
    scale: "slings",
    everyPage: true,
  },
  {
    types: ["pouch"],
    title: "Pouches",
    chart: "compact",
    drawingScale: "common",
    scale: "slings",
    everyPage: true,
  },
  { types: ["tote"], title: "Totes", chart: "compact", drawingScale: "common", scale: "slings" },
  { types: ["duffel"], title: "Duffels", chart: "compact", drawingScale: "common", scale: "slings" },
];

/**
 * The public site's routes for this slice (ADR-0023). The deployed Worker serves assets with `html_handling:
 * "drop-trailing-slash"` (packages/deploy/src/workers.ts), so `backpacks/uhmwpe.html` is served at
 * `/backpacks/uhmwpe` and `bags/<slug>.html` at `/bags/<slug>`; the gate's allow-list accepts exactly these names.
 */
export const NOT_FOUND_FILE = "404.html";
/** The directory of every bag (ADR-0056). */
export const BAGS_PATH = "/bags";
export const BAGS_FILE = "bags.html";

export const HOME_PATH = "/";
export const HOME_FILE = "index.html";
export const BACKPACKS_PATH = "/backpacks";
export const BACKPACKS_FILE = "backpacks.html";
/** Where links to the UHMWPE backpacks lead, the retired `/uhmwpe-backpacks` included. */
export const UHMWPE_PATH = "/backpacks/uhmwpe";
export const UHMWPE_FILE = "backpacks/uhmwpe.html";

/** The bags a page lists. A longer list has numbered pages (ADR-0056). */
export const CARDS_IN_HTML = 20;
export type BackpackFallback = `page/${number}` | "compare";
export const pageNumber = (fallback?: BackpackFallback): number =>
  fallback && fallback !== "compare" ? Number(fallback.slice(5)) : 1;

export function backpackFallbacks(count: number): BackpackFallback[] {
  if (count <= CARDS_IN_HTML) return [];
  return [
    ...Array.from({ length: Math.ceil(count / CARDS_IN_HTML) - 1 }, (_, i) => `page/${i + 2}` as const),
    "compare",
  ];
}
/** A fabric's page (ADR-0056): `/backpacks?fabric=<id>` as a page of its own. */
export const fabricListFile = ({ id }: FabricPage): string => `backpacks/${id}.html`;
export const fabricTitle = ({ name }: FabricPage): string =>
  `${name.charAt(0).toUpperCase()}${name.slice(1)} backpacks`;
type AnyList = { group?: { path: string } | undefined; fabric?: FabricPage | undefined };
/** The address of a list's first page. */
export const listPath = ({ group, fabric }: AnyList): string =>
  group?.path ?? (fabric ? `${BACKPACKS_PATH}/${fabric.id}` : BACKPACKS_PATH);

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The slug, after checking it is lowercase kebab-case (the schema's rule), so it can name no other path. */
function checked(slug: string): string {
  if (!SLUG.test(slug)) throw new Error(`bag slug ${JSON.stringify(slug)} is not lowercase kebab-case`);
  return slug;
}

export const bagPath = (slug: string): string => `/bags/${checked(slug)}`;
/** The id of one version's row on its bag's page, and a link to it. */
export const versionId = (version: string): string => `v-${checked(version)}`;
export const versionPath = (slug: string, version: string): string => `${bagPath(slug)}#${versionId(version)}`;
export const bagFile = (slug: string): string => `bags/${checked(slug)}.html`;
