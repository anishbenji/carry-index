import type { Page } from "@playwright/test";

/** Read the order before navigation so the first drawing can be stalled before Chromium requests it. */
export async function backpackCards(page: Page, path = "/backpacks") {
  const html = await (await page.request.get(path)).text();
  return page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    return Array.from(doc.querySelectorAll(".cards > li.card"), (card) => {
      const src = (view: string) => card.querySelector(`.view-${view} img`)?.getAttribute("src");
      return {
        id: card.id,
        litres: Math.floor(Number(card.getAttribute("data-capacity-l"))),
        back: src("back"),
        iso: src("iso"),
        front: src("front"),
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

/** A steady 600 CSS px/s reading scroll; phone strips also traverse once as their card enters view. */
export async function scrollDrawings(page: Page) {
  const scroll = await page.evaluate(
    () =>
      new Promise<{ blank: string[]; durationMs: number }>((resolve) => {
        const seen = new Set<Element>();
        const strips = new Set<Element>();
        const blank: string[] = [];
        const start = performance.now();
        let previous = start;
        const frame = (now: number) => {
          for (const strip of document.querySelectorAll<HTMLElement>(".drawing-strip")) {
            const box = strip.getBoundingClientRect();
            if (
              !strips.has(strip) &&
              box.top < innerHeight &&
              box.bottom > 0 &&
              strip.scrollWidth > strip.clientWidth
            ) {
              strips.add(strip);
              strip.scrollTo({ left: strip.scrollWidth, behavior: "smooth" });
            }
          }
          for (const image of document.querySelectorAll<HTMLImageElement>("li.card .draw img")) {
            const drawn = image.getBoundingClientRect();
            const hidden = !drawn.width || !drawn.height;
            const box = hidden ? (image.closest(".im")?.getBoundingClientRect() ?? drawn) : drawn;
            const clip = image.closest(".drawing-strip")?.getBoundingClientRect();
            if (
              seen.has(image) ||
              box.width === 0 ||
              box.height === 0 ||
              box.top >= innerHeight ||
              box.bottom <= 0 ||
              box.left >= innerWidth ||
              box.right <= 0 ||
              (clip && (box.right <= clip.left || box.left >= clip.right))
            )
              continue;
            seen.add(image);
            if (hidden || !image.complete || image.naturalWidth === 0)
              blank.push(image.getAttribute("src") ?? "missing source");
          }
          if (scrollY + innerHeight >= document.documentElement.scrollHeight - 1) {
            resolve({ blank, durationMs: now - start });
            return;
          }
          scrollBy({ top: (Math.min(now - previous, 100) * 600) / 1000, behavior: "instant" });
          previous = now;
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
  );
  await page.waitForLoadState("networkidle");
  const metrics = await page.evaluate(() => {
    const resources = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter((entry) =>
      new URL(entry.name).pathname.startsWith("/drawings/"),
    );
    return {
      requests: resources.map((entry) => {
        const { pathname, search } = new URL(entry.name);
        return pathname + search;
      }),
      encodedBytes: resources.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
      decodedBytes: resources.reduce((sum, entry) => sum + entry.decodedBodySize, 0),
      cls: (window as unknown as { drawingShift: number }).drawingShift,
    };
  });
  return { ...scroll, ...metrics };
}
