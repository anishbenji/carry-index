import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { CDPSession, Page, Request } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { drawingViews } from "../apps/web/src/drawing-scale.ts";
import type { PageSet } from "../apps/web/src/drawings.ts";
import { buildStatus, modelSummary } from "../apps/web/src/view.ts";
import { readPhotos } from "../packages/pipeline/src/catalogue.ts";
import { BAGS_PAGES } from "./bags-pages.ts";
import { approvedViews, exportedDrawingSets, exportedModels, setPanel } from "./drawing-catalogue.ts";
import { MENU } from "./journal.ts";
import { KEEP_DRAWING } from "./launch.ts";
import { makerAt } from "./makers-pages.ts";
import { ONE_PAGE_LIST } from "./one-page.ts";
import { cardPages, comparisonOf, gotoReady, onlySplit, splitPages, watch } from "./ready.ts";

const LISTING = "/backpacks/uhmwpe";
const COMPARISON = `${LISTING}/compare`;

/**
 * The pages with the list's comparison table: the one-page sample, and the published list's own page for it. The second
 * is there only once the list is split into numbered pages, so its checks skip until then.
 */
const TABLES = [
  [ONE_PAGE_LIST, "", ""],
  [COMPARISON, LISTING, " on the published list's own page"],
] as const;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];

async function bagPaths(page: Page): Promise<string[]> {
  const hrefs = [];
  for (const path of await cardPages(page.request, LISTING)) {
    await page.goto(path);
    hrefs.push(
      ...(await page
        .locator("main ol.cards h3 a")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""))),
    );
  }
  return [...new Set(hrefs)];
}

const MULTI_BUILD_BAG = "/bags/ula-dragonfly-30l";

// One version, so no Versions table, with photos and all four drawings.
const ONE_BUILD_BAG = "/bags/tortuga-superlite-backpack";

const controlsPattern = (name: "controls" | "bag-controls" | "home-controls" | "listing-controls") =>
  new RegExp(`/assets/${name}-[A-Za-z0-9_-]{8}\\.js$`);
const controlsFor = (path: string) =>
  controlsPattern(
    path.startsWith(LISTING) || path === ONE_PAGE_LIST || path === "/backpacks"
      ? "listing-controls"
      : path === "/bags"
        ? "home-controls"
        : path.startsWith("/bags/")
          ? "bag-controls"
          : "controls",
  );

const scriptsOf = (page: Page) =>
  page
    .locator("script")
    .evaluateAll((els) => els.map((el) => ({ src: el.getAttribute("src"), type: el.getAttribute("type") })));

const scriptFilesOf = (page: Page) =>
  page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => new URL(entry.name).pathname)
      .filter((path) => path.endsWith(".js")),
  );

const headingLevels = (page: Page) =>
  page.locator("h1, h2, h3, h4, h5, h6").evaluateAll((hs) => hs.map((h) => Number(h.tagName.slice(1))));

function expectHeadingsInOrder(levels: number[]): void {
  expect(levels[0]).toBe(1);
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  for (let i = 1; i < levels.length; i++) expect(levels[i] ?? 0).toBeLessThanOrEqual((levels[i - 1] ?? 0) + 1);
}

test("the listing and every bag page load with only their boot and control scripts, one h1, headings in order and no console problem", {
  tag: "@once",
}, async ({ page }) => {
  const problems = await watch(page);
  const bags = await bagPaths(page);
  expect(bags.length).toBeGreaterThan(0);
  const titles = new Set<string>();
  const split = await splitPages(page.request, LISTING);
  const islands: Record<string, string> = {
    [LISTING]: "bags",
    ...Object.fromEntries(split.filter((path) => path !== COMPARISON).map((path) => [path, "large-list"])),
    [ONE_PAGE_LIST]: "bags",
  };
  const lists = new Set([LISTING, ...split]);
  for (const path of [...lists, ONE_PAGE_LIST, ...bags]) {
    expect(new URL(path, ONE_PAGE_LIST).pathname).toMatch(
      /^\/(?:backpacks\/uhmwpe(?:\/page\/\d+|\/compare)?|bags\/[a-z0-9]+(?:-[a-z0-9]+)*)$/,
    );
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    const island = islands[path];
    const facets = island ? [expect.stringMatching(new RegExp(`^/assets/${island}-[A-Za-z0-9_-]{8}\\.js$`))] : [];
    await expect
      .poll(() => scriptFilesOf(page), { message: path })
      .toEqual([expect.stringMatching(new RegExp(`^${controlsFor(path).source}`)), ...facets]);
    expect(await scriptsOf(page), path).toEqual([
      { src: null, type: null },
      ...facets.map((src) => ({ src, type: "module" })),
    ]);
    expectHeadingsInOrder(await headingLevels(page));
    titles.add(await page.title());
  }
  expect(titles.size).toBe(bags.length + lists.size);
  expect(problems).toEqual([]);
});

async function recordLcp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { cjLcp: number; cjLcpUrl: string };
    w.cjLcp = 0;
    w.cjLcpUrl = "";
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as LargestContentfulPaint[]) {
        w.cjLcp = entry.startTime;
        w.cjLcpUrl = entry.url;
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
  });
}

async function settleLcp(page: Page): Promise<void> {
  await page.evaluate(async () => {
    if (document.readyState !== "complete") {
      await new Promise((resolve) => addEventListener("load", resolve, { once: true }));
    }
    await document.fonts.ready;
    // Wait a macrotask after rAF so the LCP entry from that paint reaches the observer.
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const inView = (img: HTMLImageElement) => {
      const box = img.getBoundingClientRect();
      return (
        box.width > 0 &&
        box.height > 0 &&
        box.bottom > 0 &&
        box.right > 0 &&
        box.top < innerHeight &&
        box.left < innerWidth
      );
    };
    const w = window as unknown as { cjLcp: number };
    let last = -1;
    for (;;) {
      await Promise.all([...document.images].filter(inView).map((img) => img.decode().catch(() => {})));
      await frame();
      await frame();
      if (w.cjLcp === last && ![...document.images].some((img) => inView(img) && !img.complete)) return;
      last = w.cjLcp;
    }
  });
}

const FONT_FILE = /^\/assets\/[a-z0-9-]+-[A-Za-z0-9_-]{8}\.woff2$/;

interface Started {
  url: string;
  requestId: string;
  loader: string;
  frame: string | undefined;
  wallTime: number;
}

interface FrameTree {
  frame: { id: string; loaderId: string };
  childFrames?: FrameTree[];
}

function watchStarted(cdp: CDPSession): Started[] {
  const started: Started[] = [];
  cdp.on("Network.requestWillBeSent", (event) => {
    started.push({
      url: event.request.url,
      requestId: event.requestId,
      loader: event.loaderId,
      frame: event.frameId,
      wallTime: event.wallTime,
    });
  });
  return started;
}

function loadRequests(started: readonly Started[], tree: FrameTree): Started[] {
  const loaders = new Set<string>();
  const walk = (node: FrameTree): void => {
    loaders.add(node.frame.loaderId);
    for (const child of node.childFrames ?? []) walk(child);
  };
  walk(tree);
  return started.filter(
    (request) =>
      loaders.has(request.loader) && !(request.frame === tree.frame.id && request.requestId === tree.frame.loaderId),
  );
}

const isPageDocument = (page: Page, request: Request): boolean =>
  request.isNavigationRequest() && request.frame() === page.mainFrame();

test.describe("the Slow 4G check's request list", () => {
  // Bypass CSP (default-src 'none') only so this test can mount a real subframe.
  test.use({ bypassCSP: true });

  test("leaves out only the page's own document: an iframe's document is a request like any other", async ({
    page,
  }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    const started = watchStarted(cdp);
    const others: string[] = [];
    page.on("request", (request) => {
      if (!isPageDocument(page, request)) others.push(request.url());
    });
    try {
      await page.goto(LISTING);
      const embed = new URL(`${ONE_BUILD_BAG}`, page.url()).href;
      await page.evaluate(async (src) => {
        const frame = document.createElement("iframe");
        frame.src = src;
        const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
        document.body.append(frame);
        await loaded;
      }, embed);
      const { frameTree } = await cdp.send("Page.getFrameTree");
      expect(frameTree.childFrames, "the iframe is in the frame tree").toHaveLength(1);
      const urls = loadRequests(started, frameTree).map((request) => request.url);
      expect(urls, "the iframe's document").toContain(embed);
      expect(urls, "the page's own document").not.toContain(page.url());
      expect(others, "the iframe's document").toContain(embed);
      expect(others, "the page's own document").not.toContain(page.url());
    } finally {
      await cdp.detach();
    }
  });
});

type EarlyPage = { path: string; images: "none" | "sketches" | "figures" };
const EARLY_PAGES: readonly EarlyPage[] = [
  { path: LISTING, images: "none" },
  { path: "/backpacks", images: "none" },
  { path: "/bags", images: "none" },
  { path: ONE_BUILD_BAG, images: "sketches" },
  { path: "/fabrics/ultra", images: "figures" },
];

async function checkEarlyRequests(page: Page, checked: EarlyPage): Promise<void> {
  await page.goto(LISTING);
  const photos = readPhotos(process.cwd());
  const photoBag = photos.some((photo) => `/bags/${photo.bag}` === ONE_BUILD_BAG) ? undefined : photos[0]?.bag;
  const pages: EarlyPage[] = [
    checked,
    ...(checked.path === ONE_BUILD_BAG && photoBag ? [{ path: `/bags/${photoBag}`, images: checked.images }] : []),
  ];
  const allowedImages = (kind: EarlyPage["images"]) =>
    page.evaluate((kind) => {
      const views = "main .draw :is(.view-front, .view-side) img";
      const selector = { none: "", sketches: views, figures: "main figure > img" }[kind];
      if (selector === "") return [];
      return [...document.querySelectorAll<HTMLImageElement>(selector)]
        .filter((img) => kind === "figures" || img.loading !== "lazy")
        .map((img) => img.src);
    }, kind);
  const expectAllowed = (path: string, kind: EarlyPage["images"], urls: string[]) => {
    const paths = urls.map((url) => new URL(url).pathname);
    if (kind === "none") expect(paths, path).toEqual([]);
    if (kind === "sketches") {
      const views = paths.map((p) => /^\/drawings\/([a-z0-9-]+)\/sketch\/\1-sketch-(front|side)\.svg$/.exec(p));
      expect(
        views.every((view) => view !== null),
        `${path}: only the bag's sketches, ${paths.join(", ")}`,
      ).toBe(true);
      expect(new Set(views.map((view) => view?.[1])).size, `${path}: one bag's sketches`).toBe(1);
      expect(
        views.map((view) => view?.[2]),
        `${path}: its front and side views, in order`,
      ).toEqual(["front", "side"]);
    }
    if (kind === "figures") {
      expect(paths.length, `${path}: the note's figures`).toBeGreaterThan(0);
      for (const p of paths)
        expect(p, `${path}: only the note's figure files`).toMatch(/^\/fabrics\/figures\/[a-z0-9-]+\.svg$/);
    }
  };
  await recordLcp(page);
  const timing = (path: string) =>
    page.evaluate((source) => {
      const re = new RegExp(source);
      return {
        load: performance.getEntriesByType("navigation")[0]?.toJSON().loadEventStart as number,
        paint: performance.getEntriesByName("first-paint")[0]?.startTime ?? 0,
        lcp: (window as unknown as { cjLcp: number }).cjLcp,
        controls: performance.getEntriesByType("resource").find((entry) => re.test(entry.name))?.startTime,
        timeOrigin: performance.timeOrigin,
      };
    }, controlsFor(path).source);
  const origin = new URL(page.url()).origin;
  const sets = exportedDrawingSets();
  const drawingSources = (bag: PageSet | undefined) =>
    [
      ...drawingViews(bag).map(([, drawing]) => drawing),
      ...(bag?.open ?? []),
      ...(bag?.packed ? [bag.packed] : []),
    ].map((drawing) => drawing.src);
  const drawingAddresses = Object.values(sets).flatMap(drawingSources);
  // The browser starts a lazy drawing near the screen early, so a bag page may load its own before the largest paint.
  const ownLazyDrawings = (path: string) =>
    page.evaluate(
      (own) => {
        const views = [...document.querySelectorAll("main .draw :is(.view-front, .view-side) img")];
        return [...document.querySelectorAll<HTMLImageElement>("main figure img")]
          .filter((img) => own.includes(img.getAttribute("src") ?? ""))
          .filter((img) => img.loading === "lazy")
          .filter((img) => img.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
          .filter((img) => views.every((view) => view.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING))
          .map((img) => img.src);
      },
      path.startsWith("/bags/") ? drawingSources(sets[path.slice("/bags/".length)]) : [],
    );
  /** The bag's back and ¾ drawings: which are lazy, which a reader sees and which follow the front and side. */
  const rowDrawings = () =>
    page.evaluate(() => {
      const views = [...document.querySelectorAll("main .draw :is(.view-front, .view-side) img")];
      const row = document.querySelectorAll<HTMLImageElement>("main .draw :is(.view-back, .view-iso) img");
      return [...row].map((img) => ({
        url: img.src,
        loading: img.loading,
        shown: img.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
        afterViews: views.every((view) => view.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING),
      }));
    });
  const refused = (address: string, allowed: string[]) => {
    const url = new URL(address);
    const known = url.search === "" || drawingAddresses.includes(url.pathname + url.search);
    if (url.origin !== origin || !known) return true;
    return !FONT_FILE.test(url.pathname) && !allowed.includes(address);
  };
  for (const { path, images } of pages) {
    await page.goto(path);
    await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
    const fast = await timing(path);
    expect(fast.load, path).toBeGreaterThan(0);
    expect(fast.controls, path).toBeGreaterThanOrEqual(fast.load);
    const before = await allowedImages(images);
    const stray = await page.evaluate(() => {
      const main = document.querySelector("main");
      if (main === null) throw new Error("no <main>");
      const badge = document.createElement("img");
      badge.src = "/badge.svg";
      badge.alt = "";
      const figure = document.createElement("figure");
      const other = document.createElement("img");
      other.src = "/drawings/zz/sketch/zz-sketch-front.svg";
      other.alt = "";
      figure.append(other);
      main.prepend(badge, figure);
      return [badge.src, other.src];
    });
    const [badge, sketch] = stray;
    const after = await allowedImages(images);
    expect(after, path).not.toContain(badge);
    if (images === "figures") {
      expect(after, path).toEqual([sketch, ...before]);
      expect(() => expectAllowed(path, images, after), `${path}: a sketch is no note figure`).toThrow();
    } else {
      expect(after, path).toEqual(before);
      const isOther = (slug: string) => `/bags/${slug}` !== path;
      const otherDrawing = Object.entries(sets).find(([slug, bag]) => isOther(slug) && bag.open)?.[1].open?.[0]?.src;
      const otherPhoto = photos.find((photo) => isOther(photo.bag))?.path;
      if (!otherDrawing || !otherPhoto) throw new Error("no other bag with an open drawing and a photo");
      const planted = await page.evaluate(
        (sources) => {
          const figure = document.createElement("figure");
          const lazy = sources.map((src) => {
            const img = document.createElement("img");
            img.loading = "lazy";
            img.width = 10;
            img.height = 10;
            img.alt = "";
            img.src = src;
            return img;
          });
          // A preload, since the site's Trusted Types policy lets no test set a script's address.
          const script = document.createElement("link");
          script.rel = "modulepreload";
          script.href = "/assets/zz.js";
          figure.append(...lazy, script);
          document.querySelector("main")?.append(figure);
          return [...lazy.map((img) => img.src), script.href];
        },
        [otherDrawing, otherPhoto],
      );
      const allowed = [...(await allowedImages(images)), ...(await ownLazyDrawings(path))];
      expect(
        planted.filter((url) => !refused(url, allowed)),
        `${path}: another bag's drawing, a photo and a script are refused`,
      ).toEqual([]);
    }
    if (images === "sketches") {
      const [src = ""] = drawingSources(sets[path.slice("/bags/".length)]);
      const cases: { name: string; loading?: "eager"; css?: Record<string, string>; before?: string }[] = [
        { name: "meets every condition" },
        { name: "not lazy", loading: "eager" },
        { name: "display none", css: { display: "none" } },
        { name: "visibility hidden", css: { visibility: "hidden" } },
        { name: "opacity 0", css: { opacity: "0" } },
        { name: "before the front view", before: "main .draw .view-front" },
        { name: "before the side view", before: "main .draw .view-side" },
      ];
      const own = (await ownLazyDrawings(path)).length;
      const accepted: string[] = [];
      for (const { name, ...planted } of cases) {
        await page.evaluate(
          ({ src, loading = "lazy", css = {}, before }) => {
            document.querySelector("#planted")?.remove();
            const img = document.createElement("img");
            Object.assign(img, { id: "planted", loading, width: 10, height: 10, alt: "" });
            Object.assign(img.style, css);
            img.setAttribute("src", src);
            if (before) document.querySelector(before)?.before(img);
            else document.querySelector("main > figure:last-child")?.append(img);
            if (!img.isConnected) throw new Error(`nowhere to plant before ${before}`);
          },
          { src, ...planted },
        );
        if ((await ownLazyDrawings(path)).length > own) accepted.push(name);
      }
      expect(accepted, `${path}: the bag's own drawing, one condition broken at a time`).toEqual([
        "meets every condition",
      ]);
      const rowShown = async (css: Record<string, string>) => {
        const views = page.locator("main .draw :is(.view-back, .view-iso)");
        await views.evaluateAll((els, css) => {
          for (const el of els as HTMLElement[]) Object.assign(el.style, css);
        }, css);
        const shown = (await rowDrawings()).map((view) => view.shown);
        await views.evaluateAll((els) => {
          for (const el of els) el.removeAttribute("style");
        });
        return shown;
      };
      expect(await rowShown({}), `${path}: its back and ¾`).toEqual([true, true]);
      for (const css of [{ visibility: "hidden" }, { opacity: "0" }])
        expect(await rowShown(css), `${path}: its back and ¾ with ${JSON.stringify(css)}`).toEqual([false, false]);
    }
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const started = watchStarted(cdp);
  const requested: string[] = [];
  page.on("request", (request) => {
    if (!isPageDocument(page, request)) requested.push(request.url());
  });
  try {
    for (const { path, images } of pages) {
      // Navigate to about:blank first so the previous page cannot start lazy drawings before the next commits.
      await page.goto("about:blank");
      started.length = 0;
      requested.length = 0;
      await page.goto(path);
      await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible({ timeout: 15_000 });
      await settleLcp(page);
      const slow = await timing(path);
      const { frameTree } = await cdp.send("Page.getFrameTree");
      expect(slow.paint, path).toBeGreaterThan(0);
      expect(slow.lcp, path).toBeGreaterThan(0);
      expect(slow.controls, path).toBeGreaterThan(Math.max(slow.paint, slow.lcp));
      const resources = loadRequests(started, frameTree).map((request) => ({
        url: request.url,
        start: request.wallTime * 1000 - slow.timeOrigin,
      }));
      expect(
        requested.filter((url) => !resources.some((entry) => entry.url === url)),
        `${path}: requests the page's session did not report`,
      ).toEqual([]);
      const allowed = await allowedImages(images);
      expectAllowed(path, images, allowed);
      if (images === "sketches") {
        const gallery = await page.evaluate(() => {
          const views = [...document.querySelectorAll("main .draw :is(.view-front, .view-side) img")];
          return [...document.querySelectorAll<HTMLImageElement>("main .media .photos li picture img")].map((img) => ({
            url: img.currentSrc || img.src,
            loading: img.loading,
            afterViews: views.every((view) => view.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING),
          }));
        });
        const own = photos.filter((photo) => `/bags/${photo.bag}` === path).map((photo) => photo.path);
        const lazyViews = await rowDrawings();
        expect(lazyViews, path).toHaveLength(2);
        for (const view of lazyViews) {
          expect(view.loading, view.url).toBe("lazy");
          expect(view.afterViews, view.url).toBe(true);
          if (view.shown) allowed.push(view.url);
        }
        allowed.push(...(await ownLazyDrawings(path)));
        for (const photo of gallery) {
          expect(photo.loading, photo.url).toBe("lazy");
          expect(photo.afterViews, photo.url).toBe(true);
          expect(own, path).toContain(new URL(photo.url).pathname);
          allowed.push(photo.url);
        }
      }
      const early = resources.filter((entry) => entry.start < slow.lcp);
      const unexpected = early
        .filter((entry) => refused(entry.url, allowed))
        .map((entry) => `${entry.url} at ${Math.round(entry.start)} ms, LCP ${Math.round(slow.lcp)} ms`);
      expect(unexpected, `${path}: started before LCP`).toEqual([]);
      expect(early.filter((entry) => FONT_FILE.test(new URL(entry.url).pathname)).length, path).toBeLessThanOrEqual(1);
    }
  } finally {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await cdp.detach();
  }
}

// One test a page, so a busy machine does not push the slow loads past one time limit together.
for (const checked of EARLY_PAGES) {
  test(`nothing but the page, the font and the page's own images starts before the largest paint on Slow 4G, and the controls module comes after it and after the load event (ADR-0051), on ${checked.path}`, {
    tag: "@light",
  }, async ({ page }) => {
    await checkEarlyRequests(page, checked);
  });
}

test("the Slow 4G check reads the final largest paint: a lazy image that paints after the controls replaces the text", async ({
  page,
}) => {
  await page.goto(ONE_BUILD_BAG);
  const front = await page.locator("main .draw .view-front img").first().getAttribute("src");
  const sketch = await page.request.get(front ?? "");
  expect(sketch.status()).toBe(200);
  const body = await sketch.body();
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requested = false;
  await page.route("**/cj-delayed.svg", async (route) => {
    requested = true;
    await gate;
    await route.fulfill({ status: 200, contentType: "image/svg+xml", body });
  });
  await recordLcp(page);
  await page.addInitScript(() => {
    const w = window as unknown as { cjLcp: number; cjTextLcp: number };
    addEventListener("load", async () => {
      await document.fonts.ready;
      while (w.cjLcp === 0) await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      w.cjTextLcp = w.cjLcp;
      const img = document.createElement("img");
      img.loading = "lazy";
      img.alt = "";
      img.src = "/cj-delayed.svg";
      img.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;z-index:9";
      document.body.append(img);
    });
  });
  try {
    await page.goto(LISTING);
    await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
    await expect.poll(() => requested).toBe(true);
    const lcp = () =>
      page.evaluate(() => {
        const w = window as unknown as { cjLcp: number; cjLcpUrl: string; cjTextLcp: number };
        return { time: w.cjLcp, url: w.cjLcpUrl, text: w.cjTextLcp };
      });
    const early = await lcp();
    expect(early.url, "the text is the largest paint while the image is held").toBe("");
    expect(early.time).toBeGreaterThan(0);
    expect(early.time, "the largest paint the image was added after").toBe(early.text);
    const settled = settleLcp(page);
    let done = false;
    void settled.then(() => {
      done = true;
    });
    await page.evaluate(async () => {
      for (let i = 0; i < 10; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(done, "settled before the image in view arrived").toBe(false);
    release();
    await settled;
    const final = await lcp();
    expect(new URL(final.url).pathname).toBe("/cj-delayed.svg");
    expect(final.time).toBeGreaterThan(early.time);
    const start = await page.evaluate(
      () => performance.getEntriesByType("resource").find((entry) => entry.name.endsWith("/cj-delayed.svg"))?.startTime,
    );
    expect(start).toBeGreaterThan(early.time);
    expect(start).toBeLessThan(final.time);
  } finally {
    release();
  }
});

test("a stalled sketch does not hold the controls back, and their module still comes after the first paint", {
  tag: "@light",
}, async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held: string | undefined;
  await page.route(/\/drawings\/.*\.svg\?v=[0-9a-f]{6}$/, async (route) => {
    if (held === undefined) {
      held = route.request().url();
      await gate;
    }
    await route.continue();
  });
  const finished: string[] = [];
  page.on("requestfinished", (request) => finished.push(request.url()));
  const controls = page.waitForRequest(controlsPattern("bag-controls"));
  try {
    await page.goto(ONE_BUILD_BAG, { waitUntil: "domcontentloaded" });
    await controls;
    expect(held, "a sketch was held back").toBeDefined();
    expect(finished).not.toContain(held);
    await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
    const seen = await page.evaluate(() => ({
      state: document.readyState,
      paint: performance.getEntriesByName("first-paint")[0]?.startTime ?? 0,
      controls: performance.getEntriesByType("resource").find((entry) => /\/assets\/bag-controls-/.test(entry.name))
        ?.startTime,
    }));
    expect(seen.state, "the load event has not fired").toBe("interactive");
    expect(seen.paint).toBeGreaterThan(0);
    expect(seen.controls).toBeGreaterThan(seen.paint);
  } finally {
    release();
  }
});

for (const [path, list, where] of TABLES) {
  test(`a page opened hidden requests the controls module before it is shown${where}`, { tag: "@once" }, async ({
    page,
    request,
  }) => {
    if (list) await onlySplit(request, list);
    await page.addInitScript(() => {
      const real = window.requestAnimationFrame.bind(window);
      const frames: FrameRequestCallback[] = [];
      let hidden = true;
      Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => hidden });
      window.requestAnimationFrame = (callback) => (hidden ? frames.push(callback) : real(callback));
      (window as unknown as { cjShow: () => void }).cjShow = () => {
        hidden = false;
        for (const callback of frames.splice(0)) real(callback);
        document.dispatchEvent(new Event("visibilitychange"));
      };
    });
    const controls = page.waitForRequest(controlsPattern("listing-controls"));
    await page.goto(path);
    await controls;
    expect(await page.evaluate(() => document.hidden)).toBe(true);
    await page.evaluate(() => (window as unknown as { cjShow: () => void }).cjShow());
    await expect(page.locator('[data-controls="listing"]').first()).toBeVisible();
    await page.locator("#table .sort-btn").first().focus();
    await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
  });
}

test("a bag page with several builds tables them, each by its fabric style, and links back to the listing", {
  tag: "@once",
}, async ({ page }) => {
  const styles = (build: Build) => build.shellFabrics.map((fabric) => fabric.style);
  const bag = exportedModels().find(
    (model) =>
      model.category === "backpack" &&
      model.builds.every((build) => styles(build).length > 0) &&
      new Set(model.builds.map((build) => styles(build).join())).size > 1,
  );
  if (!bag) throw new Error("No backpack has versions in different fabrics");
  await page.goto(`/bags/${bag.slug}`);
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator(".hero .lede")).toContainText(new RegExp(`\\b${bag.builds.length} versions\\b`));
  await expect(page.locator("tbody tr")).toHaveCount(bag.builds.length);
  await expect(page.locator("thead th")).toHaveText(["Version", "Weight", "Volume", "Fabric", "g/LL/lb", "Price"]);
  const rows = await page.locator("tbody tr").evaluateAll((trs) =>
    trs.map((tr) => {
      const name = tr.querySelector("th")?.cloneNode(true) as HTMLElement;
      // The name the maker sells the version under, then its status; either may be missing.
      const notes = [...name.querySelectorAll(".version-alias")];
      for (const note of notes) note.remove();
      return {
        name: name.textContent?.trim(),
        notes: notes.map((note) => note.textContent?.trim()),
        fabric: tr.querySelector("td:nth-child(4)")?.textContent?.trim(),
      };
    }),
  );
  // Assert booleans so a failure in public CI logs never prints rendered catalogue text.
  for (const build of bag.builds) {
    const row = rows.filter(({ name }) => name === versionLabel(build));
    expect(
      row.length === 1 && row[0]?.fabric === [...new Set(styles(build))].join(" · "),
      `${build.slug} has one Versions row, which names its fabric style`,
    ).toBe(true);
    const soldAs = build.name !== bag.name && build.name !== versionLabel(build);
    const firstSoldSo = modelSummary(bag).versions.find(({ name }) => name === build.name) === build;
    const notes = [soldAs && firstSoldSo && `Sold as ${build.name}`, buildStatus(build)].filter(Boolean);
    const shown = row[0]?.notes.join() === notes.join();
    expect(shown, `${build.slug} shows the name it sells under, then its status, each once`).toBe(true);
  }
  await page.getByRole("link", { name: "All backpacks" }).click();
  await expect(page).toHaveURL("/backpacks");
});

type Model = ReturnType<typeof exportedModels>[number];
type Build = Model["builds"][number];
const versionLabel = (build: Build) => build.shortName ?? build.name;

const figure = (text: string | null) => Number(text?.replace(/[^\d.]/g, ""));
const dollars = (build: Build) => (build.listPrice?.currency === "USD" ? build.listPrice.amount : undefined);

const choose = (page: Page, build: Build) =>
  page.getByRole("radio", { name: versionLabel(build), exact: true }).check();

/** Switches between two versions that differ in price, maker link and weight. With scripts, the page says each choice. */
async function expectSwitch(page: Page, spoken: boolean) {
  const sourced = (build: Build) => build.weightSource && build.priceSource && build.productUrl && dollars(build);
  const pair = exportedModels()
    .flatMap(({ slug, builds }) =>
      builds.filter(sourced).flatMap((a) => builds.filter(sourced).map((b) => ({ slug, a, b }))),
    )
    .find(({ a, b }) => dollars(a) !== dollars(b) && a.productUrl !== b.productUrl && a.weightGrams !== b.weightGrams);
  if (!pair) throw new Error("No bag has two versions that differ in price, maker link and weight");
  await page.goto(`/bags/${pair.slug}`);
  if (spoken) await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  const card = page.locator(".spec-sheet .card");
  // The status speaks on a change, so start from the second version, whichever one the page opened on.
  await choose(page, pair.b);
  for (const build of [pair.a, pair.b]) {
    await choose(page, build);
    await expect(card.locator(".buy:visible")).toHaveCount(1);
    await expect(card.locator(".card-info > .bp:visible")).toHaveCount(1);
    const weight = await card.locator(".card-info > .bp:visible .specs [data-g]").first().textContent();
    const price = await card.locator(".price:visible").textContent();
    const link = await card.locator(".buy:visible a").getAttribute("href");
    expect(figure(price) === dollars(build), `the price is ${build.slug}'s`).toBe(true);
    expect(link === build.productUrl, `the maker link is ${build.slug}'s`).toBe(true);
    expect(figure(weight) === build.weightGrams, `the weight is ${build.slug}'s`).toBe(true);
    if (!spoken) continue;
    const said = (await page.locator("[data-bsw-status]").textContent()) ?? "";
    expect(said.includes(`${versionLabel(build)} weighs ${weight}. List price ${price}.`), "the status line").toBe(
      true,
    );
  }
}

test("a bag page's version switch changes the price, maker link and specs, and says the version chosen", {
  tag: "@light",
}, async ({ page }) => {
  await expectSwitch(page, true);
});

/** The note each fabric family's names link to on a bag page, written out; a family not here has no link. */
const FABRIC_NOTES: Readonly<Record<string, string>> = {
  ULTRA: "/fabrics/ultra",
  "ULTRA X": "/fabrics/ultra",
  "ULTRA TX": "/fabrics/ultra",
  ALUULA: "/fabrics/graflyte",
  "Dyneema Composite": "/fabrics/dcf",
  "X-Pac": "/fabrics/x-pac",
  ECOPAK: "/fabrics/ecopak",
  nylon: "/fabrics/nylon",
  canvas: "/fabrics/canvas",
  polyester: "/fabrics/polyester",
  Axodyne: "/fabrics/uhmwpe#house",
  Ultradyne: "/fabrics/uhmwpe#house",
};

/**
 * Each nylon a maker calls its own, by how its name starts, and the maker's section it links to, which `makerAt` finds
 * on the numbered page it is on.
 */
const MAKER_NYLONS: readonly (readonly [RegExp, string])[] = [
  [/^Axoflux/, "/fabrics/nylon-makers#alpaka"],
  [/^(?:Baida Nylon|Element Coated|Coated Baida|Dura Lite|Nova Nylon)/, "/fabrics/nylon-makers#bellroy"],
  [/^EMBERTEX/, "/fabrics/nylon-makers#black-ember"],
  [
    /^(?:840D ballistic nylon 6|420D high-tenacity nylon|210D high-tenacity nylon 6,6)/,
    "/fabrics/nylon-makers#evergoods",
  ],
  [/^CarbonLite/, "/fabrics/nylon-makers#fyro"],
  [/^Urban Ripstop/, "/fabrics/nylon-makers#moment"],
  [/^NEO Shield/, "/fabrics/nylon-makers#niid"],
  [/^NanoTough/, "/fabrics/nylon-makers#osprey"],
  [/^(?:Versa|Mono) Shell/, "/fabrics/nylon-makers#peak-design"],
  [/^(?:Baby Ballistic|MANDARIN)/, "/fabrics/nylon-makers#pioneer-carry"],
  [/^(?:Vinta 400D|900D) nylon$/, "/fabrics/nylon-makers#piorama"],
  [/^Everlast Nylon/, "/fabrics/nylon-makers#scarters"],
];

/** The same for polyester. */
const MAKER_POLYESTERS: readonly (readonly [RegExp, string])[] = [
  [/^Axoflux/, "/fabrics/polyester-makers#alpaka"],
  [/^(?:Canva Weave|Dura Polyester|Recycled Dura Weave)/, "/fabrics/polyester-makers#bellroy"],
  [/^G-1000/, "/fabrics/polyester-makers#fj-llr-ven"],
  [/^Picton/, "/fabrics/polyester-makers#minaal"],
  [/^NEO Shield/, "/fabrics/polyester-makers#niid"],
  [/^[39]00D recycled polyester ripstop with TPU laminate$/, "/fabrics/polyester-makers#patagonia"],
  [/^FortiWeave/, "/fabrics/polyester-makers#troubadour"],
];
const MAKER_FABRICS = new Map([
  ["nylon", MAKER_NYLONS],
  ["polyester", MAKER_POLYESTERS],
]);

/** The one shell fabric of a version made in one, and the note it links to. */
function soleFabric({ slug }: Model, { shellFabrics, secondaryFabrics, baseFabric }: Build) {
  const [fabric, second] = shellFabrics;
  if (!fabric || second || secondaryFabrics || baseFabric) return;
  const own = MAKER_FABRICS.get(fabric.family)?.find(([name]) => name.test(fabric.style));
  return { style: fabric.style, note: own ? makerAt(own[1], slug) : FABRIC_NOTES[fabric.family] };
}

for (const javaScriptEnabled of [true, false]) {
  test(`a bag page's fabric links to its own note as the version changes, with scripts=${javaScriptEnabled}`, {
    tag: "@light",
  }, async ({ browser, baseURL, viewport }) => {
    // The bags whose versions differ most in where their fabric links, one of them to nowhere if there is such a bag.
    const bags = exportedModels().filter(
      (bag) => bag.builds.length > 1 && bag.builds.every((build) => soleFabric(bag, build)),
    );
    const notes = (bag: Model) => new Set(bag.builds.map((build) => soleFabric(bag, build)?.note));
    const [most] = bags.toSorted((a, b) => notes(b).size - notes(a).size);
    if (!most || notes(most).size < 2) throw new Error("No bag has versions whose fabrics have different notes");
    const unlinked = bags.find((bag) => notes(bag).size > 1 && notes(bag).has(undefined));
    const context = await browser.newContext({ javaScriptEnabled, viewport, ...(baseURL ? { baseURL } : {}) });
    try {
      const page = await context.newPage();
      for (const bag of new Set([most, unlinked ?? most])) {
        await page.goto(`/bags/${bag.slug}`);
        // Back to the first version at the end, so a name with no link is also followed by one that has it.
        for (const build of [...bag.builds, ...bag.builds.slice(0, 1)]) {
          await choose(page, build);
          const { style, note } = soleFabric(bag, build) ?? {};
          const cell = page
            .locator(".specs > div:visible", { has: page.locator("dt", { hasText: /^Fabric$/ }) })
            .locator("dd");
          await expect(cell).toHaveText(style ?? "");
          await expect(cell.locator("a")).toHaveCount(note ? 1 : 0);
          if (note) await expect(cell.locator("a")).toHaveAttribute("href", note);
        }
      }
    } finally {
      await context.close();
    }
  });
}

test("every fabric name linked on a bag page goes to a note the site has, at a section it has", {
  tag: "@once",
}, async ({ page, request }) => {
  const hrefs = new Set<string>();
  for (const { slug } of exportedModels()) {
    const html = await (await request.get(`/bags/${slug}`)).text();
    const cells = [...html.matchAll(/<dt>Fabric<\/dt><dd>(.*?)<\/dd>/g)].map(([cell]) => cell);
    expect(cells.length, slug).toBeGreaterThan(0);
    for (const [, href = ""] of cells.join("").matchAll(/<a href="([^"]*)"/g)) hrefs.add(href);
  }
  expect(hrefs.size).toBeGreaterThan(0);
  for (const href of hrefs) {
    // Two sections of one page in a row load it once, and the second goto has no response to read a status from.
    expect((await request.get(href)).status(), href).toBe(200);
    await page.goto(href);
    const { hash } = new URL(page.url());
    if (hash) await expect(page.locator(hash), href).toHaveCount(1);
  }
});

/** The headings and the number of points a bag page's reviews show for a version. */
function pointsOf({ claims, makerSays }: Model, build: Build) {
  const count = (lines: readonly { appliesTo?: string[] | undefined }[]) =>
    lines.filter((line) => !line.appliesTo || line.appliesTo.includes(build.slug)).length;
  const counts = [
    ["For", count(claims.for)],
    ["Against", count(claims.against)],
    ["Notes", count(claims.notes)],
    ["Maker says", count(makerSays)],
  ] as const;
  return {
    headings: counts.flatMap(([heading, n]) => (n > 0 ? [heading] : [])),
    points: counts.reduce((sum, [, n]) => sum + n, 0),
  };
}

async function expectPoints(page: Page, bag: Model, build: Build) {
  const { headings, points } = pointsOf(bag, build);
  const shown = await page.locator("#reviews h4:visible").allTextContents();
  // The maker's statements for one version and for all of them are separate lists under the same heading.
  expect(shown.filter((heading, i) => heading !== "Maker says" || shown.indexOf(heading) === i)).toEqual(headings);
  const items = page.locator("#reviews .claims li:visible");
  await expect(items).toHaveCount(points);
  for (const point of await items.all()) await expect(point.locator(".sup a").first()).toBeVisible();
}

test("a bag page's switches, points and sources work without scripts", { tag: "@light" }, async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
  try {
    const page = await context.newPage();
    const reviewed = exportedModels().find(
      ({ builds, claims }) =>
        builds.length > 1 &&
        claims.against.length > 0 &&
        claims.for.some((line) => !line.appliesTo) &&
        [...claims.for, ...claims.against].some((line) => line.appliesTo && line.appliesTo.length < builds.length),
    );
    if (!reviewed) throw new Error("No bag has points for and against, some on only some of its versions");
    await page.goto(`/bags/${reviewed.slug}#reviews`);
    await expect(page.locator("#reviews")).toBeInViewport();
    for (const build of reviewed.builds) {
      await choose(page, build);
      await expectPoints(page, reviewed, build);
      expect(await page.locator(".bag-refs .refs a:visible").count()).toBeGreaterThan(0);
    }
    await expectSwitch(page, false);
    const drawn = exportedModels().find(
      (model) => model.category === "backpack" && !setPanel(model.slug) && approvedViews(model.slug).length === 4,
    );
    if (!drawn) throw new Error("No backpack has four approved drawings");
    await page.goto(`/bags/${drawn.slug}`);
    const views = page.locator(".draw .dviews .vw");
    await expect(views).toHaveCount(4);
    for (const view of await views.all()) {
      await view.scrollIntoViewIfNeeded();
      await expect(view.locator("img")).toBeInViewport({ ratio: 0.9 });
    }
  } finally {
    await context.close();
  }
});

test("/ serves the home page with its own canonical and sitemap entry", { tag: "@once" }, async ({ page }) => {
  const response = await page.request.get("/", { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  await page.goto("/");
  expect(new URL(page.url()).pathname).toBe("/");
  await expect(page.locator("h1")).toHaveText("A carry nerd’s journal");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://carryjournal.com/");
  const sitemap = await page.request.get("/sitemap.xml");
  expect(await sitemap.text()).toContain("<loc>https://carryjournal.com/</loc>");
});

test("an unknown address gets the 404 page with status 404", { tag: "@light" }, async ({ page }) => {
  const response = await page.goto("/bags/no-such-bag");
  expect(response?.status()).toBe(404);
  await expect(page.locator("h1")).toHaveText("Page not found");
  await expect(page.locator('main a[href="/backpacks"]')).toBeVisible();
});

test("a page address with a trailing slash redirects to the one without", { tag: "@once" }, async ({ page }) => {
  for (const path of [LISTING, ONE_BUILD_BAG]) {
    const response = await page.goto(`${path}/`);
    expect(response?.status(), path).toBe(200);
    expect(new URL(page.url()).pathname).toBe(path);
  }
});

test("every page sends the security headers, with a hash-only CSP", { tag: "@once" }, async ({ page }) => {
  // The numbered pages of /bags have the boot snippet of the home page, and one that asks for their other pages.
  const numbered = BAGS_PAGES.length > 1;
  const site = { csp: "", scriptHashes: numbered ? 4 : 3, used: new Set<string>() };
  const bags = { csp: "", scriptHashes: numbered ? 4 : 2, used: new Set<string>() };
  const paths = [
    ...["/", "/learn", LISTING, "/fabrics/ultra", "/no-such-page", ONE_BUILD_BAG, "/bags/no-such-bag"],
    ...BAGS_PAGES,
  ];
  for (const path of paths) {
    const response = await page.request.get(path);
    const headers = response.headers();
    const csp = headers["content-security-policy"] ?? "";
    const policy = path.startsWith("/bags/") ? bags : site;
    policy.csp ||= csp;
    expect(csp, `${path} has the policy of its section`).toBe(policy.csp);
    const directives = new Map(
      csp.split(";").map((part) => {
        const [name = "", ...sources] = part.trim().split(/\s+/);
        return [name, sources] as const;
      }),
    );
    expect(directives.get("default-src")).toEqual(["'none'"]);
    expect(directives.get("connect-src")).toEqual(["'self'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'none'"]);
    expect(directives.get("require-trusted-types-for")).toEqual(["'script'"]);
    expect(directives.get("trusted-types")).toEqual(["'none'"]);
    const scriptSources = directives.get("script-src") ?? [];
    expect(scriptSources, "script-src").toHaveLength(1 + policy.scriptHashes);
    expect(scriptSources[0], "script-src").toBe("'self'");
    for (const source of scriptSources.slice(1))
      expect(source, "script-src").toMatch(/^'sha256-[A-Za-z0-9+/]+={0,2}'$/);
    const inline: string[] = [];
    const body = await response.text();
    for (let at = body.indexOf("<script>"); at >= 0; at = body.indexOf("<script>", at + 1)) {
      const end = body.indexOf("</script>", at);
      if (end < 0) break;
      inline.push(body.slice(at + "<script>".length, end));
    }
    expect(inline, path).toHaveLength(1);
    const early = /<script data-build="[^"]+" data-early="[^"]*">([^<]*)<\/script>/.exec(body)?.[1];
    expect(early !== undefined, path).toBe(numbered && BAGS_PAGES.includes(path));
    for (const script of [...inline, ...(early ? [early] : [])]) {
      const own = `'sha256-${createHash("sha256").update(script, "utf8").digest("base64")}'`;
      expect(scriptSources.slice(1), path).toContain(own);
      policy.used.add(own);
    }
    for (const name of ["style-src"]) {
      const sources = directives.get(name) ?? [];
      expect(sources.length, name).toBeGreaterThan(0);
      expect(new Set(sources).size, `${name} names no source twice`).toBe(sources.length);
      for (const source of sources) expect(source, name).toMatch(/^(?:'none'|'sha256-[A-Za-z0-9+/]+={0,2}')$/);
    }
    expect(csp).not.toMatch(/unsafe|\*|https?:/);
    expect(headers["strict-transport-security"]).toBe("max-age=31536000; includeSubDomains");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(headers["permissions-policy"]).toContain("camera=()");
  }
  expect(bags.csp).not.toBe(site.csp);
  // As many different scripts seen as the policy names, so it names none twice and none that no page has.
  for (const { scriptHashes, used } of [site, bags]) expect(used.size).toBe(scriptHashes);
});

test("the icons are served with their content types and the security headers, and each page links all three", {
  tag: "@once",
}, async ({ page }) => {
  for (const [path, type] of [
    ["/favicon.svg", "image/svg+xml"],
    ["/favicon.ico", "image/vnd.microsoft.icon"],
    ["/apple-touch-icon.png", "image/png"],
  ] as const) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"]?.split(";")[0], path).toBe(type);
    expect(response.headers()["x-content-type-options"], path).toBe("nosniff");
  }
  await page.goto(LISTING);
  const icons = page.locator('head link[rel="icon"]');
  await expect(icons).toHaveCount(2);
  await expect(icons.nth(0)).toHaveAttribute("href", "/favicon.ico");
  await expect(icons.nth(0)).toHaveAttribute("sizes", "32x32");
  await expect(icons.nth(1)).toHaveAttribute("href", "/favicon.svg");
  await expect(icons.nth(1)).toHaveAttribute("type", "image/svg+xml");
  await expect(icons.nth(1)).toHaveAttribute("sizes", "any");
  await expect(page.locator('head link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/apple-touch-icon.png");
});

// Disable content-visibility via adoptedStyleSheets (CSP blocks <style>) so axe measures real card boxes.
async function layOutEverything(page: Page): Promise<void> {
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("* { content-visibility: visible !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
}

// The published list's own pages once it is split. Every list past CARDS_IN_HTML bags has at least these three.
const SPLIT = [LISTING, `${LISTING}/page/2`, COMPARISON];

for (const path of [ONE_PAGE_LIST, ...SPLIT, ONE_BUILD_BAG, MULTI_BUILD_BAG, "/no-such-page"]) {
  test(`axe finds no WCAG 2.2 AA or best-practice violation on the ${path} template`, async ({ page, request }) => {
    if (SPLIT.includes(path)) await onlySplit(request, LISTING);
    // Listing axe run (~3,200 elements) takes 11-17 s under parallel workers; needs slow timeout.
    if (path === ONE_PAGE_LIST || path === LISTING) test.slow();
    await gotoReady(page, path);
    await layOutEverything(page);
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(
      results.violations.map((v) => `${path} ${v.id}: ${v.nodes.length}`),
      path,
    ).toEqual([]);
  });
}

for (const [path, width] of [
  ...[ONE_PAGE_LIST, ...SPLIT].flatMap((path) => ["the project's", 320, 768].map((width) => [path, width] as const)),
  ["/backpacks", "the project's"],
] as const) {
  const name = typeof width === "number" ? `${width}px` : "the project's";
  test(`axe finds no violation on ${path} as Lighthouse sees it at ${name} width, with the cards below the fold not laid out`, async ({
    page,
    request,
  }) => {
    if (SPLIT.includes(path)) await onlySplit(request, LISTING);
    test.slow();
    const viewport = page.viewportSize();
    const px = typeof width === "number" ? width : (viewport?.width ?? 1280);
    await page.setViewportSize({ width: px, height: viewport?.height ?? 800 });
    await gotoReady(page, path);
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(
      results.violations.map((v) => `${px}px ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
    ).toEqual([]);
  });
}

async function expectKeyboardWalk(page: Page, path: string): Promise<string[]> {
  await gotoReady(page, path);
  // A split list's script adds its filter controls. Page 2 can be short enough for a fast walk to pass their place first.
  if (await page.locator("[data-other]").count()) await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
  // The chart adds its bag picker as it comes near. Load it first, or a fast walk passes the place before it exists.
  const plot = page.locator("#vplot");
  if (await plot.count()) {
    await plot.scrollIntoViewIfNeeded();
    await expect(plot.locator("select")).toBeVisible();
    await page.evaluate(() => scrollTo(0, 0));
  }
  const focusables = (full: boolean) =>
    page.evaluate((full) => {
      const idOf = (el: Element) =>
        el.getAttribute("href") ??
        (el.matches("[tabindex='0']")
          ? `tabindex:${el.className}`
          : el instanceof HTMLInputElement
            ? `INPUT:${el.name || el.type}:${el.value}`
            : `${el.tagName}:${el.id || el.textContent}`);
      const ids = [
        ...document.querySelectorAll(
          "a[href], [tabindex='0'], button, select, input:not([type='radio']), input[type='radio']:checked",
        ),
      ]
        .filter((el) => el.checkVisibility({ checkVisibilityCSS: true }))
        .map(idOf);
      const active = document.activeElement;
      const focused =
        !active || active === document.body
          ? null
          : {
              id: idOf(active),
              ring:
                getComputedStyle(active).outlineStyle !== "none" &&
                Number.parseFloat(getComputedStyle(active).outlineWidth) >= 2,
              inListingControls: active.closest("[data-controls='listing']") != null,
            };
      return { count: ids.length, ids: full ? ids : [], focused };
    }, full);
  let expectedCount = (await focusables(false)).count;
  const reached: string[] = [];
  for (let i = 0; i < expectedCount; i++) {
    await page.keyboard.press("Tab");
    let { count, focused } = await focusables(false);
    expect(focused?.ring, `${path}: focus ring on ${focused?.id}`).toBe(true);
    reached.push(focused?.id ?? "");
    // Wait for the listing island to mount before tabbing on, or the walk passes sort buttons before they exist.
    if (focused?.inListingControls) {
      await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
      ({ count } = await focusables(false));
    }
    expectedCount = count;
  }
  const expected = (await focusables(true)).ids;
  expect(reached[0], `${path}: first tab stop`).toBe("#main");
  expect(reached, path).toEqual(expected);
  return reached;
}

test("the keyboard reaches every link and revealed control in page order on the listing, with a visible focus ring", {
  tag: "@light",
}, async ({ page }) => {
  // ~555 sequential Tab presses take 18-30 s under heavy load; needs slow timeout.
  test.slow();
  await expectKeyboardWalk(page, ONE_PAGE_LIST);
});

for (const path of SPLIT) {
  test(`the keyboard reaches every link and revealed control in page order on ${path}, with a visible focus ring`, {
    tag: "@light",
  }, async ({ page, request }) => {
    await onlySplit(request, LISTING);
    test.slow();
    await expectKeyboardWalk(page, path);
  });
}

test("the keyboard reaches every link and revealed control in page order on a bag page, with a visible focus ring", {
  tag: "@light",
}, async ({ page }) => {
  const reached = await expectKeyboardWalk(page, ONE_BUILD_BAG);
  expect(reached).not.toContain("tabindex:table-wrap");
});

const buildsTableScrolls = (page: Page) =>
  page.locator(".builds-sec .table-wrap").evaluate((box) => box.scrollWidth > box.clientWidth);

test("the keyboard stops on the Versions table where a narrow screen makes it scroll, with a visible focus ring", {
  tag: "@phone-light",
}, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const reached = await expectKeyboardWalk(page, MULTI_BUILD_BAG);
  expect(await buildsTableScrolls(page), "the Versions table scrolls at 375 px").toBe(true);
  expect(reached).toContain("tabindex:table-wrap");
});

test("the keyboard skips the Versions table where it fits, as there is nothing to scroll", { tag: "@once" }, async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const reached = await expectKeyboardWalk(page, MULTI_BUILD_BAG);
  expect(await buildsTableScrolls(page), "the Versions table fits at 1280 px").toBe(false);
  expect(reached).not.toContain("tabindex:table-wrap");
});

test("the first Tab shows the skip link, which moves focus and the scroll to the main content", {
  tag: "@light",
}, async ({ page }) => {
  for (const path of [LISTING, ONE_BUILD_BAG, "/fabrics/ultra"]) {
    await page.goto(path);
    const skip = page.getByRole("link", { name: "Skip to content" });
    expect((await skip.boundingBox())?.width ?? 0, `${path}: hidden until focused`).toBeLessThanOrEqual(1);
    await page.keyboard.press("Tab");
    await expect(skip, path).toBeFocused();
    await expect(skip, path).toBeInViewport({ ratio: 1 });
    const shown = await skip.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        height: box.height,
        clip: style.clipPath,
        ring: style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2,
        onTop: document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el,
      };
    });
    expect(shown.height, path).toBeGreaterThanOrEqual(24);
    expect(shown, path).toMatchObject({ clip: "none", ring: true, onTop: true });
    await page.keyboard.press("Enter");
    const target = page.locator(path.startsWith("/fabrics/") ? "main .sheet-nav + #main" : "main > #main:first-child");
    await expect(target, path).toBeFocused();
    const ringed = await target.evaluate((el) => {
      const style = getComputedStyle(el);
      return style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2;
    });
    expect(ringed, `${path}: focus ring on the target`).toBe(true);
    expect(new URL(page.url()).hash, path).toBe("#main");
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const top = document.getElementById("main")?.getBoundingClientRect().top ?? Number.NaN;
            const root = document.documentElement;
            return Math.abs(top) < 2 || (scrollY > 0 && scrollY >= root.scrollHeight - root.clientHeight - 1);
          }),
        { message: path },
      )
      .toBe(true);
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => {
        const focused = document.activeElement;
        return focused?.closest("main") != null && focused.closest("nav.sheet-nav") == null;
      }),
      path,
    ).toBe(true);
  }
});

for (const [path, list, where] of TABLES) {
  test(`after a click on text inside main, Tab carries on from there, not from the top of main${where}`, {
    tag: "@light",
  }, async ({ page, request }) => {
    if (list) await onlySplit(request, list);
    await gotoReady(page, path);
    const heading = page.getByRole("heading", { name: "Full comparison table" });
    await heading.click();
    await page.keyboard.press("Tab");
    const where = await heading.evaluate((el) => {
      const focused = document.activeElement;
      if (!focused || focused === document.body) return "nothing";
      if (focused.closest(".hero")) return "the hero";
      return el.compareDocumentPosition(focused) & Node.DOCUMENT_POSITION_FOLLOWING ? "after the heading" : "before it";
    });
    expect(where).toBe("after the heading");
  });
}

test("the listing's jump nav links to its five sections, and each exists", { tag: "@once" }, async ({ page }) => {
  const nav = page.getByRole("navigation", { name: "Jump to a section or backpack" });
  for (const path of [ONE_PAGE_LIST, ...(await splitPages(page.request, LISTING))]) {
    // The comparison's own page has that one section and no jump nav.
    if (path === COMPARISON) continue;
    for (const [name, id] of [
      ["Chart", "map"],
      ["Specs and reviews", "packs"],
      ["Fabrics", "fabric"],
      ["Comparison table", "table"],
      ["References", "about"],
    ] as const) {
      await page.goto(path);
      const away = path !== ONE_PAGE_LIST && id === "table";
      const link = nav.getByRole("link", { name, exact: true });
      await expect(link, path).toHaveAttribute("href", away ? COMPARISON : `#${id}`);
      if (away) await link.click();
      await expect(page.locator(`main section#${id}`), path).toHaveCount(1);
    }
  }
});

for (const [path, list, where] of TABLES) {
  test(`the listing island loads only after interaction, and only on the listing${where}`, { tag: "@once" }, async ({
    page,
    request,
  }) => {
    if (list) await onlySplit(request, list);
    const requested: string[] = [];
    page.on("request", (request) => requested.push(new URL(request.url()).pathname));
    await page.goto(ONE_BUILD_BAG);
    await page.locator("main").click({ position: { x: 1, y: 1 } });
    await page.goto(path);
    // Time for a wrongly eager request to show.
    await page.waitForTimeout(500);
    expect(requested.filter((p) => /^\/assets\/listing-[A-Za-z0-9_-]{8}\.js$/.test(p))).toEqual([]);
    await page.locator("#table .sort-btn").first().focus();
    await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
    expect(requested.filter((p) => /^\/assets\/listing-[A-Za-z0-9_-]{8}\.js$/.test(p))).toHaveLength(1);
  });
}

test("no page scrolls sideways at 320 px wide at 100% or 200% text size (N12)", { tag: "@phone-light" }, async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "the browser's text size is set through the Chromium DevTools protocol");
  const bags = await bagPaths(page);
  await page.setViewportSize({ width: 320, height: 640 });
  const cdp = await page.context().newCDPSession(page);
  const lists = new Set([LISTING, ...(await splitPages(page.request, LISTING)), ONE_PAGE_LIST]);
  for (const path of [...lists, ...bags, "/no-such-page"]) {
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
    await gotoReady(page, path);
    const enlarged = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      rootFont: getComputedStyle(document.documentElement).fontSize,
    }));
    expect(enlarged.rootFont, `${path} 200%`).toBe("32px");
    expect(enlarged.width, `${path} 200%`).toBeLessThanOrEqual(320);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16 } });
    const normal = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      rootFont: getComputedStyle(document.documentElement).fontSize,
    }));
    expect(normal.rootFont, `${path} 100%`).toBe("16px");
    expect(normal.width, `${path} 100%`).toBeLessThanOrEqual(320);
  }
});

for (const [path, list, where] of TABLES) {
  test(`on a phone the weight column shows beside the model column, and the header row stays in view${where}`, {
    tag: "@phone-light",
  }, async ({ page, request }) => {
    if (list) await onlySplit(request, list);
    await page.setViewportSize({ width: 375, height: 740 });
    await gotoReady(page, path);
    const table = page.locator(".table-scroll");
    await table.scrollIntoViewIfNeeded();
    const header = () =>
      table.evaluate((box) => {
        const frame = box.getBoundingClientRect();
        const cell = (key: string) => {
          const el = box.querySelector(`thead th[data-sort-key="${key}"]`);
          if (!el) throw new Error(`no ${key} column`);
          const r = el.getBoundingClientRect();
          const painted = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return {
            left: r.left - frame.left,
            right: r.right - frame.left,
            top: r.top - frame.top,
            onTop: el.contains(painted),
          };
        };
        return {
          width: box.clientWidth,
          height: box.clientHeight,
          scrolled: box.scrollTop,
          name: cell("name"),
          weight: cell("weight"),
        };
      });
    // Centre the scroll box so a subpixel border offset at y=0 cannot clip the sticky header.
    await table.evaluate((box) => box.scrollIntoView({ block: "center" }));
    const before = await header();
    expect(before.scrolled).toBe(0);
    expect(before.weight.left).toBeGreaterThanOrEqual(before.name.right - 1);
    expect(before.weight.right).toBeLessThanOrEqual(before.width);
    await expect(table.locator('thead th[data-sort-key="weight"]')).toBeInViewport({ ratio: 1 });
    expect(before.height).toBeLessThan(740);
    await table.evaluate((box) => {
      box.scrollTop = 500;
    });
    const after = await header();
    expect(after.scrolled).toBe(500);
    for (const cell of [after.name, after.weight]) {
      expect(Math.abs(cell.top)).toBeLessThanOrEqual(2);
      expect(cell.onTop).toBe(true);
    }
    await expect(table.locator('thead th[data-sort-key="weight"]')).toBeInViewport({ ratio: 1 });

    await table.evaluate((box) => {
      box.scrollTop = 0;
    });
    await expect(table).toHaveAttribute("tabindex", "0");
    await table.focus();
    await page.keyboard.press("Tab");
    await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
    const sorted = await header();
    expect(sorted.weight.left).toBeGreaterThanOrEqual(sorted.name.right - 1);
    expect(sorted.weight.right).toBeLessThanOrEqual(sorted.width);
    await table.evaluate((box) => {
      box.scrollTop = 500;
    });
    const sortedAfter = await header();
    for (const cell of [sortedAfter.name, sortedAfter.weight]) {
      expect(Math.abs(cell.top)).toBeLessThanOrEqual(2);
      expect(cell.onTop).toBe(true);
    }

    await page.setViewportSize({ width: 320, height: 640 });
    await table.evaluate((b) => b.scrollTo(0, 0));
    const narrow = await header();
    expect(narrow.weight.left).toBeGreaterThanOrEqual(narrow.name.right - 1);
    expect(narrow.weight.right).toBeLessThanOrEqual(narrow.width);
    await page.setViewportSize({ width: 375, height: 130 });
    await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 32 } });
    const [boxH, headH, rootFont] = await table.evaluate((b) => [
      b.clientHeight,
      b.querySelector("thead")?.getBoundingClientRect().height ?? 0,
      getComputedStyle(document.documentElement).fontSize,
    ]);
    expect(rootFont).toBe("32px");
    expect(boxH).toBeGreaterThan(headH * 2);
  });
}

for (const [path, list, where] of TABLES) {
  test(`on a narrow phone a weight's note leaves the weight column in view, in both unit systems${where}`, {
    tag: "@phone-light",
  }, async ({ page, request }) => {
    if (list) await onlySplit(request, list);
    await page.setViewportSize({ width: 320, height: 640 });
    await gotoReady(page, path);
    const table = page.locator(".table-scroll");
    await table
      .locator("tbody [data-g]")
      .first()
      .evaluate((figure) => {
        const note = (className: string, text: string) => {
          const span = document.createElement("span");
          span.className = className;
          span.textContent = text;
          span.dataset.testNote = className.includes("u-m") ? "metric" : "imperial";
          return span;
        };
        for (const unit of ["u-i", "u-m"]) {
          figure.after(note(`cv ${unit}`, " converted"), " ", note(`cv ${unit}`, "(1\u202f480\u00a0g each)"));
        }
      });
    for (const [units, other] of [
      ["metric", "imperial"],
      ["imperial", "metric"],
    ]) {
      await page.locator(`[data-units-set="${units}"]`).click();
      await table.evaluate((box) => box.scrollIntoView({ block: "center" }));
      await expect(table.locator(`[data-test-note="${other}"]:visible`)).toHaveCount(0);
      const notes = table.locator(`[data-test-note="${units}"]:visible`);
      await expect(notes).toHaveText(["converted", /^\(1\s480\sg each\)$/]);
      const edges = await table.evaluate((box, shown) => {
        const frame = box.getBoundingClientRect();
        const weight = box.querySelector('thead th[data-sort-key="weight"]')?.getBoundingClientRect();
        if (!weight) throw new Error("no weight column");
        const text = [...box.querySelectorAll(`[data-test-note="${shown}"]`)].map((note) => {
          const range = document.createRange();
          range.selectNodeContents(note);
          return range.getBoundingClientRect();
        });
        return {
          box: frame.left + box.clientLeft + box.clientWidth,
          column: [weight.left, weight.right],
          left: Math.min(...text.map((r) => r.left)),
          right: Math.max(...text.map((r) => r.right)),
        };
      }, units);
      const [left = 0, right = 0] = edges.column;
      expect(right, `${units}: the column`).toBeLessThanOrEqual(edges.box);
      expect(edges.left, `${units}: the notes' left edge`).toBeGreaterThanOrEqual(left);
      expect(edges.right, `${units}: the notes' right edge`).toBeLessThanOrEqual(right);
    }
  });
}

test("the maker column shows the maker name", { tag: "@light" }, async ({ page }) => {
  await page.goto(await comparisonOf(page.request, LISTING));
  const maker = page
    .locator('.table-scroll tbody tr[data-model="db-weigh-lighter-hugger-30l"] td:nth-child(7)')
    .first();
  await expect(maker).toBeVisible();
  await expect(maker).toHaveText("Db Journey");
  expect(await maker.getAttribute("data-sort-value")).toBeNull();
});

for (const [path, list, where] of TABLES) {
  test(`on a phone, tabbing to a model link under the held header scrolls it clear (WCAG 2.4.11)${where}`, {
    tag: "@phone-light",
  }, async ({ page, request }) => {
    if (list) await onlySplit(request, list);
    await page.setViewportSize({ width: 375, height: 740 });
    await gotoReady(page, path);
    const table = page.locator(".table-scroll");
    await table.evaluate((box) => box.scrollIntoView({ block: "start" }));
    // Wait for ResizeObserver to restore tabindex once content-visibility: auto lays out the table.
    await expect(table).toHaveAttribute("tabindex", "0");
    await table.focus();
    await page.keyboard.press("Tab");
    await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
    const linkState = () =>
      table.evaluate((box) => {
        const link = box.querySelectorAll("tbody th > a")[2] as HTMLAnchorElement;
        const uncovered = [...link.getClientRects()].every((r) =>
          link.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)),
        );
        return { focused: document.activeElement === link, uncovered };
      });
    await table.evaluate((box) => {
      const link = box.querySelectorAll("tbody th > a")[2] as HTMLAnchorElement;
      const controls = [...box.querySelectorAll<HTMLElement>("a[href], button")].filter((el) => el.checkVisibility());
      controls[controls.indexOf(link) - 1]?.focus({ preventScroll: true });
      box.scrollTop += link.getBoundingClientRect().top - box.getBoundingClientRect().top - 4;
    });
    expect(await linkState()).toEqual({ focused: false, uncovered: false });
    await page.keyboard.press("Tab");
    expect(await linkState()).toEqual({ focused: true, uncovered: true });
  });
}

test("on a phone the chart draws its text at full size and fits the screen", { tag: "@phone-light" }, async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/pouches");
  await page.locator("#vplot").scrollIntoViewIfNeeded();
  await page.locator("#vplot [data-point]").first().waitFor();
  const chart = page.locator("svg.chart");
  const sizes = await chart.locator("text").evaluateAll((texts) =>
    texts
      .filter((el) => el.checkVisibility())
      .map((el) => {
        const svg = el.closest("svg") as SVGSVGElement;
        const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
        return Number.parseFloat(getComputedStyle(el).fontSize) * scale;
      }),
  );
  expect(sizes.length).toBeGreaterThan(0);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(10.99);
  await expect(page.getByRole("img", { name: /^Weight against volume/ })).toBeVisible();
  const { left, right } = await chart.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return { left: box.left, right: box.right };
  });
  expect(left).toBeGreaterThanOrEqual(0);
  expect(right).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("each card keeps its labels with their values at phone widths (G1)", { tag: "@phone-light" }, async ({ page }) => {
  for (const width of [360, 400]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(LISTING);
    const problems = await page.locator("main ol > li dl").evaluateAll((lists) =>
      lists.flatMap((dl) => {
        const terms = [...dl.querySelectorAll("dt")];
        return terms.flatMap((dt, i) => {
          const dd = dt.nextElementSibling;
          if (dd?.tagName !== "DD") return [`${dt.textContent}: no value after the label`];
          const t = dt.getBoundingClientRect();
          const d = dd.getBoundingClientRect();
          const sameLine = Math.abs(d.top - t.top) < 2 && d.left >= t.right - 1;
          const below = d.top >= t.bottom - 1 && Math.abs(d.left - t.left) < 2;
          const nextTerm = terms[i + 1];
          const sameCell = nextTerm && (nextTerm.parentElement === dt.parentElement || dt.parentElement === dl);
          const next = sameCell ? nextTerm.getBoundingClientRect() : undefined;
          const out: string[] = [];
          if (!sameLine && !below) out.push(`${dt.textContent}: value neither beside nor directly below its label`);
          if (next && next.top < Math.max(t.bottom, d.bottom) - 1)
            out.push(`${dt.textContent}: next label on its line`);
          return out;
        });
      }),
    );
    expect(problems, `${width} px`).toEqual([]);
  }
});

test("every list keeps its list role where its markers are hidden (G4)", { tag: "@once" }, async ({ page }) => {
  for (const path of [ONE_PAGE_LIST, ...(await splitPages(page.request, LISTING))]) {
    // The comparison's own page has no list.
    if (path === COMPARISON) continue;
    await gotoReady(page, path);
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
    await expect(page.locator("main ol.cards")).toHaveAttribute("role", "list");
    // The links to the bags of a split list's other pages keep their markers, and the site's script hides them.
    const lists = page.locator("main :is(ol, ul):not([data-other][hidden])");
    expect(await lists.count()).toBeGreaterThan(1);
    expect(await lists.evaluateAll((els) => els.filter((el) => el.getAttribute("role") !== "list").length), path).toBe(
      0,
    );
  }
});

test(
  "both templates restore from the back/forward cache (N10)",
  { tag: "@once" },
  async ({ playwright, browserName }, testInfo) => {
    test.skip(browserName !== "chromium", "the browser is launched here with Chromium's back/forward cache enabled");
    // Launch full headless Chromium without --disable-back-forward-cache; Playwright's default disables bfcache.
    const browser = await playwright.chromium.launch({
      channel: "chromium",
      args: [KEEP_DRAWING],
      ignoreDefaultArgs: ["--disable-back-forward-cache"],
    });
    try {
      const { baseURL, colorScheme } = testInfo.project.use;
      const page = await browser.newPage({ baseURL: baseURL ?? "", colorScheme: colorScheme ?? "light" });
      await page.addInitScript(() => {
        addEventListener("pagehide", () => {
          delete document.documentElement.dataset.persisted;
        });
        addEventListener("pageshow", (event) => {
          document.documentElement.dataset.persisted = String((event as PageTransitionEvent).persisted);
        });
      });
      await page.goto(LISTING);
      const shown = async (path: string) => {
        await page.waitForFunction(
          (expected) => location.pathname === expected && document.documentElement.dataset.persisted !== undefined,
          path,
        );
        return page.evaluate(() => document.documentElement.dataset.persisted);
      };
      await page.goto(ONE_BUILD_BAG);
      await page.goBack({ waitUntil: "commit" });
      expect(await shown(LISTING), "listing, back").toBe("true");
      await page.goForward({ waitUntil: "commit" });
      expect(await shown(ONE_BUILD_BAG), "bag page, forward").toBe("true");
    } finally {
      await browser.close();
    }
  },
);

test("the page follows the system colour scheme", async ({ page }, testInfo) => {
  await page.goto(LISTING);
  const dark = testInfo.project.name.endsWith("-dark");
  const [r = 0, g = 0, b = 0] = await page.evaluate(() =>
    (getComputedStyle(document.body).backgroundColor.match(/\d+/g) ?? []).map(Number),
  );
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  expect(dark ? luminance < 0.2 : luminance > 0.8).toBe(true);
});

test("pages are complete with scripts off", { tag: "@once" }, async ({ browser, page }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const off = await context.newPage();
    const split = await splitPages(page.request, LISTING);
    // Held back, so a split list's status line still says what its HTML does.
    await page.route("**/assets/later-*.json", () => {});
    /** The page's text without the two buttons a split list's script adds and hides until its other cards need them. */
    const text = (path: string) =>
      page.locator("main").evaluate((main, isSplit) => {
        const copy = main.cloneNode(true) as Element;
        if (isSplit)
          for (const button of copy.querySelectorAll("button[hidden], [hidden] > .controls > button"))
            if (/^(?:Try again|Load \d+ more cards?)$/.test(button.textContent)) button.remove();
        return copy.textContent;
      }, split.includes(path));
    for (const path of [ONE_PAGE_LIST, ...split, ONE_BUILD_BAG]) {
      await page.goto(path);
      await off.goto(new URL(path, page.url()).href);
      const plain = await off.locator("main").textContent();
      if (path === ONE_PAGE_LIST || (split.includes(path) && path !== COMPARISON)) {
        await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
        const showAll = page.locator(".dir-count a");
        await expect(showAll).toHaveText("Show all");
        await expect(showAll).toBeHidden();
        await expect(showAll).toHaveAttribute("href", new URL(page.url()).pathname);
        const count = await off.locator("[data-count]").textContent();
        if (!count) throw new Error("Missing backpack count");
        expect(await text(path), path).toBe(plain?.replace(count, `${count}Show all`));
      } else expect(await text(path), path).toBe(plain);
    }
  } finally {
    await context.close();
  }
});

test("the listing, a bag page and a fabric note log no error and no CSP violation, Chromium's own log included", {
  tag: "@once",
}, async ({ page, browserName }) => {
  test.skip(
    browserName !== "chromium",
    "the browser's own log (header parse errors) is read through Chromium's DevTools protocol",
  );
  // Capture CDP Log entries too; Playwright's console event omits unparseable-header warnings.
  const problems = await watch(page);
  const cdp = await page.context().newCDPSession(page);
  cdp.on("Log.entryAdded", ({ entry }) => {
    if (entry.level === "error" || /content security policy|permissions-policy/i.test(entry.text)) {
      problems.push(`${entry.source}: ${entry.text}`);
    }
  });
  await cdp.send("Log.enable");
  const lists = new Set([LISTING, ...(await splitPages(page.request, LISTING)), ONE_PAGE_LIST]);
  for (const path of [...lists, ONE_BUILD_BAG, "/fabrics/ultra"]) {
    const response = await gotoReady(page, path);
    expect(response?.status(), path).toBe(200);
    if (path === ONE_PAGE_LIST || path === COMPARISON) {
      await page.locator("#table .sort-btn").first().focus();
      await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
    }
  }
  expect(problems).toEqual([]);
});

test("a string written to a Trusted Types sink and a new Trusted Types policy are refused and recorded as violations by the console watch (positive control)", {
  tag: "@once",
}, async ({ page }) => {
  const problems = await watch(page);
  await page.goto(LISTING);
  const refused = await page.evaluate(() => {
    try {
      document.createElement("div").innerHTML = "<b>synthetic</b>";
      return false;
    } catch (error) {
      return error instanceof TypeError;
    }
  });
  expect(refused).toBe(true);
  await expect.poll(() => problems).toContain("CSP violation: require-trusted-types-for");
  const policyRefused = await page.evaluate(() => {
    const factory = (window as unknown as { trustedTypes?: { createPolicy: (name: string, rules: object) => unknown } })
      .trustedTypes;
    if (factory === undefined) return "no trustedTypes";
    try {
      factory.createPolicy("test", {});
      return "created";
    } catch (error) {
      return error instanceof TypeError ? "TypeError" : String(error);
    }
  });
  expect(policyRefused).toBe("TypeError");
  await expect.poll(() => problems).toContain("CSP violation: trusted-types");
});

const HEADER_ROWS = [
  { width: 320, listing: 3, note: 3 },
  { width: 375, listing: 3, note: 3 },
  { width: 744, listing: 1, note: 1 },
  { width: 768, listing: 1, note: 1 },
  { width: 1100, listing: 1, note: 1 },
  { width: 1280, listing: 1, note: 1 },
  { width: 1440, listing: 1, note: 1 },
];

test("the header fits: section links that never scroll, in as few rows as the width allows", { tag: "@once" }, async ({
  page,
}) => {
  for (const { width, listing, note } of HEADER_ROWS) {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, rows] of [
      [LISTING, listing],
      ["/fabrics/ultra", note],
    ] as const) {
      await page.goto(path);
      await expect(page.locator("[data-theme-cycle]")).toBeVisible();
      const header = await page.evaluate(() => {
        const nav = document.querySelector(".topnav") as HTMLElement;
        const middles = [...document.querySelectorAll("header.site :is(a, button)")]
          .map((el) => el.getBoundingClientRect())
          .map((box) => box.top + box.height / 2)
          .sort((a, b) => a - b);
        const links = [...nav.querySelectorAll("a:not(.wordmark)")].map((a) => a.getBoundingClientRect().top);
        return {
          links: links.length,
          linkRows: new Set(links.map(Math.round)).size,
          rows: middles.filter((m, i) => i === 0 || m - (middles[i - 1] ?? 0) > 4).length,
          navOverflow: Math.max(
            0,
            ...[nav, nav.closest("header") as HTMLElement].map((el) => el.scrollWidth - el.clientWidth),
          ),
          pageOverflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
        };
      });
      expect(header, `${path} at ${width} px`).toEqual({
        links: MENU.length,
        linkRows: 1,
        rows,
        navOverflow: 0,
        pageOverflow: 0,
      });
    }
  }
});

test("a phone's note header keeps the Site landmark, and the keyboard goes wordmark, links, theme", {
  tag: "@phone-light",
}, async ({ page }) => {
  for (const width of [320, 510]) {
    await page.setViewportSize({ width, height: 640 });
    await page.goto("/fabrics/dcf");
    await expect(page.locator("[data-theme-cycle]")).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Site" });
    await expect(nav.getByRole("link")).toHaveCount(MENU.length + 1);
    const stops = [
      ...["Carry Journal", ...MENU].map((name) => nav.getByRole("link", { name, exact: true })),
      page.locator("[data-theme-cycle]"),
    ];
    await stops[0]?.focus();
    for (const [i, stop] of stops.entries()) {
      if (i > 0) await page.keyboard.press("Tab");
      await expect(stop).toBeFocused();
      const box = await stop.boundingBox();
      expect(box, `${width} px stop ${i}`).not.toBeNull();
    }
    const boxes = await Promise.all(
      stops.map(async (stop) => (await stop?.boundingBox()) ?? { x: 0, y: 0, height: 0 }),
    );
    for (let i = 1; i < boxes.length; i++) {
      const prev = boxes[i - 1] as { x: number; y: number; height: number };
      const curr = boxes[i] as { x: number; y: number; height: number };
      const sameRow = Math.abs(curr.y + curr.height / 2 - (prev.y + prev.height / 2)) <= 4;
      expect(sameRow ? curr.x > prev.x : curr.y > prev.y, `${width} px visual order at stop ${i}`).toBe(true);
    }
  }
});

test("the fabric notes row opens with the current page in view, clear of the fade, without moving the page", {
  tag: "@phone-light",
}, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/fabrics/dcf", "/fabrics/compare", "/glossary"]) {
    await gotoReady(page, path);
    const seen = await page.locator(".sheet-nav").evaluate((row) => {
      const current = row.querySelector("[aria-current]")?.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      return {
        scrolls: row.scrollLeft > 0,
        startFaded: getComputedStyle(row).maskImage.startsWith("linear-gradient(90deg, rgba(0, 0, 0, 0)"),
        inView: current !== undefined && current.left >= box.left + 20 - 0.5 && current.right <= box.right - 20 + 0.5,
        pageMoved: window.scrollX !== 0 || window.scrollY !== 0,
      };
    });
    expect(seen, path).toEqual({ scrolls: true, startFaded: true, inView: true, pageMoved: false });
    await page.locator(".sheet-nav").evaluate((row) => {
      row.scrollLeft = 0;
    });
    await expect(page.locator(".sheet-nav"), path).not.toHaveAttribute("data-scrolled");
  }
});

for (const { name, links: selector, paths, fade } of [
  { name: "the site nav", links: ".topnav a", paths: ["/fabrics/ultra", LISTING], fade: 0 },
  { name: "the scrolling fabric notes row", links: ".sheet-nav a", paths: ["/fabrics/ultra", "/glossary"], fade: 20 },
]) {
  test(`Shift+Tab back through ${name} never hides the focused link (WCAG 2.4.11)`, { tag: "@phone-light" }, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of paths) {
      await gotoReady(page, path);
      const links = page.locator(selector);
      const count = await links.count();
      expect(count, path).toBeGreaterThan(1);
      await links.nth(count - 1).focus();
      for (let i = count - 1; i >= 0; i--) {
        if (i < count - 1) await page.keyboard.press("Shift+Tab");
        const hit = await page.evaluate((fadeWidth) => {
          const el = document.activeElement;
          if (!(el instanceof HTMLAnchorElement)) return { link: null, covered: true, at: "" };
          const box = el.getBoundingClientRect();
          const own = el.closest("nav");
          const row = own?.getClientRects().length ? own : el.closest("header");
          const nav = row?.getBoundingClientRect();
          const atCentre = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          const edge = (nav?.right ?? Number.POSITIVE_INFINITY) - fadeWidth;
          const start = (nav?.left ?? 0) + ((row?.scrollLeft ?? 0) > 0 ? fadeWidth : 0);
          const covered = !(atCentre && el.contains(atCentre)) || box.right > edge + 0.5 || box.left < start - 0.5;
          const at = `left ${Math.round(box.left)} right ${Math.round(box.right)} edge ${Math.round(edge)} hit ${atCentre?.className || atCentre?.tagName}`;
          return { link: el.textContent, covered, at };
        }, fade);
        const { at, ...seen } = hit;
        expect(seen, `${path}: link ${i}: ${at}`).toEqual({ link: await links.nth(i).textContent(), covered: false });
      }
    }
  });
}
