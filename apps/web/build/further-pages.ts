import { pagePath } from "../src/content-routes.ts";
import { BAGS_PATH, listPath, NOT_FOUND_FILE, numberedPath, pageNumber } from "../src/routes.ts";
import type { PageSpec } from "./site.ts";

/** The list a page is a further page of, and its number, if it is one. */
function furtherPage({ page }: PageSpec): { base: string; number: number } | undefined {
  const numbered =
    page.kind === "bags"
      ? { base: BAGS_PATH, number: page.number ?? 1 }
      : page.kind === "backpacks"
        ? { base: listPath(page), number: pageNumber(page.fallback) }
        : page.kind === "content" && page.content.kind === "article"
          ? page.content.article.numbered
          : undefined;
  return numbered && numbered.number > 1 ? numbered : undefined;
}

/**
 * The published addresses with a line for each further page of a list already among them, after the line of the page
 * before it. `added` are those lines. `left` are the site's other pages without a line: a new list, a list's first
 * comparison page, a bag or any other new address, which needs its own yes. No line is changed or taken away.
 */
export function withFurtherPages(
  published: readonly string[],
  pages: readonly PageSpec[],
): { addresses: string[]; added: string[]; left: string[] } {
  const addresses = [...published];
  const added: string[] = [];
  const further = pages
    .flatMap((spec) => furtherPage(spec) ?? [])
    .sort((a, b) => a.number - b.number)
    .map(({ base, number }) => [base, numberedPath(base, number - 1), numberedPath(base, number)] as const);
  for (const [base, before, address] of further) {
    if (addresses.includes(address) || !addresses.includes(base) || !addresses.includes(before)) continue;
    addresses.splice(addresses.indexOf(before) + 1, 0, address);
    added.push(address);
  }
  const left = pages
    .filter(({ file }) => file !== NOT_FOUND_FILE)
    .map(({ file }) => pagePath(file))
    .filter((address) => !addresses.includes(address));
  return { addresses, added, left };
}
