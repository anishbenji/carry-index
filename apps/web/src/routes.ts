import type { PublicModel } from "@cj/schema";
import type { FabricPage } from "../../../packages/deploy/src/fabric-pages.ts";

export { BACKPACK_FALLBACK_FILE, FABRIC_PAGES } from "../../../packages/deploy/src/fabric-pages.ts";
export type { FabricPage };

type Category = PublicModel["category"];
export interface TypeGroup {
  types: readonly [Category, ...Category[]];
  title: string;
  /** The interactive chart's axes and guides (`src/weight/draw.ts`). */
  scale: "slings";
}
export const TYPE_GROUPS: readonly TypeGroup[] = [
  {
    types: ["sling", "crossbody", "hip-pack"],
    title: "Slings, crossbodies and hip packs",
    scale: "slings",
  },
  { types: ["pouch"], title: "Pouches", scale: "slings" },
  { types: ["tote"], title: "Totes and totepacks", scale: "slings" },
  { types: ["duffel", "weekender"], title: "Duffels and weekenders", scale: "slings" },
  { types: ["messenger", "briefcase"], title: "Messengers and briefcases", scale: "slings" },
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
/** The most bags a page of `/bags` lists. A longer list has numbered pages (`directoryPages`). */
export const BAGS_PER_PAGE = 200;
/** A numbered page's address; the first page has the list's own. */
export const numberedPath = (base: string, n: number): string => (n > 1 ? `${base}/page/${n}` : base);
export const bagsPagePath = (n: number): string => numberedPath(BAGS_PATH, n);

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
