import type { Page } from "@playwright/test";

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

export async function slowDrawingConnection(
  page: Page,
  { cpuThrottle = 4 }: { cpuThrottle?: number } = {},
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: 200000,
    uploadThroughput: 93750,
  });
  if (cpuThrottle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottle });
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

export async function measureDrawingLoads(
  page: Page,
  requested: ReadonlySet<string>,
  { toBottom = false, minLeadPx = 600, stepPx = 100 }: { toBottom?: boolean; minLeadPx?: number; stepPx?: number } = {},
) {
  const readPositions = () =>
    page.evaluate(() => {
      const cards = [...document.querySelectorAll("li.card")];
      const rows = cards.flatMap((card, cardIndex) =>
        [...card.querySelectorAll<HTMLImageElement>(".draw img")].map((image) => {
          const src = image.getAttribute("src") ?? "missing source";
          const drawn = image.getBoundingClientRect();
          const hidden = !drawn.width || !drawn.height;
          const box = hidden ? (image.closest(".im")?.getBoundingClientRect() ?? drawn) : drawn;
          const clip = image.closest(".drawing-strip")?.getBoundingClientRect();
          const vGap = box.top - innerHeight;
          const hGap = clip ? box.left - clip.right : box.left - innerWidth;
          const inView =
            box.width > 0 &&
            box.height > 0 &&
            box.top < innerHeight &&
            box.bottom > 0 &&
            box.left < innerWidth &&
            box.right > 0 &&
            !(clip && (box.right <= clip.left || box.left >= clip.right));
          return { src, cardIndex, leadPx: Math.round(Math.max(vGap, hGap)), inView, hidden };
        }),
      );
      return rows;
    });

  const initial = await readPositions();
  const initialLead = new Map<string, { leadPx: number; cardIndex: number }>();
  const leadAtRequest = new Map<string, number>();
  const requestedAtLoad = new Set<string>();
  const seen = new Set<string>();
  const hiddenInView: string[] = [];

  for (const row of initial) {
    initialLead.set(row.src, { leadPx: row.leadPx, cardIndex: row.cardIndex });
    if (requested.has(row.src)) {
      requestedAtLoad.add(row.src);
      leadAtRequest.set(row.src, row.leadPx);
    }
    if (row.inView) {
      seen.add(row.src);
      if (row.hidden) hiddenInView.push(row.src);
    }
  }

  let settled = 0;
  for (;;) {
    const state = await page.evaluate(
      async ({ toBottom, stepPx }) => {
        const cards = document.querySelectorAll("li.card");
        const lastCard = cards[cards.length - 1];
        const pastCards = !toBottom && lastCard !== undefined && lastCard.getBoundingClientRect().bottom <= innerHeight;
        const atBottom = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
        if (!atBottom && !pastCards) scrollBy({ top: stepPx, behavior: "instant" });
        let stripsDone = true;
        for (const strip of document.querySelectorAll<HTMLElement>(".drawing-strip")) {
          const box = strip.getBoundingClientRect();
          if (box.top < innerHeight && box.bottom > 0 && strip.scrollWidth > strip.clientWidth) {
            if (strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1) {
              strip.scrollLeft = Math.min(strip.scrollWidth, strip.scrollLeft + stepPx);
              stripsDone = false;
            }
          }
        }
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return { atBottom, pastCards, stripsDone };
      },
      { toBottom, stepPx },
    );

    const rows = await readPositions();
    for (const row of rows) {
      if (requested.has(row.src) && !leadAtRequest.has(row.src)) {
        leadAtRequest.set(row.src, row.leadPx);
      }
      if (row.inView && !seen.has(row.src)) {
        seen.add(row.src);
        if (row.hidden) hiddenInView.push(row.src);
      }
    }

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
      cls: (window as unknown as { drawingShift: number }).drawingShift,
    };
  });

  const lateRequests: string[] = [];
  const cardLeads = new Map<number, { minLeadPx: number; encodedBytes: number }>();
  for (const [src, info] of initialLead) {
    const lead = leadAtRequest.get(src);
    if (info.leadPx <= minLeadPx) {
      if (!requestedAtLoad.has(src)) lateRequests.push(`${src} (not requested at load; lead=${lead ?? "never"}px)`);
    } else if (lead === undefined || lead < minLeadPx) {
      lateRequests.push(`${src} (lead=${lead ?? "never"}px < ${minLeadPx}px)`);
    }
    if (info.leadPx > minLeadPx) {
      const prev = cardLeads.get(info.cardIndex) ?? { minLeadPx: Number.POSITIVE_INFINITY, encodedBytes: 0 };
      cardLeads.set(info.cardIndex, {
        minLeadPx: Math.min(prev.minLeadPx, lead ?? 0),
        encodedBytes: prev.encodedBytes + (pageMetrics.bytesBySrc[src] ?? 0),
      });
    }
  }

  const slowCards: string[] = [];
  for (const [cardIndex, { minLeadPx: lead, encodedBytes }] of cardLeads) {
    const transferSeconds = 0.15 + encodedBytes / 200_000;
    const leadSeconds = lead / 600;
    if (transferSeconds > leadSeconds) {
      slowCards.push(
        `card ${cardIndex}: ${encodedBytes} B needs ${transferSeconds.toFixed(2)}s > ${leadSeconds.toFixed(2)}s (${lead}px)`,
      );
    }
  }

  const minLaterLeadPx = [...initialLead.entries()]
    .filter(([, info]) => info.leadPx > minLeadPx)
    .reduce((min, [src]) => Math.min(min, leadAtRequest.get(src) ?? 0), Number.POSITIVE_INFINITY);

  return {
    ...pageMetrics,
    hiddenInView,
    lateRequests,
    slowCards,
    minLaterLeadPx,
  };
}

export async function scrollDrawings(page: Page, { toBottom = false }: { toBottom?: boolean } = {}) {
  const scroll = await page.evaluate(
    ({ toBottom }) =>
      new Promise<{ blank: string[]; durationMs: number }>((resolve) => {
        const seen = new Set<HTMLImageElement>();
        const strips = new Set<HTMLElement>();
        const blank: string[] = [];
        const start = performance.now();
        let previous = start;
        let settled = 0;
        const finish = (durationMs: number) => {
          void Promise.all(
            [...seen].map((image) =>
              image.complete
                ? Promise.resolve()
                : new Promise<void>((done) => {
                    image.addEventListener("load", () => done(), { once: true });
                    image.addEventListener("error", () => done(), { once: true });
                  }),
            ),
          ).then(() => resolve({ blank, durationMs }));
        };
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
          const images = document.querySelectorAll<HTMLImageElement>("li.card .draw img");
          for (const image of images) {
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
          const stripsDone = [...strips].every(
            (strip) => strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1,
          );
          const cards = document.querySelectorAll("li.card");
          const lastCard = cards[cards.length - 1];
          const pastCards =
            !toBottom && lastCard !== undefined && lastCard.getBoundingClientRect().bottom <= innerHeight;
          const atBottom = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
          if (!toBottom && images.length > 0 && seen.size === images.length && stripsDone) {
            finish(now - start);
            return;
          }
          if ((atBottom || pastCards) && stripsDone) {
            settled++;
            if (settled >= 2) {
              finish(now - start);
              return;
            }
          } else {
            settled = 0;
          }
          if (!atBottom && !pastCards) {
            scrollBy({ top: (Math.min(now - previous, 100) * 600) / 1000, behavior: "instant" });
          }
          previous = now;
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
    { toBottom },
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
