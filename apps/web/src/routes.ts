import type { PublicModel } from "@cj/schema";

type Category = PublicModel["category"];
export interface TypeGroup {
  types: readonly [Category, ...Category[]];
  title: string;
  chart: "compact" | "standard";
  drawingScale: "common" | "bands";
  /** The interactive chart's axes and guides (`src/weight/draw.ts`). Without one the list has the still chart. */
  scale?: "slings";
}
export const TYPE_GROUPS: readonly TypeGroup[] = [
  {
    types: ["sling", "crossbody"],
    title: "Slings and crossbodies",
    chart: "compact",
    drawingScale: "common",
    scale: "slings",
  },
  { types: ["pouch"], title: "Pouches", chart: "compact", drawingScale: "common" },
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
/** The first filter page (ADR-0056): `/backpacks?fabric=uhmwpe` as a page of its own. */
export const UHMWPE_PATH = "/backpacks/uhmwpe";
export const UHMWPE_FILE = "backpacks/uhmwpe.html";

export const CARDS_IN_HTML = 20;
export const MAX_ON_PAGE = 30;
/**
 * The numbered and comparison pages of each approved list. A new combined list is added here only once approved.
 * The list and suffix captured here also drive redirects when a published page disappears.
 */
export const BACKPACK_FALLBACK_FILE =
  /^(backpacks(?:\/uhmwpe)?|slings|pouches)\/(page\/(?:[2-9]|[1-9]\d+)|compare)\.html$/;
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
export const backpackPath = (uhmwpe?: boolean) => (uhmwpe ? UHMWPE_PATH : BACKPACKS_PATH);
type AnyList = { group?: { path: string } | undefined; uhmwpe?: boolean | undefined };
/** The address of a list's first page. */
export const listPath = (list: AnyList): string => list.group?.path ?? backpackPath(list.uhmwpe);
/** The most bags a list shows without numbered pages. */
export const singlePageMax = (list: AnyList): number => (list.group ? CARDS_IN_HTML : MAX_ON_PAGE);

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
