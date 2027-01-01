import { fabricPath } from "./content-routes.ts";
import type { Article } from "./notes.tsx";
import { FABRIC_PAGES } from "./routes.ts";

/** The list page of an article's fabric, or of the fabric whose makers' page it is, if the fabric has one. */
export const fabricListOf = ({ sheet }: Article) =>
  FABRIC_PAGES.find(({ id }) => fabricPath(id) === (sheet.parent ?? sheet.path));

/** The `#` name of each numbered source, in order. */
export const sourceAnchors = ({ sources, sourceIds }: Pick<Article, "sources" | "sourceIds">): string[] =>
  sources.map((_, i) => `src-${sourceIds?.[i] ?? i + 1}`);

/**
 * The `#` names on an article's page, besides the skip link's and those that name a table for a screen reader. The page
 * takes the ones it adds from here, and the build checks links against them all, so neither can have one the other lacks.
 */
export function articleAnchors(article: Article) {
  const { blocks, fabric, numbered, sheet, sources, sourcesPath } = article;
  return {
    later: (numbered?.others ?? []).flatMap(({ id }) => id ?? []),
    headings: blocks.flatMap((block) => (block.kind === "heading" && block.id ? [block.id] : [])),
    bags: fabricListOf(article) || fabric ? "fabric-bags" : undefined,
    sources: sources.length > 0 ? "sources" : undefined,
    // The hub's are listed on the sources page.
    sourceList: sourcesPath === sheet.path ? sourceAnchors(article) : [],
  };
}
