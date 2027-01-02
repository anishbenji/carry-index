import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { chromium, expect, test } from "@playwright/test";
import { combinedListings } from "../apps/web/src/directory.ts";
import { backpackFallbacks } from "../apps/web/src/routes.ts";
import { DRAWINGS } from "../apps/web/test/drawing-tables.ts";
import { isPlainPng } from "../packages/deploy/src/icons.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";
import { BAGS_PAGES } from "./bags-pages.ts";
import { exportedModels } from "./drawing-catalogue.ts";
import { POSTS } from "./journal.ts";
import { KEEP_DRAWING } from "./launch.ts";
import { LATER_MAKERS_PAGES } from "./makers-pages.ts";
import { gotoReady, watch } from "./ready.ts";

const CONTENT = [
  "/fabrics",
  "/fabrics/ultra",
  "/fabrics/graflyte",
  "/fabrics/uhmwpe",
  "/fabrics/dcf",
  "/fabrics/canvas",
  "/fabrics/x-pac",
  "/fabrics/ecopak",
  "/fabrics/nylon",
  "/fabrics/nylon-makers",
  "/fabrics/polyester-makers",
  "/fabrics/ultra-makers",
  "/fabrics/x-pac-makers",
  ...LATER_MAKERS_PAGES,
  "/fabrics/polyester",
  "/fabrics/compare",
  "/glossary",
  "/learn",
  "/about",
  "/sources",
  "/sources/makers",
  // The list and one post: every post has the same page around its text.
  ...(POSTS.length > 0 ? ["/journal", ...POSTS.slice(0, 1)] : []),
];

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];
const ORIGIN = "https://carryjournal.com";
const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const headingLevels = (page: Page) =>
  page.locator("h1, h2, h3, h4, h5, h6").evaluateAll((hs) => hs.map((h) => Number(h.tagName.slice(1))));

function expectHeadingsInOrder(levels: number[]): void {
  expect(levels[0]).toBe(1);
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  for (let i = 1; i < levels.length; i++) expect(levels[i] ?? 0).toBeLessThanOrEqual((levels[i - 1] ?? 0) + 1);
}

test("sitemap.xml lists home, the listing, every public bag page and every content page, each served with 200", async ({
  page,
}) => {
  const response = await page.request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  const locs = [...(await response.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? "");
  for (const loc of locs) expect(loc.startsWith(`${ORIGIN}/`), loc).toBe(true);
  const paths = locs.map((loc) => loc.slice(ORIGIN.length));
  // ADR-0056: listings that hold the same bags and versions share one main page, the first of them in this order;
  // the sitemap names only main pages, and each listing's canonical link names its main page.
  const models = exportedModels();
  const bags = models.map((model) => `/bags/${model.slug}`);
  expect(bags.length).toBeGreaterThan(0);
  const backpacks = models.filter((model) => model.category === "backpack" && model.builds.length > 0);
  const members = (list: readonly PublicModel[]) =>
    JSON.stringify(list.flatMap((model) => model.builds.map((build) => `${model.slug} ${build.slug}`)).sort());
  const fabrics = ["uhmwpe", "nylon", "polyester", "x-pac", "canvas", "ecopak"].map((fabric) => {
    const list = backpacks.map((model) => ({
      ...model,
      builds: model.builds.filter(
        (build) => build.fabric === fabric || build.alsoFabrics?.some((also) => also === fabric),
      ),
    }));
    return [`/backpacks/${fabric}`, list.filter((model) => model.builds.length > 0)] as const;
  });
  const mains = new Map<string, string>();
  const canonical = new Map<string, string>();
  for (const [path, list] of [
    ...fabrics,
    ["/bags", models.filter((model) => model.builds.length > 0)],
    ["/backpacks", backpacks],
  ] as const) {
    const key = members(list);
    if (!mains.has(key)) mains.set(key, path);
    canonical.set(path, mains.get(key) ?? path);
  }
  // The combined listing has its own canonical page while its lead type is live (ADR-0060).
  for (const [type, path] of [
    ["sling", "/slings"],
    ["pouch", "/pouches"],
    ["tote", "/totes"],
    ["duffel", "/duffels"],
    ["messenger", "/messengers"],
  ] as const) {
    if (models.some((model) => model.category === type && model.builds.length > 0)) canonical.set(path, path);
  }
  for (const [path, main] of canonical) {
    const html = await (await page.request.get(path)).text();
    expect(/<link rel="canonical" href="([^"]+)">/.exec(html)?.[1], path).toBe(`${ORIGIN}${main}`);
  }
  // A list past CARDS_IN_HTML bags has numbered pages, each its own canonical page, and a comparison under its list's.
  const numbered: string[] = [];
  for (const [path, list] of [
    ["/backpacks", backpacks],
    ...fabrics,
    ...combinedListings(models).map((group) => [group.path, group.models] as const),
  ] as const) {
    for (const fallback of backpackFallbacks(list.length)) {
      const html = await (await page.request.get(`${path}/${fallback}`)).text();
      const self = fallback === "compare" ? (canonical.get(path) ?? path) : `${path}/${fallback}`;
      expect(/<link rel="canonical" href="([^"]+)">/.exec(html)?.[1], `${path}/${fallback}`).toBe(`${ORIGIN}${self}`);
      if (fallback !== "compare") numbered.push(self);
    }
  }
  for (const path of BAGS_PAGES.slice(1)) {
    const html = await (await page.request.get(path)).text();
    expect(/<link rel="canonical" href="([^"]+)">/.exec(html)?.[1], path).toBe(`${ORIGIN}${path}`);
    numbered.push(path);
  }
  const listings = [...canonical.values()];
  expect([...new Set(paths)].sort(byCodeUnit)).toEqual(
    [...new Set(["/", ...listings, ...numbered, ...bags, ...CONTENT, ...POSTS])].sort(byCodeUnit),
  );
  // The sitemap omits aliases, but links to those pages also need a preview.
  for (const path of new Set([...paths, "/bags", "/backpacks"])) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    // The gate after a deploy refuses any other query on the site's own addresses.
    const queries = [...html.matchAll(/ src="([^"]+)"/g)]
      .map((found) => new URL(found[1] ?? "", ORIGIN))
      .filter((url) => url.origin === ORIGIN && url.search !== "")
      .filter((url) => !(url.pathname.startsWith("/drawings/") && /^\?v=[0-9a-f]{6}$/.test(url.search)));
    expect(queries.map(String), path).toEqual([]);
    const images = [...html.matchAll(/<meta property="og:image" content="([^"]+)">/g)];
    expect(images, path).toHaveLength(1);
    const url = images[0]?.[1] ?? "";
    expect(url, path).toMatch(/^https:\/\/carryjournal\.com\/assets\/og-[0-9a-f]{12}\.png$/);
    const image = await page.request.get(url.slice(ORIGIN.length));
    expect(image.status(), path).toBe(200);
    const bytes = await image.body();
    expect(isPlainPng(bytes, { width: 1200, height: 630, alpha: false }), path).toBe(true);
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
    expect(url, path).toBe(`${ORIGIN}/assets/og-${hash}.png`);
  }
  const robots = await page.request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
});

test("/.well-known/security.txt is served as UTF-8 plain text, names its own canonical URL, both contacts and the policy", {
  tag: "@once",
}, async ({ request }) => {
  const response = await request.get("/.well-known/security.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toMatch(/^text\/plain;\s*charset=utf-8$/i);
  const lines = (await response.text()).split("\n");
  expect(lines.map((line) => line.split(":")[0])).toEqual([
    "Contact",
    "Contact",
    "Expires",
    "Preferred-Languages",
    "Canonical",
    "Policy",
    "",
  ]);
  expect(lines[0]).toBe("Contact: https://github.com/anishbenji/carry-index/security/advisories/new");
  expect(lines[1]).toBe("Contact: mailto:hello@carryjournal.com");
  expect(lines[4]).toBe(`Canonical: ${ORIGIN}/.well-known/security.txt`);
  expect(lines[5]).toBe("Policy: https://github.com/anishbenji/carry-index/blob/main/SECURITY.md");
});

test("each content page loads with only the shared header's scripts, one h1, headings in order, its own title and no console problem", async ({
  page,
}) => {
  const problems = await watch(page);
  const titles = new Set<string>();
  for (const path of CONTENT) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    const scriptFiles = () =>
      page.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .map((entry) => new URL(entry.name).pathname)
          .filter((file) => file.endsWith(".js")),
      );
    await expect
      .poll(scriptFiles, { message: path })
      .toEqual([expect.stringMatching(/^\/assets\/controls-[A-Za-z0-9_-]{8}\.js$/)]);
    const scripts = await page
      .locator("script")
      .evaluateAll((els) => els.map((el) => ({ src: el.getAttribute("src"), type: el.getAttribute("type") })));
    expect(scripts, path).toEqual([{ src: null, type: null }]);
    expectHeadingsInOrder(await headingLevels(page));
    await expect(page.locator("nav[aria-label='Site'] a[aria-current]"), path).toHaveCount(1);
    titles.add(await page.title());
  }
  expect(titles.size).toBe(CONTENT.length);
  expect(problems).toEqual([]);
});

const bodyLuminance = async (page: Page): Promise<number> => {
  const [r = 0, g = 0, b = 0] = await page.evaluate(() =>
    (getComputedStyle(document.body).backgroundColor.match(/\d+/g) ?? []).map(Number),
  );
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};

test(
  "on a fabric note the boot snippet follows the system theme, keeps the theme button's choice, and the page is complete with scripts off",
  { tag: "@desktop" },
  async ({ browser, page }, testInfo) => {
    const NOTE = "/fabrics/ultra";
    const systemDark = testInfo.project.name.endsWith("-dark");
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    await page.goto(NOTE);
    const inline = await page.locator("script:not([src])").textContent();
    expect(inline).toContain("cj-theme");
    expect(inline).toContain("cj-units");
    await expect(page.locator("[data-units-set]")).toHaveCount(0);

    expect(await theme()).toBeUndefined();
    expect((await bodyLuminance(page)) < 0.2).toBe(systemDark);

    const wanted = systemDark ? "light" : "dark";
    for (let press = 0; press < 3 && (await theme()) !== wanted; press++)
      await page.locator("[data-theme-cycle]").click();
    expect(await theme()).toBe(wanted);
    expect((await bodyLuminance(page)) < 0.2).toBe(!systemDark);

    for (const path of [NOTE, "/glossary"]) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(await theme(), path).toBe(wanted);
    }
    await page.goto(NOTE);
    expect((await bodyLuminance(page)) < 0.2).toBe(!systemDark);

    for (let press = 0; press < 3 && (await theme()) !== undefined; press++) {
      await page.locator("[data-theme-cycle]").click();
    }
    expect(await theme()).toBeUndefined();
    await page.reload();
    expect(await theme()).toBeUndefined();
    expect((await bodyLuminance(page)) < 0.2).toBe(systemDark);

    const context = await browser.newContext({ javaScriptEnabled: false, colorScheme: systemDark ? "dark" : "light" });
    try {
      const off = await context.newPage();
      await off.goto(new URL(NOTE, page.url()).href);
      expect(await off.locator("main").textContent()).toBe(await page.locator("main").textContent());
      expect((await bodyLuminance(off)) < 0.2).toBe(systemDark);
    } finally {
      await context.close();
    }
  },
);

// Opening the linked pages takes most of the time, so they are shared among parts. Each part grows a little with new bags
// until the next is added, at every 150 sets of drawings. A page's part comes from its own address, so every linked page
// is in exactly one part whatever else is linked.
const LINK_PARTS = Math.ceil(Object.keys(DRAWINGS).length / 150);
const linkPart = (path: string) => createHash("sha256").update(path).digest().readUInt32BE() % LINK_PARTS;
for (let part = 0; part < LINK_PARTS; part++)
  test(`every same-site link on the content pages resolves, to an element when it has an anchor, and every other link is https (plus the contact mailto on /about) (part ${part + 1} of ${LINK_PARTS})`, async ({
    page,
  }) => {
    const internal = new Map<string, Set<string>>();
    let sawContactMailto = false;
    for (const path of CONTENT) {
      await page.goto(path);
      const origin = new URL(page.url()).origin;
      const hrefs = await page
        .locator("a[href]")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
      for (const href of hrefs) {
        const url = new URL(href, page.url());
        if (url.origin === origin) {
          const anchors = internal.get(url.pathname) ?? new Set<string>();
          if (url.hash) anchors.add(decodeURIComponent(url.hash.slice(1)));
          internal.set(url.pathname, anchors);
        } else if (path === "/about" && href === "mailto:hello@carryjournal.com") {
          sawContactMailto = true;
        } else {
          expect(href, `${path}: ${href}`).toMatch(/^https:\/\/[^/\\]/);
        }
      }
    }
    expect(sawContactMailto).toBe(true);
    // Every linked page is fetched and only those with linked anchors are opened, below. The parser
    // runs on a blank page because the site's Trusted Types rule refuses it.
    await page.goto("about:blank");
    const linked = [...internal].filter(([path]) => linkPart(path) === part);
    expect(linked.length).toBeGreaterThan(0);
    for (const [path, anchors] of linked) {
      const response = await page.request.get(path);
      expect(response.status(), path).toBe(200);
      if (anchors.size === 0) continue;
      const missing = await page.evaluate(
        ({ html, ids }) => {
          const served = new DOMParser().parseFromString(html, "text/html");
          return ids.filter((id) => !served.getElementById(id));
        },
        { html: await response.text(), ids: [...anchors] },
      );
      expect(missing, path).toEqual([]);
    }
    // A script can still remove an element the served page has. The scripts start after the load event, so `goto` alone is too early.
    for (const [path, anchors] of linked) {
      if (anchors.size === 0) continue;
      expect((await gotoReady(page, path))?.status(), path).toBe(200);
      const removed = await page.evaluate((ids) => ids.filter((id) => !document.getElementById(id)), [...anchors]);
      expect(removed, `${path}, once its scripts have run`).toEqual([]);
    }
  });

test("the fabric notes nav links to every sheet in order, and the hub's sources are on the sources page", async ({
  page,
  browserName,
}) => {
  await page.goto("/fabrics");
  const hrefs = await page
    .locator("nav[aria-label='Fabric notes'] a")
    .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
  expect(hrefs).toEqual([
    "/fabrics",
    "/fabrics/nylon",
    "/fabrics/polyester",
    "/fabrics/x-pac",
    "/fabrics/ecopak",
    "/fabrics/uhmwpe",
    "/fabrics/ultra",
    "/fabrics/graflyte",
    "/fabrics/dcf",
    "/fabrics/canvas",
    "/fabrics/compare",
    "/glossary",
  ]);
  // Hidden text in each citation pollutes find-in-page and copied passages.
  const citations = page.locator("main sup");
  await expect(citations.first()).toHaveText("1,2");
  for (const text of await citations.allTextContents()) expect(text).toMatch(/^\d+(,\d+)*$/);
  await expect(citations.first().getByRole("link").first()).toHaveAccessibleName("source 1");
  const refs = await page.locator("main sup a").evaluateAll((links) => links.map((a) => a.getAttribute("href")));
  expect(refs.length).toBeGreaterThan(0);
  for (const href of refs) expect(href).toMatch(/^\/sources#src-\d+$/);
  await page.goto("/fabrics/ultra");
  const ultraCitations = page.locator("main sup");
  for (const text of await ultraCitations.allTextContents()) expect(text).toMatch(/^\d+(,\d+)*$/);
  const own = await page.locator("main sup a").evaluateAll((links) => links.map((a) => a.getAttribute("href")));
  expect(own.length).toBeGreaterThan(0);
  for (const href of own) expect(href).toMatch(/^#src-\d+$/);
  // Read Chromium's native accessibility tree at a phone viewport without scrolling: Playwright's AccName fallback
  // would pass off-screen citations that lose their "source " prefix natively.
  if (browserName === "chromium") {
    const axBrowser = await chromium.launch({ args: ["--force-renderer-accessibility", KEEP_DRAWING] });
    try {
      const axContext = await axBrowser.newContext({ viewport: { width: 390, height: 844 } });
      const axPage = await axContext.newPage();
      await axPage.goto(page.url());
      const cdp = await axContext.newCDPSession(axPage);
      const { nodes } = await cdp.send("Accessibility.getFullAXTree");
      const axOwn = nodes.flatMap((node) => {
        if (node.role?.value !== "link") return [];
        const url = node.properties?.find((prop) => prop.name === "url")?.value?.value;
        if (typeof url !== "string" || !/#src-\d+$/.test(url)) return [];
        return [{ url, name: String(node.name?.value ?? "") }];
      });
      expect(axOwn).toHaveLength(own.length);
      for (const { url, name } of axOwn) {
        const num = /#src-(\d+)$/.exec(url)?.[1];
        expect(name, url).toBe(`source ${num}`);
      }
    } finally {
      await axBrowser.close();
    }
  }
});

// Playwright's own name check computes the name in the page, so it passes for a citation inside a section that
// `content-visibility: auto` skipped, where Chromium's native tree, which screen readers read, leaves out generated
// text and once named such links by their number alone. Only the native tree at a phone viewport, with nothing
// scrolled into view, shows the difference.
test("every citation on the fabric notes hub is named 'source N' in Chromium's native accessibility tree", {
  tag: "@once",
}, async ({ baseURL }) => {
  const browser = await chromium.launch({ args: ["--force-renderer-accessibility", KEEP_DRAWING] });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(new URL("/fabrics", baseURL).href);
    const count = await page.locator("main sup a").count();
    expect(count).toBeGreaterThan(0);
    const cdp = await context.newCDPSession(page);
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    const links = nodes.flatMap((node) => {
      const url = node.properties?.find((prop) => prop.name === "url")?.value?.value;
      const number = typeof url === "string" ? /\/sources#src-(\d+)$/.exec(url)?.[1] : undefined;
      return node.role?.value === "link" && number ? [{ name: String(node.name?.value ?? ""), number }] : [];
    });
    expect(links).toHaveLength(count);
    const misnamed = links.filter(({ name, number }) => name !== `source ${number}`);
    expect(misnamed).toEqual([]);
  } finally {
    await browser.close();
  }
});

for (const path of CONTENT) {
  test(`axe finds no WCAG 2.2 AA or best-practice violation on ${path}`, async ({ page }) => {
    await gotoReady(page, path);
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(
      results.violations.map((v) => `${path} ${v.id}: ${v.nodes.length}`),
      path,
    ).toEqual([]);
  });
}

test("the keyboard reaches every link and control on a note, the about page and the sources page in order, with a visible focus ring", {
  tag: "@light",
}, async ({ page }) => {
  for (const path of ["/fabrics/graflyte", "/about", "/sources", "/sources/makers"]) {
    await gotoReady(page, path);
    const expected = await page
      .locator("a[href], [tabindex='0'], button, select")
      .evaluateAll((els) =>
        els
          .filter((el) => el.checkVisibility({ checkVisibilityCSS: true }))
          .map((el) => el.getAttribute("href") ?? `${el.tagName}:${el.getAttribute("aria-label") ?? el.textContent}`),
      );
    const reached: (string | null)[] = [];
    for (let i = 0; i < expected.length; i++) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        return {
          href: el.getAttribute("href") ?? `${el.tagName}:${el.getAttribute("aria-label") ?? el.textContent}`,
          ring: style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2,
        };
      });
      expect(focused?.ring, `${path}: focus ring on ${focused?.href}`).toBe(true);
      reached.push(focused?.href ?? null);
    }
    expect(reached[0], `${path}: first tab stop`).toBe("#main");
    expect(reached, path).toEqual(expected);
  }
});

test("with and without scripts on a phone, old links into /sources land, and the keyboard goes from it to the makers page and each bag there", {
  tag: "@once",
}, async ({ browser, baseURL }) => {
  for (const javaScriptEnabled of [true, false]) {
    const viewport = { width: 390, height: 844 };
    const context = await browser.newContext({ javaScriptEnabled, viewport, ...(baseURL ? { baseURL } : {}) });
    try {
      const page = await context.newPage();
      for (const id of ["hub-sources", "src-1", "src-50"]) {
        // From another page, as a reader arrives: a second anchor on one page would not load it again.
        await page.goto("/about");
        await page.goto(`/sources#${id}`);
        await expect(page.locator(`#${id}`), `#${id}, scripts ${javaScriptEnabled}`).toBeInViewport();
      }
      await page.goto("/sources");
      await page.locator("main").getByRole("link", { name: "Bags by maker" }).press("Enter");
      await expect(page).toHaveURL(/\/sources\/makers$/);
      const bags = await page
        .locator("main li a")
        .evaluateAll((links) => links.map((a) => ({ href: a.getAttribute("href") ?? "", name: a.textContent ?? "" })));
      expect(new Set(bags.map(({ href }) => href))).toEqual(
        new Set(exportedModels().map(({ slug }) => `/bags/${slug}`)),
      );
      const last = bags.at(-1);
      await page.locator("main li a").last().press("Enter");
      await expect(page).toHaveURL(new RegExp(`${last?.href}$`));
      await expect(page.locator("h1")).toContainText(last?.name ?? "");
      if (javaScriptEnabled) continue;
      // The site's Trusted Types rule refuses the parser, so it runs on a blank page.
      await page.goto("about:blank");
      for (const { href, name } of bags) {
        const response = await page.request.get(href);
        expect(response.status(), href).toBe(200);
        const heading = await page.evaluate(
          (html) => new DOMParser().parseFromString(html, "text/html").querySelector("h1")?.textContent,
          await response.text(),
        );
        expect(heading, href).toContain(name);
      }
    } finally {
      await context.close();
    }
  }
});

test("a fabric note's section wrappers move no box at 320 and 1350 px", { tag: "@once" }, async ({ page }) => {
  for (const width of [320, 1350]) {
    await page.setViewportSize({ width, height: 800 });
    await gotoReady(page, "/fabrics/ultra");
    const result = await page.evaluate(async () => {
      await document.fonts.ready;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync("* { content-visibility: visible !important; }");
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      const parts = [...document.querySelectorAll("section.part")];
      const elements = [...document.querySelectorAll("body *")].filter((e) => !e.classList.contains("part"));
      const box = (e: Element) => {
        const r = e.getBoundingClientRect();
        return [r.x, r.y + window.scrollY, r.width, r.height];
      };
      const wrapped = elements.map(box);
      for (const part of parts) part.replaceWith(...part.childNodes);
      const moved = elements.filter((e, i) =>
        box(e).some((value, k) => Math.abs(value - (wrapped[i]?.[k] ?? Number.NaN)) > 1),
      );
      return { parts: parts.length, moved: moved.map((e) => `${e.tagName.toLowerCase()}#${e.id}.${e.className}`) };
    });
    expect(result.parts, `${width} px`).toBeGreaterThan(0);
    expect(result.moved, `${width} px`).toEqual([]);
  }
});

test("no content page scrolls sideways at 320 px wide", { tag: "@phone-light" }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of CONTENT) {
    await gotoReady(page, path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
  }
});

test("no content page scrolls sideways at 320 px wide with the text size at 200% (N12)", {
  tag: "@phone-light",
}, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the browser's text size is set through the Chromium DevTools protocol");
  await page.setViewportSize({ width: 320, height: 640 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
  await gotoReady(page, "/");
  // Warm font-display: optional Archivo so the width check covers the webfont, not just fallback.
  await page.evaluate(() => document.fonts.load("800 16px Archivo"));
  for (const path of ["/", ...CONTENT]) {
    await gotoReady(page, path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
  }
});

test("the home line-up shows every name and weight at 320 px with the text size at 200%", {
  tag: "@phone-light",
}, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the browser's text size is set through the Chromium DevTools protocol");
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
  await gotoReady(page, "/");
  await page.evaluate(() => document.fonts.ready);

  const bags = page.locator(".line li");
  await expect(bags).toHaveCount(9);
  for (const unit of ["Metric", "Imperial"]) {
    const button = page.getByRole("button", { name: unit });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    const clipped = await bags.evaluateAll((items) =>
      items.flatMap((item) => {
        const name = item.querySelector(".cap b") as HTMLElement;
        const tag = item.querySelector(".tag") as HTMLElement;
        const weight = tag.querySelector("[data-i]") as HTMLElement;
        const hanger = item.querySelector(".dn") as HTMLElement;
        const range = document.createRange();
        range.selectNodeContents(name);
        const nameLines = [...range.getClientRects()];
        const fits = (rect: DOMRect, bounds: DOMRect) =>
          rect.width > 0 && rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
        const nameFits = nameLines.length > 0 && nameLines.every((line) => fits(line, item.getBoundingClientRect()));
        const tagBox = tag.getBoundingClientRect();
        const tagFits = fits(tagBox, hanger.getBoundingClientRect()) && fits(weight.getBoundingClientRect(), tagBox);
        return nameFits && tagFits ? [] : [name.textContent?.trim()];
      }),
    );
    expect(clipped, unit).toEqual([]);
  }
});
