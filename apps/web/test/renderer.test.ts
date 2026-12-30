// @vitest-environment node
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { assembleSite, sitePages } from "../build/site.ts";
import { loadRenderer } from "../build/static-site.ts";
import type { Block } from "../src/markdown.ts";
import type { Article } from "../src/notes.tsx";
import type { StaticPage } from "../src/render.tsx";
import { CATALOGUE } from "./fixtures.ts";
import { prepareFixtures } from "./prepare-fixtures.ts";

const app = fileURLToPath(new URL("../", import.meta.url));
const HEADERS = "/*\n  Content-Security-Policy: default-src 'none'\n";

let compiled: Awaited<ReturnType<typeof loadRenderer>>;
beforeAll(async () => {
  compiled = await loadRenderer(app);
}, 30_000);

describe("loadRenderer", () => {
  it("renders with Solid's production builds, never a development build (N6)", () => {
    const { render, files } = compiled;
    expect(files.filter((file) => /\/dist\/dev\/|\.dev\.m?js$/.test(file))).toEqual([]);
    expect(render({ kind: "notFound" })).toContain("<h1>Page not found</h1>");
  });
});

describe("the rendered pages", () => {
  it("carry none of Solid's text marks, which only hydration reads, and keep the text they split (#52)", () => {
    const { render } = compiled;
    const site = assembleSite({
      testWithoutBagSheet: true,
      pages: sitePages({ ...CATALOGUE, models: CATALOGUE.listing }),
      renderBody: render,
      css: "p{}",
      headers: HEADERS,
    });
    const listing = site.files.get("backpacks.html") ?? "";
    for (const [file, html] of site.files) expect(html, file).not.toContain("<!--");
    expect(listing).toMatch(
      /<p class="lede"> Ultralight packs sit at <span[^>]*>[^<]*<\/span>\. Structured packs sit at <span[^>]*>[^<]*<\/span>\. Frames, padding and heavier zips add weight\.(?:<\/p>)?</,
    );
  });
});

describe("a fabric without a bag", () => {
  it("has no page while the fabric of the bags has one, and every bag page is still built", () => {
    const { render } = compiled;
    const catalogue = {
      ...CATALOGUE,
      models: CATALOGUE.models.map((model) => ({
        ...model,
        builds: model.builds.map((build) => ({ ...build, fabric: "polyester" as const })),
      })),
    };
    const site = assembleSite({
      testWithoutBagSheet: true,
      pages: sitePages(catalogue),
      renderBody: render,
      css: "p{}",
      headers: HEADERS,
    });
    expect([...site.files.keys()].filter((file) => file.startsWith("backpacks/"))).toEqual([
      "backpacks/polyester.html",
    ]);
    for (const model of CATALOGUE.models) expect(site.files.has(`bags/${model.slug}.html`), model.slug).toBe(true);
  });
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

  it("renders a row and a single figure as <figure> with a sized <img> served by the site and a <figcaption>", () => {
    const { render } = compiled;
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
  });

  it("refuses a figure the build did not resolve to a file", () => {
    const { render } = compiled;
    expect(() =>
      render(page([{ kind: "figures", items: [{ line: 1, name: "one", alt: "A", caption: "C" }] }])),
    ).toThrow(/figure one/);
  });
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
        writeFileSync(
          join(root, drawingFile(code, view)),
          '<svg viewBox="0 0 10 20"><path d="M0 0L10 0L10 20L0 20Z"/></svg>',
        );
      }
      prepareFixtures(root);
      const approved = [
        { view: "front", file: drawingFile(code, "front") },
        { view: "side", file: drawingFile(code, "side") },
        { view: "three-quarter", file: drawingFile(code, "iso") },
      ] as const;
      const template = CATALOGUE.models[1];
      if (!template) throw new Error("fixture: the catalogue needs a second model");
      const model = { ...template, slug, drawings: [...approved] };
      const catalogue = { ...CATALOGUE, models: [model], listing: [model] };
      const middles = { front: [5, 10], side: [5, 10], back: [5, 10] } as const;
      const centres = Object.fromEntries(Object.values(DRAWINGS).map((mapped) => [mapped, middles]));
      const { sets, files } = loadDrawings(`${root}/`, catalogue.models, {}, centres);
      const { render } = compiled;
      const site = assembleSite({
        testWithoutBagSheet: true,
        pages: sitePages(catalogue, sets),
        renderBody: render,
        css: "p{}",
        headers: HEADERS,
      });
      const html = [...site.files.values()].join("\n");
      expect(files.has(drawingFile(code, "back"))).toBe(false);
      expect(html).not.toContain(drawingFile(code, "back"));
      expect(html).not.toContain("Back &amp; ¾ views");
      expect(html).toContain(drawingFile(code, "front"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

it("labels a discontinued bag once in the directory, even with two versions", () => {
  const model = CATALOGUE.models[0];
  if (!model) throw Error("missing fixture");
  const builds = model.builds.map((build) => ({
    ...build,
    productUrl: null,
    listPrice: null,
    priceSource: null,
    discontinued: {
      archived: "https://web.archive.org/web/20230924065313/https://example.com/pack",
      lastSeen: "2023-09-24",
    },
  }));
  const html = compiled.render({ kind: "bags", models: [{ ...model, builds }] });
  expect(html.match(/Discontinued/g)).toHaveLength(1);
  expect(html).not.toContain("data-price=");
});

describe("Limited edition and Discontinued, two separate facts", () => {
  const base = CATALOGUE.models[0];
  if (!base || base.builds.length < 2) throw Error("missing fixture");
  const marked = (limited: readonly boolean[], discontinued: boolean) => ({
    ...base,
    builds: base.builds.map((build, i) => ({
      ...build,
      ...(limited[i] && { limited: true as const }),
      ...(discontinued && {
        productUrl: null,
        listPrice: null,
        priceSource: null,
        discontinued: {
          archived: "https://web.archive.org/web/20230924065313/https://example.com/pack",
          lastSeen: "2023-09-24",
        },
      }),
    })),
  });
  const cardStatuses = (model: ReturnType<typeof marked>) =>
    [
      ...compiled
        .render({ kind: "bag", model, drawing: undefined, references: CATALOGUE.references })
        .matchAll(/<div class="buy"[^>]*><span>([^<]*)<\/span>/g),
    ].map((m) => m[1]);
  const directoryLine = (model: ReturnType<typeof marked>) =>
    /<span class="dir-facts">(.*?)<\/span>/.exec(compiled.render({ kind: "bags", models: [model] }))?.[1] ?? "";

  it.each([
    [false, false, ""],
    [true, false, "Limited edition"],
    [false, true, "Discontinued"],
    [true, true, "Limited edition · Discontinued"],
  ])("limited %s, discontinued %s: card and directory say %j", (limited, discontinued, text) => {
    const model = marked([limited, limited], discontinued);
    expect(cardStatuses(model)).toEqual(text ? model.builds.map(() => text) : []);
    const line = directoryLine(model);
    expect(line.startsWith(text ? `${text} · ` : "<")).toBe(true);
    if (!limited) expect(compiled.render({ kind: "bags", models: [model] })).not.toContain("Limited edition");
  });

  it("names only the limited version when the others are not", () => {
    const model = marked([false, true], false);
    expect(cardStatuses(model)).toEqual(["Limited edition"]);
    const html = compiled.render({ kind: "bags", models: [model] });
    expect(directoryLine(model)).not.toContain("Limited edition");
    expect(html.match(/Limited edition/g)).toHaveLength(1);
    expect(html).toMatch(/<\/a> · Limited edition<\/li>/);
  });
});
