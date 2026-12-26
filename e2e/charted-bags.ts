import type { APIRequestContext } from "@playwright/test";
import { expect } from "@playwright/test";
import { exportedModels } from "./drawing-catalogue.ts";
import { cardPages, listCount } from "./ready.ts";

/**
 * The bags the chart on `path` must show: every bag listed there but those whose card gives no volume for any version,
 * which must be the ones the catalogue has none for.
 */
export async function chartedBags(request: APIRequestContext, path: string): Promise<string[]> {
  const pages = (await cardPages(request, path)).map(async (part) => (await request.get(part)).text());
  const cards = (await Promise.all(pages)).flatMap((html) => html.split('<li class="card"').slice(1));
  expect(cards).toHaveLength(await listCount(request, path));
  const listed = cards.map((card) => ({
    slug: / data-model="([^"]+)"/.exec(card)?.[1] ?? "",
    unstated: !/<dt>Volume<dd>(?!Not stated)/.test(card),
  }));
  const fabric = path.split("/")[2];
  const noVolume = exportedModels()
    .filter(({ builds }) =>
      builds
        .filter((b) => !fabric || [b.fabric, ...(b.alsoFabrics ?? [])].some((f) => f === fabric))
        .every((b) => b.capacityLitres === null),
    )
    .map(({ slug }) => slug);
  const slugs = listed.map(({ slug }) => slug);
  const unstated = listed.flatMap(({ slug, unstated }) => (unstated ? slug : []));
  expect(unstated).toEqual(slugs.filter((slug) => noVolume.includes(slug)));
  return slugs.filter((slug) => !unstated.includes(slug)).sort();
}
