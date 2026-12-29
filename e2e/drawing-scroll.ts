import type { Page } from "@playwright/test";
import type { DrawingTiming } from "../packages/checks/src/drawing-clock.ts";
import { evaluateDrawingClock } from "../packages/checks/src/drawing-clock.ts";

export async function backpackCards(page: Page, path = "/backpacks") {
  const html = await (await page.request.get(path)).text();
  return page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    return Array.from(doc.querySelectorAll(".cards > li.card"), (card) => {
      const src = (view: string) => card.querySelector(`.view-${view} img`)?.getAttribute("src");
      return {
        id: card.id,
        // The smallest version's: on the card itself, or on each version's own label.
        litres: Math.floor(
          Math.min(
            ...[card, ...card.querySelectorAll("[data-vol]")]
              .filter((el) => el.hasAttribute("data-vol"))
              .map((el) => Number.parseFloat(el.getAttribute("data-vol") ?? "")),
          ),
        ),
        back: src("back"),
        iso: src("iso"),
        front: src("front"),
        views: Array.from(card.querySelectorAll(".draw img"), (img) => img.getAttribute("src") ?? ""),
      };
    });
  }, html);
}

export async function slowDrawingConnection(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: 200000,
    uploadThroughput: 93750,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    // The site's five-second fallback would start held drawings mid-scroll on a slow machine and hide a late release.
    const later = window.setTimeout.bind(window);
    window.setTimeout = ((run: TimerHandler, ms?: number, ...args: unknown[]) =>
      (ms ?? 0) >= 5000 ? 0 : later(run, ms, ...args)) as typeof window.setTimeout;
    let cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number };
        if (!shift.hadRecentInput) cls += shift.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
    Object.defineProperty(window, "drawingShift", { get: () => cls });
  });
}

export interface DrawingRequestTracker {
  setStep(step: number): void;
  get(src: string): number | undefined;
}

export function trackDrawingRequests(page: Page): DrawingRequestTracker {
  let step = 0;
  const seen = new Map<string, number>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/drawings/")) return;
    const key = url.pathname + url.search;
    if (!seen.has(key)) seen.set(key, step);
  });
  return {
    setStep(next: number) {
      step = next;
    },
    get(src: string) {
      return seen.get(src);
    },
  };
}

export async function measureDrawingLoads(
  page: Page,
  tracker?: DrawingRequestTracker,
  {
    toBottom = false,
    decodedAtLoad = new Set<string>(),
    stepPx = 100,
  }: { toBottom?: boolean; decodedAtLoad?: ReadonlySet<string>; stepPx?: number } = {},
) {
  const readPositions = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLImageElement>("li.card .draw img")].map((image) => {
        const src = image.getAttribute("src") ?? "missing source";
        const drawn = image.getBoundingClientRect();
        const hidden = !drawn.width || !drawn.height;
        const box = hidden ? (image.closest(".im")?.getBoundingClientRect() ?? drawn) : drawn;
        const clip = image.closest(".drawing-strip")?.getBoundingClientRect();
        const inView =
          box.width > 0 &&
          box.height > 0 &&
          box.top < innerHeight &&
          box.bottom > 0 &&
          box.left < innerWidth &&
          box.right > 0 &&
          !(clip && (box.right <= clip.left || box.left >= clip.right));
        return { src, inView, hidden };
      }),
    );

  const allSrcs = new Set<string>();
  const shownStep = new Map<string, number>();
  const hiddenInView: string[] = [];

  const recordStep = async (step: number) => {
    const rows = await readPositions();
    for (const row of rows) {
      allSrcs.add(row.src);
      if (row.inView && !shownStep.has(row.src)) {
        shownStep.set(row.src, step);
        if (row.hidden) hiddenInView.push(row.src);
      }
    }
  };

  tracker?.setStep(0);
  await recordStep(0);

  let settled = 0;
  let steps = 0;
  for (let step = 1; ; step++) {
    steps = step;
    tracker?.setStep(step);
    const state = await page.evaluate(
      async ({ toBottom, stepPx }) => {
        const cards = document.querySelectorAll("li.card");
        const lastCard = cards[cards.length - 1];
        const pastCards = !toBottom && lastCard !== undefined && lastCard.getBoundingClientRect().bottom <= innerHeight;
        const atBottom = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
        // A row is swiped once its first drawing shows, which stands lower than a taller one after it.
        const visibleStrips = [...document.querySelectorAll<HTMLElement>(".drawing-strip")].filter((strip) => {
          const { top = Infinity } = strip.querySelector(".im")?.getBoundingClientRect() ?? {};
          const { bottom } = strip.getBoundingClientRect();
          return top < innerHeight && bottom > 0 && strip.scrollWidth > strip.clientWidth;
        });
        if (!atBottom && !pastCards) scrollBy({ top: stepPx, behavior: "instant" });
        let stripsDone = true;
        for (const strip of visibleStrips) {
          if (strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1) {
            strip.scrollLeft = Math.min(strip.scrollWidth, strip.scrollLeft + stepPx);
            stripsDone = false;
          }
        }
        await new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))),
        );
        return { atBottom, pastCards, stripsDone };
      },
      { toBottom, stepPx },
    );

    await recordStep(step);

    if ((state.atBottom || state.pastCards) && state.stripsDone) {
      settled++;
      if (settled >= 2) break;
    } else {
      settled = 0;
    }
  }

  await page.locator("li.card .draw img").evaluateAll((images) =>
    Promise.all(
      images.map((el) => {
        const image = el as HTMLImageElement;
        return image.complete
          ? Promise.resolve()
          : new Promise<void>((done) => {
              image.addEventListener("load", () => done(), { once: true });
              image.addEventListener("error", () => done(), { once: true });
            });
      }),
    ),
  );
  await page.waitForLoadState("networkidle");

  const pageMetrics = await page.evaluate(() => {
    const brokenImages = [...document.querySelectorAll<HTMLImageElement>("li.card .draw img")]
      .filter((image) => !image.complete || image.naturalWidth === 0)
      .map((image) => image.getAttribute("src") ?? "missing source");
    const resources = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter((entry) =>
      new URL(entry.name).pathname.startsWith("/drawings/"),
    );
    const bytesBySrc: Record<string, number> = {};
    for (const entry of resources) {
      const { pathname, search } = new URL(entry.name);
      bytesBySrc[pathname + search] = entry.encodedBodySize;
    }
    return {
      brokenImages,
      bytesBySrc,
      requests: resources.map((entry) => {
        const { pathname, search } = new URL(entry.name);
        return pathname + search;
      }),
      encodedBytes: resources.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
      decodedBytes: resources.reduce((sum, entry) => sum + entry.decodedBodySize, 0),
      cls: (window as unknown as { drawingShift?: number }).drawingShift ?? 0,
    };
  });

  const timings: DrawingTiming[] = [...allSrcs].map((src) => {
    return {
      src,
      requestStep: tracker?.get(src) ?? null,
      shownStep: shownStep.get(src) ?? null,
      encodedBytes: pageMetrics.bytesBySrc[src] ?? 0,
      decodedAtLoad: decodedAtLoad.has(src),
    };
  });
  const clock = tracker && evaluateDrawingClock(timings, { stepPx });

  return {
    ...pageMetrics,
    hiddenInView,
    judged: timings.map(({ src }) => src),
    late: clock?.late ?? [],
    closest: clock?.closest ?? null,
    steps,
  };
}
