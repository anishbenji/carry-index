import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { isBackpack } from "../apps/web/build/later-cards.ts";
import { BODY_BOXES, BODY_CENTRES, DRAWINGS } from "../apps/web/src/drawings.ts";
import { formatCm } from "../apps/web/src/listing-view.ts";
import { modelSummary } from "../apps/web/src/view.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";
import { exportedListing, exportedModels } from "./drawing-catalogue.ts";
import { cardPages, gotoReady, oneColumn } from "./ready.ts";
import type { TiltedBody } from "./tilted-fixture.ts";
import { tiltedPage } from "./tilted-fixture.ts";

const noSide = (slug: string) => BODY_CENTRES[DRAWINGS[slug] ?? ""]?.side === null;
/** The bodies of the live bags drawn at an angle: their lines run along the bag, so `tiltedLines` below reads them. */
const TILTED: Record<string, Record<string, TiltedBody>> = {};
for (const [slug, code] of Object.entries(DRAWINGS))
  for (const view of ["front", "back"] as const) {
    const box = BODY_BOXES[code]?.[view];
    const centre = BODY_CENTRES[code]?.[view];
    if (box?.[3] === undefined || !centre) continue;
    TILTED[slug] = { ...TILTED[slug], [view]: { box, centre } };
  }
const levelViews = (slug: string, views: readonly string[]) => views.filter((view) => !TILTED[slug]?.[view]);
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
  return [...document.querySelectorAll(".draw .dw:not(.tilt-line *)")]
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

/**
 * What `lines` measures, for the lines of a bag drawn at an angle. Everything is read off the painted page and compared
 * with where the bag's own body is in its painted image, so a line at the wrong scale, angle or place fails.
 */
async function tiltedLines({ bodies, sizes, ink }: { bodies: typeof TILTED; sizes: typeof SIZES; ink: boolean }) {
  type Point = readonly [x: number, y: number];
  const degrees = 180 / Math.PI;
  const middleOf = (r: DOMRect): Point => [r.left + r.width / 2, r.top + r.height / 2];
  const boxOf = (r: DOMRect): Point[] => [
    [r.left, r.top],
    [r.right, r.top],
    [r.right, r.bottom],
    [r.left, r.bottom],
  ];
  const turned = ([x, y]: Point, width: number, height: number, angle: number): Point[] => {
    const [cos, sin] = [Math.cos(angle / degrees), Math.sin(angle / degrees)];
    return (
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const
    ).map(([i, j]) => {
      const [along, down] = [(i * width) / 2, (j * height) / 2];
      return [x + along * cos - down * sin, y + along * sin + down * cos];
    });
  };
  // Two convex shapes are apart when some side of one has the whole of the other beyond it.
  const apart = (a: readonly Point[], b: readonly Point[]) =>
    [a, b].some((shape) =>
      shape.some(([x, y], i) => {
        const [nextX, nextY] = shape[(i + 1) % shape.length] as Point;
        const along = (points: readonly Point[]) => points.map(([px, py]) => px * (nextY - y) - py * (nextX - x));
        return Math.max(...along(a)) < Math.min(...along(b)) || Math.max(...along(b)) < Math.min(...along(a));
      }),
    );
  const found = [];
  for (const panel of document.querySelectorAll(".draw .tilted")) {
    if (!panel.checkVisibility({ visibilityProperty: true })) continue;
    const draw = panel.closest(".draw") as Element;
    const image = panel.querySelector("img") as HTMLImageElement;
    const view = /-sketch-(\w+)\.svg/.exec(image.getAttribute("src") ?? "")?.[1] ?? "";
    const slug = panel.closest("[data-model]")?.getAttribute("data-model") ?? location.pathname.split("/").pop() ?? "";
    const mm = sizes[slug]?.mm;
    const body = bodies[slug]?.[view];
    if (!mm || !body) throw Error(`Missing measurements for ${slug} ${view}`);
    const [top, bottom, [, , , height], angle = Number.NaN] = body.box;
    const painted = image.getBoundingClientRect();
    const scale = painted.height / height;
    const centre = middleOf(painted);
    // How far along and below the bag's own axes a painted point is from the body's middle.
    const onBag = ([x, y]: Point) => {
      const [dx, dy] = [x - centre[0], y - centre[1]];
      const [cos, sin] = [Math.cos(angle / degrees), Math.sin(angle / degrees)];
      return {
        along: dx * cos + dy * sin - (body.centre[0] - body.centre[1] / 2) * scale,
        down: dy * cos - dx * sin - ((top + bottom) / 2 - height / 2) * scale,
      };
    };
    const drawn = [...panel.querySelectorAll(".tilt-line .dw")]
      .filter((rule) => rule.checkVisibility())
      .flatMap((rule) => [...rule.querySelectorAll<SVGElement>("span svg")].filter((svg) => svg.checkVisibility()))
      .map((svg) => {
        const label = svg.parentElement?.querySelector<HTMLElement>("[data-i]");
        if (!label) throw Error("Incomplete line");
        // Without its thickness, a turned line's bounds are its two ends.
        svg.style.borderWidth = "0";
        const ends = svg.getBoundingClientRect();
        svg.style.borderWidth = "";
        const at = middleOf(ends);
        const words = middleOf(label.getBoundingClientRect());
        const [toX, toY] = [words[0] - at[0], words[1] - at[1]];
        // The bounds give the slope but not its sign: the label sits square to its line, so it settles that.
        const slope = Math.atan2(ends.height, ends.width) * degrees;
        const off = (turn: number) => toX * Math.cos(turn / degrees) + toY * Math.sin(turn / degrees);
        const turn = Math.abs(off(slope)) < Math.abs(off(-slope)) ? slope : -slope;
        const length = Math.hypot(ends.width, ends.height);
        const text = turned(words, label.offsetWidth, label.offsetHeight, turn);
        return {
          text: label.textContent,
          length,
          turn,
          at: onBag(at),
          label: off(turn),
          outside: toY * Math.cos(turn / degrees) - toX * Math.sin(turn / degrees),
          rows: label.offsetHeight / Number.parseFloat(getComputedStyle(label).lineHeight),
          line: turned(at, length, 1, turn),
          words: text,
        };
      });
    const [width, side] = drawn;
    if (!width || !side || drawn.length !== 2) throw Error(`${drawn.length} lines on ${slug} ${view}`);
    const parts = [width.line, width.words, side.line, side.words];
    const shown = (selector: string) =>
      [...draw.querySelectorAll(selector)].filter((el) => el.checkVisibility({ visibilityProperty: true }));
    const others = [
      ...shown(".vlab, .fig-cap > *, .dw:not(.tilt-line *), .dh").map((el) => {
        const words = document.createRange();
        words.selectNodeContents(el);
        return words.getBoundingClientRect();
      }),
      ...shown("img")
        .filter((img) => img !== image)
        .map((img) => img.getBoundingClientRect()),
    ]
      .filter((r) => r.width > 0)
      .map(boxOf);
    let inked = 0;
    if (ink) {
      await image.decode();
      const canvas = new OffscreenCanvas(Math.ceil(painted.width * 2), Math.ceil(painted.height * 2));
      const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      if (!data.some((value, i) => i % 4 === 3 && value > 128)) throw Error("The drawing has no ink");
      for (const [a, b, c, d] of parts as [Point, Point, Point, Point][])
        for (let i = 0; i <= 200; i++)
          for (let j = 0; j <= 20; j++) {
            const mix = (k: 0 | 1) => (a[k] * (200 - i) + b[k] * i) * (20 - j) + (d[k] * (200 - i) + c[k] * i) * j;
            const x = Math.floor((mix(0) / 4000 - painted.left) * 2);
            const y = Math.floor((mix(1) / 4000 - painted.top) * 2);
            if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
            if ((data[(y * canvas.width + x) * 4 + 3] ?? 0) > 128) inked++;
          }
    }
    found.push({
      slug,
      view,
      texts: [side.text, width.text],
      heightLength: side.length - (bottom - top) * scale,
      widthLength: width.length - (mm.width * side.length) / mm.height,
      widthTurn: width.turn - angle,
      heightTurn: side.turn - (angle - Math.sign(angle) * 90),
      middle: width.at.along,
      beside: side.at.down,
      // How far each line clears the bag's edge or the other line's end; below 0 it runs over the bag.
      under: width.at.down - ((bottom - top) * scale) / 2,
      past: Math.sign(angle) * side.at.along - width.length / 2,
      labels: [width.label, side.label],
      outside: Math.min(width.outside, side.outside),
      rows: Math.max(width.rows, side.rows),
      touching:
        parts.filter((part) => others.some((other) => !apart(part, other))).length +
        parts.filter((part, i) => i > 1 && parts.slice(0, 2).some((other) => !apart(part, other))).length,
      inked,
    });
  }
  return found;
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
    expect.soft(line.touching, `${at}: lines and labels clear of their neighbours`).toBe(0);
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
          expect(found).toHaveLength(
            [...bags].reduce(
              (total, slug) =>
                total + levelViews(slug, noSide(slug) ? ["front", "back"] : ["front", "side", "back"]).length,
              0,
            ),
          );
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
      const states =
        oneColumn(page) && !wide
          ? ([
              [false, ["front", "side"]],
              [true, ["back"]],
            ] as const)
          : ([[null, ["front", "side", "back"]]] as const);
      for (const [back, views] of states) {
        if (back !== null) await page.getByRole("checkbox", { name: /Back & ¾ views/ }).setChecked(back);
        const found = await page.evaluate(lines, { centres: CENTRES, sizes: SIZES });
        expect(found.map((line) => line.view)).toEqual(levelViews(slug, noSide(slug) ? ["front", "back"] : views));
        check(found, "bag page", SIZES);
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
    const found = await page.evaluate(tiltedLines, { bodies, sizes, ink: true });
    expect(found.map((line) => line.view)).toEqual(expected);
    checkTilted(found, `${context} ${media} ${text}`, sizes);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
}

/** The page that holds the bag's card, of its own type's list. */
async function listsWith(page: Page, slug: string): Promise<string[]> {
  for (const list of ["/backpacks", "/slings", "/pouches"])
    for (const path of await cardPages(page.request, list))
      if ((await (await page.request.get(path)).text()).includes(`id="bag-${slug}"`)) return [path];
  throw Error(`${slug} is on no list`);
}

for (const kind of ["bag page", "list card"] as const)
  test(
    `a made-up bag drawn at an angle has true-length lines along its own axes on a ${kind}`,
    { tag: "@light" },
    async ({ page }, info) => {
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
        for (const slug of Object.keys(TILTED)) {
          const views = Object.keys(TILTED[slug] ?? {});
          for (const path of kind === "bag page" ? [`/bags/${slug}`] : await listsWith(page, slug)) {
            await gotoReady(page, path);
            await checkTiltedPage(page, TILTED, SIZES, views, `${path} ${width}px`);
          }
        }
      }
    },
  );
