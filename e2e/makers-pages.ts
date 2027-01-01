import { MAKER_PAGES, makerPages } from "../apps/web/build/maker-lists.ts";
import { numberedPath } from "../apps/web/src/routes.ts";
import { makerId } from "../apps/web/src/scripts/listing-rules.ts";
import { exportedModels } from "./drawing-catalogue.ts";

/** One numbered page of a fabric's makers' page: its address, and its makers with the bags each has there, by slug. */
export interface MakersPage {
  path: string;
  makers: { maker: string; bags: string[] }[];
}

/** Every fabric's makers' pages, by the first one's address. */
export const MAKERS_PAGES: ReadonlyMap<string, readonly MakersPage[]> = new Map(
  MAKER_PAGES.map((fabric) => {
    const base = `/fabrics/${fabric}-makers`;
    const pages = makerPages(exportedModels(), fabric).map((sections, i) => ({
      path: numberedPath(base, i + 1),
      makers: sections.map(({ maker, models }) => ({ maker, bags: models.map(({ slug }) => slug) })),
    }));
    return [base, pages];
  }),
);

export const LATER_MAKERS_PAGES: readonly string[] = [...MAKERS_PAGES.values()].flatMap((pages) =>
  pages.slice(1).map(({ path }) => path),
);

/**
 * Where a bag's page links a maker's section, from the section's address on the first page
 * (`/fabrics/<fabric>-makers#<maker>`): on the page that lists the bag, by its slug, else where the maker starts.
 */
export function makerAt(address: string, slug: string): string {
  const [base = "", id] = address.split("#");
  const own = MAKERS_PAGES.get(base)?.flatMap(({ path, makers }) =>
    makers.filter(({ maker }) => makerId(maker) === id).map(({ bags }) => ({ path, bags })),
  );
  const page = own?.find(({ bags }) => bags.includes(slug)) ?? own?.[0];
  if (!page) throw new Error(`no makers' page has ${address}`);
  return `${page.path}#${id}`;
}
