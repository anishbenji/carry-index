import { chromium } from "@playwright/test";
import type { LighthousePage } from "./lighthouse.ts";
import { settlePages } from "./pages-by-size.ts";

/** The one browser global used here: this workspace's types are Bun's, whose observer knows no paints. */
interface BrowserGlobals {
  PerformanceObserver: new (
    seen: (paints: { getEntries(): { url: string }[] }) => void,
  ) => { observe(options: { type: string; buffered: boolean }): void };
}

/** The phone screen Lighthouse emulates, since what paints largest depends on it. */
const PHONE = { viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true };

/**
 * `settlePages` on the built site served at `origin` on this machine, in the Chromium at `executablePath`, which can
 * reach nothing else. Starts no browser when there is nothing to settle.
 */
export async function settlePagesAt(
  origin: string,
  pages: readonly LighthousePage[],
  executablePath: string,
): Promise<LighthousePage[]> {
  if (pages.every((page) => page.candidates === undefined)) return [...pages];
  const args = ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"];
  if (process.platform === "linux" && process.env.GITHUB_ACTIONS === "true") args.push("--no-sandbox");
  const browser = await chromium.launch({ headless: true, executablePath, args });
  try {
    return await settlePages(pages, async (path) => {
      const page = await browser.newPage(PHONE);
      try {
        const response = await page.goto(`${origin}${path}`, { waitUntil: "networkidle" });
        if (response?.status() !== 200) throw new Error(`${path} answered HTTP ${response?.status() ?? "nothing"}`);
        return await page.evaluate(
          () =>
            new Promise<"text" | "image">((resolve, reject) => {
              setTimeout(() => reject(new Error("no largest paint was recorded")), 5000);
              const { PerformanceObserver: Observer } = globalThis as unknown as BrowserGlobals;
              new Observer((paints) => resolve(paints.getEntries().at(-1)?.url ? "image" : "text")).observe({
                type: "largest-contentful-paint",
                buffered: true,
              });
            }),
        );
      } finally {
        await page.close();
      }
    });
  } finally {
    await browser.close();
  }
}
