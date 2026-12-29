import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { BAGS_PAGES } from "./bags-pages.ts";
import { exportedModels, publishedLists } from "./drawing-catalogue.ts";
import { cardPages, gotoReady, paged } from "./ready.ts";

/** The bags shown, in order, by the id of their section: `/bags` has one for each type, any other list has none. */
const shown = (page: Page) =>
  page.locator(".cards, .dir ul:has(> li[data-model])").evaluateAll((lists) =>
    lists.map((list) => ({
      section: list.closest(".dir > section")?.id ?? "",
      slugs: [...list.querySelectorAll<HTMLElement>(":scope > li[data-model]")]
        .filter((row) => !row.hidden)
        .map((row) => row.dataset.model ?? ""),
    })),
  );

for (const path of ["/bags", ...publishedLists()])
  test(`${path} sorts by the volume in the record, both ways`, { tag: "@once" }, async ({ page, request }) => {
    // The versions of a bag can differ in volume, and which one counts then depends on the direction.
    const litres = new Map(
      exportedModels().flatMap(({ slug, builds }) => {
        const volumes = new Set(builds.map((b) => b.capacityLitres));
        return volumes.size === 1 ? [[slug, [...volumes][0] ?? null] as const] : [];
      }),
    );
    const split = await paged(request, path);
    const pages = split ? await cardPages(request, path) : [path];
    /** The bags in order over all the list's pages. */
    const read = async (query = "", sorted = "") => {
      const runs: Record<string, string[]> = {};
      // Any page of /bags shows the bags of all of them once it is sorted.
      for (const part of path === "/bags" && !query ? BAGS_PAGES : pages) {
        await gotoReady(page, `${part}${query}`);
        await expect(page.locator("[data-facets][data-ready]")).toBeAttached();
        // A list on one page waits for this before it moves.
        const apply = page.getByRole("button", { name: "Apply shared filters and sort" });
        if (await apply.isVisible()) await apply.click();
        // The line names the sort once the list is in its order.
        await expect(page.locator("[data-count]")).toContainText(sorted);
        for (const { section, slugs } of await shown(page))
          runs[section] = [...(runs[section] ?? []), ...slugs.filter((slug) => litres.has(slug))];
      }
      return runs;
    };
    const before = await read();
    expect(Object.values(before).flat().length).toBeGreaterThan(2);
    for (const [way, sign, words] of [
      ["asc", 1, "Volume: smallest first"],
      ["desc", -1, "Volume: largest first"],
    ] as const) {
      // Equal volumes keep the page's own order, and a bag without a volume comes last either way.
      const expected = Object.entries(before).map(([section, slugs]) => [
        section,
        slugs.toSorted((a, b) => {
          const [x, y] = [litres.get(a) ?? null, litres.get(b) ?? null];
          return x === null || y === null ? Number(x === null) - Number(y === null) : sign * (x - y);
        }),
      ]);
      expect(await read(`?sort=capacity-${way}`, words), way).toEqual(Object.fromEntries(expected));
    }
  });
