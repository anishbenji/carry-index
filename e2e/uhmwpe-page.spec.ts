import { expect, test } from "@playwright/test";
import { CARDS_IN_HTML } from "../apps/web/src/routes.ts";
import { exportedModels, heightScaleNote } from "./drawing-catalogue.ts";
import { ONE_PAGE_LIST } from "./one-page.ts";
import { onlySplit } from "./ready.ts";

const UHMWPE = "/backpacks/uhmwpe";

test("old maker and sort bookmarks open the UHMWPE controls at the requested field", async ({ page }) => {
  for (const [address, id] of [
    ["/uhmwpe-backpacks", "cj-filter-maker"],
    ["/uhmwpe-backpacks/", "cj-sort"],
  ] as const) {
    await page.goto(`${address}#${id}`);
    await expect(page).toHaveURL(`${UHMWPE}#${id}`);
    await expect(page.locator("[data-facets-open]")).toHaveAttribute("aria-expanded", "true");
    const field = page.locator(`#${id}`);
    await expect(field).toBeInViewport();
    if (id === "cj-filter-maker") {
      await expect(field.locator("legend")).toHaveText("Maker");
      await expect(field.locator("button:visible").first()).toBeInViewport();
    } else await expect(field).toHaveValue("weight-asc");
  }
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("old control bookmarks reach the full UHMWPE list", async ({ page }) => {
    for (const id of ["cj-filter-maker", "cj-sort"]) {
      await page.goto(`/uhmwpe-backpacks#${id}`);
      await expect(page).toHaveURL(`${UHMWPE}#${id}`);
      await expect(page.locator(":target")).toBeInViewport();
      await expect(page.locator("#packs .card").first()).toBeInViewport();
    }
  });
});

const scaleNote = () => {
  const listed = exportedModels().filter(
    ({ category, builds }) =>
      category === "backpack" && builds.some((b) => [b.fabric, ...(b.alsoFabrics ?? [])].includes("uhmwpe")),
  );
  return heightScaleNote(listed.map(({ slug }) => `bag-${slug}`));
};

// A split list applies a shared address's filters at once.
test("the scale note hides with no matching backpacks and returns with the published list's first page", async ({
  page,
  request,
}) => {
  await onlySplit(request, UHMWPE);
  await page.goto(`${UHMWPE}?volume=998-999`);
  const note = page.locator("#packsH + p");
  const cards = page.locator("#packs .card:visible");
  await expect(cards).toHaveCount(0);
  await expect(note).toBeHidden();
  await page.locator("[data-facets-open]").click();
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(cards).toHaveCount(CARDS_IN_HTML);
  await expect(note).toBeVisible();
  await expect(note).toHaveText(scaleNote());
});

test("the scale note hides with no matching backpacks and returns with the full list", async ({ page }) => {
  await page.goto(`${ONE_PAGE_LIST}?volume=998-999`);
  const text = scaleNote();
  const note = page.locator("#packsH + p");
  const cards = page.locator("#packs .card:visible");
  await expect(note).toBeVisible();
  await expect(note).toHaveText(text);
  const total = await cards.count();
  expect(total).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
  await expect(cards).toHaveCount(0);
  await expect(note).toBeHidden();
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(cards).toHaveCount(total);
  await expect(note).toBeVisible();
  await expect(note).toHaveText(text);
});
