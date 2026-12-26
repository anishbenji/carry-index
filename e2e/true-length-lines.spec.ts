import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { isBackpack } from "../apps/web/build/later-cards.ts";
import { openingKey } from "../apps/web/src/drawing-sets.ts";
import type { View } from "../apps/web/src/drawings.ts";
import { BODY_CENTRES, DRAWINGS } from "../apps/web/src/drawings.ts";
import { formatCm } from "../apps/web/src/listing-view.ts";
import { modelSummary } from "../apps/web/src/view.ts";
import { bagOfSet, drawingFrames, exportedListing, exportedModels, recordedViews } from "./drawing-catalogue.ts";
import { setPath, showSet } from "./drawing-set-page.ts";
import { cardPages, gotoReady, oneColumn } from "./ready.ts";
import { tiltedPage } from "./tilted-fixture.ts";
import { sizeOfSet, sizesOf, TILTED, tiltedLines } from "./tilted-lines.ts";

/** A drawing set's views with a level width or depth line: all but the ¾ and those drawn at an angle. */
const linedViews = (key: string) => recordedViews(key).filter((view) => view !== "iso" && !TILTED[key]?.[view]);
/** Each body's middle as a share of its served drawing's width. */
let CENTRES: Record<string, Record<string, number>> = {};
// Read here, not with the file: Playwright loads every file just to list the tests.
test.beforeAll(() => {
  test.setTimeout(120_000);
  CENTRES = Object.fromEntries(
    Object.entries(DRAWINGS).map(([slug, code]) => [
      slug,
      Object.fromEntries(
        Object.entries(BODY_CENTRES[code] ?? {}).flatMap(([view, centre]) => {
          if (!centre) return [];
          const { whole, trim } = drawingFrames(code, view as View);
          return [[view, (centre[0] - (trim[0] - whole[0])) / trim[2]]];
        }),
      ),
    ]),
  );
});

const SIZES = sizesOf(exportedModels());
// The UHMWPE listing holds only a bag's UHMWPE versions, so its card can open on another version, of another size.
const LISTED_SIZES = sizesOf(exportedListing());

function lines({ centres, sizes }: { centres: typeof CENTRES; sizes: typeof SIZES }) {
  return [...document.querySelectorAll(".draw .dw:not(.tilt-line *)")]
    .filter((rule) => rule.checkVisibility())
    .map((rule) => {
      const draw = rule.closest(".draw");
      const view = rule.closest(".vw");
      const image = view?.querySelector("img");
      const height = draw?.querySelector(".dh");
      const heights = [...(draw?.querySelectorAll(".dh > span") ?? [])].map((el) => el.getBoundingClientRect().height);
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
          const drawn = [...el.querySelectorAll(el.matches(".dh") ? ":scope > span" : "svg")];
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

function checkTilted(found: Awaited<ReturnType<typeof tiltedLines>>, context: string, sizes: typeof SIZES) {
  for (const line of found) {
    const at = `${context} ${line.slug} ${line.view}`;
    const size = sizes[line.slug];
    if (!size?.mm) throw Error(`Missing dimensions for ${at}`);
    expect.soft(line.texts, at).toEqual([size.mm.height, size.mm.width].map((mm) => formatCm(mm, size.converted)));
    expect.soft(Math.abs(line.heightLength), `${at}: height line as long as the body is high`).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(line.widthLength), `${at}: width line at the same scale`).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(line.widthTurn), `${at}: width line along the bag`).toBeLessThanOrEqual(0.5);
    expect.soft(Math.abs(line.heightTurn), `${at}: height line square to it`).toBeLessThanOrEqual(0.5);
    expect.soft(Math.abs(line.middle), `${at}: width line under the body`).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(line.beside), `${at}: height line beside the body`).toBeLessThanOrEqual(1);
    expect.soft(line.under, `${at}: width line clear of the body`).toBeGreaterThan(0);
    expect.soft(line.past, `${at}: height line past the width line's end`).toBeGreaterThan(0);
    for (const label of line.labels)
      expect.soft(Math.abs(label), `${at}: label at its line's middle`).toBeLessThanOrEqual(1);
    expect.soft(line.outside, `${at}: labels outside their lines`).toBeGreaterThan(0);
    expect.soft(line.rows, `${at}: label on one row`).toBeLessThan(1.5);
    expect.soft(line.touching, `${at}: labels 4 px clear of their neighbours, lines clear`).toBe(0);
    expect.soft(line.inked, `${at}: lines and labels clear of the drawing's ink`).toBe(0);
  }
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
    const keys = new Set(Object.keys(DRAWINGS));
    // The listings show backpacks only; every bag's own page is checked below.
    const listed = new Set(
      exportedModels()
        .filter(isBackpack)
        .map((model) => model.slug)
        .filter((slug) => keys.has(slug)),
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
    for (const key of keys) {
      await gotoReady(page, setPath(key));
      const draw = await showSet(page, key);
      const { slug } = bagOfSet(key);
      const sizes = { [slug]: sizeOfSet(key) };
      // A wide bag's side and back share its first pair, so all three lines show at once (D395).
      const wide = await draw.evaluate((el) => el.classList.contains("wide-bag"));
      const lined = linedViews(key);
      // The second pair of a bag without a back is its ¾ alone, which has no lines.
      const states =
        oneColumn(page) && !wide && recordedViews(key).some((view) => view === "back" || view === "iso")
          ? ([
              [false, ["front", "side"]],
              [true, lined.filter((view) => view === "back")],
            ] as const)
          : ([[null, lined]] as const);
      for (const [back, views] of states) {
        if (back !== null) await page.getByRole("checkbox", { name: /^(¾|Back|Back & ¾) views? of/ }).setChecked(back);
        const found = await page.evaluate(lines, { centres: { [slug]: CENTRES[key] ?? {} }, sizes });
        expect(found.map((line) => line.view)).toEqual(views);
        check(found, `bag page of ${key}`, sizes);
      }
    }
  },
);

/** Checks the tilted views in `expected` on screen and in print, in larger text and beside a page that never scrolls sideways. */
async function checkTiltedPage(
  page: Page,
  bodies: typeof TILTED,
  sizes: typeof SIZES,
  expected: readonly string[],
  context: string,
) {
  // The drawings are lazy, and a card off screen has no layout (`content-visibility`): the checks need both.
  await page.locator(".draw .tilted img").evaluateAll((images) => {
    for (const image of images as HTMLImageElement[]) {
      image.loading = "eager";
      for (let el = image.parentElement; el; el = el.parentElement) el.style.contentVisibility = "visible";
    }
  });
  // A list shows its other cards' drawings once the first card's have loaded (`data-hold`).
  await expect(page.locator(".draw .tilted img:visible")).toHaveCount(expected.length);
  for (const [media, text] of [
    ["screen", "100%"],
    ["screen", "200%"],
    ["print", "100%"],
  ] as const) {
    await page.emulateMedia({ media });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, text);
    const found = await page.evaluate(tiltedLines, { bodies, sizes });
    expect(found.map((line) => line.view)).toEqual(expected);
    checkTilted(found, `${context} ${media} ${text}`, sizes);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (media === "print") continue;
    for (const view of await page.locator(".draw .vw:has(.tilted)").all()) {
      const rest = await view.evaluate((el) => {
        el.scrollIntoView({ behavior: "instant", block: "nearest", inline: "start" });
        const strip = el.closest(".drawing-strip") ?? (el.closest(".draw") as Element);
        const [box, own] = [strip.getBoundingClientRect(), el.getBoundingClientRect()];
        const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
        return { start: (own.left - box.left) / rem, over: own.right - box.right };
      });
      const at = `${context} ${media} ${text}: at rest`;
      expect.soft(rest.start, `${at}, starts inside its strip`).toBeGreaterThanOrEqual(0);
      // In large text a phone's strip can be narrower than the view, which then takes all the strip there is.
      if (rest.over > 1) expect.soft(rest.start, `${at}, starts at the strip's edge`).toBeLessThan(0.5);
    }
  }
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
}

// `font-display: optional` keeps the system font, whose labels can be wider, on a page where the web font came late.
for (const [kind, font] of [
  ["bag page", "web"],
  ["bag page", "system"],
  ["list card", "web"],
  ["list card", "system"],
] as const)
  test(
    `a made-up bag drawn at an angle has true-length lines along its own axes on a ${kind}${font === "web" ? "" : " in the system font"}`,
    { tag: "@light" },
    async ({ page }, info) => {
      if (font === "system") {
        await page.route("**/*.woff2", (route) => route.abort());
        // Linux's fallback is about as wide as Verdana, so a machine with a narrower one checks that width too.
        await page.addInitScript(() =>
          document.addEventListener("DOMContentLoaded", () => {
            for (const draw of document.querySelectorAll<HTMLElement>(".draw"))
              draw.style.fontFamily = "Verdana, system-ui";
          }),
        );
      }
      for (const width of info.project.name.startsWith("phone") ? [320, 390] : [1280]) {
        await page.setViewportSize({ width, height: 900 });
        const { path, model, bodies } = await tiltedPage(page, kind);
        await gotoReady(page, path);
        const sizes = (version: number): typeof SIZES => {
          const build = modelSummary(model).versions[version];
          if (!build) throw Error("Missing version");
          return { [model.slug]: { mm: build.dimensionsMm, converted: build.converted.dimensions } };
        };
        await checkTiltedPage(page, bodies, sizes(0), ["front", "back"], `${kind} ${width}px`);
        // The other version has another width, so a line of another length at the same scale.
        await page.locator(".bsw input").nth(1).check();
        await checkTiltedPage(page, bodies, sizes(1), ["front", "back"], `${kind} ${width}px, second version`);
        for (const [key, tilted] of Object.entries(TILTED)) {
          const model = bagOfSet(key);
          const { slug } = model;
          // A list card shows only the set its bag opens on.
          if (kind === "list card" && openingKey(model) !== key) continue;
          const views = Object.keys(tilted);
          let live = kind === "bag page" ? setPath(key) : "";
          for (const list of live ? [] : ["/backpacks", "/slings", "/pouches"])
            for (const part of await cardPages(page.request, list))
              if ((await (await page.request.get(part)).text()).includes(`<li class="card" id="bag-${slug}"`))
                live = part;
          expect(live, `${slug} is on a list`).not.toBe("");
          await gotoReady(page, live);
          if (kind === "bag page") {
            await showSet(page, key);
            const sizes = { [slug]: sizeOfSet(key) };
            await checkTiltedPage(page, { [slug]: tilted }, sizes, views, `${key} ${width}px`);
          } else await checkTiltedPage(page, TILTED, SIZES, views, `${live} ${width}px`);
        }
      }
    },
  );
