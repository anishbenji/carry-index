// @vitest-environment node
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { assembleSite, sitePages } from "../build/site.ts";
import { loadRenderer } from "../build/static-site.ts";
import type { Block } from "../src/markdown.ts";
import type { Article } from "../src/notes.tsx";
import type { StaticPage } from "../src/render.tsx";
import { CATALOGUE } from "./fixtures.ts";

const app = fileURLToPath(new URL("../", import.meta.url));
const HEADERS = "/*\n  Content-Security-Policy: default-src 'none'\n";

describe("loadRenderer", () => {
  it("renders with Solid's production builds, never a development build (N6)", async () => {
    const { render, files } = await loadRenderer(app);
    expect(files.filter((file) => /\/dist\/dev\/|\.dev\.m?js$/.test(file))).toEqual([]);
    expect(render({ kind: "notFound" })).toContain("<h1>Page not found</h1>");
  }, 30_000);
});

describe("the about page", () => {
  it("says what is here and where the specs, prices, pros and cons come from (site audit 0.16)", async () => {
    const { render } = await loadRenderer(app);
    const html = render({ kind: "content", content: { kind: "about", models: 2, makers: 2 } });
    expect(html).toContain("<h2>What&#8217;s here</h2>");
    const text = html.replace(/<[^>]*>/g, "").replace(/&#39;|&#x27;/g, "'");
    expect(text).toContain(
      "Carry Journal covers EDC and travel backpacks whose shell is a UHMWPE fabric, the kind where UHMWPE does the " +
        "structural work and the maker sells it as a UHMWPE fabric, not just a ripstop grid in nylon. Specs and " +
        "prices come from each maker's own page and every card says when they were checked; pros and cons come from " +
        "reviews and owner reports, each linked, and anything not checked is marked unverified.",
    );
  }, 30_000);
});

describe("an empty section", () => {
  it("still builds every bag page, and the listing shows its empty state", async () => {
    const { render } = await loadRenderer(app);
    const catalogue = { ...CATALOGUE, listing: [] };
    const site = assembleSite({ pages: sitePages(catalogue), renderBody: render, css: "p{}", headers: HEADERS });
    expect(site.files.get("uhmwpe-backpacks.html")).toContain("No backpacks are listed in this section yet.");
    for (const model of CATALOGUE.models) expect(site.files.has(`bags/${model.slug}.html`), model.slug).toBe(true);
  }, 30_000);
});

describe("figures", () => {
  const image = (name: string, eager: boolean) => ({
    src: `/fabrics/figures/${name}.svg`,
    width: 40,
    height: 20,
    eager,
  });
  const page = (blocks: Block[]): StaticPage => {
    const sheet = { id: "ultra", path: "/fabrics/ultra", label: "ULTRA" };
    const article: Article = {
      sheet,
      title: "Synthetic",
      subtitle: "A synthetic subtitle",
      lede: [{ kind: "text", text: "Lede." }],
      glance: [],
      toc: [{ id: "build", text: "Built" }],
      blocks: [{ kind: "heading", level: 2, id: "build", content: [{ kind: "text", text: "Built" }] }, ...blocks],
      sources: [],
      sourcesPath: sheet.path,
      credit: [{ kind: "text", text: "Credit." }],
      updated: "1 Jan 2000",
    };
    return { kind: "content", content: { kind: "article", article, sheets: [sheet] } };
  };

  it("renders a row and a single figure as <figure> with a sized <img> served by the site and a <figcaption>", async () => {
    const { render } = await loadRenderer(app);
    const html = render(
      page([
        {
          kind: "figures",
          items: [
            {
              line: 1,
              name: "one",
              alt: 'Alt "one"',
              caption: "Caption one",
              note: "Not to scale",
              image: image("one", true),
            },
            { line: 2, name: "two", alt: "Alt two", caption: "Caption two", image: image("two", true) },
          ],
        },
        { kind: "paragraph", content: [{ kind: "text", text: "Between." }] },
        {
          kind: "figures",
          items: [{ line: 5, name: "one", alt: "Alt again", caption: "Caption <again>", image: image("one", false) }],
        },
      ]),
    );
    expect(html).toContain(
      '<div class="figs">' +
        '<figure><img src="/fabrics/figures/one.svg" alt="Alt &quot;one&quot;" width="40" height="20" decoding="async">' +
        "<figcaption>Caption one <span>Not to scale</span></figcaption></figure>" +
        '<figure><img src="/fabrics/figures/two.svg" alt="Alt two" width="40" height="20" decoding="async">' +
        "<figcaption>Caption two</figcaption></figure></div><p>Between.</p>" +
        '<figure><img src="/fabrics/figures/one.svg" alt="Alt again" width="40" height="20" loading="lazy" decoding="async">' +
        "<figcaption>Caption &lt;again></figcaption></figure>",
    );
  }, 30_000);

  it("refuses a figure the build did not resolve to a file", async () => {
    const { render } = await loadRenderer(app);
    expect(() =>
      render(page([{ kind: "figures", items: [{ line: 1, name: "one", alt: "A", caption: "C" }] }])),
    ).toThrow(/figure one/);
  }, 30_000);
});

describe("a refused drawing view (35 r8, P1)", () => {
  it("is linked from no page: the card and bag page show only the catalogue's approved views", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { loadDrawings } = await import("../build/drawings.ts");
    const { DRAWINGS, drawingFile } = await import("../src/drawings.ts");
    const [[slug, code] = ["", ""]] = Object.entries(DRAWINGS);
    const root = mkdtempSync(join(tmpdir(), "cj-refused-view-"));
    try {
      mkdirSync(join(root, "drawings", code, "sketch"), { recursive: true });
      for (const view of ["front", "side", "back", "iso"] as const) {
        writeFileSync(join(root, drawingFile(code, view)), '<svg viewBox="0 0 10 20"><path d="M0 0"/></svg>');
      }
      // The catalogue approves front, side and three-quarter; the back view's permission was refused.
      const approved = [
        { view: "front", file: drawingFile(code, "front") },
        { view: "side", file: drawingFile(code, "side") },
        { view: "three-quarter", file: drawingFile(code, "iso") },
      ] as const;
      const template = CATALOGUE.models[1];
      if (!template) throw new Error("fixture: the catalogue needs a second model");
      const model = { ...template, slug, drawings: [...approved] };
      const catalogue = { ...CATALOGUE, models: [model], listing: [model] };
      // A synthetic drawing, not the one the body tables were measured on: empty tables.
      const { sets, files } = loadDrawings(`${root}/`, catalogue.models, {}, {});
      const { render } = await loadRenderer(app);
      const site = assembleSite({
        pages: sitePages(catalogue, sets),
        renderBody: render,
        css: "p{}",
        headers: HEADERS,
      });
      const html = [...site.files.values()].join("\n");
      expect(files.has(drawingFile(code, "back"))).toBe(false);
      expect(html).not.toContain(drawingFile(code, "back"));
      // The card shows the back and three-quarter views only as a pair, so without the back it offers neither.
      expect(html).not.toContain("Back &amp; ¾ views");
      expect(html).toContain(drawingFile(code, "front"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});
