import { expect, test } from "@playwright/test";
import { isBackpack } from "../apps/web/build/later-cards.ts";
import { formatCm } from "../apps/web/src/listing-view.ts";
import { DRAWINGS, MEASURES } from "../apps/web/test/drawing-tables.ts";
import {
  bagOfSet,
  drawingFrames,
  exportedListing,
  exportedModels,
  isState,
  recordedViews,
  sizeOfSet,
  sizesOf,
} from "./drawing-catalogue.ts";
import { setPath, showSet } from "./drawing-set-page.ts";
import { inParts } from "./parts.ts";
import { cardPages, gotoReady } from "./ready.ts";

/** A drawing set's views with a width or depth line: all but the ¾. */
const linedViews = (key: string) => (isState(key) ? [] : recordedViews(key).filter((view) => view !== "iso"));
/** Whether a set's back lies down, so that its upright line is the bag's depth. */
const isLying = (key: string) => MEASURES[DRAWINGS[key] ?? ""]?.back?.upright !== undefined;
/** Each body's middle as a share of its served drawing's width. */
let CENTRES: Record<string, Record<string, number>> = {};
// Read here, not with the file: Playwright loads every file just to list the tests.
test.beforeAll(() => {
  test.setTimeout(120_000);
  CENTRES = Object.fromEntries(
    Object.entries(DRAWINGS).map(([slug, code]) => [
      slug,
      Object.fromEntries(
        (["front", "side", "back"] as const).flatMap((view) => {
          const body = MEASURES[code]?.[view];
          if (!body) return [];
          const { whole, trim } = drawingFrames(code, view);
          return [[view, (body.middle - (trim[0] - whole[0])) / trim[2]]];
        }),
      ),
    ]),
  );
});

const SIZES = sizesOf(exportedModels());
// The UHMWPE listing holds only a bag's UHMWPE versions, so its card can open on another version, of another size.
const LISTED_SIZES = sizesOf(exportedListing());

/** `lying` has the bags whose back lies down (`isLying`). */
function lines({ centres, sizes, lying }: { centres: typeof CENTRES; sizes: typeof SIZES; lying: string[] }) {
  return [...document.querySelectorAll(".draw .dw")]
    .filter((rule) => rule.checkVisibility())
    .map((rule) => {
      const draw = rule.closest(".draw");
      const view = rule.closest(".vw");
      const image = view?.querySelector("img");
      const height = draw?.querySelector(".dh");
      const line = rule.querySelector(":scope span svg")?.getBoundingClientRect();
      const text = rule.querySelector('[data-i$="in"]');
      if (!draw || !view || !image || !height || !line || !text) throw Error("Incomplete drawing");
      const name = /-sketch-(\w+)\.svg\?v=[0-9a-f]{6}$/.exec(image.getAttribute("src") ?? "")?.[1] ?? "";
      const slug = rule.closest("[data-model]")?.getAttribute("data-model") ?? location.pathname.split("/").pop() ?? "";
      const mm = sizes[slug]?.mm;
      if (!mm) throw Error(`Missing dimensions for ${slug}`);
      const length = name === "side" ? mm.depth : mm.width;
      const deep = lying.includes(slug);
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
          const drawn = [...el.querySelectorAll(el.matches(".dh") ? ":scope > span" : "svg")];
          return [words, ...drawn].map((part) => part.getBoundingClientRect());
        });
      // Every upright line but a lying back's is the bag's height, so the scale is that of the longest of them.
      const standing = [...draw.querySelectorAll(deep ? ".vw:not(.view-back) .dh > span" : ".dh > span")];
      const scale = Math.max(...standing.map((el) => el.getBoundingClientRect().height)) / mm.height;
      const upright = [...view.querySelectorAll(".dh")].find((el) => el.checkVisibility({ visibilityProperty: true }));
      const tall = deep && name === "back" ? mm.depth : mm.height;
      return {
        slug,
        view: name,
        heightText: height.querySelector('[data-i$="in"]')?.textContent,
        lengthText: text.textContent,
        uprightText: upright?.querySelector('[data-i$="in"]')?.textContent,
        upright: (upright?.querySelector(":scope > span")?.getBoundingClientRect().height ?? Number.NaN) - tall * scale,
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

function check(found: readonly Line[], context: string, sizes: typeof SIZES, lying: string[]) {
  for (const line of found) {
    const at = `${context} ${line.slug} ${line.view}`;
    const size = sizes[line.slug];
    if (!size?.mm) throw Error(`Missing dimensions for ${at}`);
    expect.soft(line.heightText, at).toBe(formatCm(size.mm.height, size.converted));
    expect
      .soft(line.lengthText, at)
      .toBe(formatCm(line.view === "side" ? size.mm.depth : size.mm.width, size.converted));
    if (line.view !== "side") {
      const tall = line.view === "back" && lying.includes(line.slug) ? size.mm.depth : size.mm.height;
      expect.soft(line.uprightText, `${at}: upright line`).toBe(formatCm(tall, size.converted));
      const off = Math.max(1, 0.5 + tall / size.mm.height / 2);
      expect.soft(Math.abs(line.upright), `${at}: upright line's length`).toBeLessThanOrEqual(off);
    }
    // The scale is read from the height line, whose rounding by half a pixel is more on a longer width.
    const long = (line.view === "side" ? size.mm.depth : size.mm.width) / size.mm.height;
    expect.soft(Math.abs(line.length), `${at}: length`).toBeLessThanOrEqual(Math.max(1, 0.5 + long / 2));
    expect.soft(Math.abs(line.centre), `${at}: under the body`).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(line.label), `${at}: label under its line`).toBeLessThanOrEqual(1);
    expect.soft(line.rows, `${at}: label on one row`).toBeLessThan(1.5);
    expect.soft(line.touching, `${at}: label clear of its neighbours`).toBe(0);
  }
}

test(
  "every width and depth line on a listing is as long as the size it states and sits under the body",
  { tag: "@light" },
  async ({ page }, info) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: info.project.name.startsWith("phone") ? 390 : 1280, height: 900 });
    await page.route("**/drawings/**", (route) => route.abort());
    const keys = new Set(Object.keys(DRAWINGS));
    // The listings show backpacks only; every bag's own page has its own test below.
    const listed = new Set(
      exportedModels()
        .filter(isBackpack)
        .map((model) => model.slug)
        .filter((slug) => keys.has(slug)),
    );
    const lying = [...keys].filter(isLying);
    for (const [listing, sizes] of [
      ["/backpacks", SIZES],
      ["/backpacks/uhmwpe", LISTED_SIZES],
    ] as const) {
      const shown = { screen: new Set<string>(), print: new Set<string>() };
      for (const path of await cardPages(page.request, listing)) {
        await gotoReady(page, path);
        for (const media of ["screen", "print"] as const) {
          await page.emulateMedia({ media });
          const found = await page.evaluate(lines, { centres: CENTRES, sizes, lying });
          const bags = new Set(found.map((line) => line.slug));
          for (const slug of bags) shown[media].add(slug);
          expect(found).toHaveLength([...bags].reduce((total, slug) => total + linedViews(slug).length, 0));
          check(found, `${path} ${media}`, sizes, lying);
        }
        await page.emulateMedia({ media: "screen" });
      }
      if (listing === "/backpacks") for (const bags of Object.values(shown)) expect(bags).toEqual(listed);
    }
  },
);

for (const { name, items: keys } of inParts(Object.keys(DRAWINGS)))
  test(
    `every width and depth line on a bag page is as long as the size it states and sits under the body ${name}`,
    {
      tag: "@light",
    },
    async ({ page }, info) => {
      test.setTimeout(120_000);
      expect(keys.length).toBeGreaterThan(0);
      await page.setViewportSize({ width: info.project.name.startsWith("phone") ? 390 : 1280, height: 900 });
      await page.route("**/drawings/**", (route) => route.abort());
      for (const key of keys) {
        await gotoReady(page, setPath(key));
        await showSet(page, key);
        const { slug } = bagOfSet(key);
        const sizes = { [slug]: sizeOfSet(key) };
        const lying = isLying(key) ? [slug] : [];
        const found = await page.evaluate(lines, { centres: { [slug]: CENTRES[key] ?? {} }, sizes, lying });
        expect(found.map((line) => line.view)).toEqual(linedViews(key));
        check(found, `bag page of ${key}`, sizes, lying);
      }
    },
  );
