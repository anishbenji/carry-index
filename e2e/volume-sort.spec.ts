import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { exportedModels } from "./drawing-catalogue.ts";
import { cardPages, gotoReady, paged } from "./ready.ts";

/** The bags shown, in order: one run a list on the page, as `/bags` has a list for each type. */
const shown = (page: Page) =>
  page
    .locator("ul:has(> li[data-model])")
    .evaluateAll((lists) =>
      lists.map((list) =>
        [...list.querySelectorAll<HTMLElement>(":scope > li[data-model]")]
          .filter((row) => !row.hidden)
          .map((row) => row.dataset.model ?? ""),
      ),
    );

for (const path of ["/bags", "/backpacks", "/slings", "/pouches", "/totes", "/duffels"])
  test(`${path} sorts by the volume in the record, both ways`, { tag: "@light" }, async ({ page, request }) => {
    // The versions of a bag can differ in volume, and which one counts then depends on the direction.
    const litres = new Map(
      exportedModels().flatMap(({ slug, builds }) => {
        const volumes = new Set(builds.map((b) => b.capacityLitres));
        return volumes.size === 1 ? [[slug, [...volumes][0] ?? null] as const] : [];
      }),
    );
    const pages = await cardPages(request, path);
    const split = await paged(request, path);
    const read = async (query: string) => {
      const parts: string[][][] = [];
      for (const part of pages) {
        await gotoReady(page, `${part}${query}`);
        await expect(page.locator("[data-facets][data-ready]").first()).toBeAttached();
        parts.push(await shown(page));
      }
      return split ? [parts.flat(2)] : parts.flat();
    };
    const known = (lists: string[][]) => lists.map((list) => list.filter((slug) => litres.has(slug)));
    const before = known(await read(""));
    expect(before.flat().length).toBeGreaterThan(5);
    for (const way of ["asc", "desc"]) {
      const sign = way === "asc" ? 1 : -1;
      // Equal volumes keep the page's own order, and a bag without a volume comes last either way.
      const expected = before.map((list) =>
        list.toSorted((a, b) => {
          const [x, y] = [litres.get(a) ?? null, litres.get(b) ?? null];
          return x === null || y === null ? Number(x === null) - Number(y === null) : sign * (x - y);
        }),
      );
      expect(known(await read(`?sort=capacity-${way}`)), way).toEqual(expected);
    }
  });
