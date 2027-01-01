import { MAKER_PAGES, makerPages } from "../apps/web/build/maker-lists.ts";
import { numberedPath } from "../apps/web/src/routes.ts";
import { makerId } from "../apps/web/src/scripts/listing-rules.ts";
import { exportedModels } from "./drawing-catalogue.ts";

/** One numbered page of a fabric's makers' page: its address, and its makers with how many bags each has there. */
export interface MakersPage {
  path: string;
  makers: { maker: string; bags: number }[];
}

/** Every fabric's makers' pages, by the first one's address. */
export const MAKERS_PAGES: ReadonlyMap<string, readonly MakersPage[]> = new Map(
  MAKER_PAGES.map((fabric) => {
    const base = `/fabrics/${fabric}-makers`;
    const pages = makerPages(exportedModels(), fabric).map((sections, i) => ({
      path: numberedPath(base, i + 1),
      makers: sections.map(({ maker, models }) => ({ maker, bags: models.length })),
    }));
    return [base, pages];
  }),
);

export const LATER_MAKERS_PAGES: readonly string[] = [...MAKERS_PAGES.values()].flatMap((pages) =>
  pages.slice(1).map(({ path }) => path),
);

/** Where a maker's section now is, from its address on the first page (`/fabrics/<fabric>-makers#<maker>`). */
export function makerAt(address: string): string {
  const [base = "", id] = address.split("#");
  const page = MAKERS_PAGES.get(base)?.find(({ makers }) => makers.some(({ maker }) => makerId(maker) === id));
  if (!page) throw new Error(`no makers' page has ${address}`);
  return `${page.path}#${id}`;
}
