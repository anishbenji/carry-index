import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { CDPSession, Page, Request } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { drawingViews } from "../apps/web/src/drawing-scale.ts";
import { readPhotos } from "../packages/pipeline/src/catalogue.ts";
import { exportedDrawingSets } from "./drawing-catalogue.ts";
import { MENU } from "./journal.ts";
import { gotoReady, oneColumn, watch } from "./ready.ts";

/** The listing's route (ADR-0023). */
const LISTING = "/uhmwpe-backpacks";

/** WCAG 2.2 AA (unified brief) plus axe's best practices, which include heading order and landmarks. */
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];

/** Every bag page the listing links to, in listing order, each once. */
async function bagPaths(page: Page): Promise<string[]> {
  await page.goto(LISTING);
  // Each card's heading links to its bag page; the cards also hold outbound source links, which are not bag pages.
  const hrefs = await page
    .locator("main ol.cards h3 a")
    .evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
  return [...new Set(hrefs)];
}

/** A bag page with several builds, so a Versions table (a one-build page has none). */
const MULTI_BUILD_BAG = "/bags/ula-dragonfly-30l";

/** A bag page with one build, so no Versions table; pinned, so a change in the listing's order cannot swap it out. */
const ONE_BUILD_BAG = "/bags/matador-edx";

/** The controls module's path for each page family: hashed, same origin. */
const controlsPattern = (name: "controls" | "controls-bag" | "listing-controls") =>
  new RegExp(`/assets/${name}-[A-Za-z0-9_-]{8}\\.js$`);
const controlsFor = (path: string) =>
  controlsPattern(
    path === LISTING || path === "/backpacks"
      ? "listing-controls"
      : path === "/bags" || path.startsWith("/bags/")
        ? "controls-bag"
        : "controls",
  );

/** Every <script> on the page, in order, by its src and type. */
const scriptsOf = (page: Page) =>
  page
    .locator("script")
    .evaluateAll((els) => els.map((el) => ({ src: el.getAttribute("src"), type: el.getAttribute("type") })));

/** The path of every script file the page has requested so far, `import()`ed modules included, in order. */
const scriptFilesOf = (page: Page) =>
  page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => new URL(entry.name).pathname)
      .filter((path) => path.endsWith(".js")),
  );

/** Heading levels in document order. */
const headingLevels = (page: Page) =>
  page.locator("h1, h2, h3, h4, h5, h6").evaluateAll((hs) => hs.map((h) => Number(h.tagName.slice(1))));

function expectHeadingsInOrder(levels: number[]): void {
  expect(levels[0]).toBe(1);
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  for (let i = 1; i < levels.length; i++) expect(levels[i] ?? 0).toBeLessThanOrEqual((levels[i - 1] ?? 0) + 1);
}

test("the listing and every bag page load with only the boot snippet and controls module, one h1, headings in order and no console problem", async ({
  page,
}) => {
  const problems = await watch(page);
  const bags = await bagPaths(page);
  expect(bags.length).toBeGreaterThan(0);
  const titles = new Set<string>();
  for (const path of [LISTING, ...bags]) {
    expect(path).toMatch(/^\/(?:uhmwpe-backpacks|bags\/[a-z0-9]+(?:-[a-z0-9]+)*)$/);
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    // Exactly the boot snippet (inline) and the controls module (hashed, same origin) on every page; the listing
    // island is a dynamic import, never a <script> element (USER 28 Nov: full v29 parity, slice C).
    // The boot snippet imports the module once the page has loaded and painted (ADR-0051), so wait for it; it uses
    // `import()`, not a <script> element, whose `src` Trusted Types refuses, so the page keeps one script element.
    await expect
      .poll(() => scriptFilesOf(page), { message: path })
      .toEqual([expect.stringMatching(new RegExp(`^${controlsFor(path).source}`))]);
    expect(await scriptsOf(page), path).toEqual([{ src: null, type: null }]);
    expectHeadingsInOrder(await headingLevels(page));
    titles.add(await page.title());
  }
  expect(titles.size).toBe(bags.length + 1);
  expect(problems).toEqual([]);
});

/** Records the page's largest-paint entries from the first byte: the latest one's time as `cjLcp`, its image as `cjLcpUrl`. */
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

/**
 * Waits until no later paint can replace the page's largest one without input: the load event, the font, then each
 * image in view loaded and decoded and a few frames painted, until a pass finds no image in view still loading and no
 * new entry. A lazy image paints after the load event without delaying it, and can be the final largest paint.
 */
async function settleLcp(page: Page): Promise<void> {
  await page.evaluate(async () => {
    if (document.readyState !== "complete") {
      await new Promise((resolve) => addEventListener("load", resolve, { once: true }));
    }
    await document.fonts.ready;
    // A task after the frame, so the entry its paint reports has reached the observer.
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
      // A broken image rejects; it paints nothing, so it cannot be the largest paint.
      await Promise.all([...document.images].filter(inView).map((img) => img.decode().catch(() => {})));
      await frame();
      await frame();
      if (w.cjLcp === last && ![...document.images].some((img) => inView(img) && !img.complete)) return;
      last = w.cjLcp;
    }
  });
}

/** The site's one font file (ADR-0050): hashed, same origin. */
const FONT_FILE = /^\/assets\/[a-z0-9-]+-[A-Za-z0-9_-]{8}\.woff2$/;

/** A request as the page's CDP session saw it start. */
interface Started {
  url: string;
  requestId: string;
  loader: string;
  frame: string | undefined;
  wallTime: number;
}

/** `Page.getFrameTree`'s reply, as far as `loadRequests` reads it. */
interface FrameTree {
  frame: { id: string; loaderId: string };
  childFrames?: FrameTree[];
}

/**
 * Each request as it starts, a lazy sketch still downloading included: the resource timeline lists one only once its
 * response has ended.
 */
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

/**
 * This load's requests, but for the page's own document: those of the documents now in the main frame or a subframe
 * (by loader, so a request the page before made is not one). Only the main frame's navigation is left out; a
 * subframe's navigation is its document's request, so an iframe is a request like any other.
 */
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

/** Whether `request` is the page's own document: the main frame's navigation, not a subframe's. */
const isPageDocument = (page: Page, request: Request): boolean =>
  request.isNavigationRequest() && request.frame() === page.mainFrame();

test.describe("the Slow 4G check's request list", () => {
  // The site's policy (default-src 'none') refuses any frame, so the page itself can never load one; bypassed here
  // only so the check's handling of a subframe's document is shown on a real one.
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

test("nothing but the page, the font and the page's own images starts before the largest paint on Slow 4G, and the controls module comes after it and after the load event (ADR-0051)", async ({
  page,
}) => {
  await page.goto(LISTING);
  // What may start before LCP, besides the page itself (ADR-0017 as ADR-0050, its amendment and ADR-0051 set it):
  // - the listing, text-led: the font, nothing else;
  // - a bag page: the font, both eager sketches, and, after both, its own lazy gallery photos and, where the card has
  //   two columns, its lazy back and three-quarter sketches;
  // - a fabric note, text-led: the font and the note's own figure files. Measured on 3 Dec 2026, the note's first
  //   figure, which the build loads at once as it may be on a large screen's first view (`apps/web/build/notes.ts`),
  //   starts before the text LCP on every run, and a lazy figure in reach starts within a few ms either side of it.
  //   No record counts these figures yet, so whether they should count is left to the owner (ADR-0017's
  //   Lighthouse readings amendment, reading 1).
  // Everything else fails: any script (the controls module, the listing island), any stylesheet, a lazy card sketch,
  // the icons, any file of another origin. Headless Chromium requests no favicon, so it is not in the lists.
  // Each list is read from the markup ADR-0051 names, never from the page's images at large, so an unrelated image
  // (a badge, a card sketch, an icon) that starts before LCP fails even when it loads at once.
  const photos = readPhotos(process.cwd());
  // A bag with photos is always among the pages, once there is one.
  const photoBag = photos.some((photo) => `/bags/${photo.bag}` === ONE_BUILD_BAG) ? undefined : photos[0]?.bag;
  const pages = [
    { path: LISTING, images: "none" },
    { path: "/backpacks", images: "none" },
    { path: "/bags", images: "none" },
    { path: ONE_BUILD_BAG, images: "sketches" },
    ...(photoBag ? [{ path: `/bags/${photoBag}`, images: "sketches" } as const] : []),
    { path: "/fabrics/ultra", images: "figures" },
  ] as const;
  /**
   * The images `kind` lets start before LCP: a bag page's front and side sketches in its sketch figure, as the page
   * loads them at once, or each figure image in a fabric note's text.
   */
  const allowedImages = (kind: (typeof pages)[number]["images"]) =>
    page.evaluate((kind) => {
      const selector = { none: "", sketches: "main figure.draw > .v-fs img", figures: "main figure > img" }[kind];
      if (selector === "") return [];
      return [...document.querySelectorAll<HTMLImageElement>(selector)]
        .filter((img) => kind === "figures" || img.loading !== "lazy")
        .map((img) => img.src);
    }, kind);
  /** Fails unless `urls` are exactly what `kind` permits: the bag's two views, or one or more note figures. */
  const expectAllowed = (path: string, kind: (typeof pages)[number]["images"], urls: string[]) => {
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
  const drawingAddresses = Object.values(exportedDrawingSets()).flatMap((views) =>
    drawingViews(views).map(([, drawing]) => drawing.src),
  );
  for (const { path, images } of pages) {
    // Unthrottled: never before the load event, so never before a resource the first paint needs has arrived.
    await page.goto(path);
    await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
    const fast = await timing(path);
    expect(fast.load, path).toBeGreaterThan(0);
    expect(fast.controls, path).toBeGreaterThanOrEqual(fast.load);
    // Control: an eager badge in the page's main content stays out of the list, so the check below would fail it;
    // so does a sketch in a figure of its own, except on the note, where the list takes it and its path fails.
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
    }
  }
  // Slow 4G (1.6 Mbps, 150 ms round trip, 4x CPU), cold cache: after the first paint and the largest paint.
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
  // Every request the page makes, so one the page's own session does not report (a worker's, say) cannot pass unseen.
  const requested: string[] = [];
  page.on("request", (request) => {
    if (!isPageDocument(page, request)) requested.push(request.url());
  });
  try {
    for (const { path, images } of pages) {
      // The page being left can still start its lazy drawings until the next one commits, so leave it first.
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
      // On the paint entries' clock: milliseconds since the page's time origin, both from the wall clock.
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
          const views = [...document.querySelectorAll("main figure.draw > .v-fs img")];
          return [...document.querySelectorAll<HTMLImageElement>("main .media .photos li picture img")].map((img) => ({
            url: img.currentSrc || img.src,
            loading: img.loading,
            afterViews: views.every((view) => view.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING),
          }));
        });
        const own = photos.filter((photo) => `/bags/${photo.bag}` === path).map((photo) => photo.path);
        // From 900 px the back and three-quarter views show too: lazy and after both eager ones, like the photos.
        const lazyViews = await page.evaluate(() => {
          const views = [...document.querySelectorAll("main figure.draw > .v-fs img")];
          return [...document.querySelectorAll<HTMLImageElement>("main figure.draw > .v-bi img")].map((img) => ({
            url: img.src,
            loading: img.loading,
            shown: img.checkVisibility(),
            afterViews: views.every((view) => view.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING),
          }));
        });
        expect(lazyViews, path).toHaveLength(2);
        for (const view of lazyViews) {
          expect(view.loading, view.url).toBe("lazy");
          expect(view.afterViews, view.url).toBe(true);
          if (view.shown) allowed.push(view.url);
        }
        for (const photo of gallery) {
          expect(photo.loading, photo.url).toBe("lazy");
          expect(photo.afterViews, photo.url).toBe(true);
          expect(own, path).toContain(new URL(photo.url).pathname);
          allowed.push(photo.url);
        }
      }
      const early = resources.filter((entry) => entry.start < slow.lcp);
      const unexpected = early
        .filter((entry) => {
          const url = new URL(entry.url);
          // The only query allowed is a drawing's version, exactly as the build gives it.
          const known = url.search === "" || drawingAddresses.includes(url.pathname + url.search);
          if (url.origin !== origin || !known) return true;
          return !FONT_FILE.test(url.pathname) && !allowed.includes(entry.url);
        })
        .map((entry) => `${entry.url} at ${Math.round(entry.start)} ms, LCP ${Math.round(slow.lcp)} ms`);
      expect(unexpected, `${path}: started before LCP`).toEqual([]);
      expect(early.filter((entry) => FONT_FILE.test(new URL(entry.url).pathname)).length, path).toBeLessThanOrEqual(1);
    }
  } finally {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await cdp.detach();
  }
});

test("the Slow 4G check reads the final largest paint: a lazy image that paints after the controls replaces the text", async ({
  page,
}) => {
  await page.goto(ONE_BUILD_BAG);
  const front = await page.locator("main figure.draw > .v-fs img").first().getAttribute("src");
  const sketch = await page.request.get(front ?? "");
  expect(sketch.status()).toBe(200);
  const body = await sketch.body();
  // A lazy image in view, added after the load event so it cannot delay it, and held until the controls are shown.
  // It is added only once the text's largest paint has reached the observer, so its request starts after that paint:
  // on a fast load the load event can come before the first text is presented.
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
    // The settling waits on the image still loading: it has not finished before the image arrives.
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
    // Its request started after the text painted, so only the final largest paint puts it before LCP.
    const start = await page.evaluate(
      () => performance.getEntriesByType("resource").find((entry) => entry.name.endsWith("/cj-delayed.svg"))?.startTime,
    );
    expect(start).toBeGreaterThan(early.time);
    expect(start).toBeLessThan(final.time);
  } finally {
    release();
  }
});

test("a stalled sketch does not hold the controls back, and their module still comes after the first paint", async ({
  page,
}) => {
  // One of the bag page's sketches is held back, as on a stalled connection, so the load event cannot fire.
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
  const controls = page.waitForRequest(controlsPattern("controls-bag"));
  try {
    await page.goto(ONE_BUILD_BAG, { waitUntil: "domcontentloaded" });
    await controls;
    expect(held, "a sketch was held back").toBeDefined();
    expect(finished).not.toContain(held);
    await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
    const seen = await page.evaluate(() => ({
      state: document.readyState,
      paint: performance.getEntriesByName("first-paint")[0]?.startTime ?? 0,
      controls: performance.getEntriesByType("resource").find((entry) => /\/assets\/controls-bag-/.test(entry.name))
        ?.startTime,
    }));
    expect(seen.state, "the load event has not fired").toBe("interactive");
    expect(seen.paint).toBeGreaterThan(0);
    expect(seen.controls).toBeGreaterThan(seen.paint);
  } finally {
    release();
  }
});

test("a page opened hidden requests the controls module before it is shown", async ({ page }) => {
  // Headless pages are always visible, so the hidden state is stood in for: `document.hidden` is true and animation
  // frames are held, as in a background tab, until the page is "shown".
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
  await page.goto(LISTING);
  await controls;
  expect(await page.evaluate(() => document.hidden)).toBe(true);
  await page.evaluate(() => (window as unknown as { cjShow: () => void }).cjShow());
  await expect(page.locator('[data-controls="listing"]').first()).toBeVisible();
  // The controls are already there, so using them costs the one request for the listing island.
  await page.locator("[data-sort-select]").focus();
  await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
});

test("a bag page with several builds tables them, each by its fabric style, and links back to the listing", async ({
  page,
}) => {
  await page.goto(MULTI_BUILD_BAG);
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator(".hero .lede")).toContainText("3 versions");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(page.locator("thead th")).toHaveText(["Version", "Weight", "Volume", "Fabric", "g/LL/lb", "Price"]);
  // Each row names the build's own style, as the listing does, never only "UHMWPE". The check runs here and
  // asserts a boolean, so a failure in public CI logs never prints the rendered catalogue text.
  const fabrics = await page.locator("tbody td:nth-child(4)").allTextContents();
  expect(
    fabrics.length > 0 && fabrics.every((cell) => cell.startsWith("ULTRA ")),
    "every Versions row names its ULTRA style",
  ).toBe(true);
  await page.getByRole("link", { name: "All backpacks" }).click();
  await expect(page).toHaveURL("/backpacks");
});

test("a one-version bag page has no Versions table: the summary line and spec sheet carry its figures", async ({
  page,
}) => {
  await page.goto(ONE_BUILD_BAG);
  await expect(page.locator(".hero .lede")).toContainText("1 version");
  await expect(page.locator("h2")).toHaveText(["Spec sheet", "Reviews and sources"]);
  await expect(page.locator("table")).toHaveCount(0);
  const fabric = await page.locator(".specs dt:text-is('Fabric') + dd").textContent();
  expect(fabric?.trim() === "ULTRA 200TX", "the spec sheet's Fabric row names ULTRA 200TX").toBe(true);
  await expect(page.locator(".spec-sheet .card h3")).toHaveText("Packable EDX");
  const fullName = await page.locator(".sold-as").textContent();
  expect(fullName?.includes("Carryology") === true, "the product name credits Carryology").toBe(true);
  await page.getByRole("link", { name: "All backpacks" }).click();
  await expect(page).toHaveURL("/backpacks");
});

/** What a bag page's card shows for the chosen version: its price, maker link and weight. */
const shownVersion = async (page: Page) => {
  const card = page.locator(".spec-sheet .card");
  await expect(card.locator(".buy:visible")).toHaveCount(1);
  await expect(card.locator(".bp:visible")).toHaveCount(1);
  return {
    price: await card.locator(".price:visible").textContent(),
    link: await card.locator(".buy:visible a").getAttribute("href"),
    weight: await card.locator('.bp:visible .specs [data-unit="g"]').first().textContent(),
  };
};

test("a bag page's version switch changes the price, maker link and specs, and says the version chosen", async ({
  page,
}) => {
  await page.goto(MULTI_BUILD_BAG);
  await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  const before = await shownVersion(page);
  // Pass Thru: the version that differs from the first in price, link and weight.
  await page.getByRole("radio", { name: "Pass Thru" }).check();
  const after = await shownVersion(page);
  for (const part of ["price", "link", "weight"] as const) {
    expect(Boolean(after[part]) && after[part] !== before[part], `${part} follows the switch`).toBe(true);
  }
  const said = (await page.locator("[data-bsw-status]").textContent()) ?? "";
  expect(said.includes(`Pass Thru weighs ${after.weight}. List price ${after.price}.`), "the status line").toBe(true);
});

test("a bag page's switches, points and sources work without scripts", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
  try {
    const page = await context.newPage();
    await page.goto(`${MULTI_BUILD_BAG}#reviews`);
    await expect(page.locator("#reviews")).toBeInViewport();
    await expect(page.locator("#reviews h4")).toHaveText(["For", "Against"]);
    for (const point of await page.locator("#reviews .claims li").all()) {
      await expect(point.locator(".sup a").first()).toBeVisible();
    }
    expect(await page.locator(".bag-refs .refs a:visible").count()).toBeGreaterThan(0);
    const before = await shownVersion(page);
    await page.getByRole("radio", { name: "Pass Thru" }).check();
    const after = await shownVersion(page);
    expect(after.price !== before.price && after.weight !== before.weight, "the specs follow the switch").toBe(true);
    if (oneColumn(page)) await page.getByRole("checkbox", { name: "Back & ¾ views" }).check();
    await expect(page.locator(".v-bi img").first()).toBeVisible();
    await expect(page.locator(".v-fs")).toBeVisible({ visible: !oneColumn(page) });
  } finally {
    await context.close();
  }
});

test("/ serves the home page with its own canonical and sitemap entry", async ({ page }) => {
  const response = await page.request.get("/", { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  await page.goto("/");
  expect(new URL(page.url()).pathname).toBe("/");
  await expect(page.locator("h1")).toHaveText("A carry nerd’s journal");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://carryjournal.com/");
  const sitemap = await page.request.get("/sitemap.xml");
  expect(await sitemap.text()).toContain("<loc>https://carryjournal.com/</loc>");
});

test("an unknown address gets the 404 page with status 404", async ({ page }) => {
  const response = await page.goto("/bags/no-such-bag");
  expect(response?.status()).toBe(404);
  await expect(page.locator("h1")).toHaveText("Page not found");
  await expect(page.locator('main a[href="/backpacks/uhmwpe"]')).toBeVisible();
});

test("a page address with a trailing slash redirects to the one without", async ({ page }) => {
  for (const path of [LISTING, ONE_BUILD_BAG]) {
    const response = await page.goto(`${path}/`);
    expect(response?.status(), path).toBe(200);
    expect(new URL(page.url()).pathname).toBe(path);
  }
});

test("every page sends the security headers, with a hash-only CSP", async ({ page }) => {
  const used = new Set<string>();
  let scriptHashes: string[] = [];
  for (const path of ["/", "/learn", LISTING, ONE_BUILD_BAG, "/fabrics/ultra", "/no-such-page"]) {
    const response = await page.request.get(path);
    const headers = response.headers();
    const csp = headers["content-security-policy"] ?? "";
    const directives = new Map(
      csp.split(";").map((part) => {
        const [name = "", ...sources] = part.trim().split(/\s+/);
        return [name, sources] as const;
      }),
    );
    expect(directives.get("default-src")).toEqual(["'none'"]);
    // Requests from a page may go to the site itself and nowhere else.
    expect(directives.get("connect-src")).toEqual(["'self'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'none'"]);
    // Trusted Types: every DOM script sink refuses a string, and no policy may be created to turn one into a type.
    expect(directives.get("require-trusted-types-for")).toEqual(["'script'"]);
    expect(directives.get("trusted-types")).toEqual(["'none'"]);
    // script-src is exactly 'self' (the hashed /assets/*.js files) and the three boot snippets' hashes: bag pages,
    // the listing, and content pages.
    const scriptSources = directives.get("script-src") ?? [];
    expect(scriptSources, "script-src").toHaveLength(4);
    expect(scriptSources[0], "script-src").toBe("'self'");
    for (const source of scriptSources.slice(1))
      expect(source, "script-src").toMatch(/^'sha256-[A-Za-z0-9+/]+={0,2}'$/);
    scriptHashes = scriptSources.slice(1);
    // The page's one inline script is allowed by one of them.
    // Every inline script in the page, found without a regular expression over HTML.
    const inline: string[] = [];
    const body = await response.text();
    for (let at = body.indexOf("<script>"); at >= 0; at = body.indexOf("<script>", at + 1)) {
      const end = body.indexOf("</script>", at);
      if (end < 0) break;
      inline.push(body.slice(at + "<script>".length, end));
    }
    expect(inline, path).toHaveLength(1);
    const own = `'sha256-${createHash("sha256")
      .update(inline[0] ?? "", "utf8")
      .digest("base64")}'`;
    expect(scriptHashes, path).toContain(own);
    used.add(own);
    for (const name of ["style-src"]) {
      const sources = directives.get(name) ?? [];
      expect(sources.length, name).toBeGreaterThan(0);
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
  // Each hash is used: the listing and bag page carry the full snippet, the fabric note and 404 the lightweight controls one.
  expect(new Set(scriptHashes)).toEqual(used);
});

test("the icons are served with their content types and the security headers, and each page links all three", async ({
  page,
}) => {
  for (const [path, type] of [
    ["/favicon.svg", "image/svg+xml"],
    // The IANA-registered type, which Cloudflare's static assets send for .ico.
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

/**
 * Turns `content-visibility` off across the page, so every element is laid out. The listing's cards and table take
 * `content-visibility: auto` (site audit P-7), and the browser does not lay out one until it nears the viewport, so
 * axe, which measures boxes (its `target-size` rule among them), would otherwise check those cards against their
 * placeholder height rather than as a visitor sees them; the listing is also checked as loaded, as Lighthouse does.
 * A constructed stylesheet is used because the page's CSP forbids injected `<style>` elements.
 */
async function layOutEverything(page: Page): Promise<void> {
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("* { content-visibility: visible !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
}

// The EDX has one build and so no Versions table; the Dragonfly's three builds keep the table checked.
// One test per template: the four axe runs in one test took 11-15 s at load 26 with the suite's workers.
for (const path of [LISTING, ONE_BUILD_BAG, MULTI_BUILD_BAG, "/no-such-page"]) {
  test(`axe finds no WCAG 2.2 AA or best-practice violation on the ${path} template`, async ({ page }) => {
    // The listing's single axe run (3,200 elements) took 11-14 s at load 26; see the Lighthouse-view tests below.
    if (path === LISTING) test.slow();
    await gotoReady(page, path);
    // Only for the axe step: axe should check content as it is once laid out (see layOutEverything).
    await layOutEverything(page);
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(
      results.violations.map((v) => `${path} ${v.id}: ${v.nodes.length}`),
      path,
    ).toEqual([]);
  });
}

// A card skipped by `content-visibility: auto` keeps its placeholder height, yet axe's measures place what it holds
// as if laid out, so the end of a card taller than the placeholder lands over the next card's switches; unless the
// card clips it in a way axe sees, Lighthouse fails both targets as overlapping (#52). No content-visibility switch
// here: this is the page as Lighthouse runs axe on it, at the project's screen and at the narrowest and a middle one.
// One test per width: the three in one test ran 17-22 s at load 15 and passed the 30 s timeout at load 14-45. Even
// alone, one axe run over the listing's 3,200 elements cannot be split: 1.8-2.4 s idle, 11-14 s at load 26 and 16-17 s
// at load 40 with the suite's workers, so it gets the slow-test timeout. /backpacks has the same cards, so it runs at the
// project's screens only, for what follows them: its fabric cards' dark boxes were read as lying behind the table's text.
for (const [path, width] of [
  [LISTING, "the project's"],
  [LISTING, 320],
  [LISTING, 768],
  ["/backpacks", "the project's"],
] as const) {
  const name = typeof width === "number" ? `${width}px` : "the project's";
  test(`axe finds no violation on ${path} as Lighthouse sees it at ${name} width, with the cards below the fold not laid out`, async ({
    page,
  }) => {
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

/**
 * Tabs from the top of `path` to its last tab stop, checking each stop has a visible focus ring and that the stops
 * come in page order. Returns the stops reached, in order.
 */
async function expectKeyboardWalk(page: Page, path: string): Promise<string[]> {
  await gotoReady(page, path);
  // Recomputed after every step: focusing the listing controls loads the island, which turns the comparison
  // table's headers into sort buttons further down the page.
  // The cards' switches are native inputs: Tab enters a radio group once, at its checked radio, so unchecked radios
  // are not tab stops.
  // The stop list stays in the page and only its length crosses per step: the listing has about 555 stops, and four
  // round trips per stop (with the list serialised each time) took 11-17 s under the suite's workers on a loaded
  // machine, near half the 30 s timeout. The page has no shadow roots, so querySelectorAll matches the locator engine.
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
    // Focusing the listing controls loads the island, which adds the table's sort buttons further on. Wait for it
    // to mount before tabbing on, so the walk does not outrun the import and pass the headers before they exist.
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

// One test per page, so the listing's walk (hundreds of tab stops) has the whole test timeout on a busy machine.
test("the keyboard reaches every link and revealed control in page order on the listing, with a visible focus ring", async ({
  page,
}) => {
  // About 555 real Tab presses, each a browser round trip that cannot be batched: 3.6-7.1 s at load 15 but 18-30 s at
  // load 40-80 (it hit the 30 s timeout once with ten CPU burners added), so it gets the slow-test timeout.
  test.slow();
  await expectKeyboardWalk(page, LISTING);
});

test("the keyboard reaches every link and revealed control in page order on a bag page, with a visible focus ring", async ({
  page,
}) => {
  const reached = await expectKeyboardWalk(page, ONE_BUILD_BAG);
  // One build: no Versions table, so no scrollable table wrapper to stop on.
  expect(reached).not.toContain("tabindex:table-wrap");
});

/** Whether the Versions table is wider than its scroll box, as the controls script measures it. */
const buildsTableScrolls = (page: Page) =>
  page.locator(".builds-sec .table-wrap").evaluate((box) => box.scrollWidth > box.clientWidth);

test("the keyboard stops on the Versions table where a narrow screen makes it scroll, with a visible focus ring", async ({
  page,
}) => {
  // The table's 30rem minimum is wider than a 375 px phone, so its box scrolls and must be reachable to scroll it.
  await page.setViewportSize({ width: 375, height: 740 });
  const reached = await expectKeyboardWalk(page, MULTI_BUILD_BAG);
  expect(await buildsTableScrolls(page), "the Versions table scrolls at 375 px").toBe(true);
  expect(reached).toContain("tabindex:table-wrap");
});

test("the keyboard skips the Versions table where it fits, as there is nothing to scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const reached = await expectKeyboardWalk(page, MULTI_BUILD_BAG);
  expect(await buildsTableScrolls(page), "the Versions table fits at 1280 px").toBe(false);
  expect(reached).not.toContain("tabindex:table-wrap");
});

test("the first Tab shows the skip link, which moves focus and the scroll to the main content", async ({ page }) => {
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
    // At the start of main, or on a fabric note just after its repeated sheet menu.
    const target = page.locator(path.startsWith("/fabrics/") ? "main .sheet-nav + #main" : "main > #main:first-child");
    await expect(target, path).toBeFocused();
    const ringed = await target.evaluate((el) => {
      const style = getComputedStyle(el);
      return style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2;
    });
    expect(ringed, `${path}: focus ring on the target`).toBe(true);
    expect(new URL(page.url()).hash, path).toBe("#main");
    // Scrolled until the target (the top of main, or on a fabric note the point after its menu) is at the top of the
    // window, or as far as the page goes.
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
    // The next Tab lands inside main and past any repeated navigation the skip link bypasses.
    expect(
      await page.evaluate(() => {
        const focused = document.activeElement;
        return focused?.closest("main") != null && focused.closest("nav.sheet-nav") == null;
      }),
      path,
    ).toBe(true);
  }
});

test("after a click on text inside main, Tab carries on from there, not from the top of main", async ({ page }) => {
  // Ready first: the controls take a table that needs no scrolling out of the Tab order, and with it any focus on it.
  await gotoReady(page, LISTING);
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

test("the listing's jump nav links to its four sections, and each exists", async ({ page }) => {
  await page.goto(LISTING);
  const nav = page.getByRole("navigation", { name: "Jump to a section or backpack" });
  for (const [name, id] of [
    ["Chart", "map"],
    ["Specs, drawings and reviews", "packs"],
    ["Comparison table", "table"],
    ["References", "about"],
  ] as const) {
    await expect(nav.getByRole("link", { name, exact: true })).toHaveAttribute("href", `#${id}`);
    await expect(page.locator(`main section#${id}`)).toHaveCount(1);
  }
});

test("the listing island loads only after interaction, and only on the listing", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (request) => requested.push(new URL(request.url()).pathname));
  await page.goto(ONE_BUILD_BAG);
  await page.locator("main").click({ position: { x: 1, y: 1 } });
  await page.goto(LISTING);
  await page.waitForTimeout(500);
  expect(requested.filter((p) => /^\/assets\/listing-[A-Za-z0-9_-]{8}\.js$/.test(p))).toEqual([]);
  await page.locator("[data-sort-select]").focus();
  await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
  expect(requested.filter((p) => /^\/assets\/listing-[A-Za-z0-9_-]{8}\.js$/.test(p))).toHaveLength(1);
});

test("no page scrolls sideways at 320 px wide", async ({ page }) => {
  const bags = await bagPaths(page);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of [LISTING, ...bags, "/no-such-page"]) {
    await gotoReady(page, path);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, path).toBeLessThanOrEqual(320);
  }
});

test("no page scrolls sideways at 320 px wide with the text size at 200% (N12)", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the browser's text size is set through the Chromium DevTools protocol");
  const bags = await bagPaths(page);
  await page.setViewportSize({ width: 320, height: 640 });
  // The browser's own text-size setting, as a visitor would raise it: 32 px default instead of 16 px.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
  for (const path of [LISTING, ...bags, "/no-such-page"]) {
    await gotoReady(page, path);
    const { width, rootFont } = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      rootFont: getComputedStyle(document.documentElement).fontSize,
    }));
    expect(rootFont, path).toBe("32px");
    expect(width, path).toBeLessThanOrEqual(320);
  }
});

test("on a phone the weight column shows beside the model column, and the header row stays in view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await gotoReady(page, LISTING);
  const table = page.locator(".table-scroll");
  await table.scrollIntoViewIfNeeded();
  /** The header cells' edges, against the scroll box's, and whether each is what is painted at its own middle. */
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
  // Centre the scroll box in the viewport so a subpixel border offset at y = 0 cannot clip the header's top edge.
  await table.evaluate((box) => box.scrollIntoView({ block: "center" }));
  const before = await header();
  expect(before.scrolled).toBe(0);
  expect(before.weight.left).toBeGreaterThanOrEqual(before.name.right - 1);
  expect(before.weight.right).toBeLessThanOrEqual(before.width);
  await expect(table.locator('thead th[data-sort-key="weight"]')).toBeInViewport({ ratio: 1 });
  // The box is shorter than the screen, so its rows scroll under the header.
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

  // Focus and tab into the table so the listing island mounts, then check the sticky header stays clear.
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

  // At 320 px Weight still fits beside Model after sort buttons load; short enlarged viewports keep rows visible.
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

test("on a narrow phone a weight's note leaves the weight column in view, in both unit systems", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await gotoReady(page, LISTING);
  const table = page.locator(".table-scroll");
  // Every note a weight can carry, on the first row, whatever the listed bags' own weights need today.
  await table
    .locator("tbody [data-unit='g']")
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
    // The click scrolled back to the page header, and the browser skips the layout of a table off screen.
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

test("the maker column shows the maker name", async ({ page }) => {
  await page.goto(LISTING);
  const maker = page
    .locator('.table-scroll tbody tr[data-maker="Db Journey"] td[data-sort-value="Db Journey"]')
    .first();
  await expect(maker).toBeVisible();
  await expect(maker).toHaveText("Db Journey");
});

test("on a phone, tabbing to a model link under the held header scrolls it clear (WCAG 2.4.11)", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await gotoReady(page, LISTING);
  const table = page.locator(".table-scroll");
  await table.evaluate((box) => box.scrollIntoView({ block: "start" }));
  // Wait for ResizeObserver to restore tabindex once content-visibility: auto lays out the table on screen.
  await expect(table).toHaveAttribute("tabindex", "0");
  // Focus and tab into the table so the listing island mounts before checking keyboard focus scrolling.
  await table.focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
  /** Whether the third row's model link is what is painted at the middle of each of its lines (it may wrap). */
  const linkState = () =>
    table.evaluate((box) => {
      const link = box.querySelectorAll("tbody th > a")[2] as HTMLAnchorElement;
      const uncovered = [...link.getClientRects()].every((r) =>
        link.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)),
      );
      return { focused: document.activeElement === link, uncovered };
    });
  // Focus the control before that link without scrolling, then put the link just under the header's top edge.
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

test("on a phone the chart draws its text at full size and scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(LISTING);
  // `#map` uses `content-visibility: auto`: bring it into view so the chart is laid out as a reader sees it.
  await page.locator("#map").scrollIntoViewIfNeeded();
  // The size as drawn: the stated size times the scale from the viewBox to the screen.
  const sizes = await page.locator("svg.chart text").evaluateAll((texts) =>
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
  const region = page.getByRole("region", { name: "Weight against volume chart", exact: true });
  await expect(region).toBeVisible();
  const wrap = await page.locator(".chart-wrap").evaluate((el) => ({ scroll: el.scrollWidth, width: el.clientWidth }));
  expect(wrap.scroll).toBeGreaterThan(wrap.width);
});

test("each card keeps its labels with their values at phone widths (G1)", async ({ page }) => {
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
          // In the two-column spec grid the next cell's label sits beside this cell; only a label in the same
          // cell (or a grid with no cells) must start below this pair.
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

test("every list keeps its list role where its markers are hidden (G4)", async ({ page }) => {
  await page.goto(LISTING);
  await expect(page.locator("main ol.cards")).toHaveAttribute("role", "list");
  // The cards, the jump links, each card's claims and the references are lists; each keeps its role.
  const lists = page.locator("main ol, main ul");
  expect(await lists.count()).toBeGreaterThan(1);
  expect(await lists.evaluateAll((els) => els.filter((el) => el.getAttribute("role") !== "list").length)).toBe(0);
});

test("both templates restore from the back/forward cache (N10)", async ({ playwright, browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "the browser is launched here with Chromium's back/forward cache enabled");
  // Playwright starts Chromium with --disable-back-forward-cache, and its headless shell never caches, so this test
  // launches full Chromium (new headless) without that switch. A restored page fires pageshow with persisted set and
  // no load event, so navigation waits only for commit and then for the page's own pageshow record. Each page clears
  // its record on pagehide, so it enters the cache with none and a record seen later is from its own restore (N15).
  const browser = await playwright.chromium.launch({
    channel: "chromium",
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
});

test("the page follows the system colour scheme", async ({ page }, testInfo) => {
  await page.goto(LISTING);
  const dark = testInfo.project.name.endsWith("-dark");
  const [r = 0, g = 0, b = 0] = await page.evaluate(() =>
    (getComputedStyle(document.body).backgroundColor.match(/\d+/g) ?? []).map(Number),
  );
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  expect(dark ? luminance < 0.2 : luminance > 0.8).toBe(true);
});

test("pages are complete with scripts off", async ({ browser, page }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const off = await context.newPage();
    for (const path of [LISTING, ONE_BUILD_BAG]) {
      await page.goto(path);
      await off.goto(new URL(path, page.url()).href);
      expect(await off.locator("main").textContent(), path).toBe(await page.locator("main").textContent());
    }
  } finally {
    await context.close();
  }
});

test("the listing, a bag page and a fabric note log no error and no CSP violation, Chromium's own log included", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "the browser's own log (header parse errors) is read through Chromium's DevTools protocol",
  );
  // Page console errors and CSP violations, as `watch` records them, plus the browser's own log entries, which
  // Playwright's console event does not carry: a header the browser cannot parse is reported only there.
  const problems = await watch(page);
  const cdp = await page.context().newCDPSession(page);
  cdp.on("Log.entryAdded", ({ entry }) => {
    if (entry.level === "error" || /content security policy|permissions-policy/i.test(entry.text)) {
      problems.push(`${entry.source}: ${entry.text}`);
    }
  });
  await cdp.send("Log.enable");
  for (const path of [LISTING, ONE_BUILD_BAG, "/fabrics/ultra"]) {
    // Wait for the deferred controls module to run (ADR-0051), so its errors and violations are recorded too.
    const response = await gotoReady(page, path);
    expect(response?.status(), path).toBe(200);
    if (path === LISTING) {
      // Using the listing controls loads the lazy listing island; wait for it to mount.
      await page.locator("[data-sort-select]").focus();
      await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
    }
  }
  expect(problems).toEqual([]);
});

test("a string written to a Trusted Types sink and a new Trusted Types policy are refused and recorded as violations by the console watch (positive control)", async ({
  page,
}) => {
  // The checks above that expect no console problem also cover Trusted Types: this shows a violation reaches them.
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
  // `trusted-types 'none'`: no policy may be created, so no script can turn a string into a trusted type.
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

// The header's rows at each width: one when there is room (nav left, controls right); on a phone the wordmark, the links
// and the controls stack in HTML/Tab order (3 rows); between, the controls drop under the nav only where needed.
const HEADER_ROWS = [
  { width: 320, listing: 3, note: 3 },
  { width: 375, listing: 3, note: 3 },
  { width: 744, listing: 1, note: 1 },
  { width: 768, listing: 1, note: 1 },
  { width: 1100, listing: 1, note: 1 },
  { width: 1280, listing: 1, note: 1 },
  { width: 1440, listing: 1, note: 1 },
];

test("the header fits: section links that never scroll, in as few rows as the width allows", async ({ page }) => {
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
        // The row of section links, without the wordmark: one line even where the wordmark takes its own.
        const links = [...nav.querySelectorAll("a:not(.wordmark)")].map((a) => a.getBoundingClientRect().top);
        return {
          links: links.length,
          linkRows: new Set(links.map(Math.round)).size,
          rows: middles.filter((m, i) => i === 0 || m - (middles[i - 1] ?? 0) > 4).length,
          // A phone's note header drops the nav's own box, so the header's box is measured too.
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

test("printed, the chart fits the page instead of keeping its screen minimum width", async ({ page }) => {
  await page.goto(LISTING);
  await page.emulateMedia({ media: "print" });
  expect(await page.locator("svg.chart").evaluate((el) => getComputedStyle(el).minWidth)).toBe("0px");
  await page.emulateMedia({ media: "screen" });
  expect(await page.locator("svg.chart").evaluate((el) => getComputedStyle(el).minWidth)).toBe("860px");
});

test("a phone's note header keeps the Site landmark, and the keyboard goes wordmark, links, theme", async ({
  page,
}) => {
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
    // Visual reading order (top-to-bottom, then left-to-right) matches Tab order: wordmark, links, theme.
    for (let i = 1; i < boxes.length; i++) {
      const prev = boxes[i - 1] as { x: number; y: number; height: number };
      const curr = boxes[i] as { x: number; y: number; height: number };
      const sameRow = Math.abs(curr.y + curr.height / 2 - (prev.y + prev.height / 2)) <= 4;
      expect(sameRow ? curr.x > prev.x : curr.y > prev.y, `${width} px visual order at stop ${i}`).toBe(true);
    }
  }
});

test("the fabric notes row opens with the current page in view, clear of the fade, without moving the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/fabrics/dcf", "/fabrics/compare", "/glossary"]) {
    await gotoReady(page, path);
    const seen = await page.locator(".sheet-nav").evaluate((row) => {
      const current = row.querySelector("[aria-current]")?.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      // The fade covers the row's last 1.25rem, and its first while it is scrolled.
      return {
        scrolls: row.scrollLeft > 0,
        startFaded: getComputedStyle(row).maskImage.startsWith("linear-gradient(90deg, rgba(0, 0, 0, 0)"),
        inView: current !== undefined && current.left >= box.left + 20 - 0.5 && current.right <= box.right - 20 + 0.5,
        pageMoved: window.scrollX !== 0 || window.scrollY !== 0,
      };
    });
    expect(seen, path).toEqual({ scrolls: true, startFaded: true, inView: true, pageMoved: false });
    // Back at its start nothing is cut off there, so that end is no longer faded.
    await page.locator(".sheet-nav").evaluate((row) => {
      row.scrollLeft = 0;
    });
    await expect(page.locator(".sheet-nav"), path).not.toHaveAttribute("data-scrolled");
  }
});

// The site nav no longer scrolls, so it has no fade and no held wordmark; the fabric notes row still has the fade.
for (const { name, links: selector, paths, fade } of [
  { name: "the site nav", links: ".topnav a", paths: ["/fabrics/ultra", LISTING], fade: 0 },
  { name: "the scrolling fabric notes row", links: ".sheet-nav a", paths: ["/fabrics/ultra", "/glossary"], fade: 20 },
]) {
  test(`Shift+Tab back through ${name} never hides the focused link (WCAG 2.4.11)`, async ({ page }) => {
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
          // A phone's note header drops the site nav's own box; the header's then bounds the link.
          const own = el.closest("nav");
          const row = own?.getClientRects().length ? own : el.closest("header");
          const nav = row?.getBoundingClientRect();
          const atCentre = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          // The fade covers the row's end: the focused link must end before it.
          const edge = (nav?.right ?? Number.POSITIVE_INFINITY) - fadeWidth;
          // Once scrolled, the row's start is faded as wide.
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
