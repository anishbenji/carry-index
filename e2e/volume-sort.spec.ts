import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { exportedModels } from "./drawing-catalogue.ts";
import { cardPages, gotoReady, paged } from "./ready.ts";

/** The bags shown, in order: one run a list on the page, as `/bags` has a list for each type. */
const shown = (page: Page) =>
  page
    .locator(".cards, .dir ul:has(> li[data-model])")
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
    const split = await paged(request, path);
    const pages = split ? await cardPages(request, path) : [path];
    const known = (lists: string[][]) => lists.map((list) => list.filter((slug) => litres.has(slug)));
    /** The bags in order over all the list's pages, as one run where it is numbered. */
    const read = async (query: string) => {
      const parts: string[][][] = [];
      for (const part of pages) {
        await gotoReady(page, `${part}${query}`);
        await expect(page.locator("[data-facets][data-ready]")).toBeAttached();
        // A list on one page waits for this before it moves.
        const apply = page.getByRole("button", { name: "Apply shared filters and sort" });
        if (await apply.isVisible()) await apply.click();
        await page.waitForLoadState("networkidle");
        parts.push(await shown(page));
      }
      return known(split ? [parts.flat(2)] : parts.flat());
    };
    const before = await read("");
    expect(before.flat().length).toBeGreaterThan(2);
    for (const way of ["asc", "desc"]) {
      const sign = way === "asc" ? 1 : -1;
      // Equal volumes keep the page's own order, and a bag without a volume comes last either way.
      const expected = before.map((list) =>
        list.toSorted((a, b) => {
          const [x, y] = [litres.get(a) ?? null, litres.get(b) ?? null];
          return x === null || y === null ? Number(x === null) - Number(y === null) : sign * (x - y);
        }),
      );
      expect(await read(`?sort=capacity-${way}`), way).toEqual(expected);
    }
  });
