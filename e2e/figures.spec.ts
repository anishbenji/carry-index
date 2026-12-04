import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

/**
 * The fabric notes' figures (content/materials/figures, placed by `!figure` lines in the articles), in both colour
 * schemes at desktop and phone sizes (playwright.config.ts), and with the theme switched by hand to the other one.
 * Each laminate figure sits before its own layer list; only a run of `!figure` lines makes a row.
 */

/** Each article's figures, in page order. The hub's six are held back: /fabrics has no room in its 14 kB budget. */
const FIGURES: Readonly<Record<string, readonly string[]>> = {
  "/fabrics/x-pac": ["x-pac-1", "x-pac-2"],
  "/fabrics/ecopak": ["ecopak-1", "ecopak-2"],
  "/fabrics/uhmwpe": ["uhmwpe-1"],
  "/fabrics/ultra": ["ultra-1", "ultra-2"],
  "/fabrics/dcf": ["dcf-1", "dcf-2", "dcf-3"],
};
const WITHOUT = ["/fabrics", "/fabrics/nylon", "/fabrics/polyester", "/fabrics/graflyte", "/fabrics/compare"];

function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("requestfailed", (request) => problems.push(`${request.url()} failed`));
  return problems;
}

const figureNames = (page: Page) =>
  page
    .locator("main figure img")
    .evaluateAll((imgs) =>
      imgs.map((img) => /\/fabrics\/figures\/([a-z0-9-]+)\.svg$/.exec(img.getAttribute("src") ?? "")?.[1]),
    );

test("each article shows its figures in order; each loads at its reserved size with no layout shift, and the console stays clean", async ({
  page,
}) => {
  const problems = watchConsole(page);
  // Layout shifts from the first paint on, with the elements that moved.
  await page.addInitScript(() => {
    const shifts: string[] = [];
    (window as unknown as { shifts: string[] }).shifts = shifts;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as { sources?: { node?: Node | null }[] }[]) {
        for (const source of entry.sources ?? []) {
          const node = source.node;
          const el = node instanceof Element ? node : node?.parentElement;
          shifts.push(el?.closest("figure") ? `figure: ${el.outerHTML.slice(0, 80)}` : `other: ${el?.tagName}`);
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  for (const [path, names] of Object.entries(FIGURES)) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    expect(await figureNames(page), path).toEqual(names);
    const images = page.locator("main figure img");
    // The box each image holds before it loads: from its width and height attributes, at their aspect ratio.
    const before = await images.evaluateAll((imgs) =>
      imgs.map((img) => {
        const box = img.getBoundingClientRect();
        return { width: box.width, height: box.height };
      }),
    );
    for (const [i, box] of before.entries()) {
      const img = images.nth(i);
      const width = Number(await img.getAttribute("width"));
      const height = Number(await img.getAttribute("height"));
      expect(width * height, `${path} ${names[i]}`).toBeGreaterThan(0);
      expect(box.height, `${path} ${names[i]} reserves its height`).toBeCloseTo((box.width * height) / width, 0);
      expect(await img.getAttribute("decoding")).toBe("async");
      await img.scrollIntoViewIfNeeded();
      await expect
        .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), {
          message: `${path} ${names[i]}`,
        })
        .toBe(true);
      expect(await img.evaluate((el: HTMLImageElement) => el.naturalHeight)).toBeGreaterThan(0);
    }
    const after = await images.evaluateAll((imgs) =>
      imgs.map((img) => {
        const box = img.getBoundingClientRect();
        return { width: box.width, height: box.height };
      }),
    );
    expect(after, path).toEqual(before);
    const shifts = await page.evaluate(() => (window as unknown as { shifts: string[] }).shifts);
    expect(
      shifts.filter((s) => s.startsWith("figure")),
      path,
    ).toEqual([]);
  }
  for (const path of WITHOUT) {
    await page.goto(path);
    expect(await page.locator("main figure").count(), path).toBe(0);
  }
  expect(problems).toEqual([]);
});

/** The figures that load at once: the first ones in an article's first section, which a large screen may show. */
const EAGER: Readonly<Record<string, readonly string[]>> = {
  "/fabrics/x-pac": ["x-pac-1"],
  "/fabrics/ecopak": ["ecopak-1"],
  "/fabrics/uhmwpe": [],
  "/fabrics/ultra": ["ultra-1"],
  "/fabrics/dcf": ["dcf-1"],
};

test("the first figures in an article's first section load at once; every other figure lazily", async ({ page }) => {
  for (const [path, names] of Object.entries(FIGURES)) {
    await page.goto(path);
    const loading = await page
      .locator("main figure img")
      .evaluateAll((imgs) => imgs.map((img) => img.getAttribute("loading")));
    expect(loading, path).toEqual(names.map((name) => (EAGER[path]?.includes(name) ? null : "lazy")));
  }
});

test("each laminate figure sits right before its own numbered layer list", async ({ page }) => {
  for (const [path, names] of Object.entries(FIGURES)) {
    if (path === "/fabrics/uhmwpe") continue;
    await page.goto(path);
    const next = await page
      .locator("main figure")
      .evaluateAll((figures) => figures.map((figure) => figure.nextElementSibling?.tagName ?? ""));
    expect(next, path).toEqual(names.map(() => "OL"));
  }
});

test("a row of figures sits side by side at desktop width, each keeping its aspect ratio", async ({ page }) => {
  const width = page.viewportSize()?.width ?? 0;
  test.skip(width < 1000, "a row of two laminates wraps on a phone, as it should");
  await page.goto("/fabrics/dcf");
  // No shipped page has a row yet (the hub's weaves wait for room), so this one is built from two of the page's own
  // figures in the markup MarkdownView renders for a row, under the real stylesheet.
  await page.evaluate(() => {
    const [a, b] = [...document.querySelectorAll("main figure")];
    if (!a || !b) throw new Error("dcf has fewer than two figures");
    const row = document.createElement("div");
    row.className = "figs";
    row.id = "synthetic-row";
    row.append(a.cloneNode(true), b.cloneNode(true));
    a.before(row);
  });
  const boxes = await page.locator("#synthetic-row figure img").evaluateAll((imgs) =>
    imgs.map((img) => {
      const box = img.getBoundingClientRect();
      return {
        top: box.top,
        left: box.left,
        width: box.width,
        height: box.height,
        ratio: Number(img.getAttribute("width")) / Number(img.getAttribute("height")),
      };
    }),
  );
  expect(boxes).toHaveLength(2);
  const [first, second] = boxes as [(typeof boxes)[number], (typeof boxes)[number]];
  expect(second.top).toBeCloseTo(first.top, 0);
  expect(second.left).toBeGreaterThan(first.left + first.width);
  for (const box of boxes) expect(box.width / box.height).toBeCloseTo(box.ratio, 1);
});

type Rgb = [number, number, number];

/** A figure's colours, from its file: text fills, stroke colours (with their opacity) and fills, inheritance applied. */
function svgColours(svg: string): { text: string[]; strokes: { colour: string; opacity: number }[]; fills: string[] } {
  const inherited = ["fill", "stroke", "stroke-opacity", "fill-opacity"];
  const stack: Record<string, string>[] = [
    { fill: "#000", stroke: "none", "stroke-opacity": "1", "fill-opacity": "1" },
  ];
  const out = { text: [] as string[], strokes: [] as { colour: string; opacity: number }[], fills: [] as string[] };
  let clip = 0;
  for (const tag of svg.matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g)) {
    const [, closing, name = "", attrs = "", selfClosing] = tag;
    if (closing) {
      stack.pop();
      if (name === "clipPath" || name === "defs") clip--;
      continue;
    }
    const style = { ...stack[stack.length - 1] };
    for (const [, key = "", value = ""] of attrs.matchAll(/\s([a-z-]+)="([^"]*)"/g))
      if (inherited.includes(key)) style[key] = value;
    if (name === "clipPath" || name === "defs") clip++;
    if (clip === 0 && name !== "g" && name !== "svg" && name !== "title") {
      if (name === "text") out.text.push(style.fill ?? "");
      else {
        if (style.stroke !== "none")
          out.strokes.push({ colour: style.stroke ?? "", opacity: Number(style["stroke-opacity"]) });
        if (style.fill !== "none" && Number(style["fill-opacity"]) === 1) out.fills.push(style.fill ?? "");
      }
    }
    if (selfClosing) {
      if (name === "clipPath" || name === "defs") clip--;
    } else stack.push(style);
  }
  return out;
}

const hex = (h: string): Rgb => {
  const s = h.replace("#", "");
  const full = s.length === 3 ? [...s].map((c) => c + c).join("") : s;
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as Rgb;
};
const channel = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: Rgb, b: Rgb) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};
const over = (colour: Rgb, alpha: number, under: Rgb): Rgb =>
  colour.map((c, i) => Math.round(c * alpha + (under[i] ?? 0) * (1 - alpha))) as Rgb;

/** Each colour as the page shows it: through the image's computed CSS filter, drawn by the browser itself. */
async function throughFilter(page: Page, filter: string, colours: readonly Rgb[]): Promise<Rgb[]> {
  return page.evaluate(
    ([filter, colours]) => {
      const canvas = document.createElement("canvas");
      canvas.width = 8;
      canvas.height = 8;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("no canvas");
      return colours.map(([r, g, b]) => {
        ctx.filter = "none";
        ctx.clearRect(0, 0, 8, 8);
        ctx.filter = filter;
        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        ctx.fillRect(0, 0, 8, 8);
        const [pr = 0, pg = 0, pb = 0] = ctx.getImageData(4, 4, 1, 1).data;
        return [pr, pg, pb] as [number, number, number];
      });
    },
    [filter, colours] as const,
  );
}

/** The page background behind the figures: the nearest ancestor with an opaque background colour. */
const backgroundOf = (page: Page) =>
  page
    .locator("main figure img")
    .first()
    .evaluate((img) => {
      for (let el: Element | null = img; el; el = el.parentElement) {
        const colour = getComputedStyle(el).backgroundColor;
        const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(colour);
        if (m && (m[4] === undefined || Number(m[4]) === 1)) return [Number(m[1]), Number(m[2]), Number(m[3])];
      }
      return [255, 255, 255];
    }) as Promise<Rgb>;

// One test per article: the five articles in one test took 15 s at load 26 with the suite's workers and passed the
// 30 s timeout at load 14-45.
for (const by of ["the system setting", "the theme switch"] as const) {
  for (const path of Object.keys(FIGURES)) {
    test(`figure text on ${path} meets 4.5:1 and lines 3:1 against the page in the theme set by ${by}`, async ({
      page,
    }) => {
      await page.goto(path);
      const systemDark = await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
      let dark = systemDark;
      if (by === "the theme switch") {
        dark = !systemDark;
        // The header's one theme button cycles Auto, Light, Dark; the choice is kept from page to page.
        const wanted = dark ? "dark" : "light";
        for (let press = 0; press < 3; press++) {
          if ((await page.evaluate(() => document.documentElement.dataset.theme)) === wanted) break;
          await page.locator("[data-theme-cycle]").click();
        }
        expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(dark ? "dark" : "light");
      }
      const background = await backgroundOf(page);
      // The sheet is light in the light theme and dark in the dark one, whichever way it was chosen.
      expect(luminance(background) > 0.5, `${path} background`).toBe(!dark);
      // Read every figure in one evaluate and push each figure's colours through its filter in one canvas pass: one
      // round trip per colour batch made about 100 per run over all five articles.
      const imgs = await page
        .locator("main figure img")
        .evaluateAll((els) =>
          els.map((el) => ({ src: el.getAttribute("src") ?? "", filter: getComputedStyle(el).filter })),
        );
      for (const { src, filter } of imgs) {
        expect(filter === "none", `${src} filter in ${dark ? "dark" : "light"}`).toBe(!dark);
        const svg = await (await page.request.get(src)).text();
        const { text, strokes, fills } = svgColours(svg);
        expect(text.length + strokes.length, src).toBeGreaterThan(0);
        const surfaces = [...new Set(fills)].map(hex);
        // A see-through line is checked as drawn on each surface in the figure (and the page), then shown.
        const drawn = strokes.map((stroke) =>
          [...surfaces, [255, 255, 255] as Rgb].map((under) => over(hex(stroke.colour), stroke.opacity, under)),
        );
        const shown = await throughFilter(page, filter, [...text.map(hex), ...drawn.flat()]);
        for (const [i, colour] of shown.slice(0, text.length).entries()) {
          expect(contrast(colour, background), `${src} text ${text[i]} on the page`).toBeGreaterThanOrEqual(4.5);
        }
        let next = text.length;
        for (const [s, stroke] of strokes.entries()) {
          for (const colour of shown.slice(next, next + (drawn[s]?.length ?? 0))) {
            expect(
              contrast(colour, background),
              `${src} line ${stroke.colour} at ${stroke.opacity}`,
            ).toBeGreaterThanOrEqual(3);
          }
          next += drawn[s]?.length ?? 0;
        }
      }
    });
  }
}
