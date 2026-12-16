import { expect, test } from "@playwright/test";
import { CARDS_IN_HTML } from "../apps/web/src/routes.ts";

test("the published list of 20 or fewer asks for none of it", { tag: "@once" }, async ({ page, request }) => {
  const html = await (await request.get("/backpacks")).text();
  const count = Number(/data-count>(\d+) backpacks?</.exec(html)?.[1]);
  expect(
    count,
    "Pagination is now live for readers. Before merging, this PR must refresh the evidence with `bun run evidence:large-list` and enable real-site pagination tests.",
  ).toBeLessThanOrEqual(CARDS_IN_HTML);
  expect(html.match(/<li class="card"/g)?.length ?? 0).toBe(count);
  const asked: string[] = [];
  page.on("request", (sent) => asked.push(new URL(sent.url()).pathname));
  await page.goto("/backpacks");
  await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(asked.filter((path) => /later-|large-list|\.json$/.test(path))).toEqual([]);
  await expect(page.locator(".cards > .card[data-model]")).toHaveCount(count);
});
