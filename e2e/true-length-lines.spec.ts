import { expect, test } from "@playwright/test";
import { isBackpack } from "../apps/web/build/later-cards.ts";
import { BODY_CENTRES, DRAWINGS } from "../apps/web/src/drawings.ts";
import { formatCm } from "../apps/web/src/listing-view.ts";
import { modelSummary } from "../apps/web/src/view.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";
import { exportedListing, exportedModels, recordedViews } from "./drawing-catalogue.ts";
import { cardPages, gotoReady, oneColumn } from "./ready.ts";

/** A bag's views with a width or depth line: all but the ¾. */
const linedViews = (slug: string) => recordedViews(slug).filter((view) => view !== "iso");
const CENTRES = Object.fromEntries(
  Object.entries(DRAWINGS).map(([slug, code]) => [
    slug,
    Object.fromEntries(
      Object.entries(BODY_CENTRES[code] ?? {}).flatMap(([view, centre]) =>
        centre ? [[view, centre[0] / centre[1]]] : [],
      ),
    ),
  ]),
);

// A converted label can round to a whole centimetre. The line still uses the exact millimetres.
const sizesOf = (models: readonly PublicModel[]) =>
  Object.fromEntries(
    models.map((model) => {
      const build = modelSummary(model).versions[0];
      return [model.slug, { mm: build.dimensionsMm, converted: build.converted.dimensions }];
    }),
  );
const SIZES = sizesOf(exportedModels());
// The UHMWPE listing holds only a bag's UHMWPE versions, so its card can open on another version, of another size.
const LISTED_SIZES = sizesOf(exportedListing());

function lines({ centres, sizes }: { centres: typeof CENTRES; sizes: typeof SIZES }) {
  return [...document.querySelectorAll(".draw .dw")]
    .filter((rule) => rule.checkVisibility())
    .map((rule) => {
      const draw = rule.closest(".draw");
      const view = rule.closest(".vw");
      const image = view?.querySelector("img");
      const height = draw?.querySelector(".dh");
      const heights = [...(draw?.querySelectorAll(".dh") ?? [])].map((el) => el.getBoundingClientRect().height);
      const line = rule.querySelector(":scope span svg")?.getBoundingClientRect();
      const text = rule.querySelector('[data-i$="in"]');
      if (!draw || !view || !image || !height || !line || !text) throw Error("Incomplete drawing");
      const name = /-sketch-(\w+)\.svg\?v=[0-9a-f]{6}$/.exec(image.getAttribute("src") ?? "")?.[1] ?? "";
      const slug = rule.closest("[data-model]")?.getAttribute("data-model") ?? location.pathname.split("/").pop() ?? "";
      const mm = sizes[slug]?.mm;
      if (!mm) throw Error(`Missing dimensions for ${slug}`);
      const length = name === "side" ? mm.depth : mm.width;
      const label = document.createRange();
      label.selectNodeContents(text.parentElement as Element);
      label.setStartBefore(text);
      const words = label.getBoundingClientRect();
      const box = image.getBoundingClientRect();
      const near = [...draw.querySelectorAll(".dim, .vlab")]
        .filter((el) => el !== rule && el.checkVisibility({ visibilityProperty: true }) && !view.contains(el))
        .flatMap((el) => {
          const words = document.createRange();
          words.selectNodeContents(el);
          const value = el.querySelector('[data-i$="in"]');
          if (value?.parentElement) {
            words.selectNodeContents(value.parentElement);
            words.setStartBefore(value);
          }
          const drawn = el.matches(".dh") ? [el] : [...el.querySelectorAll("svg")];
          return [words, ...drawn].map((part) => part.getBoundingClientRect());
        });
      const scale = Math.max(...heights) / mm.height;
      return {
        slug,
        view: name,
        heightText: height.querySelector('[data-i$="in"]')?.textContent,
        lengthText: text.textContent,
        length: line.width - length * scale,
        centre: line.left + line.width / 2 - (box.left + box.width * (centres[slug]?.[name] ?? Number.NaN)),
        label: words.left + words.width / 2 - (line.left + line.width / 2),
        rows: words.height / Number.parseFloat(getComputedStyle(rule).lineHeight),
        touching: [
          ...near,
          ...[...draw.querySelectorAll("img")]
            .filter((img) => img.checkVisibility({ visibilityProperty: true }))
            .map((img) => img.getBoundingClientRect()),
        ].filter(
          (r) =>
            r.width > 0 &&
            r.left < words.right + 4 &&
            r.right > words.left - 4 &&
            r.top < words.bottom &&
            r.bottom > words.top,
        ).length,
      };
    });
}

type Line = ReturnType<typeof lines>[number];

function check(found: readonly Line[], context: string, sizes: typeof SIZES) {
  for (const line of found) {
    const at = `${context} ${line.slug} ${line.view}`;
    const size = sizes[line.slug];
    if (!size?.mm) throw Error(`Missing dimensions for ${at}`);
    expect.soft(line.heightText, at).toBe(formatCm(size.mm.height, size.converted));
    expect
      .soft(line.lengthText, at)
      .toBe(formatCm(line.view === "side" ? size.mm.depth : size.mm.width, size.converted));
    expect.soft(Math.abs(line.length), `${at}: length`).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(line.centre), `${at}: under the body`).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(line.label), `${at}: label under its line`).toBeLessThanOrEqual(1);
    expect.soft(line.rows, `${at}: label on one row`).toBeLessThan(1.5);
    expect.soft(line.touching, `${at}: label clear of its neighbours`).toBe(0);
  }
}

test(
  "every width and depth line is as long as the size it states and sits under the body",
  { tag: "@light" },
  async ({ page }, info) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: info.project.name.startsWith("phone") ? 390 : 1280, height: 900 });
    await page.route("**/drawings/**", (route) => route.abort());
    const slugs = new Set(Object.keys(DRAWINGS));
    // The listings show backpacks only; every bag's own page is checked below.
    const listed = new Set(
      exportedModels()
        .filter(isBackpack)
        .map((model) => model.slug)
        .filter((slug) => slugs.has(slug)),
    );
    for (const [listing, sizes] of [
      ["/backpacks", SIZES],
      ["/backpacks/uhmwpe", LISTED_SIZES],
    ] as const) {
      const shown = { screen: new Set<string>(), print: new Set<string>() };
      for (const path of await cardPages(page.request, listing)) {
        await gotoReady(page, path);
        for (const media of ["screen", "print"] as const) {
          await page.emulateMedia({ media });
          const found = await page.evaluate(lines, { centres: CENTRES, sizes });
          const bags = new Set(found.map((line) => line.slug));
          for (const slug of bags) shown[media].add(slug);
          expect(found).toHaveLength([...bags].reduce((total, slug) => total + linedViews(slug).length, 0));
          check(found, `${path} ${media}`, sizes);
        }
        await page.emulateMedia({ media: "screen" });
      }
      if (listing === "/backpacks") for (const bags of Object.values(shown)) expect(bags).toEqual(listed);
    }
    for (const slug of slugs) {
      await gotoReady(page, `/bags/${slug}`);
      // A wide bag's side and back share its first pair, so all three lines show at once (D395).
      const wide = await page.locator("div.card .draw").evaluate((el) => el.classList.contains("wide-bag"));
      const lined = linedViews(slug);
      // The second pair of a bag without a back is its ¾ alone, which has no lines.
      const states =
        oneColumn(page) && !wide && recordedViews(slug).includes("iso")
          ? ([
              [false, ["front", "side"]],
              [true, lined.filter((view) => view === "back")],
            ] as const)
          : ([[null, lined]] as const);
      for (const [back, views] of states) {
        if (back !== null) await page.getByRole("checkbox", { name: /¾ view/ }).setChecked(back);
        const found = await page.evaluate(lines, { centres: CENTRES, sizes: SIZES });
        expect(found.map((line) => line.view)).toEqual(views);
        check(found, "bag page", SIZES);
      }
    }
  },
);
