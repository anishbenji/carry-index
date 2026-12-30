import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import type { PublicModel } from "@cj/schema";
import { render as mount } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { cspPolicy, inlineHashes } from "../build/csp.ts";
import { journalPages, postOf } from "../build/journal.ts";
import { contentPages, loadContent } from "../build/notes.ts";
import { planPictures, sharingCards, sharingImages } from "../build/sharing.ts";
import {
  assembleSite,
  cataloguePath,
  documentHtml,
  edgeBytes,
  largerOnlySelectors,
  lighterAtEdge,
  needsNoteExtras,
  PAGE_COLOURS,
  sitePages,
  unmarkNotes,
  withoutNoteExtras,
  withoutNotes,
} from "../build/site.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { bagStylesheet } from "../src/build-switch.ts";
import { BagPage } from "../src/pages.tsx";
import { photoRules } from "../src/photos.ts";
import type { StaticPage } from "../src/render.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { initViewer } from "../src/scripts/viewer.ts";
import { CATALOGUE, FROM_CATALOGUE } from "./fixtures.ts";
import { PHOTO } from "./photo-fixture.ts";

const hash = (text: string) => `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;
const HEADERS = "# source\n/*\n  Content-Security-Policy: default-src 'none'\n  X-Content-Type-Options: nosniff\n";
const fakeRender = (page: StaticPage) => `<main>${page.kind}</main>`;

describe("lighterAtEdge", () => {
  let seed = 7;
  const letters = Array.from({ length: 3000 }, () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return "abcdefghijklmnop"[seed % 16];
  }).join("");
  const markup = "<p>One</p><p>Two</p>".repeat(9);
  const texts = ["", "a", markup, letters.slice(0, 2990), letters, `${letters}${markup}`];

  it("answers as the two sizes compared, whichever compression decides", () => {
    const brotliDecides = (text: string) => edgeBytes(text) > gzipSync(text, { level: 8 }).length;
    expect(brotliDecides(letters)).toBe(true);
    expect(brotliDecides(markup)).toBe(false);
    for (const a of texts)
      for (const b of texts) expect(lighterAtEdge(a, b), `${a.length} ${b.length}`).toBe(edgeBytes(a) < edgeBytes(b));
  });
});

describe("sitePages", () => {
  it("lists the home, listing, one page per model, directory and 404 page, each with its own title and description", () => {
    const pages = sitePages(CATALOGUE);
    expect(pages.map((p) => p.file)).toEqual([
      "index.html",
      "bags/example-pack-30l.html",
      "bags/test-bag-20l.html",
      "bags.html",
      "backpacks.html",
      "backpacks/uhmwpe.html",
      "backpacks/x-pac.html",
      "404.html",
    ]);
    expect(pages.map((p) => p.title)).toEqual([
      "Carry Journal",
      "Example Maker Example Pack 30L · Carry Journal",
      'Second Maker Test Bag <20L> & "Co" · Carry Journal',
      "Bags · Carry Journal",
      "Backpacks · Carry Journal",
      "UHMWPE backpacks · Carry Journal",
      "X-Pac backpacks · Carry Journal",
      "Page not found · Carry Journal",
    ]);
    expect(new Set(pages.map((p) => p.description)).size).toBe(pages.length);
    expect(pages[4]?.description).toBe(
      "2 backpacks in UHMWPE and X-Pac, from 20.5 to 30\u202fL, compared by weight, volume and price.",
    );
    expect(pages[1]?.page).toEqual({ kind: "bag", model: CATALOGUE.models[0], drawing: undefined, ...FROM_CATALOGUE });
    expect(pages[5]?.page).toEqual({
      kind: "backpacks",
      fabric: FABRIC_PAGES[0],
      models: CATALOGUE.models.slice(0, 1),
      graflyte: [],
      references: CATALOGUE.references,
      drawings: {},
    });
  });

  it("uses the directory as canonical when its full version set matches the backpack page", () => {
    const page = sitePages(CATALOGUE).find(({ file }) => file === "backpacks.html");
    expect(page?.canonical).toBe("bags.html");
    expect(page?.page).toMatchObject({ kind: "backpacks", models: CATALOGUE.models });
  });

  it("names the first of two fabric pages with the same versions as the other's canonical page", () => {
    const [pack, other] = CATALOGUE.models;
    const version = pack?.builds[0];
    if (!pack || !other || !version) throw new Error("fixture has no two models");
    // Real versions have one family and a slug of their own, so only two versions with one slug make the lists alike.
    const alike: PublicModel = {
      ...pack,
      builds: [
        { ...version, fabric: "nylon" },
        { ...version, fabric: "canvas" },
      ],
    };
    const canonical = new Map(
      sitePages({ ...CATALOGUE, models: [alike, other] }).map((page) => [page.file, page.canonical]),
    );
    expect([...canonical].filter(([file]) => file.startsWith("backpacks/"))).toEqual([
      ["backpacks/nylon.html", undefined],
      ["backpacks/x-pac.html", undefined],
      ["backpacks/canvas.html", "backpacks/nylon.html"],
    ]);
  });

  it("names both makers in a collaboration's title and description (F-8)", () => {
    const [model] = CATALOGUE.models;
    if (!model) throw new Error("fixture has no model");
    const collab = { ...CATALOGUE, models: [{ ...model, collab: "Partner Co" }] };
    const page = sitePages(collab)[1];
    expect(page?.title).toBe("Example Maker × Partner Co Example Pack 30L · Carry Journal");
    expect(page?.description).toBe(
      "Weight, volume and fabric of every version of the Example Maker × Partner Co Example Pack 30L.",
    );
  });

  it("builds the page of a bag of a type with no listing, with its drawings", () => {
    const first = CATALOGUE.models[0];
    const build = first?.builds[0];
    if (!first || !build) throw new Error("Missing synthetic build");
    const weekender = {
      ...first,
      slug: "flat-weekender",
      category: "weekender" as const,
      builds: [{ ...build, slug: "flat-weekender-standard", dimensionsMm: { height: 100, width: 900, depth: 60 } }],
    };
    const flat = { src: "/drawings/x/sketch/x-sketch-front.svg", width: 900, height: 100 };
    const drawings = { "flat-weekender": { front: flat, side: flat } };
    const pages = sitePages({ ...CATALOGUE, models: [...CATALOGUE.models, weekender] }, drawings);
    expect(pages.find((p) => p.file === "bags/flat-weekender.html")?.page).toMatchObject({
      kind: "bag",
      drawing: drawings["flat-weekender"],
    });
  });

  it("hands each bag page its own drawings and the listing all of them", () => {
    const d = { src: "/drawings/x/sketch/x-sketch-front.svg", width: 1, height: 2 };
    const drawings = { "test-bag-20l": { front: d, side: d } };
    const pages = sitePages(CATALOGUE, drawings);
    expect(pages[5]?.page).toEqual({
      kind: "backpacks",
      fabric: FABRIC_PAGES[0],
      models: CATALOGUE.models.slice(0, 1),
      graflyte: [],
      references: CATALOGUE.references,
      drawings,
    });
    expect(pages[1]?.page).toEqual({ kind: "bag", model: CATALOGUE.models[0], drawing: undefined, ...FROM_CATALOGUE });
    expect(pages[2]?.page).toEqual({
      kind: "bag",
      model: CATALOGUE.models[1],
      drawing: drawings["test-bag-20l"],
      ...FROM_CATALOGUE,
      rank: { line: "2nd lightest backpack listed", of: 2, position: 2, weightGrams: 950 },
    });
  });

  it("throws when two models share a slug", () => {
    const models = [CATALOGUE.models[0], CATALOGUE.models[0]].filter((m) => m !== undefined);
    const twice = { ...CATALOGUE, models, listing: models };
    expect(() => sitePages(twice)).toThrow(/example-pack-30l/);
  });
});

describe("sharing images", () => {
  const app = join(import.meta.dirname, "..");
  const iso = { src: "/drawings/x/sketch/x-sketch-iso.svg", width: 100, height: 100 };
  const [model] = CATALOGUE.models;
  if (!model) throw new Error("fixture has no model");
  const bag = (name: string, svg: string) => {
    const pages = sitePages(
      { ...CATALOGUE, models: [{ ...model, name }], listing: [] },
      {
        [model.slug]: { front: iso, side: iso, iso },
      },
    ).filter((p) => p.page.kind === "bag");
    const { cards } = sharingCards(app, pages, new Map([[iso.src, svg]]));
    const [card] = cards;
    if (!card) throw new Error("no bag card");
    return card;
  };

  it("needs a new PNG when the bag name or three-quarter drawing changes", () => {
    const svg = '<svg><path d="M0 0L1 1"/></svg>';
    const card = bag(model.name, svg);
    expect(card.name).toMatch(/^bags-example-pack-30l-[a-f0-9]{12}\.png$/);
    expect(card.alt.replaceAll("\u202f", " ")).toBe(
      "Example Maker · Example Pack 30L · 30 L · 812–1 234 g · 1.79–2.7 lb",
    );
    expect(bag("Example Plus", svg).name).not.toBe(card.name);
    expect(bag(model.name, '<svg><path d="M0 0L2 2"/></svg>').name).not.toBe(card.name);
    expect(() => sharingCards(app, sitePages(CATALOGUE), new Map())).toThrow(/three-quarter/);
  });

  it("sets a bag name of over 32 characters smaller, so it does not run to a fourth line", () => {
    const size = (name: string) => bag(name, "<svg/>").html.match(/h1\{font-size:(\d+)px/)?.[1];
    expect(size("Example Pack")).toBe("96");
    expect(size("Example Packable Travel Backpack")).toBe("80");
    expect(size("Example Ruck Double Compartment 18L")).toBe("64");
  });

  it("uses the front drawing until the bag has a three-quarter one", () => {
    const front = { src: "/drawings/x/sketch/x-sketch-front.svg", width: 100, height: 100 };
    const svgs = new Map([
      [front.src, '<svg id="front"/>'],
      [iso.src, '<svg id="iso"/>'],
    ]);
    const picture = (views: Partial<Record<"iso", typeof iso>>) => {
      const drawing = { front, side: front, ...views };
      const pages = sitePages({ ...CATALOGUE, models: [model], listing: [] }, { [model.slug]: drawing });
      const html = sharingCards(app, pages, svgs).cards.find((card) => card.page.startsWith("bags/"))?.html;
      return Buffer.from(html?.match(/<img src="data:image\/svg\+xml;base64,([^"]+)/)?.[1] ?? "", "base64").toString();
    };
    expect(picture({})).toBe('<svg id="front"/>');
    expect(picture({ iso })).toBe('<svg id="iso"/>');
  });

  it("shows the first bag a post links to, and the site's drawing on a post that links to none", () => {
    const svg = '<svg id="linked"/>';
    const post = (body: string) =>
      journalPages([postOf({ slug: "a-post", title: "A post", date: "2026-01-02", description: "About.", body })]);
    const picture = (body: string) => {
      const pages = [
        ...sitePages({ ...CATALOGUE, models: [model], listing: [] }, { [model.slug]: { front: iso, side: iso, iso } }),
        ...post(body),
      ];
      const { cards } = sharingCards(app, pages, new Map([[iso.src, svg]]));
      const html = cards.find((card) => card.page === "journal/a-post.html")?.html;
      return Buffer.from(html?.match(/<img src="data:image\/svg\+xml;base64,([^"]+)/)?.[1] ?? "", "base64").toString();
    };
    expect(picture(`See [fabrics](/fabrics), then **[this bag](/bags/${model.slug}#v-x)**.`)).toBe(svg);
    expect(picture("See [fabrics](/fabrics).")).toBe(readFileSync(join(app, "build/bag-site-paper.svg"), "utf8"));
  });

  it("shows a list's own drawing, and the site's on a list without one", () => {
    const types = ["backpack", "sling", "pouch", "tote", "duffel"] as const;
    const models = types.map((category) => ({ ...model, category, slug: `example-${category}` }));
    const drawings = Object.fromEntries(models.map(({ slug }) => [slug, { front: iso, side: iso, iso }]));
    const pages = sitePages({ ...CATALOGUE, models, listing: [] }, drawings);
    const totes = pages.find(({ file }) => file === "totes.html");
    if (totes?.page.kind !== "backpacks" || !totes.page.group) throw new Error("no totes page");
    const group = { ...totes.page.group, types: ["messenger"] as const };
    const other = { ...totes, file: "other.html", page: { ...totes.page, group } };
    const { cards } = sharingCards(app, [...pages, other], new Map([[iso.src, "<svg/>"]]));
    const picture = (page: string) => {
      const html = cards.find((card) => card.page === page)?.html;
      return Buffer.from(html?.match(/<img src="data:image\/svg\+xml;base64,([^"]+)/)?.[1] ?? "", "base64").toString();
    };
    for (const [page, file] of [
      ["slings.html", "bag-sling-paper.svg"],
      ["pouches.html", "bag-pouch-paper.svg"],
      ["totes.html", "bag-tote-paper.svg"],
      ["duffels.html", "bag-duffel-paper.svg"],
      ["other.html", "bag-site-paper.svg"],
      ["backpacks.html", "bag-site-paper.svg"],
    ] as const)
      expect(picture(page), page).toBe(readFileSync(join(app, "build", file), "utf8"));
  });

  it("stops for a missing or obsolete image with the regeneration command", () => {
    const folder = mkdtempSync(join(tmpdir(), "cj-sharing-"));
    try {
      const card = bag(model.name, "<svg/>");
      expect(() => sharingImages(folder, [card])).toThrow(/missing.*make-sharing/);
      writeFileSync(join(folder, card.name), "synthetic");
      expect(() => sharingImages(folder, [])).toThrow(/unexpected.*make-sharing/);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  describe("pictures drawn before the drawings were prepared", () => {
    const inFolder = (run: (folder: string) => void) => {
      const root = mkdtempSync(join(tmpdir(), "cj-sharing-"));
      try {
        mkdirSync(join(root, "sharing"));
        run(join(root, "sharing"));
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };
    const card = bag(model.name, "<svg/>");
    const other = bag("Another bag", "<svg/>");
    const old = card.name.replace(/[0-9a-f]{12}/, "0".repeat(12));

    it("serves a listed card its old picture, and refuses a listed name that is no card's", () => {
      inFolder((folder) => {
        writeFileSync(join(folder, old), "synthetic");
        writeFileSync(`${folder}-from-raw.json`, JSON.stringify({ [card.name]: old }));
        const { images, assets, sources } = sharingImages(folder, [card]);
        expect(Buffer.from(assets.get(images.get(card.page)?.file ?? "") ?? []).toString()).toBe("synthetic");
        expect(sources).toContain(`${folder}-from-raw.json`);
        writeFileSync(join(folder, other.name), "synthetic");
        expect(() => sharingImages(folder, [other])).toThrow(/sharing-from-raw\.json.*make-sharing/);
      });
    });

    it("refuses a list that is not one of picture names", () => {
      inFolder((folder) => {
        for (const list of ["[]", "{}", `{"${card.name}":"../x.png"}`, `{"x":"${old}"}`, `{"${card.name}":1}`]) {
          writeFileSync(`${folder}-from-raw.json`, list);
          expect(() => sharingImages(folder, [card]), list).toThrow(/sharing-from-raw\.json/);
        }
      });
    });

    it("keeps a listed picture until its card changes, then draws a new one and drops its entry", () => {
      const listed = { [card.name]: old };
      expect(planPictures([old], [card], listed)).toEqual({ missing: [], obsolete: [], earlier: listed });
      expect(planPictures([old], [other], listed)).toEqual({ missing: [other], obsolete: [old], earlier: {} });
      // Its picture is gone, so the new one is drawn from the prepared drawing and takes that name.
      expect(planPictures([], [card], listed)).toEqual({ missing: [card], obsolete: [], earlier: {} });
      expect(planPictures([card.name], [card], {})).toEqual({ missing: [], obsolete: [], earlier: {} });
    });
  });
});

describe("page heads", () => {
  const content = contentPages(loadContent(join(import.meta.dirname, "../../../content/materials")), CATALOGUE);
  const pages = [...sitePages(CATALOGUE), ...content];
  const images = new Map(
    pages
      .filter((p) => p.file !== "404.html")
      .map((p) => [p.file, { file: "assets/og-0123456789ab.png", alt: p.title }]),
  );
  const { files } = assembleSite({
    testWithoutBagSheet: true,
    pages,
    images,
    renderBody: fakeRender,
    css: "p{}",
    headers: HEADERS,
  });
  const canonicalExceptions: Readonly<Record<string, string>> = { "backpacks.html": "bags.html" };
  const headOf = (file: string): string => /<head>(.*?)<\/head>/s.exec(files.get(file) ?? "")?.[1] ?? "";
  const metas = (head: string, attribute: "name" | "property", key: string): string[] =>
    [...head.matchAll(new RegExp(`<meta ${attribute}="${key}"[^>]* content="([^"]*)">`, "g"))].map((m) => m[1] ?? "");
  const canonicals = (head: string): string[] =>
    [...head.matchAll(/<link rel="canonical" href="([^"]*)">/g)].map((m) => m[1] ?? "");
  const escaped = (text: string): string =>
    text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

  it("declares only the known non-self canonicals", () => {
    expect(Object.fromEntries(pages.flatMap(({ file, canonical }) => (canonical ? [[file, canonical]] : [])))).toEqual(
      canonicalExceptions,
    );
  });

  it.each([
    ["index.html", "website"],
    ["learn.html", "website"],
    ["backpacks/uhmwpe.html", "website"],
    ["about.html", "website"],
    ["sources.html", "website"],
    ["sources/makers.html", "website"],
    ["404.html", "website"],
    ["bags/example-pack-30l.html", "article"],
    ["fabrics/ultra.html", "article"],
    ["fabrics.html", "article"],
    ["fabrics/compare.html", "article"],
    ["glossary.html", "article"],
  ])("gives %s og:type %s", (file, type) => {
    expect(metas(headOf(file), "property", "og:type")).toEqual([type]);
  });

  it.each(pages.filter((p) => p.file !== "404.html"))(
    "gives $file one canonical and the matching sharing tags",
    (spec) => {
      const head = headOf(spec.file);
      const file = canonicalExceptions[spec.file] ?? spec.file;
      const url = `https://carryjournal.com/${file === "index.html" ? "" : file.replace(/\.html$/, "")}`;
      expect(canonicals(head)).toEqual([url]);
      expect(metas(head, "property", "og:url")).toEqual([url]);
      expect(metas(head, "property", "og:title")).toEqual([escaped(spec.title)]);
      expect(metas(head, "property", "og:description")).toEqual([escaped(spec.description)]);
      expect(metas(head, "property", "og:site_name")).toEqual(["Carry Journal"]);
      expect(metas(head, "property", "og:locale")).toEqual(["en_GB"]);
      expect(metas(head, "name", "twitter:card")).toEqual(["summary_large_image"]);
      expect(metas(head, "property", "og:image")).toEqual(["https://carryjournal.com/assets/og-0123456789ab.png"]);
      expect(metas(head, "property", "og:image:width")).toEqual(["1200"]);
      expect(metas(head, "property", "og:image:height")).toEqual(["630"]);
      expect(metas(head, "property", "og:image:alt")).toEqual([escaped(spec.title)]);
      expect(head).not.toContain("Carry Index");
    },
  );

  it("gives the 404 page, served at any unknown path, no canonical and no og:url", () => {
    const head = headOf("404.html");
    expect(canonicals(head)).toEqual([]);
    expect(head).not.toContain('rel="canonical"');
    expect(head).not.toContain("og:image");
    expect(metas(head, "property", "og:url")).toEqual([]);
    expect(metas(head, "property", "og:title")).toEqual(["Page not found · Carry Journal"]);
    expect(metas(head, "name", "twitter:card")).toEqual(["summary"]);
  });

  it("gives every page a theme colour for each system theme, the stylesheet's page background", () => {
    const sheet = readFileSync(join(import.meta.dirname, "../src/styles.css"), "utf8");
    const papers = [...sheet.matchAll(/--pp:\s*(#[0-9a-f]{6});/g)].map((m) => m[1]);
    expect(papers).toEqual([PAGE_COLOURS.light, PAGE_COLOURS.dark, PAGE_COLOURS.dark]);
    for (const { file } of pages) {
      const head = headOf(file);
      expect(head.split('name="theme-color"'), file).toHaveLength(3);
      for (const scheme of ["light", "dark"] as const) {
        expect(head, file).toContain(
          `<meta name="theme-color" media="(prefers-color-scheme: ${scheme})" content="${PAGE_COLOURS[scheme]}">`,
        );
      }
    }
  });
});

describe("documentHtml", () => {
  it("escapes every sharing value written into an attribute", () => {
    const html = documentHtml({ title: 'A "q" <b> & c', description: 'x"><script>', body: "", css: "p{}" });
    expect(html).toContain('<meta property="og:title" content="A &quot;q&quot; &lt;b&gt; &amp; c">');
    expect(html).toContain('<meta property="og:description" content="x&quot;&gt;&lt;script&gt;">');
    expect(html).not.toContain("<script>");
  });

  it("refuses a canonical path that is not a page file's", () => {
    for (const file of ['a"b.html', "//example.com/a.html", "../a.html"]) {
      expect(() => documentHtml({ title: "t", description: "d", body: "", css: "p{}", file })).toThrow(/page file/);
    }
  });

  it("wraps a body in a complete document with escaped metadata, the inline stylesheet and no script", () => {
    const html = documentHtml({ title: 'A <b> & "c"', description: "d < e", body: "<main>x</main>", css: "p{}" });
    expect(html.startsWith('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">')).toBe(true);
    expect(html).toContain("<title>A &lt;b&gt; &amp; &quot;c&quot;</title>");
    expect(html).toContain('<meta name="description" content="d &lt; e">');
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain("<style>p{}</style>");
    expect(html).toContain("<body><main>x</main></body></html>");
    expect(html).not.toContain("<script");
  });

  it("links the ICO fallback before the SVG favicon, plus the Apple touch icon", () => {
    const html = documentHtml({ title: "t", description: "d", body: "", css: "" });
    const ico = '<link rel="icon" href="/favicon.ico" sizes="32x32">';
    const svg = '<link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any">';
    expect(html).toContain(ico);
    expect(html).toContain(svg);
    expect(html.indexOf(ico)).toBeLessThan(html.indexOf(svg));
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png">');
  });

  it("ships an SVG favicon that needs no CSS, since the site's style-src can block a style inside it", () => {
    const svg = readFileSync(join(import.meta.dirname, "../public/favicon.svg"), "utf8");
    expect(svg).not.toMatch(/<style|\sstyle=|\sclass=/);
  });

  it("refuses a stylesheet that would close its own style element (N7)", () => {
    for (const css of ["a{}</style><script>x()</script>", 'a::after{content:"</STYLE"}']) {
      expect(() => documentHtml({ title: "t", description: "d", body: "", css })).toThrow(/style/);
    }
  });
});

describe("the note extras (rules only some fabric notes use)", () => {
  const EXTRAS =
    "@supports (--note-extras:1){.glance{display:grid}@media (min-width:1px){.figs{gap:1rem}}.note{margin:0}}";

  it("strips the marked block, nested rules included, and leaves a sheet without one unchanged", () => {
    expect(withoutNoteExtras(`a{color:red}${EXTRAS}b{margin:0}`)).toBe("a{color:red}b{margin:0}");
    expect(withoutNoteExtras(`a{color:red}@supports (--note-extras: 1) {.glance{display:grid}}`)).toBe("a{color:red}");
    expect(withoutNoteExtras("a{color:red}@supports (display:grid){b{margin:0}}")).toBe(
      "a{color:red}@supports (display:grid){b{margin:0}}",
    );
    expect(() => withoutNoteExtras("a{}@supports (--note-extras:1){.glance{display:grid}")).toThrow(/note extras/);
  });

  it.each([
    '<dl class="glance"><div></div></dl>',
    '<blockquote class="note">x</blockquote>',
    '<div class="figs"><figure></figure></div>',
    "<figure><img></figure>",
    "<p>Set <code>x</code></p>",
    '<p class="lede note wide">x</p>',
  ])("a page with %s needs them", (body) => {
    expect(needsNoteExtras(body)).toBe(true);
  });

  it.each([
    '<header class="hero"><h1>x</h1></header><table><tr><td class="num">1</td></tr></table>',
    '<ul class="note-links"><li>x</li></ul>',
    '<p class="footnote">figures and codes in words</p>',
    '<nav class="pager"><a class="next">x</a></nav>',
  ])("a page with %s does not", (body) => {
    expect(needsNoteExtras(body)).toBe(false);
  });

  it("gives each page the smaller sheet unless it uses the extras, and lists every sheet used in the policy", () => {
    const css = `p{margin:0}${EXTRAS}`;
    const listingCss = `p{margin:0}${EXTRAS}.card{margin:1px}`;
    const render = (page: StaticPage) =>
      page.kind === "notFound" ? '<main><dl class="glance"></dl></main>' : `<main>${page.kind}</main>`;
    const plain = { file: "about.html", title: "t", description: "d", page: { kind: "notFound" } as StaticPage };
    const pages = [...sitePages(CATALOGUE), plain];
    const seen = new Map<string, number>();
    const site = assembleSite({
      testWithoutBagSheet: true,
      pages,
      renderBody: (page) => {
        const n = (seen.get(page.kind) ?? 0) + 1;
        seen.set(page.kind, n);
        return page.kind === "notFound" && n === 2 ? "<main>plain</main>" : render(page);
      },
      css,
      listingCss,
      headers: HEADERS,
    });
    const styleOf = (file: string) => /<style>([\s\S]*?)<\/style>/.exec(site.files.get(file) ?? "")?.[1];
    expect(styleOf("404.html")).toBe(css);
    expect(styleOf("about.html")).toBe("p{margin:0}");
    expect(styleOf("backpacks/uhmwpe.html")).toBe("p{margin:0}.card{margin:1px}");
    expect(styleOf("bags/test-bag-20l.html")).toBe("p{margin:0}.card{margin:1px}");
    expect(site.policy).toContain(
      `style-src ${[hash(css), hash("p{margin:0}"), hash("p{margin:0}.card{margin:1px}")].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join(" ")}`,
    );
  });
});

describe("the notes' rules (the shared sheet's, which bag pages and the listing never use)", () => {
  const NOTES = "@supports (--notes:1){.sheet-nav{display:flex}.notes h2{margin:0}}";
  const EXTRAS = "@supports (--note-extras:1){.glance{display:grid}}";

  it("strips the marked block alone, and leaves the note extras block and a sheet without one unchanged", () => {
    expect(withoutNotes(`a{color:red}${NOTES}${EXTRAS}b{margin:0}`)).toBe(`a{color:red}${EXTRAS}b{margin:0}`);
    expect(withoutNotes(`a{color:red}@supports (--notes: 1) {.toc{gap:0}}`)).toBe("a{color:red}");
    expect(withoutNoteExtras(`a{}${NOTES}${EXTRAS}`)).toBe(`a{}${NOTES}`);
    expect(withoutNotes("a{color:red}")).toBe("a{color:red}");
    expect(() => withoutNotes("a{}@supports (--notes:1){.toc{gap:0}")).toThrow(/notes block/);
    expect(unmarkNotes(`a{}${NOTES}${EXTRAS}`)).toBe(`a{}.sheet-nav{display:flex}.notes h2{margin:0}${EXTRAS}`);
    expect(unmarkNotes("a{}@supports (--notes: 1) {@media (min-width:1px){.toc{gap:0}}}")).toBe(
      "a{}@media (min-width:1px){.toc{gap:0}}",
    );
  });

  it("gives the bag pages and the listing their sheets without them, and every other page the notes as built", () => {
    const css = `.num{text-align:right}${NOTES}${EXTRAS}`;
    const bagCss = `${css}.specs{margin:0}`;
    const listingCss = `${bagCss}.card{margin:1px}`;
    const plain = { file: "about.html", title: "t", description: "d", page: { kind: "notFound" } as StaticPage };
    let notFound = 0;
    const site = assembleSite({
      pages: [...sitePages(CATALOGUE), plain],
      renderBody: (page) =>
        page.kind === "notFound" && ++notFound === 1 ? '<main><dl class="glance"></dl></main>' : fakeRender(page),
      css,
      bagCss,
      listingCss,
      headers: HEADERS,
    });
    const styleOf = (file: string) => /<style>([\s\S]*?)<\/style>/.exec(site.files.get(file) ?? "")?.[1];
    const rules = ".sheet-nav{display:flex}.notes h2{margin:0}";
    expect(styleOf("404.html")).toBe(`.num{text-align:right}${rules}${EXTRAS}`);
    expect(styleOf("about.html")).toBe(`.num{text-align:right}${rules}`);
    expect(styleOf("bags/test-bag-20l.html")).toBe(".num{text-align:right}.specs{margin:0}");
    expect(styleOf("backpacks/uhmwpe.html")).toBe(".num{text-align:right}.specs{margin:0}.card{margin:1px}");
  });

  it("requires photo switch rules only for radio values the page offers", () => {
    const check = (value: string) =>
      assembleSite({
        pages: sitePages(CATALOGUE),
        renderBody: (page) =>
          page.kind === "bag"
            ? `<main class="card"><div class="bsw"><input type="radio" value="${value}"></div><span data-pv="5"></span></main>`
            : fakeRender(page),
        css: "p{margin:0}",
        bagCss: "p{margin:0}.bsw{margin:0}",
        listingCss: 'p{margin:0}.card:has(.bsw input[value="5"]:checked) [data-pv~="5"]{display:block}',
        headers: HEADERS,
      });
    expect(() => check("15")).not.toThrow();
    expect(() => check("5")).toThrow(/matches rules only a larger one has/);
  });

  it("fails a bag page or the listing that would match a rule its sheet lost", () => {
    const css = `p{margin:0}${NOTES}`;
    for (const kind of ["bag", "backpacks"] as const) {
      const render = (page: StaticPage) =>
        page.kind === kind ? '<main><nav class="sheet-nav"></nav></main>' : `<main>${page.kind}</main>`;
      expect(() =>
        assembleSite({
          pages: sitePages(CATALOGUE),
          renderBody: render,
          css,
          bagCss: css,
          listingCss: css,
          headers: HEADERS,
        }),
      ).toThrow(/is on the (bag|listing) stylesheet but matches rules only a larger one has: \.sheet-nav \(notes\)/);
    }
  });

  it("checks pages against the fabric lists' own sheet, and those lists against the listing sheet", () => {
    const check = (file: string, cls: string) =>
      assembleSite({
        pages: sitePages(CATALOGUE),
        renderBody: (page) =>
          sitePages(CATALOGUE).find((spec) => spec.file === file)?.page.kind === page.kind
            ? `<main class="${cls}"></main>`
            : fakeRender(page),
        css: "p{margin:0}",
        bagCss: "p{margin:0}",
        listingCss: "p{margin:0}.in-listing{margin:0}",
        fabricListCss: "p{margin:0}.in-fabric-list{margin:0}",
        headers: HEADERS,
      });
    expect(() => check("backpacks/uhmwpe.html", "in-fabric-list")).not.toThrow();
    expect(() => check("backpacks/uhmwpe.html", "in-listing")).toThrow(/uhmwpe\.html .*\.in-listing \(listing\)/);
    for (const file of ["bags/test-bag-20l.html", "bags.html", "404.html"])
      expect(() => check(file, "in-fabric-list"), file).toThrow(/\.in-fabric-list \(fabric-list\)/);
  });

  it("fails a bag page or the listing whose id matches an id-only rule misplaced in the notes block", () => {
    const css = "p{margin:0}@supports (--notes: 1) {#map{height:20rem}}";
    for (const kind of ["bag", "backpacks"] as const) {
      const render = (page: StaticPage) =>
        page.kind === kind ? '<main><div id="map"></div></main>' : `<main>${page.kind}</main>`;
      expect(() =>
        assembleSite({
          pages: sitePages(CATALOGUE),
          renderBody: render,
          css,
          bagCss: css,
          listingCss: css,
          headers: HEADERS,
        }),
      ).toThrow(/is on the (bag|listing) stylesheet but matches rules only a larger one has: #map \(notes\)/);
      const without = (page: StaticPage) => `<main>${page.kind}</main>`;
      expect(() =>
        assembleSite({
          pages: sitePages(CATALOGUE),
          renderBody: without,
          css,
          bagCss: css,
          listingCss: css,
          headers: HEADERS,
        }),
      ).not.toThrow();
    }
    expect(() =>
      assembleSite({
        testWithoutBagSheet: true,
        pages: sitePages(CATALOGUE),
        renderBody: (page) => (page.kind === "notFound" ? '<main><h2 id="map"></h2></main>' : "<main></main>"),
        css: "p{margin:0}",
        listingCss: "p{margin:0}#map{content-visibility:auto}",
        headers: HEADERS,
      }),
    ).not.toThrow();
  });
});

describe("assembleSite", () => {
  it("ships the page-actions styles only on Learn and the 404 page", () => {
    const rules = ".nf{min-height:60vh}.learn :where(a){padding:0.75rem 1rem 0.75rem 0}";
    const css = `p{}@supports (--page-actions:1){${rules}}`;
    const { files } = assembleSite({
      pages: [
        ...sitePages(CATALOGUE),
        { file: "learn.html", title: "Learn", description: "Learn", page: { kind: "learn", fabrics: [] } },
      ],
      renderBody: (page) =>
        page.kind === "learn"
          ? '<main class="learn"><a href="/fabrics">Fabric notes</a></main>'
          : page.kind === "notFound"
            ? '<main class="nf">Page missing</main>'
            : fakeRender(page),
      css,
      homeCss: css,
      bagCss: `${css}.specs{margin:0}`,
      listingCss: `${css}.card{margin:0}`,
      headers: HEADERS,
    });
    const pagesWithRules: string[] = [];
    for (const [file, html] of files) {
      if (!file.endsWith(".html")) continue;
      expect(html, file).not.toContain("--page-actions");
      if (html.includes(".nf{") || html.includes(".learn :where(a){")) {
        expect(html, file).toContain(rules);
        pagesWithRules.push(file);
      }
    }
    expect(new Set(pagesWithRules)).toEqual(new Set(["404.html", "learn.html"]));
  });

  it("omits optional HTML end tags on fabric notes without touching other pages", () => {
    const body =
      "<main><p>One</p><p>Two</p><ul><li>Three</li><li>Four</li></ul>" +
      "<dl><div><dt>Five</dt><dd>Six</dd></div></dl>" +
      '<table><tbody><tr><th scope="row">A</th><td>B</td></tr></tbody></table></main>';
    const notes = {
      file: "fabrics.html",
      title: "Notes",
      description: "Notes",
      page: {
        kind: "content",
        content: { kind: "article" },
      } as StaticPage,
    };
    const { files } = assembleSite({
      testWithoutBagSheet: true,
      pages: [...sitePages(CATALOGUE), notes],
      renderBody: () => body,
      css: "p{}",
      headers: HEADERS,
    });
    expect(files.get("fabrics.html")).toContain(
      "<main><p>One<p>Two<ul><li>Three<li>Four</ul>" +
        "<dl><div><dt>Five<dd>Six</div></dl>" +
        '<table><tbody><tr><th scope="row">A</th><td>B</td></tbody></table></main>',
    );
    expect(files.get("index.html")).toContain(body);
  });

  it("shortens data-quoted only on table cells, never in a fabric note's text", () => {
    const body =
      '<main><p><code>&lt;td data-quoted=""&gt;</code> td data-quoted=""</p>' +
      '<table><tbody><tr><td class="q" data-quoted="">A</td><td data-quoted="">B</td></tr></tbody></table></main>';
    const notes = {
      file: "fabrics.html",
      title: "Notes",
      description: "Notes",
      page: { kind: "content", content: { kind: "article" } } as StaticPage,
    };
    const { files } = assembleSite({
      testWithoutBagSheet: true,
      pages: [...sitePages(CATALOGUE), notes],
      renderBody: () => body,
      css: "p{}",
      headers: HEADERS,
    });
    const html = files.get("fabrics.html") ?? "";
    expect(html).toContain('<code>&lt;td data-quoted=""&gt;</code> td data-quoted=""');
    expect(html).toContain('<td class="q" data-quoted>A');
    expect(html).toContain("<td data-quoted>B");
  });

  it("checks the notes-only heading rules the same way in source and minified CSS", () => {
    const notes = {
      file: "fabrics/ultra.html",
      title: "Notes",
      description: "Notes",
      page: { kind: "content", content: { kind: "article" } } as StaticPage,
    };
    const body = '<main class="notes article"><h1>Title</h1><p class="lede">Lede</p></main>';
    for (const rules of [
      ".notes > h1{margin:0}.notes h1 + p:not(.lede){margin:0}",
      ".notes>h1{margin:0}.notes h1+p:not(.lede){margin:0}",
    ]) {
      expect(
        () =>
          assembleSite({
            testWithoutBagSheet: true,
            pages: [...sitePages(CATALOGUE), notes],
            renderBody: (page) => (page === notes.page ? body : `<main>${page.kind}</main>`),
            css: `p{margin:0}@supports (--notes:1){.notes h2{margin:0}@supports (--note-plain:1){${rules}}}`,
            headers: HEADERS,
          }),
        rules,
      ).not.toThrow();
    }
    expect(
      () =>
        assembleSite({
          testWithoutBagSheet: true,
          pages: [...sitePages(CATALOGUE), notes],
          renderBody: (page) => (page === notes.page ? body : `<main>${page.kind}</main>`),
          css: "p{margin:0}@supports (--notes:1){.notes h2{margin:0}@supports (--note-plain:1){.notes >\u00a0h1{margin:0}}}",
          headers: HEADERS,
        }),
      "a no-break space is part of the type name, not a combinator space",
    ).toThrow(/matches rules only a larger one has/);
  });

  it("writes every page, _redirects and a _headers whose CSP holds the one stylesheet hash shared by all pages", () => {
    const site = assembleSite({
      testWithoutBagSheet: true,
      pages: sitePages(CATALOGUE),
      renderBody: fakeRender,
      css: "p{}",
      headers: HEADERS,
    });
    expect([...site.files.keys()]).toEqual([
      "index.html",
      "bags/example-pack-30l.html",
      "bags/test-bag-20l.html",
      "bags.html",
      "backpacks.html",
      "backpacks/uhmwpe.html",
      "backpacks/x-pac.html",
      "404.html",
      "_headers",
      "_redirects",
    ]);
    expect(site.files.get("_redirects")).toBe("");
    expect(site.policy).toContain(`style-src ${hash("p{}")}`);
    expect(site.policy).toContain("script-src 'none'");
    expect(site.files.get("_headers")).toContain(`  Content-Security-Policy: ${site.policy}\n`);
    expect(site.files.get("bags/test-bag-20l.html")).toContain("<main>bag</main>");
  });

  it("passes the Backpacks availability to the home page only for an emitted category page", () => {
    const pages = sitePages(CATALOGUE);
    const renderBody = (page: StaticPage) =>
      page.kind === "home" ? `<main>${page.backpacks}</main>` : fakeRender(page);
    const options = { renderBody, css: "p{}", headers: HEADERS };
    const withoutCategory = pages.filter(({ file }) => file !== "backpacks.html");
    expect(
      assembleSite({ testWithoutBagSheet: true, ...options, pages: withoutCategory }).files.get("index.html"),
    ).toContain("<main>false</main>");
    expect(assembleSite({ testWithoutBagSheet: true, ...options, pages }).files.get("index.html")).toContain(
      "<main>true</main>",
    );
  });

  it("serves the home switch rules without putting them in the shared note sheet", () => {
    const css = ".hero{}";
    const measured = ".control-group{display:flex}.seg{gap:0}";
    const site = assembleSite({
      pages: sitePages(CATALOGUE),
      renderBody: (page) => (page.kind === "home" ? '<main class="control-group seg"></main>' : fakeRender(page)),
      css,
      homeCss: css + measured,
      bagCss: css + measured,
      listingCss: css + measured,
      headers: HEADERS,
    });
    for (const file of ["index.html", "backpacks/uhmwpe.html", "bags/example-pack-30l.html"]) {
      expect(site.files.get(file), file).toContain(`<style>${css}${measured}</style>`);
    }
    expect(site.files.get("404.html")).toContain(`<style>${css}</style>`);
    expect(site.policy).toContain(hash(css + measured));
  });

  it("preloads the font on no page, and allows same-origin fonts only when the site has one (ADR-0050 amendment)", () => {
    const options = {
      pages: sitePages(CATALOGUE),
      renderBody: fakeRender,
      css: "p{}",
      headers: HEADERS,
      testWithoutBagSheet: true as const,
    };
    const fontHref = "/assets/archivo-latin-AbCd_9-z.woff2";
    const site = assembleSite({ ...options, fontHref });
    for (const [file, html] of site.files) {
      if (!file.endsWith(".html")) continue;
      expect(html, file).not.toContain("preload");
      expect(html, file).not.toContain(fontHref);
    }
    expect(site.policy).toContain("; font-src 'self';");
    expect(site.files.get("_headers")).toContain(`  Content-Security-Policy: ${site.policy}\n`);

    const without = assembleSite(options);
    expect(without.policy).not.toContain("font-src");
    expect(without.files.get("404.html")).not.toContain("preload");
  });

  it.each([
    "https://fonts.example.com/a.woff2",
    "//fonts.example.com/assets/a-AbCd_9-z.woff2",
    "/assets/archivo.woff2",
    "/assets/archivo-AbCd_9-z.ttf",
    "/fonts/archivo-AbCd_9-z.woff2",
    '/assets/a-AbCd_9-z.woff2" onload="x',
  ])("refuses a font that is not a hashed same-origin /assets/*.woff2 file: %s", (fontHref) => {
    expect(() =>
      assembleSite({
        testWithoutBagSheet: true,
        pages: sitePages(CATALOGUE),
        renderBody: fakeRender,
        css: "p{}",
        headers: HEADERS,
        fontHref,
      }),
    ).toThrow(/fontHref/);
  });

  it("ships the extra files as given and refuses one that would overwrite a page", () => {
    const assets = new Map([["drawings/x/sketch/x-sketch-front.svg", "<svg/>"]]);
    const site = assembleSite({
      testWithoutBagSheet: true,
      pages: sitePages(CATALOGUE),
      renderBody: fakeRender,
      css: "p{}",
      headers: HEADERS,
      assets,
    });
    expect(site.files.get("drawings/x/sketch/x-sketch-front.svg")).toBe("<svg/>");
    const clash = new Map([["404.html", "<svg/>"]]);
    expect(() =>
      assembleSite({
        testWithoutBagSheet: true,
        pages: sitePages(CATALOGUE),
        renderBody: fakeRender,
        css: "p{}",
        headers: HEADERS,
        assets: clash,
      }),
    ).toThrow(/404.html/);
  });

  it("throws when pages would need different hash sets", () => {
    const render = (page: StaticPage) => (page.kind === "notFound" ? "<script>x()</script>" : "<main></main>");
    expect(() =>
      assembleSite({
        testWithoutBagSheet: true,
        pages: sitePages(CATALOGUE),
        renderBody: render,
        css: "p{}",
        headers: HEADERS,
      }),
    ).toThrow(/hash/);
  });

  it("measures the CSS budget at Cloudflare's edge levels, failing a sheet under 10 KB only at Brotli 11 (N5)", () => {
    let css = "";
    let seed = 7;
    for (let i = 0; i < 800; i++) {
      seed = (seed * 48271) % 2147483647;
      css += `.c${seed.toString(36)}{margin:${seed % 97}px ${seed % 13}rem;color:#${(seed % 0xffffff).toString(16).padStart(6, "0")}}`;
    }
    const best = brotliCompressSync(css, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
    expect(best).toBeLessThan(10_000);
    expect(() =>
      assembleSite({
        testWithoutBagSheet: true,
        pages: sitePages(CATALOGUE),
        renderBody: fakeRender,
        css,
        headers: HEADERS,
      }),
    ).toThrow(/10 KB/);
  });
});

describe("cataloguePath", () => {
  it("puts the catalogue export beside the build's own output folder, wherever that is", () => {
    expect(cataloguePath("/repo/apps/web/dist/client")).toBe("/repo/apps/web/dist/client.catalogue.json");
    expect(cataloguePath("/tmp/cj-web-graph-x/")).toBe("/tmp/cj-web-graph-x.catalogue.json");
  });
});

describe("assembleSite with two stylesheets", () => {
  const sorted = (xs: string[]) => [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const pages = sitePages(CATALOGUE);
  const render = (page: StaticPage) =>
    `<main class="${page.kind === "notFound" || page.kind === "home" ? "hero" : "card"}">${page.kind}</main>`;

  it("inlines each page's stylesheet, and the policy outside bag pages lists exactly the hashes those pages use", () => {
    const site = assembleSite({
      testWithoutBagSheet: true,
      pages,
      renderBody: render,
      css: ".hero{}",
      listingCss: ".hero{}.card{}",
      headers: HEADERS,
    });
    expect(site.policy).toContain(`style-src ${sorted([hash(".hero{}"), hash(".hero{}.card{}")]).join(" ")};`);
    expect(site.files.get("404.html")).toContain("<style>.hero{}</style>");
    expect(site.files.get("backpacks/uhmwpe.html")).toContain("<style>.hero{}.card{}</style>");
    expect(site.files.get("bags/test-bag-20l.html")).toContain("<style>.hero{}.card{}</style>");
  });

  it("refuses a stray hash: a stylesheet no page uses", () => {
    const contentOnly = pages.filter((p) => p.page.kind === "notFound");
    expect(() =>
      assembleSite({
        testWithoutBagSheet: true,
        pages: contentOnly,
        renderBody: render,
        css: ".hero{}",
        listingCss: ".hero{}.card{}",
        headers: HEADERS,
      }),
    ).toThrow(/no page uses/);
  });

  it("refuses a page whose inline stylesheet is not in the site's set", () => {
    const stray = (page: StaticPage) => `<main class="hero"><style>b{}</style>${page.kind}</main>`;
    expect(() =>
      assembleSite({
        testWithoutBagSheet: true,
        pages,
        renderBody: stray,
        css: ".hero{}",
        listingCss: ".hero{}.card{}",
        headers: HEADERS,
      }),
    ).toThrow(/not in the site's set/);
  });

  it("refuses a page on the shared sheet that uses a class only the listing sheet defines", () => {
    const misplaced = (page: StaticPage) => `<main class="${page.kind === "notFound" ? "card" : "hero"}"></main>`;
    expect(() =>
      assembleSite({
        testWithoutBagSheet: true,
        pages,
        renderBody: misplaced,
        css: ".hero{}",
        listingCss: ".hero{}.card{}",
        headers: HEADERS,
      }),
    ).toThrow(/404\.html.*card/);
  });
});

describe("the figure and boxed-note rules, which few fabric notes use", () => {
  const FIGURE_RULES = ".notes figure,.figs{margin:1rem 0}.notes figcaption span{font-weight:400}";
  const NOTE_RULES = ".note{padding:0}";
  const css =
    `@supports (--notes: 1) {.toc{gap:0}}@supports (--note-extras: 1) {.glance{display:grid}` +
    `@supports (--note-box: 1) {${NOTE_RULES}}@supports (--note-figures: 1) {${FIGURE_RULES}}}`;
  const styleWith = (extra: string) => {
    const site = assembleSite({
      testWithoutBagSheet: true,
      pages: sitePages(CATALOGUE),
      renderBody: (page) =>
        page.kind === "notFound"
          ? `<main class="notes article"><dl class="glance"></dl>${extra}</main>`
          : fakeRender(page),
      css,
      headers: HEADERS,
    });
    return /<style>([\s\S]*?)<\/style>/.exec(site.files.get("404.html") ?? "")?.[1];
  };

  it.each([
    ["neither", "", ""],
    ["a figure", '<figure><img src="/f.svg" alt="Weave"></figure>', FIGURE_RULES],
    ["a boxed note", '<p class="note">Wet</p>', NOTE_RULES],
  ])("gives a page with %s only the rules it uses", (_, extra, rules) => {
    expect(styleWith(extra)).toBe(`.toc{gap:0}@supports (--note-extras: 1) {.glance{display:grid}${rules}}`);
  });
});

it.each(["note-overview", "note-article", "source-list", "note-code", "note-figures", "note-box"])(
  "refuses to strip a matched rule in %s",
  (flag) => {
    expect(() =>
      assembleSite({
        testWithoutBagSheet: true,
        pages: sitePages(CATALOGUE),
        renderBody: () => '<main><div class="glance contributor-badge">Example</div></main>',
        css: `@supports (--note-extras: 1) {@supports (--${flag}: 1) {.contributor-badge{color:red}}}`,
        headers: HEADERS,
      }),
    ).toThrow(/contributor-badge/);
  },
);

it("refuses to strip the figure rules from a page with one figure", () => {
  expect(() =>
    assembleSite({
      testWithoutBagSheet: true,
      pages: sitePages(CATALOGUE),
      renderBody: () => '<main class="notes"><figure><img src="/f.svg" alt="Weave"></figure></main>',
      css: "@supports (--note-extras: 1) {@supports (--note-code: 1) {.notes figure{margin:0}}}",
      headers: HEADERS,
    }),
  ).toThrow(/\.notes figure/);
});

describe("largerOnlySelectors", () => {
  it("lists the class sets of every selector in a rule only the listing sheet has, ignoring values", () => {
    const shared =
      ".hero,.sheet .inner{color:red}.article .table-wrap{margin:0}@media (min-width:700px){.inner{padding:0}}";
    const listing = `${shared}.table-scroll,.table-wrap{overflow-x:auto}.chart .dot{stroke-width:.5px}@media (min-width:860px){.draw{background:url(a.b)}}`;
    expect(largerOnlySelectors(shared, listing)).toEqual([
      { selector: ".table-scroll", classes: ["table-scroll"], attributes: [], ids: [] },
      { selector: ".table-wrap", classes: ["table-wrap"], attributes: [], ids: [] },
      { selector: ".chart .dot", classes: ["chart", "dot"], attributes: [], ids: [] },
      { selector: ".draw", classes: ["draw"], attributes: [], ids: [] },
    ]);
  });

  it("lists the attributes a selector requires, but not one named only inside :not()", () => {
    const listing =
      '.card [data-bp]:not([data-bp="1"]){display:none}.card:has(.bsw input:not([value="1"]):checked) [data-bp="1"]{display:none}';
    expect(largerOnlySelectors("", listing)).toEqual([
      { selector: '.card [data-bp]:not([data-bp="1"])', classes: ["card"], attributes: ["data-bp"], ids: [] },
      {
        selector: '.card:has(.bsw input:not([value="1"]):checked) [data-bp="1"]',
        classes: ["card", "bsw"],
        attributes: ["data-bp"],
        ids: [],
      },
    ]);
  });

  it("lists a selector that names only an id, but not one that names no class and no id", () => {
    expect(largerOnlySelectors("", "#map{height:20rem}main p,#a:not(#b) > p{margin:0}:not(#c){color:red}")).toEqual([
      { selector: "#map", classes: [], attributes: [], ids: ["map"] },
      { selector: "#a:not(#b) > p", classes: [], attributes: [], ids: ["a"] },
    ]);
  });

  it("lists the ids a selector requires, but not one named only inside :not()", () => {
    expect(largerOnlySelectors("", "#packs .card:not(#bag-x){content-visibility:auto}")).toEqual([
      { selector: "#packs .card:not(#bag-x)", classes: ["card"], attributes: [], ids: ["packs"] },
    ]);
  });
});

describe("largerOnlySelectors and attributes set after load", () => {
  it("does not require attributes on :root or html, or ones the scripts set later, so those rules still count", () => {
    const listing =
      ':root[data-units="imperial"] .u-i{display:inline}.control-group button[aria-pressed="true"]{color:red}.part[hidden]{display:none}';
    expect(largerOnlySelectors("", listing)).toEqual([
      { selector: ':root[data-units="imperial"] .u-i', classes: ["u-i"], attributes: [], ids: [] },
      { selector: '.control-group button[aria-pressed="true"]', classes: ["control-group"], attributes: [], ids: [] },
      { selector: ".part[hidden]", classes: ["part"], attributes: [], ids: [] },
    ]);
  });
});

describe("assembleSite, a rule only the listing sheet has", () => {
  it("fails a shared-sheet page whose classes match a listing-only rule, even when the class is in both sheets", () => {
    const shared = ".article .table-wrap{margin:0}";
    const listing = `${shared}.table-wrap{overflow-x:auto}`;
    const render = (page: StaticPage) =>
      page.kind === "notFound" ? '<main><section class="table-wrap"></section></main>' : "<main></main>";
    expect(() =>
      assembleSite({
        testWithoutBagSheet: true,
        pages: sitePages(CATALOGUE),
        renderBody: render,
        css: shared,
        listingCss: listing,
        headers: HEADERS,
      }),
    ).toThrow(/404\.html.*\.table-wrap/);
  });
});

describe("assembleSite, the bag pages' sheet", () => {
  const sorted = (xs: string[]) => [...xs].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const shared = ".hero{}";
  const bag = `${shared}.specs{margin:0}`;
  const listing = `${bag}.chart .dot{fill:red}.card-head{padding:0}`;
  const pages = sitePages(CATALOGUE);
  /** Exactly these stylesheets are allowed: on every page but the bag pages, and on those (the 404 page's too). */
  const expectStyles = (site: ReturnType<typeof assembleSite>, others: readonly string[], bags: readonly string[]) => {
    const list = (sheets: readonly string[]) => `style-src ${sorted([...new Set(sheets.map(hash))]).join(" ")};`;
    expect(site.policy).toContain(list(others));
    expect(site.sections.get("/bags/*")).toContain(list(bags));
  };
  const bagFile = pages.find((p) => p.page.kind === "bag")?.file ?? "";
  const render = (page: StaticPage) =>
    page.kind === "backpacks"
      ? '<main class="card-head"><svg class="chart"><circle class="dot"/></svg></main>'
      : page.kind === "bag"
        ? '<main><dl class="specs"></dl></main>'
        : '<main class="hero"></main>';

  it("inlines the bag sheet into bag pages, the listing sheet into the listing and the shared one elsewhere", () => {
    const site = assembleSite({
      pages,
      renderBody: render,
      css: shared,
      bagCss: bag,
      listingCss: listing,
      headers: HEADERS,
    });
    expect(site.files.get(bagFile)).toContain(`<style>${bag}</style>`);
    expect(site.files.get("backpacks/uhmwpe.html")).toContain(`<style>${listing}</style>`);
    expect(site.files.get("404.html")).toContain(`<style>${shared}</style>`);
    expectStyles(site, [shared, listing], [bag, shared]);
    expect(Object.fromEntries(site.served)).toEqual({
      notes: shared,
      shared,
      bag,
      listing,
      bags: listing,
      home: shared,
    });
  });

  it("gives the directory its own rules without the lists' labelled blocks, and fails it on a rule it lost", () => {
    const labelled = (flag: string, rules: string) => `@supports (--${flag}: 1){${rules}}`;
    const lost = {
      card: ".card-head{padding:0}",
      catalogue: ".fab-card{margin:0}",
      comparison: ".sticky{left:0}",
      "other-lists": ".chart .dot{fill:red}",
      "multi-build": ".bsw{border:0}",
    };
    const facets = ".facet-bar{display:grid}";
    const dir = ".dir ul{padding:0}";
    const source =
      bag +
      labelled("facets", facets) +
      labelled("dir", dir) +
      Object.entries(lost)
        .map(([flag, rules]) => labelled(flag, rules))
        .join("");
    const assemble = (directory: string) =>
      assembleSite({
        pages,
        renderBody: (page) => (page.kind === "bags" ? directory : render(page)),
        css: shared,
        bagCss: bag,
        listingCss: source,
        headers: HEADERS,
      });
    const site = assemble('<main><div class="facet-bar"></div><div class="dir"></div></main>');
    expect(site.files.get("bags.html")).toContain(`<style>${bag}${facets}${dir}</style>`);
    expect(site.served.get("bags")).toBe(bag + facets + dir);
    for (const [cls, selector] of [
      ["card-head", ".card-head"],
      ["fab-card", ".fab-card"],
      ["sticky", ".sticky"],
      ["chart dot", ".chart .dot"],
      ["bsw", ".bsw"],
    ])
      expect(() => assemble(`<main><div class="${cls}"></div></main>`)).toThrow(
        `bags.html is on the listing stylesheet but matches rules only a larger one has: ${selector} (listing)`,
      );
  });

  it("retains listing switch selectors when a bag also switches an exclusive source outside its card", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("missing fixture");
    const scoped = {
      ...model,
      makerSays: [],
      claims: {
        for: [],
        notes: [],
        against: model.claims.for.map((line) => ({ ...line, appliesTo: ["example-pack-30l-heavy"] })),
      },
    };
    const site = assembleSite({
      pages: sitePages({ ...CATALOGUE, models: [scoped] }),
      perBagSwitch: true,
      renderBody: (page) =>
        page.kind === "bag"
          ? '<main><div class="card"><div class="bsw"><input value="2"></div><p data-bp="2"></p></div></main>'
          : render(page),
      css: shared,
      bagCss: `${bag}.bsw{margin:0}`,
      listingCss: bagStylesheet(listing, 2),
      headers: HEADERS,
    });
    const html = site.files.get(`bags/${model.slug}.html`);
    expect(html).toContain('.card:has(.bsw input[value="2"]:checked)');
    expect(html).toContain('body:has(.bsw input[value="2"]:checked)');
  });

  it("fits every kind of bag page in the bag pages' line, at every version count, and keeps room on the site's", () => {
    const base = CATALOGUE.models[0];
    const build = base?.builds[0];
    const claim = base?.claims.for[0];
    if (!base || !build || !claim) throw new Error("missing fixture");
    const view = { src: "/drawings/sample.svg", width: 1, height: 2 };
    const wide = { ...view, height: 1 };
    const normal = { front: view, side: view };
    const tilt = { angle: 5, base: 0.5, middle: 0, span: 0.5 };
    const upright = [
      normal,
      { front: wide, side: wide },
      { ...normal, packed: view },
      { front: wide, side: wide, packed: view },
    ];
    const shapes = [...upright, ...upright.map((set) => ({ ...set, front: { ...set.front, tilt } }))];
    const sheets = (counts: number[]) => {
      const models: PublicModel[] = [];
      const drawings: Record<string, (typeof shapes)[number]> = {};
      for (const n of counts) {
        const builds = Array.from({ length: n }, (_, i) => ({ ...build, slug: `build-${i}` }));
        const versions = builds.map(({ slug }) => ({ slug, name: slug }));
        const photo = { ...PHOTO, versions };
        const more = Array.from({ length: 5 }, () => photo);
        const add = (drawing: (typeof shapes)[number] | undefined, photos?: PublicModel["photos"], scoped = false) => {
          const slug = `sample-${models.length}`;
          if (drawing) drawings[slug] = drawing;
          models.push({
            ...base,
            slug,
            builds,
            ...(photos ? { photos } : {}),
            makerSays: [],
            claims: { for: scoped ? [{ ...claim, appliesTo: ["build-0"] }] : [], notes: [], against: [] },
          });
        };
        for (const scoped of n > 1 ? [false, true] : [false]) {
          for (const drawing of [undefined, ...shapes]) add(drawing, undefined, scoped);
          for (const drawing of shapes) add(drawing, more, scoped);
        }
        if (n > 1) {
          const first = { ...PHOTO, versions: versions.slice(0, 1) };
          const subset = { ...PHOTO, versions: versions.slice(0, -1) };
          add(normal, [first, photo, photo, photo, photo]);
          add(
            normal,
            Array.from({ length: 5 }, () => subset),
            true,
          );
          if (n > 2) add(normal, [first, subset, subset, subset, subset]);
        }
      }
      const site = assembleSite({
        pages: [
          ...pages.filter(({ page }) => page.kind !== "bag"),
          ...sitePages({ ...CATALOGUE, models, listing: models }, drawings).filter(({ page }) => page.kind === "bag"),
        ],
        renderBody: render,
        perBagSwitch: true,
        css: shared,
        bagCss:
          bag +
          "@supports (--unscaled-panel:1){.unscaled-panel{margin:0}}@supports (--multi-build:1){.bsw{margin:0}}@supports (--bag-photos:1){.media-col{margin:0}}",
        listingCss: listing,
        headers: HEADERS,
      });
      return new Set(models.flatMap(({ slug }) => inlineHashes(site.files.get(`bags/${slug}.html`) ?? "").styles));
    };
    const sample = sheets([1, 3, 20]);
    const full = sheets(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(full).toEqual(sample);
    // No drawing, or upright or at an angle, with photos or without: each for one version, up to six and more than six,
    // and those two again where references switch too. A wide bag adds none.
    expect(full.size).toBe(5 * (1 + 2 * 2));
    const other = Array.from({ length: 20 }, (_, i) => hash(String(i)));
    const line = (styles: string[], scripts: string[]) =>
      `  Content-Security-Policy: ${cspPolicy({ styles, scripts, selfScripts: true, selfFonts: true })}`.length;
    // Bag pages' line also names the 404 page's style and two scripts.
    expect(line([...full, hash("404")], other.slice(0, 2))).toBeLessThanOrEqual(2000);
    // The site's line has room for the twenty styles and four scripts it was held to when it was the only one.
    expect(line(other, other.slice(0, 4))).toBeLessThan(1800);
  });

  it("shares one bag sheet across trims, credits, photo counts and panes, and one more where references switch", () => {
    const base = CATALOGUE.models[0];
    const claim = base?.claims.for[0];
    if (!base || !claim || base.builds.length !== 2) throw new Error("Need two versions and a sourced claim");
    const first = { ...PHOTO, versions: PHOTO.versions.slice(0, 1) };
    const four = Array(4).fill(PHOTO);
    const models: PublicModel[] = [
      { ...base, slug: "ordinary", photos: [PHOTO] },
      { ...base, slug: "other", photos: [PHOTO, { ...PHOTO, trim: { left: 0, right: 0 }, credit_text: "Other" }] },
      { ...base, slug: "empty", photos: [first] },
      { ...base, slug: "uniform", photos: [...four, PHOTO] },
      { ...base, slug: "variable", photos: [first, ...four] },
      { ...base, slug: "uniform-more", photos: [...four, PHOTO, PHOTO] },
      { ...base, slug: "variable-more", photos: [first, ...four, PHOTO] },
      { ...base, slug: "empty-other", photos: [{ ...PHOTO, versions: PHOTO.versions.slice(1) }] },
      {
        ...base,
        slug: "scoped",
        photos: [PHOTO],
        claims: {
          for: [{ ...claim, appliesTo: PHOTO.versions.slice(0, 1).map((v) => v.slug) }],
          against: [],
          notes: [],
        },
      },
    ];
    const site = assembleSite({
      perBagSwitch: true,
      pages: sitePages({ ...CATALOGUE, models, listing: models }),
      renderBody: render,
      css: shared,
      bagCss: bag,
      listingCss: listing,
      headers: HEADERS,
    });
    const sheets = models.map(({ slug }) => {
      const style = /<style>([\s\S]*?)<\/style>/.exec(site.files.get(`bags/${slug}.html`) ?? "")?.[1];
      expect(style, slug).toBeTruthy();
      return style;
    });
    expect(new Set(sheets.slice(0, -1)).size).toBe(1);
    expect(new Set(sheets).size).toBe(2);
  });

  it("shares fixed photo-crop rules across bag pages, varying only by presence and version count", () => {
    const wide = { ...PHOTO, trim: { left: 0, right: 0 } };
    for (const photosOf of [[[PHOTO]], [[PHOTO], [PHOTO, wide]]]) {
      const bags = pages.flatMap(({ file, page }) => (page.kind === "bag" ? [{ file, page }] : []));
      const withPhotos = bags.map(({ file, page }, i) => {
        const photos = photosOf[i];
        const model = photos ? { ...page.model, photos } : page.model;
        return {
          file,
          page: { ...page, model },
          sheet: bagStylesheet(bag, model.builds.length) + (model.photos?.length ? photoRules([model]) : ""),
        };
      });
      const sheets = withPhotos.map(({ sheet }) => sheet);
      expect(new Set(sheets).size).toBe(2);
      const site = assembleSite({
        perBagSwitch: true,
        pages: pages.map((spec) => ({
          ...spec,
          page: withPhotos.find((b) => b.file === spec.file)?.page ?? spec.page,
        })),
        renderBody: render,
        css: shared,
        bagCss: bag,
        listingCss: listing,
        headers: HEADERS,
      });
      for (const { file, sheet } of withPhotos) expect(site.files.get(file)).toContain(`<style>${sheet}</style>`);
      expectStyles(site, [shared, listing], [shared, ...sheets]);
      expect(site.served.get("bag")).toBe(sheets.toSorted((a, b) => edgeBytes(b) - edgeBytes(a))[0]);
    }
  });

  it("shares one sheet across bags whose bodies stand at different places in their drawings, adding one policy hash", () => {
    const view = (name: string, below?: number) => ({
      src: `/drawings/${name}.svg`,
      width: 1,
      height: 1,
      ...(below === undefined ? {} : { below, middle: 0.4 }),
    });
    const drawnModels = CATALOGUE.models.map((model, i) => ({
      ...model,
      slug: i === 0 ? "ula-dragonfly-30l" : "ula-cicada-22l",
    }));
    const drawnCatalogue = { ...CATALOGUE, models: drawnModels, listing: drawnModels };
    const drawings = {
      "ula-dragonfly-30l": {
        front: view("dfly-front", 0.0334),
        side: view("dfly-side"),
        back: view("dfly-back", 0.0476),
      },
      "ula-cicada-22l": {
        front: view("cicada-front", 0.0155),
        side: view("cicada-side"),
        back: view("cicada-back", 0.0327),
      },
    };
    const drawnPages = sitePages(drawnCatalogue, drawings);
    const site = assembleSite({
      pages: drawnPages,
      renderBody: render,
      css: shared,
      bagCss: bag,
      listingCss: listing,
      headers: HEADERS,
    });
    const styleOf = (file: string) => /<style>([\s\S]*?)<\/style>/.exec(site.files.get(file) ?? "")?.[1] ?? "";
    const sharedBagSheet = bag + photoRules([]);
    expect(styleOf("bags/ula-dragonfly-30l.html")).toBe(sharedBagSheet);
    expect(styleOf("bags/ula-cicada-22l.html")).toBe(sharedBagSheet);
    expectStyles(site, [shared, listing], [shared, sharedBagSheet]);
    expect(site.served.get("bag")).toBe(sharedBagSheet);
  });

  describe("the bag sheet's block for photos", () => {
    const view = (name: string, width: number, height: number) => ({ src: `/drawings/${name}.svg`, width, height });
    const models = CATALOGUE.models.map((model, i) =>
      i === 0 ? { ...model, slug: "drawn-sling" } : { ...model, slug: "photo-pack", photos: [PHOTO] },
    );
    const pictured = models[1] as (typeof models)[number];
    const catalogue = { ...CATALOGUE, models, listing: models };
    const drawings = {
      "drawn-sling": { front: view("d-front", 1, 1), side: view("d-side", 1, 1) },
      "photo-pack": { front: view("p-front", 1, 2), side: view("p-side", 1, 2) },
    };
    const photoBlock = ".media-col .dviews{zoom:1}";
    const blocks = `${bag}@supports (--bag-photos: 1){${photoBlock}}`;
    const assemble = (renderBody: (page: StaticPage) => string, bagCss = blocks) =>
      assembleSite({
        pages: sitePages(catalogue, drawings),
        renderBody,
        css: shared,
        bagCss,
        listingCss: listing,
        headers: HEADERS,
      });
    const styleOf = (site: ReturnType<typeof assemble>, file: string) =>
      /<style>([\s\S]*?)<\/style>/.exec(site.files.get(file) ?? "")?.[1] ?? "";
    const drawn = (cls: string) =>
      `<main><figure class="draw ${cls}"><div class="drawing-strip"></div><div class="dviews"></div></figure></main>`;

    it("goes, unmarked, only to the pages that draw them, and into the policy", () => {
      const site = assemble((page) =>
        page.kind === "bag" ? drawn(page.model.slug === "photo-pack" ? "media-col" : "") : render(page),
      );
      const plain = bag + photoRules([]);
      const photo = bag + photoBlock + photoRules([pictured]);
      expect(styleOf(site, "bags/drawn-sling.html")).toBe(plain);
      expect(styleOf(site, "bags/photo-pack.html")).toBe(photo);
      expect(site.served.get("bag")).toBe([plain, photo].toSorted((a, b) => edgeBytes(b) - edgeBytes(a))[0]);
      expectStyles(site, [shared, listing], [shared, plain, photo]);
    });

    it("leaves the size check the sheet of the page heaviest at the edge, not the longest", () => {
      // The block for several versions repeats one rule: its page's sheet is the longest, yet the lightest compressed.
      const repeated = ".bsw{margin:0}".repeat(400);
      expect(models.map(({ builds }) => builds.length > 1)).toEqual([true, false]);
      const site = assemble(
        (page) => (page.kind === "bag" ? drawn(page.model.slug === "photo-pack" ? "media-col" : "bsw") : render(page)),
        `${bag}.media-col{margin:0}@supports (--multi-build: 1){${repeated}}`,
      );
      const several = `${bag}.media-col{margin:0}${repeated}${photoRules([])}`;
      const photo = `${bag}.media-col{margin:0}${photoRules([pictured])}`;
      expect(several.length).toBeGreaterThan(photo.length);
      expect(edgeBytes(photo)).toBeGreaterThan(edgeBytes(several));
      expect(site.served.get("bag")).toBe(photo);
    });

    it("rejects missing card blocks even when another selector mentions the switch", () => {
      for (const [markup, flag] of [
        ['<fieldset class="bsw"></fieldset>', "multi-build"],
        ["<table></table>", "multi-build"],
        [drawn("num"), "multi-build"],
        [drawn("rng"), "multi-build"],
        [drawn("no-draw"), "no-draw"],
        [drawn("unv"), "unv"],
      ] as const) {
        expect(() =>
          assemble((page) => (page.kind === "bag" ? markup : render(page)), `${blocks}.bsw legend{float:left}`),
        ).toThrow(`stylesheet has no --${flag} rules`);
      }
    });

    it("fails the build on a page that draws one when the bag sheet has no such block at all", () => {
      expect(() => assemble((page) => (page.kind === "bag" ? drawn("media-col") : render(page)), bag)).toThrow(
        /bags\/drawn-sling\.html draws \.media-col but its stylesheet has no --bag-photos rules for it/,
      );
    });
  });

  it("stops a build with bag pages and no bag sheet, unless a test asks for one without", () => {
    const options = { pages, renderBody: render, css: shared, listingCss: listing, headers: HEADERS };
    expect(() => assembleSite(options)).toThrow(/bag pages but no bag stylesheet/);
    expect(() => assembleSite({ ...options, testWithoutBagSheet: true })).not.toThrow();
  });

  it("fails a bag page that uses a rule only the listing sheet has", () => {
    const misplaced = (page: StaticPage) =>
      page.kind === "bag" ? '<main><svg class="chart"><circle class="dot"/></svg></main>' : render(page);
    expect(() =>
      assembleSite({ pages, renderBody: misplaced, css: shared, bagCss: bag, listingCss: listing, headers: HEADERS }),
    ).toThrow(
      new RegExp(
        `${bagFile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} is on the bag stylesheet .*\\.chart \\.dot \\(listing\\)`,
      ),
    );
  });

  it("strips --thin rules from bag pages while keeping them unmarked on home, notes, shared, listing and large-list sheets", () => {
    const withThin = `${shared}@supports (--thin: 1){.thin{display:block}}`;
    const bagWithThin = `${bag}@supports (--thin: 1){.thin{display:block}}`;
    const listingWithThin = `${listing}@supports (--thin: 1){.thin{display:block}}`;
    const site = assembleSite({
      pages,
      renderBody: render,
      css: withThin,
      homeCss: withThin,
      bagCss: bagWithThin,
      listingCss: listingWithThin,
      largeListCss: listingWithThin,
      headers: HEADERS,
    });
    const bagHtml = site.files.get(bagFile) ?? "";
    expect(bagHtml).not.toContain(".thin{display:block}");
    expect(bagHtml).not.toContain("--thin");
    expect(site.served.get("bag")).not.toContain(".thin{display:block}");
    expect(site.served.get("bag")).not.toContain("--thin");
    for (const name of ["shared", "notes", "home", "listing", "large-list"] as const) {
      const sheet = site.served.get(name) ?? "";
      expect(sheet, name).toContain(".thin{display:block}");
      expect(sheet, name).not.toContain("--thin");
    }
  });

  it("fails a shared-sheet page that uses a rule only the bag sheet has", () => {
    const misplaced = (page: StaticPage) =>
      page.kind === "notFound" ? '<main><dl class="specs"></dl></main>' : render(page);
    expect(() =>
      assembleSite({ pages, renderBody: misplaced, css: shared, bagCss: bag, listingCss: listing, headers: HEADERS }),
    ).toThrow(/404\.html is on the shared stylesheet .*\.specs \(bag\)/);
  });

  it("fails a bag page with every class and attribute of a listing-only rule, and passes one without the attribute", () => {
    const switches = `${listing}.specs [data-bp]:not([data-bp="1"]){display:none}`;
    const withAttribute = (page: StaticPage) =>
      page.kind === "bag" ? '<main><dl class="specs"><dd data-bp="2"></dd></dl></main>' : render(page);
    expect(() =>
      assembleSite({
        pages,
        renderBody: withAttribute,
        css: shared,
        bagCss: bag,
        listingCss: switches,
        headers: HEADERS,
      }),
    ).toThrow(/is on the bag stylesheet .*\[data-bp\]/);
    expect(() =>
      assembleSite({ pages, renderBody: render, css: shared, bagCss: bag, listingCss: switches, headers: HEADERS }),
    ).not.toThrow();
  });

  it("fails a bag page with every class and id of a listing-only rule, and passes one without the id", () => {
    const scoped = `${listing}#packs .specs{content-visibility:auto}`;
    const withId = (page: StaticPage) =>
      page.kind === "bag" ? '<main><section id="packs"><dl class="specs"></dl></section></main>' : render(page);
    expect(() =>
      assembleSite({ pages, renderBody: withId, css: shared, bagCss: bag, listingCss: scoped, headers: HEADERS }),
    ).toThrow(/is on the bag stylesheet .*#packs \.specs/);
    expect(() =>
      assembleSite({ pages, renderBody: render, css: shared, bagCss: bag, listingCss: scoped, headers: HEADERS }),
    ).not.toThrow();
  });

  it("gives bag pages the listing sheet when no bag sheet is built", () => {
    const site = assembleSite({
      testWithoutBagSheet: true,
      pages,
      renderBody: render,
      css: shared,
      listingCss: listing,
      headers: HEADERS,
    });
    expect(site.files.get(bagFile)).toContain(`<style>${listing}</style>`);
  });

  function realSheets() {
    const readSheet = (name: string) =>
      readFileSync(join(import.meta.dirname, `../src/${name}`), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^@import .*;\n?/gm, "")
        .replace(/\s+/g, " ")
        .trim();
    const realShared = `${readSheet("notes.css")} ${readSheet("styles.css")}`;
    const measured = readSheet("measured.css");
    const card = `${readSheet("titles.css")} ${readSheet("card.css")}`;
    const realBag = `${realShared} ${measured} ${card} ${readSheet("gallery.css")} ${readSheet("bag.css")}`;
    const realListing = `${realShared} ${measured} ${card} ${readSheet("listing.css")}`;
    return { css: realShared, bagCss: realBag, listingCss: realListing };
  }

  it("checks a credited gallery and its open viewer against the real notes and listing rules", () => {
    const photo = { ...PHOTO, credit_url: "https://example.com/review" };
    const site = assembleSite({
      ...realSheets(),
      pages,
      headers: HEADERS,
      renderBody(page) {
        if (page.kind !== "bag" || page.model.slug !== "example-pack-30l") return fakeRender(page);
        const model = { ...page.model, photos: Array.from({ length: 5 }, () => photo) };
        const box = document.body.appendChild(document.createElement("div"));
        const dispose = mount(() => BagPage({ ...page, model }), box);
        try {
          initViewer(document);
          box.querySelector<HTMLAnchorElement>(".photos a[data-viewer]")?.click();
          const dialog = document.querySelector("dialog");
          expect(dialog?.querySelector("figcaption a")?.getAttribute("href")).toBe(photo.credit_url);
          return box.innerHTML + dialog?.outerHTML;
        } finally {
          document.querySelector("dialog")?.remove();
          dispose();
          box.remove();
        }
      },
    });
    expect(site.files.get(bagFile)).toContain("All photos");
    expect(site.files.get(bagFile)).toContain("Photos: ");
  });

  it("assembles a bag page without a drawing (.no-draw) cleanly against the real bag and listing stylesheets", () => {
    const renderBag = (page: Extract<StaticPage, { kind: "bag" }>): string => {
      const box = document.createElement("div");
      const dispose = mount(() => BagPage({ ...page, drawing: undefined }), box);
      try {
        return withoutComments(box);
      } finally {
        dispose();
      }
    };
    let renderedNoDraw = false;
    let firstShared = true;
    const site = assembleSite({
      pages: [
        ...pages,
        {
          file: "fabrics/sample.html",
          title: "Sample",
          description: "Sample note with figure.",
          page: { kind: "notFound" },
        },
      ],
      renderBody: (page) => {
        if (page.kind === "bag") {
          const html = renderBag({ ...page, drawing: undefined });
          if (html.includes('class="no-draw"')) renderedNoDraw = true;
          return `<main>${html}</main>`;
        }
        if (page.kind === "bags" || page.kind === "home" || page.kind === "backpacks") return "<main></main>";
        if (firstShared) {
          firstShared = false;
          return "<main></main>";
        }
        return "<main><figure></figure></main>";
      },
      ...realSheets(),
      headers: HEADERS,
    });
    expect(renderedNoDraw).toBe(true);
    expect(site.files.get(bagFile)).toContain('class="no-draw"');
  });

  it("fails a bag page that renders .notes superscripts whose rules were stripped with --notes", () => {
    expect(() =>
      assembleSite({
        ...realSheets(),
        pages,
        headers: HEADERS,
        renderBody: (page) =>
          page.kind === "bag"
            ? '<main><div class="notes"><p>Text<sup><a href="#s1">1</a></sup></p></div></main>'
            : "<main></main>",
      }),
    ).toThrow(/is on the bag stylesheet .*\.notes sup \(notes\)/);
  });

  it("leaves backpack listing markup intact without regex rewriting", () => {
    const site = assembleSite({
      ...realSheets(),
      pages,
      headers: HEADERS,
      renderBody: (page) =>
        page.kind === "backpacks"
          ? '<main><img src="/a.svg" alt="x /> y" /><svg viewBox="0 0 10 10"><path d="M0 0"><title>A</title></path></svg></main>'
          : "<main></main>",
    });
    const html = site.files.get("backpacks.html") ?? "";
    expect(html).toContain('alt="x /> y"');
    expect(html).toContain('<path d="M0 0"><title>A</title></path>');
  });

  it("keeps later CSS overrides after earlier base rules on the large-list stylesheet", () => {
    const sheets = realSheets();
    const css =
      "@media (forced-colors:active){.a{color:CanvasText}}.chart .ray{stroke:#b23a28}@media (forced-colors:active){.chart .ray{stroke:CanvasText}}";
    const site = assembleSite({
      ...sheets,
      largeListCss: css,
      pages,
      headers: HEADERS,
      renderBody: () => "<main></main>",
    });
    const html = site.files.get("backpacks.html") ?? "";
    const style = html.slice(html.indexOf("<style>") + 7, html.indexOf("</style>"));
    const baseAt = style.indexOf(".chart .ray{stroke:#b23a28}");
    const overrideAt = style.indexOf(".chart .ray{stroke:CanvasText}");
    expect(baseAt).toBeGreaterThan(-1);
    expect(overrideAt).toBeGreaterThan(baseAt);
  });

  it("keeps .no-draw on /backpacks even when only a 21st card in later JSON data lacks a drawing", () => {
    const sheets = realSheets();
    const baseModel = CATALOGUE.models[0] as PublicModel;
    const many = Array.from({ length: 21 }, (_, i) => {
      const n = String(i + 1).padStart(2, "0");
      return {
        ...baseModel,
        slug: `pack-${n}`,
        name: `Pack ${n}`,
        builds: baseModel.builds.map((b, j) => ({ ...b, slug: `pack-${n}-b-${j}`, weightGrams: 500 + i * 10 + j })),
      };
    });
    const drawings = Object.fromEntries(
      many.slice(0, 20).map((m) => [
        m.slug,
        {
          front: { src: "/drawings/a/sketch/a-front.svg", width: 100, height: 150, scale: 1 },
          side: { src: "/drawings/a/sketch/a-side.svg", width: 70, height: 150, scale: 1 },
        },
      ]),
    );
    const backpacksPage: StaticPage = {
      kind: "backpacks",
      models: many,
      drawings,
      references: CATALOGUE.references,
    };
    const renderReal = (page: StaticPage): string => {
      const box = document.createElement("div");
      const dispose = mount(() => {
        if (page.kind === "backpacks") return BackpacksPage(page);
        return document.createElement("main");
      }, box);
      try {
        return withoutComments(box);
      } finally {
        dispose();
      }
    };
    const site = assembleSite({
      ...sheets,
      largeListCss: sheets.listingCss,
      pages: [
        ...([undefined, "page/2", "compare"] as const).map((fallback) => ({
          file: fallback ? `backpacks/${fallback}.html` : "backpacks.html",
          title: "Backpacks",
          description: "Backpacks",
          page: { ...backpacksPage, ...(fallback && { fallback }) },
        })),
        ...pages.filter((p) => p.file !== "backpacks.html"),
      ],
      headers: HEADERS,
      directorySrc: "/assets/bags-abcdefgh.js",
      largeListSrc: "/assets/large-list-abcdefgh.js",
      renderBody: (page) => (page.kind === "backpacks" ? `<main>${renderReal(page)}</main>` : "<main></main>"),
    });
    const html = site.files.get("backpacks.html") ?? "";
    const style = html.slice(html.indexOf("<style>") + 7, html.indexOf("</style>"));
    const body = html.slice(html.indexOf("</style>") + 8);
    // Card 21 (the only card without a drawing) lives in later JSON data, not in the initial HTML body.
    expect(body).not.toContain('class="no-draw"');
    const laterData = [...site.files].filter(([f]) => f.startsWith("assets/later-data-")).map(([, text]) => text);
    expect(laterData.join("")).toContain("no-draw");
    expect(style).toMatch(/\.no-draw\s*\{/);
  });
});

/** The element's markup without Solid's comment markers; removing nodes, not text, so no partial marker survives. */
function withoutComments(root: Element): string {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
  const comments: Node[] = [];
  while (walker.nextNode()) comments.push(walker.currentNode);
  for (const comment of comments) comment.parentNode?.removeChild(comment);
  return root.innerHTML;
}
