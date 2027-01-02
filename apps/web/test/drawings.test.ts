// @vitest-environment node

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, readSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DrawingMeasures, PublicBuild, PublicCatalogue } from "@cj/schema";
import { beforeAll, describe, expect, it } from "vitest";
import { inputReader } from "../../../packages/deploy/src/repo-read.ts";
import { absolutePoints } from "../../../tools/drawings/against-raw.ts";
import { imageSource, sheetDrawings } from "../../../tools/drawings/compare-cli.ts";
import {
  cleanDrawing,
  cleanFigure,
  compactDrawing,
  drawingAddress,
  gridDrawing,
  inkFrame,
  isAllowListedName,
  lineOutlines,
  loadDrawings,
  MAX_DRAWING_BYTES,
  productSizes,
  readSvgFile,
  reframe,
  relativePathData,
  servedDrawing,
  viewBoxOf,
  viewBoxSize,
} from "../build/drawings.ts";
import type { PreparedRow, PreparedRows } from "../build/prepared-drawings.ts";
import { digest, measureMark, readRows, writeRows } from "../build/prepared-drawings.ts";
import { edgeBytes } from "../build/site.ts";
import { drawingViews, viewHang, viewSize } from "../src/drawing-scale.ts";
import { setKey } from "../src/drawing-sets.ts";
import type { DrawingSet, View, ViewBox } from "../src/drawings.ts";
import { checkBody, drawingClass, drawingFile, EXTRA_VIEWS, sizeClass, VIEWS } from "../src/drawings.ts";
import { drawingKeys } from "./drawing-keys.ts";
import { bodyShare, changed, DRAWINGS, filled, MEASURES, REAL, RECORDED } from "./drawing-tables.ts";
import { prepareFixtures } from "./prepare-fixtures.ts";

const REPO = new URL("../../../", import.meta.url).pathname;
const byName = (a: string, b: string) => a.localeCompare(b);

/** A committed drawing, cleaned; a refusal names the file. */
function cleanedSketch(file: string, svg = readFileSync(`${REPO}${file}`, "utf8")): string {
  try {
    return cleanDrawing(svg);
  } catch (error) {
    throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const rowsBySet = new Map<string, PreparedRows>();
/** What the import recorded of a committed drawing: the frame of its raw drawing, and its grid. */
function committedRow(file: string): PreparedRow {
  const [set = "", , name = ""] = file.split("/").slice(1);
  const rows = rowsBySet.get(set) ?? readRows(set, readFileSync(`${REPO}drawings/${set}/sketch/prepared.json`, "utf8"));
  rowsBySet.set(set, rows);
  const row = rows[name];
  if (!row) throw new Error(`${file} has no row`);
  return row;
}
/** The raw drawing's frame, which a view's body is measured in. */
const committedViewBox = (code: string, view: View): ViewBox => committedRow(drawingFile(code, view)).frame;

function committedBody<V extends View>(code: string, view: V): NonNullable<DrawingMeasures[V]> {
  const body = MEASURES[code]?.[view];
  if (!body) throw new Error(`${code} has no ${view} measures`);
  return body;
}
/** The real tables with other values in some sets. */
const real = (changes: Parameters<typeof changed>[1]) => ({ ...REAL, measures: changed(MEASURES, changes) });

/** What the owner chose for the bag, in its own set. */
const chosenFor = (slug: string) => MEASURES[DRAWINGS[slug] ?? ""]?.chosen;
/** The bags of one maker whose names differ only as its sizes' do: by a volume, a laptop's inches or a word such as Max. */
function namedAlike<T extends { brand: string; name: string }>(models: readonly T[]): T[][] {
  const products = new Map<string, T[]>();
  for (const model of models) {
    const name = model.name.replace(
      /\b(?:\d+(?:\.\d+)?(?:″|(?:[-\s]inch|\s?L)?\b)|(?:S|M|L|XL|Small|Medium|Large|Compact|Full|Max|Mini|Pro|Plus|Camera Edition|V\d)\b)/gi,
      "",
    );
    const key = JSON.stringify([model.brand, name.replace(/\s+/g, " ").trim()]);
    products.set(key, [...(products.get(key) ?? []), model]);
  }
  return [...products.values()];
}

/** What a load returned that is of none of the bags `slugs`: its sets, and its files, sources and pictures by their folder. */
function strays({ sets, states, files, sources, pictures }: ReturnType<typeof loadDrawings>, slugs: readonly string[]) {
  const ofBag = ([key]: [string, unknown]) => slugs.includes(key.replace(/#.*/, ""));
  const folders = Object.entries(DRAWINGS)
    .filter(ofBag)
    .map(([, code]) => code);
  const paths = [...files.keys(), ...sources, ...pictures.keys()];
  return [
    ...Object.entries({ ...sets, ...states })
      .filter((entry) => !ofBag(entry))
      .map(([key]) => key),
    ...paths.filter((path) => !folders.includes(/(?:^|\/)drawings\/([^/]+)\//.exec(path)?.[1] ?? "")),
  ];
}

/** The product the bag is one size of, where its own set says so. */
const productOf = (slug: string) => MEASURES[DRAWINGS[slug] ?? ""]?.product;

/**
 * The versions drawn more than 12 % off their published proportions that their set does not record (`proportions` in its
 * `measures.json`), and the recorded ones that are not, each after its set's folder. Both must be empty.
 */
function proportionFaults(
  models: readonly {
    slug: string;
    builds: readonly Pick<PublicBuild, "slug" | "dimensionsMm" | "expandsTo">[];
    drawings: readonly Parameters<typeof setKey>[1][];
  }[],
  { folders, measures }: Pick<typeof REAL, "folders" | "measures">,
): { unrecorded: string[]; needless: string[] } {
  // Each version against the set it is drawn by: its own, or else the bag's; and the expanded set against that size.
  const off = models.flatMap(({ slug, builds, drawings }) =>
    builds.flatMap((build) => {
      const own = drawings.find(({ version }) => version === build.slug);
      const sizes = [[setKey(slug, own ?? {}), build.dimensionsMm] as const];
      if (drawings.some(({ expanded }) => expanded))
        sizes.push([setKey(slug, { expanded: true }), build.expandsTo?.size?.mm ?? null]);
      return sizes.flatMap(([key, size]) => {
        const code = folders[key] ?? "";
        const { left, right, top = 0, bottom = 0 } = measures[code]?.front ?? {};
        if (left === undefined || right === undefined || !size) return [];
        // The height line is as long as the height the bag is drawn at, published or not.
        const tall = measures[folders[slug] ?? ""]?.chosen?.length ?? size.height;
        const ratio = (((right - left) / (bottom - top)) * tall) / size.width;
        return Math.max(ratio, 1 / ratio) > 1.12 ? [`${code}: ${build.slug}`] : [];
      });
    }),
  );
  const recorded = Object.entries(measures).flatMap(([code, { proportions }]) =>
    (proportions?.versions ?? []).map((version) => `${code}: ${version}`),
  );
  return {
    unrecorded: off.filter((each) => !recorded.includes(each)),
    needless: recorded.filter((each, i) => !off.includes(each) || recorded.indexOf(each) !== i),
  };
}

const vb = (height: number): ViewBox => [0, 0, 100, height];

const CATALOGUE_VIEW = { front: "front", side: "side", back: "back", iso: "three-quarter" } as const;

const referenceFor = (code: string) => (MEASURES[code]?.none?.includes("side") ? "front" : "side");
// From the records themselves: the catalogue export drops missing files.
const declared = new Map([...RECORDED].map(([key, rows]) => [DRAWINGS[key], rows]));
function expectedViews(code: string) {
  const drawings = declared.get(code);
  if (!drawings) throw new Error(`No drawing record for ${code}`);
  return [...VIEWS, ...EXTRA_VIEWS].filter((view) => drawings.some((d) => d.view === CATALOGUE_VIEW[view]));
}

/** Ink out to every edge, so its trimmed frame is its whole frame. */
const SVG = '<svg viewBox="0 0 10 20"><path d="M0 0L10 0L10 20L0 20Z"/></svg>';

function approvals(repo: string, refuse: ReadonlySet<string> = new Set()) {
  return Object.entries(DRAWINGS).map(([key, code]) => {
    // A state's rows say so, and its bag has the slug before it.
    const [, bag = "", state] = /^([^#]+)#([A-Z0-9].*)$/.exec(key) ?? [];
    return {
      slug: state ? bag : key,
      code,
      drawings: (["front", "side", "back", "iso"] as const)
        .filter((view) => existsSync(`${repo}${drawingFile(code, view)}`) && !refuse.has(`${key} ${view}`))
        .map((view) => ({ view: CATALOGUE_VIEW[view], file: drawingFile(code, view), ...(state && { state }) })),
    };
  });
}

function servedAddress(files: ReadonlyMap<string, string>, file: string): string {
  const served = files.get(file);
  if (served === undefined) throw new Error(`${file} is not served`);
  return `/${file}?v=${createHash("sha256").update(served).digest("hex").slice(0, 6)}`;
}

/** The approvals of one drawing set, so a test of one set does not serve every other. */
const only = (code: string, all = approvals(REPO)) => all.filter((bag) => bag.code === code);

type Loaded = ReturnType<typeof loadDrawings>;
/** A bag's own sets and those of its other states together. */
const everySet = ({ sets, states }: Pick<Loaded, "sets" | "states">) => ({ ...sets, ...states });
const isState = (key: string) => /#[A-Z0-9]/.test(key);

let committed: Loaded | undefined;
/** Every committed set with its figures. Its drawings are read and checked but not served, so its addresses are not the site's. */
const loadCommitted = () => {
  committed ??= loadDrawings(REPO, approvals(REPO), REAL);
  return committed;
};
const committedSets = () => loadCommitted().sets;
// Four tests read these sets; no one of them should pay for reading every drawing inside its own time limit.
beforeAll(() => void committedSets());

const pathData = (svg: string): string[] => [...svg.matchAll(/<path\b[^>]*\sd="([^"]*)"/g)].map((m) => m[1] ?? "");

function committedSketches(): string[] {
  const out: string[] = [];
  for (const set of readdirSync(`${REPO}drawings`, { withFileTypes: true })) {
    if (!set.isDirectory()) continue;
    const dir = `drawings/${set.name}/sketch`;
    if (!existsSync(`${REPO}${dir}`)) continue;
    for (const name of readdirSync(`${REPO}${dir}`)) if (name.endsWith(".svg")) out.push(`${dir}/${name}`);
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function expectRefused(cases: Array<[svg: string, reason: RegExp]>): void {
  for (const [svg, reason] of cases) {
    let message = "";
    try {
      cleanDrawing(svg);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message, svg).toMatch(/^not a plain drawing: /);
    expect(message, svg).toMatch(reason);
  }
}

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ELEMENT = (name: string) =>
  isAllowListedName("element", name)
    ? new RegExp(`element <${escapeRe(name)}> is not allowed`)
    : new RegExp(`an element not on the allow-list \\(a name of ${name.length} characters\\) is not allowed`);
const ATTRIBUTE = (name: string, on: string) =>
  isAllowListedName("attribute", name)
    ? new RegExp(`attribute ${escapeRe(name)} is not allowed on <${on}>`)
    : new RegExp(
        `an attribute not on the allow-list \\(a name of ${name.length} characters\\) is not allowed on <${on}>`,
      );
const REFERENCE = /character or entity reference/;

describe("cleanDrawing", () => {
  it("drops the metadata element and its namespace, keeping the drawing", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 20" xmlns:c2pa="http://c2pa.org/manifest">' +
      '<metadata><c2pa:manifest>AAAA</c2pa:manifest></metadata><path d="M0 0"/></svg>';
    expect(cleanDrawing(svg)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 20"><path d="M0 0"/></svg>',
    );
  });

  it("takes all committed sketches, changing nothing but the stripped metadata and its namespace", () => {
    const files = committedSketches();
    for (const code of Object.values(DRAWINGS)) {
      for (const view of expectedViews(code)) expect(files).toContain(drawingFile(code, view));
      const names = declared
        .get(code)
        ?.map((d) => d.file)
        .sort();
      expect(
        files.filter((file) => file.startsWith(`drawings/${code}/sketch/`)),
        code,
      ).toEqual(names);
    }
    for (const file of files) {
      const raw = readFileSync(`${REPO}${file}`, "utf8");
      const stripped = raw.replace(/<metadata\b[\s\S]*?<\/metadata>/g, "").replace(/\s+xmlns:c2pa="[^"]*"/g, "");
      expect(cleanedSketch(file, raw), file).toBe(stripped);
    }
  });

  it("refuses a white or near-white fill or stroke, naming the colour, and keeps the greys drawings use", () => {
    const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 20">${inner}</svg>`;
    expectRefused([
      [svg('<path fill="#fff" d="M0 0"/>'), /fill="#fff" on <path>: .*white/],
      [svg('<path fill="#F4F1E8" d="M0 0"/>'), /fill="#F4F1E8" on <path>/],
      [svg('<g fill="#e0e0e0"><path d="M0 0"/></g>'), /fill="#e0e0e0" on <g>/],
      [svg('<line x1="0" y1="0" x2="1" y2="1" stroke="#fff"/>'), /stroke="#fff" on <line>/],
    ]);
    for (const colour of ["#111", "#454545", "#dfdfdf", "none"]) {
      const ok = svg(`<path fill="${colour}" d="M0 0"/>`);
      expect(cleanDrawing(ok)).toBe(ok);
    }
  });

  it("keeps a reference within the drawing itself, as a literal #id", () => {
    const svg =
      '<svg viewBox="0 0 1 1"><defs><pattern id="p" width="1" height="1"/><pattern id="q" href="#p"/>' +
      '<mask id="m"/></defs><g mask="url(#m)"><rect fill="url(#p)"/></g></svg>';
    expect(cleanDrawing(svg)).toBe(svg);
  });

  it("refuses an element outside the allow-list, by name as written (no case folding, no namespace prefix)", () => {
    expectRefused([
      ['<svg viewBox="0 0 1 1"><script>x()</script></svg>', ELEMENT("script")],
      ['<svg viewBox="0 0 1 1"><foreignObject></foreignObject></svg>', ELEMENT("foreignObject")],
      ['<svg viewBox="0 0 1 1"><image href="https://example.com/a.png"/></svg>', ELEMENT("image")],
      ['<svg viewBox="0 0 1 1"><use href="other.svg#a"/></svg>', ELEMENT("use")],
      ['<svg viewBox="0 0 1 1"><svg:script>x()</svg:script></svg>', ELEMENT("svg:script")],
      ['<svg viewBox="0 0 1 1"><pattern id="p"/><use href="#p"/><rect fill="url(#p)"/></svg>', ELEMENT("use")],
      ['<svg viewBox="0 0 1 1"><rect><animate attributeName="x" to="5"/></rect></svg>', ELEMENT("animate")],
      ['<svg viewBox="0 0 1 1"><rect><set attributeName="fill" to="red"/></rect></svg>', ELEMENT("set")],
      [
        '<svg viewBox="0 0 1 1"><rect><animateTransform attributeName="transform" type="scale"/></rect></svg>',
        ELEMENT("animateTransform"),
      ],
      ['<svg viewBox="0 0 1 1"><rect><animateMotion path="M0 0L1 1"/></rect></svg>', ELEMENT("animateMotion")],
      ['<svg viewBox="0 0 1 1"><rect><ANIMATE attributeName="x"/></rect></svg>', ELEMENT("ANIMATE")],
      ['<svg viewBox="0 0 1 1"><rect><svg:set attributeName="x"/></rect></svg>', ELEMENT("svg:set")],
      ['<svg viewBox="0 0 1 1"><rect><animate attributeName="x" to="1"/></rect></svg>', ELEMENT("animate")],
      ['<svg viewBox="0 0 1 1"><rect><set attributeName="x" to="1"/></rect></svg>', ELEMENT("set")],
      [
        '<svg viewBox="0 0 1 1"><g><animateTransform attributeName="transform"/></g></svg>',
        ELEMENT("animateTransform"),
      ],
      ['<svg viewBox="0 0 1 1"><text x="0" y="1">A</text></svg>', ELEMENT("text")],
      [
        '<svg viewBox="0 0 1 1"><clipPath id="a"><rect/></clipPath><g clip-path="url(#a)"/></svg>',
        ATTRIBUTE("clip-path", "g"),
      ],
      ['<svg viewBox="0 0 1 1"><ſvg:animate attributeName="x"/></svg>', /non-ASCII/],
      ['<svg viewBox="0 0 1 1"><c2pa:manifest/></svg>', ELEMENT("c2pa:manifest")],
      ['<svg viewBox="0 0 1 1"><g><svg viewBox="0 0 1 1"/></g></svg>', ELEMENT("svg")],
      ['<svg viewBox="0 0 1 1"><metadata/></svg>', ELEMENT("metadata")],
    ]);
  });

  it("refuses any stylesheet: a <style> element or a style attribute", () => {
    expectRefused([
      ['<svg viewBox="0 0 1 1"><style>@import "other.css";</style></svg>', ELEMENT("style")],
      ['<svg viewBox="0 0 1 1"><style type="text/css">@IMPORT url(other.css);</style></svg>', ELEMENT("style")],
      ['<svg viewBox="0 0 1 1"><style><![CDATA[ @import "a.css"; ]]></style></svg>', ELEMENT("style")],
      ['<svg viewBox="0 0 1 1"><style>&#64;import "other.css";</style></svg>', ELEMENT("style")],
      ['<svg viewBox="0 0 1 1"><style>&#x40;import "other.css";</style></svg>', ELEMENT("style")],
      ['<svg viewBox="0 0 1 1"><style>@\\69mport "other.css";</style></svg>', ELEMENT("style")],
      ['<svg viewBox="0 0 1 1"><style>@im\\port "other.css";</style></svg>', ELEMENT("style")],
      ['<svg viewBox="0 0 1 1"><svg:style>@import "other.css";</svg:style></svg>', ELEMENT("svg:style")],
      ['<svg viewBox="0 0 1 1"><style>.a{fill:#111}</style><path class="a" d="M0 0"/></svg>', ELEMENT("style")],
      ['<svg viewBox="0 0 1 1"><style>rect{fill:u\\72l(#p)}</style><rect/></svg>', ELEMENT("style")],
      [
        '<svg viewBox="0 0 1 1"><style>rect{fill:u\\72l(https://x.test/a.svg#p)}</style><rect/></svg>',
        ELEMENT("style"),
      ],
      [
        '<svg viewBox="0 0 1 1"><style>rect{fill:&#117;rl(https://x.test/a.svg#p)}</style><rect/></svg>',
        ELEMENT("style"),
      ],
      [
        '<svg viewBox="0 0 1 1"><style>a{fill:"/*"}rect{fill:url(https://x.test/a.svg#p)}b{fill:"*/"}</style></svg>',
        ELEMENT("style"),
      ],
      ['<svg viewBox="0 0 1 1"><rect style="fill:url(other.svg#p)"/></svg>', ATTRIBUTE("style", "rect")],
      ['<svg viewBox="0 0 1 1"><rect style="fill:\\75 rl(https://x.test/a.svg#p)"/></svg>', ATTRIBUTE("style", "rect")],
      [
        "<svg viewBox=\"0 0 1 1\"><rect style=\"--a:'/*';fill:u\\72l(https://x.test/a.svg#p);--b:'*/'\"/></svg>",
        ATTRIBUTE("style", "rect"),
      ],
    ]);
  });

  it("refuses an attribute outside its element's allow-list, an event handler included", () => {
    expectRefused([
      ['<svg viewBox="0 0 1 1" onload="x()"></svg>', ATTRIBUTE("onload", "svg")],
      [
        '<svg viewBox="0 0 1 1"><rect class="/*"/><use href="https://x.test/a.svg#p"/><rect class="*/"/></svg>',
        ATTRIBUTE("class", "rect"),
      ],
      [
        '<svg viewBox="0 0 1 1"><rect class="/*"/><use xlink:href="https://x.test/a.svg#p"/><rect class="*/"/></svg>',
        ATTRIBUTE("class", "rect"),
      ],
      [
        '<svg viewBox="0 0 1 1"><rect class="/*"/><rect fill="url(https://x.test/a.svg#p)"/><rect class="*/"/></svg>',
        ATTRIBUTE("class", "rect"),
      ],
      ['<svg viewBox="0 0 1 1"><pattern xlink:href="#p"/></svg>', ATTRIBUTE("xlink:href", "pattern")],
      ['<svg viewBox="0 0 1 1"><path aria-label="x" d="M0 0"/></svg>', ATTRIBUTE("aria-label", "path")],
    ]);
  });

  it("refuses a reference to anything but a literal #id in the drawing", () => {
    expectRefused([
      [
        '<svg viewBox="0 0 1 1"><pattern href="https://x.test/a.svg#p"/></svg>',
        /invalid value href= \(22 characters\) on <pattern>/,
      ],
      [
        '<svg viewBox="0 0 1 1"><pattern href="other.svg#p"/></svg>',
        /invalid value href= \(11 characters\) on <pattern>/,
      ],
      ['<svg viewBox="0 0 1 1"><pattern href="#"/></svg>', /invalid value href= \(1 characters\) on <pattern>/],
      [
        '<svg viewBox="0 0 1 1"><rect fill="url(https://x.test/a.svg#p)"/></svg>',
        /invalid value fill= \(27 characters\) on <rect>/,
      ],
      ['<svg viewBox="0 0 1 1"><rect fill="url( #p)"/></svg>', /invalid value fill= \(8 characters\)/],
      ['<svg viewBox="0 0 1 1"><rect fill="url(\'#p\')"/></svg>', /invalid value fill= \(9 characters\)/],
      ['<svg viewBox="0 0 1 1"><g mask="url(other.svg#m)"/></svg>', /invalid value mask= \(16 characters\)/],
      ['<svg viewBox="0 0 1 1"><g transform="matrix(url(#a))"/></svg>', /invalid value transform= \(15 characters\)/],
    ]);
  });

  it("refuses a character or entity reference anywhere, which is how earlier probes hid a reference", () => {
    expectRefused([
      ['<svg viewBox="0 0 1 1"><rect fill="&#117;rl(https://x.test/a.svg#p)"/></svg>', REFERENCE],
      ['<svg viewBox="0 0 1 1"><rect fill="url(&#104;ttps://x.test/a.svg#p)"/></svg>', REFERENCE],
      ['<svg viewBox="0 0 1 1"><rect fill="&#117;rl(#p)"/><use href="&#35;p"/></svg>', REFERENCE],
      ['<svg viewBox="0 0 1 1"><pattern href="&#35;p"/></svg>', REFERENCE],
      ['<svg viewBox="0 0 1 1"><title>a &amp; b</title></svg>', REFERENCE],
      ['<svg viewBox="0 0 1 1"><title>&lt;script&gt;</title></svg>', REFERENCE],
      ['<svg viewBox="0 0 1 1"><use href="&#104;ttps://x.test/a.svg#p"/></svg>', ELEMENT("use")],
      ['<svg viewBox="0 0 1 1"><use h&#114;ef="https://x.test/a.svg#p"/></svg>', ELEMENT("use")],
      ["<svg viewBox=\"0 0 1 1\"><use href='https://x.test/a.svg#p'/></svg>", ELEMENT("use")],
      ['<svg viewBox="0 0 1 1"><use href=https://x.test/a.svg#p /></svg>', ELEMENT("use")],
    ]);
  });

  it("refuses comments, CDATA, processing instructions and a DOCTYPE, wherever they are", () => {
    expectRefused([
      ['<svg viewBox="0 0 1 1"><!-- <style> --><path d="M0 0"/></svg>', /comment/],
      ['<svg viewBox="0 0 1 1"><title><![CDATA[M0 0 L10 10]]></title></svg>', /CDATA/],
      ['<?xml version="1.0"?><svg viewBox="0 0 1 1"/>', /no <svg> root/],
      ['<svg viewBox="0 0 1 1"><?xml-stylesheet href="a.css"?></svg>', /processing instruction/],
      ['<!DOCTYPE svg [<!ENTITY e "x">]><svg viewBox="0 0 1 1"/>', /no <svg> root/],
      ['<svg viewBox="0 0 1 1"><!DOCTYPE svg></svg>', /DOCTYPE/],
    ]);
  });

  it("refuses malformed markup: quotes, duplicates, nesting, stray text and anything after the root", () => {
    expectRefused([
      ["<svg viewBox='0 0 1 1'/>", /double-quoted/],
      ['<svg viewBox="0 0 1 1" viewBox="0 0 2 2"/>', /attribute viewBox appears more than once on <svg>/],
      ['<svg viewBox="0 0 1 1"><g></svg>', /<\/svg> closes <g>/],
      ['<svg viewBox="0 0 1 1"><g>', /not closed/],
      ['<svg viewBox="0 0 1 1">text</svg>', /text outside a <title>/],
      ['<svg viewBox="0 0 1 1"/><path d="M0 0"/>', /after the root/],
      ['<svg viewBox="0 0 1 1"><title>a <b</title></svg>', ELEMENT("b")],
      ['<svg viewBox="0 0 1 1"><title>café</title></svg>', /non-ASCII/],
      ['<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>', /non-ASCII/],
      ['<svg viewBox="0 0 1 1"><circle r="1px"/></svg>', /invalid value r= \(3 characters\) on <circle>/],
      ['<svg viewBox="0 0 1 1"><path fill="red"/></svg>', /invalid value fill= \(3 characters\) on <path>/],
      ['<svg xmlns="http://www.w3.org/1999/xhtml"/>', /invalid value xmlns= \(28 characters\) on <svg>/],
    ]);
  });

  it("refuses a file that is not an SVG drawing at all", () => {
    expectRefused([["<p>not svg</p>", /no <svg> root/]]);
  });

  it("names the line and column of the first problem", () => {
    expect(() => cleanDrawing('<svg viewBox="0 0 1 1">\n  <g>\n    <script/>\n  </g>\n</svg>')).toThrow(
      "not a plain drawing: an element not on the allow-list (a name of 6 characters) is not allowed (line 3, column 5)",
    );
  });

  it("reads a file just under 1 MB in linear time, however it is built (no regex backtracking)", () => {
    for (const filler of [" ", "<metadata>", " xmlns:c2pa=", "<g>"]) {
      const body = filler.repeat(Math.floor(990_000 / filler.length));
      const started = process.threadCpuUsage();
      try {
        cleanDrawing(`<svg viewBox="0 0 1 1">${body}</svg>`);
      } catch {}
      const used = process.threadCpuUsage(started);
      expect((used.user + used.system) / 1000, JSON.stringify(filler)).toBeLessThan(2000);
    }
  });

  it("refuses a file over 1 MB before reading it", () => {
    expectRefused([[`<svg viewBox="0 0 1 1">${" ".repeat(1_000_000)}</svg>`, /larger than 1,000,000 bytes/]]);
  });
});

describe("relativePathData", () => {
  it("rewrites moveto, its implicit lines, closepath, lineto and quadratic curves as relative commands", () => {
    expect(relativePathData("M10.0,20.0 15.5,20.0 15.5,25.0Z  M30.0,20.0 31.0,21.0Z")).toBe(
      "m10 20 5.5 0 0 5zm20 0 1 1z",
    );
    expect(relativePathData("M5.0,5.0 Q5.0,1.0 9.0,1.0 L20.0,1.0 Q24.0,1.0 24.0,5.0 Z")).toBe(
      "m5 5q0-4 4-4l11 0q4 0 4 4z",
    );
  });

  it("writes negative and fractional steps compactly, without losing a tenth", () => {
    expect(relativePathData("M100.5,100.5 100.0,99.9 99.4,100.0Z")).toBe("m100.5 100.5-.5-.6-.6.1z");
  });

  it("leaves path data it does not handle untouched", () => {
    for (const d of [
      "M0,0 C1,1 2,2 3,3",
      "M0,0 H10 V10 Z",
      "M1509,1120 V1090 Q1509,1083 1516,1083 H1548",
      "M1502,1159 C1503,1180 1517,1186 1531,1186",
      "M0,0 A5,5 0 0 1 10,10",
      "m0,0 1,1z",
      "M0.25,0 1,1Z",
      "M1e2,0 1,1Z",
      "M0,0 1Z",
      "M0,0 Q1,1 2Z",
      "L1,1 2,2",
      "M0,0 1,1 Z3",
      "M0,0 #1,1",
      "M+1,0 1,1Z",
      "M1.,0 1,1Z",
      "M0,0 1,--1Z",
      "M0,0 1,-Z",
      "M0,0 1,.Z",
      "",
    ]) {
      expect(relativePathData(d), d).toBe(d);
    }
  });

  it("leaves path data with a misplaced or doubled comma untouched", () => {
    for (const d of [
      "M0 0 L10,,10",
      ",M0 0 1 1Z",
      "M,0 0 1 1Z",
      "M0 0 L,1 1",
      "M0 0 1 1,Z",
      "M0 0 1 1 ,L2 2",
      "M0 0 1 1Z,",
      "M0 0 1 1 , , 2 2Z",
    ]) {
      expect(relativePathData(d), d).toBe(d);
    }
  });

  it("takes only SVG path whitespace (space, tab, CR, LF, form feed) as a separator", () => {
    expect(relativePathData("M10\t10\n11\r11\f12 12Z")).toBe("m10 10 1 1 1 1z");
    for (const d of [
      "M0 0\u00a01 1Z",
      "M0\u00a00 1 1Z",
      "M0 0 1 1Z\u00a0",
      "M0 0\u20031 1Z",
      "M0 0\v1 1Z",
      "M0 0 1\u00a0,1Z",
    ]) {
      expect(relativePathData(d), JSON.stringify(d)).toBe(d);
    }
  });

  it("starts a new number at a second point or a minus sign", () => {
    expect(relativePathData("M1000.5.5 1001-3Z")).toBe("m1000.5.5.5-3.5z");
  });

  it("reads a number of any length as JavaScript does, and rounds one finer than a tenth only when asked", () => {
    const long = "123456789012345678.9";
    expect(lineOutlines(`M${long},-0 2,2.2`)?.[0]?.points).toEqual([
      [Math.round(Number(long) * 10), -0],
      [20, 22],
    ]);
    expect(lineOutlines("M1.25,0 -2.25,2")).toBeUndefined();
    expect(lineOutlines("M1.25,0 -2.25,2", true)?.[0]?.points).toEqual([
      [13, 0],
      [-22, 20],
    ]);
  });

  it("accepts one comma, with or without spaces, between two numbers", () => {
    expect(relativePathData("M0 , 0 1,1 2 ,2Z")).toBe("m0 0 1 1 1 1z");
  });

  it("keeps the original when the relative form would not be shorter", () => {
    expect(relativePathData("M100,100 0,0")).toBe("M100,100 0,0");
  });
});

describe("compactDrawing", () => {
  // `gridDrawing` leaves a fractional frame off the grid, and only the slow browser comparison sees what that costs.
  it("has a whole-number frame on every committed drawing", () => {
    const fractional = committedSketches().filter(
      (file) =>
        ![...viewBoxOf(readFileSync(`${REPO}${file}`, "utf8")), ...committedRow(file).frame].every(Number.isInteger),
    );
    expect(fractional).toEqual([]);
  });

  it("keeps a path where the source draws it when a browser adds its steps up in 32-bit floats", () => {
    const { fround } = Math;
    const points = Array.from(
      { length: 400 },
      (_, i) => `${(1500.1 + i * 0.7).toFixed(1)} ${(1900.3 - i * 1.3).toFixed(1)}`,
    );
    const lines = `M${points.join(" ")}ZM1200.7 1300.9 1210.2 1290.4`;
    const curves = `M${points[0]}${points
      .slice(1, 399)
      .map((p, i) => (i % 2 === 0 ? `Q${p}` : ` ${p}`))
      .join("")}`;
    const strays = (d: string, attributes: string): number => {
      const served =
        pathData(compactDrawing(`<svg viewBox="0 0 2500 2500"><path ${attributes} d="${d}"/></svg>`))[0] ?? "";
      expect(served.length).toBeLessThan(d.length);
      const drawn = absolutePoints(served, (a, b) => fround(fround(a) + fround(b))).flatMap((c) => c.pts);
      const want = absolutePoints(d).flatMap((c) => c.pts);
      expect(drawn.length).toBe(want.length);
      return Math.max(...want.map((v, i) => Math.abs(fround(v) - fround(drawn[i] ?? NaN))));
    };
    for (const d of [lines, curves]) {
      expect(strays(d, 'fill="#111"')).toBeGreaterThan(0.001);
      expect(strays(d, 'fill="none" stroke="#111"')).toBeLessThanOrEqual(0.0001);
    }
    // A long filled path may drift no further than a hundredth of a unit: without a limit this one ends 0.3 away.
    const long = `M${Array.from({ length: 3000 }, (_, i) => `${(2100.1 + i * 0.1).toFixed(1)} ${2000 + (i % 2)}`).join(" ")}Z`;
    expect(strays(long, 'fill="#111"')).toBeLessThanOrEqual(0.01);
  });

  it("rewrites only the d attribute of the path elements the tokenizer finds, never text elsewhere", () => {
    const d = "M1.0,1.0 2.0,2.0Z";
    expect(compactDrawing(`<svg viewBox="0 0 1 1"><title>d="${d}"</title><path d="${d}"/></svg>`)).toBe(
      `<svg viewBox="0 0 1 1"><title>d="${d}"</title><path d="m1 1 1 1z"/></svg>`,
    );
    expect(compactDrawing(`<svg viewBox="0 0 1 1"><g><title>${d}</title><path fill="#111" d="${d}"/></g></svg>`)).toBe(
      `<svg viewBox="0 0 1 1"><g><title>${d}</title><path fill="#111" d="m1 1 1 1z"/></g></svg>`,
    );
  });

  it("refuses, rather than partly rewrites, a drawing the tokenizer does not accept", () => {
    const label = `aria-label='Example: d="M0.0 0.0 L10.0 10.0"'`;
    for (const [svg, reason] of [
      [`<svg><path ${label} d="M1.0,1.0 2.0,2.0Z"/></svg>`, ATTRIBUTE("aria-label", "path")],
      [`<svg><path d='M1.0,1.0 2.0,2.0Z' data-d="M1.0,1.0 2.0,2.0Z"/></svg>`, /double-quoted/],
      [`<svg><path title="a > b" d="M1.0,1.0 2.0,2.0Z"></path></svg>`, ATTRIBUTE("title", "path")],
      [`<svg><rect d="M1.0,1.0 2.0,2.0Z"/></svg>`, /attribute d is not allowed on <rect>/],
      [`<svg><title><![CDATA[<path d="M1.0,1.0 2.0,2.0Z"/>]]></title></svg>`, /CDATA/],
    ] as const) {
      expect(() => compactDrawing(svg), svg).toThrow(reason);
    }
  });
});

describe("gridDrawing", () => {
  const plain = (d: string, viewBox = "0 0 100 100") =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">\n<title>front view</title>\n<path fill="#111" fill-rule="evenodd" d="${d}"/>\n</svg>`;

  it("triples the viewBox and the coordinates and rounds the coordinates to whole numbers", () => {
    expect(gridDrawing(plain("M10.0,20.0 15.5,20.1 L15.5,25.2Z M30 20 31 21.9", "-5 6 70 80"))).toBe(
      plain("M30 60 47 60 47 76ZM90 60 93 66", "-15 18 210 240"),
    );
  });

  it("triples the width of a round outline with the coordinates it is drawn round", () => {
    const outlined = (d: string, width: string, viewBox?: string) =>
      plain(`${d}" stroke="#111" stroke-width="${width}" stroke-linejoin="round`, viewBox);
    expect(gridDrawing(outlined("M10 20 15 20 15 25Z", "2.5"))).toBe(
      outlined("M30 60 45 60 45 75Z", "7.5", "0 0 300 300"),
    );
  });

  it("drops a point that repeats the one before it and one between its neighbours, and keeps a hairpin's tip", () => {
    expect(gridDrawing(plain("M10 10 10.1 10.1 20 10 30 10 30 30Z"))).toBe(plain("M30 30 90 30 90 90Z", "0 0 300 300"));
    expect(gridDrawing(plain("M10 10 50 10 20 10"))).toBe(plain("M30 30 150 30 60 30", "0 0 300 300"));
  });

  const d = "M10.0,20.0 15.5,20.0 15.5,25.0Z";
  it.each([
    ["a curve", plain("M10 20 Q15 20 15 25Z")],
    ["a viewBox in fractions, which rounding could stretch", plain(d, "0 0 80.1249 100")],
    ["a horizontal line", plain("M10 20H15V25Z")],
    ["a relative path", plain("m10 20 5 0 0 5z")],
    ["numbers finer than a tenth", plain("M10.25 20 15 20 15 25Z")],
    ["a line after a closed outline", plain("M10 20 15 20 15 25Z L1 1")],
    ["one path it cannot redraw beside one it can", plain(`${d}"/><path d="M10 20H15V25Z`)],
    ["a stroke", plain(`${d}" stroke="#111" stroke-width="2`)],
    ["a stroke with sharp joins", plain(`${d}" stroke="#111" stroke-width="2" stroke-linejoin="miter`)],
    ["a stroke with spaces around =", plain(`${d}" stroke = "#111" stroke-width\n=\n"2`)],
    ["its own size with spaces around =", `<svg viewBox="0 0 9 9" width = "9" height = "9"><path d="${d}"/></svg>`],
    ["a group", `<svg viewBox="0 0 9 9"><g transform="translate(1 1)"><path d="${d}"/></g></svg>`],
    ["another shape", `<svg viewBox="0 0 9 9"><path d="${d}"/><circle cx="1" cy="1" r="1"/></svg>`],
    ["its own size", `<svg viewBox="0 0 9 9" width="9" height="9"><path d="${d}"/></svg>`],
    ["no path", '<svg viewBox="0 0 9 9"><title>empty</title></svg>'],
    ["a thin filled bar that collapses on the grid", plain("M2 5 18 5 18 5.1 2 5.1Z", "0 0 20 20")],
    ["a tiny filled triangle that collapses to one point", plain("M5 5 5.1 5 5 5.1Z", "0 0 20 20")],
    ["a thin L-shape whose rounded corners keep no area", plain("M0 0 10 0 10 10 9.9 10 9.9 0.1 0 0.1Z", "0 0 20 20")],
    ["a thin bowtie that collapses onto a line", plain("M5 0 5.1 10 5.1 0 5 10Z", "0 0 20 20")],
    ["two thin triangles of opposite winding", plain("M0 0 30 0.1 30 0 0 0 0.1 30 0 30Z", "0 0 40 40")],
    ["one vanishing outline beside a large one", plain("M0 0 50 0 50 50 0 50ZM2 5 18 5 18 5.1 2 5.1Z")],
    ["a vanishing outline in a second path", plain(`${d}"/><path fill="#111" d="M2 5 18 5 18 5.1 2 5.1Z`)],
    ["an open filled outline that collapses on the grid", plain("M2 5 18 5 18 5.1 2 5.1", "0 0 20 20")],
  ])("leaves a drawing with %s unchanged", (_, svg) => {
    expect(gridDrawing(svg)).toBe(svg);
  });

  it("serves the form that is smaller to download", () => {
    const varied = plain(
      `M${Array.from({ length: 400 }, (_, i) => `${((i * 7919) % 3000) / 10} ${((i * 104729) % 3000) / 10}`).join(" ")}Z`,
      "0 0 300 300",
    );
    const variedGrid = compactDrawing(gridDrawing(varied));
    expect(edgeBytes(variedGrid)).toBeLessThan(edgeBytes(compactDrawing(varied)));
    expect(servedDrawing(varied)).toBe(variedGrid);

    const mesh = plain(
      Array.from({ length: 900 }, (_, i) => {
        const [x, y] = [(i % 30) * 10 + ((i * 7919) % 61) / 10, Math.floor(i / 30) * 10 + ((i * 104729) % 59) / 10];
        const points = [
          [0, 0],
          [2.2, 0.4],
          [3.1, 2.2],
          [2.3, 4.1],
          [0.4, 3.2],
        ] as const;
        return `M${points.map(([dx, dy]) => `${(x + dx).toFixed(1)} ${(y + dy).toFixed(1)}`).join(" ")}Z`;
      }).join(""),
      "0 0 310 310",
    );
    const meshGrid = compactDrawing(gridDrawing(mesh));
    expect(meshGrid.length).toBeLessThan(compactDrawing(mesh).length);
    expect(edgeBytes(meshGrid)).toBeGreaterThan(edgeBytes(compactDrawing(mesh)));
    expect(servedDrawing(mesh)).toBe(compactDrawing(mesh));
  });

  it("shows the replaced drawing as served in the comparison sheet", () => {
    const drawing = plain("M10.1 20.1 15.5 20.2 15.5 25.2 10.1 25.1Z");
    const withMetadata = drawing.replace("<title>", "<metadata>m</metadata><title>");
    const rows = sheetDrawings(drawing, drawing, withMetadata);
    expect(rows.replaced).toBe(servedDrawing(drawing));
    expect(rows.replaced).toBe(rows.served);
    expect(rows["signed off"]).toBe(drawing);
    expect(sheetDrawings(drawing, drawing).replaced).toBeUndefined();
    expect(() => sheetDrawings(drawing, drawing, '<svg viewBox="0 0 9 9"><script/></svg>')).toThrow(
      /not a plain drawing/,
    );
  });

  it("shows a replaced drawing with a white fill, and refuses one as the new drawing", () => {
    const drawing = plain("M10.1 20.1 15.5 20.2 15.5 25.2 10.1 25.1Z");
    const white = drawing.replace("<path ", '<path fill="#fff" d="M1 1 9 1 9 9Z"/><path ');
    const { replaced = "" } = sheetDrawings(drawing, drawing, white);
    expect(replaced).toContain('fill="#fff"');
    expect(imageSource(replaced).src).toMatch(/^data:image/);
    expect(() => sheetDrawings(drawing, white, drawing)).toThrow(/fill="#fff"/);
    expect(() => sheetDrawings(white, drawing, drawing)).toThrow(/fill="#fff"/);
  });

  it("refuses a drawing the allow-list refuses", () => {
    expect(() => gridDrawing(`<svg viewBox="0 0 9 9"><script/><path d="${d}"/></svg>`)).toThrow();
  });

  const committed = Object.values(DRAWINGS).flatMap((code) =>
    expectedViews(code).map((view) => ({ code, view, file: drawingFile(code, view) })),
  );
  it("allows tiny outlines to flatten to lines within one drawing-wide area limit", () => {
    const fullSize = (d: string) => plain(d, "0 0 580 1000");
    const body = "M0 0 50 0 50 50Z";
    const speck = "M2 5 5 5 2 5.1Z";
    const second = "M2 6 5 6 2 6.1Z";
    const pair = fullSize(body + speck + second);
    expect(viewBoxOf(gridDrawing(pair))).toEqual([0, 0, 1740, 3000]);
    const large = fullSize(`${body}M2 5 8.1 5 2 5.1Z`);
    expect(gridDrawing(large)).toBe(large);
    const acrossPaths = fullSize(`${body}${speck}${second}"/><path d="${body}M2 7 3 7 2 7.1Z`);
    expect(gridDrawing(acrossPaths)).toBe(acrossPaths);
    const bowtie = fullSize(`${body}M5 0 5.1 10 5.1 0 5 10Z`);
    expect(gridDrawing(bowtie)).toBe(bowtie);
  });

  it("refuses a sliver in a small viewBox", () => {
    const small = plain("M0 0 1 0 1 1ZM0 0 1 0 0 .1Z", "0 0 1 1");
    expect(gridDrawing(small)).toBe(small);
  });

  it("refuses a speck just below the smallest approved frame", () => {
    const below = plain("M0 0 50 0 50 50ZM2 5 5 5 2 5.1Z", "0 0 579 1000");
    expect(gridDrawing(below)).toBe(below);
  });

  it.each([
    ["an open outline", "M2 5 5 5 2 5.1"],
    ["a single point", "M5 5 5.1 5 5 5.1Z"],
    ["a non-collinear bowtie", "M2 5 2.4 5.4 2.4 5 2 5.4Z"],
    ["a sliver alone in another path", '"/><path d="M2 5 5 5 2 5.1Z'],
  ])("refuses to flatten %s within the area allowance", (_, outline) => {
    const drawing = plain(`M0 0 50 0 50 50Z${outline}`, "0 0 1000 1000");
    expect(gridDrawing(drawing)).toBe(drawing);
  });

  it("serves the Civic Travel Bag front on the smaller grid while protecting other collapsing outlines", () => {
    const file = drawingFile("ctb26", "front");
    expect(committedRow(file).grid).toBe(3);
    // What its raw drawing took off the grid.
    expect(edgeBytes(readFileSync(`${REPO}${file}`, "utf8"))).toBeLessThan(0.75 * 4986);
    const other = plain("M2089.6 1905 2089.5 1904.2 2089.6 1903.7 2089.8 1904.7Z", "1349 1674 907 1390");
    expect(gridDrawing(other)).toBe(other);
  });

  // The grid is for filled outlines: a drawing with a stroke keeps its own lines, so it is not one the grid can redraw.
  const filled = committed.filter(({ file }) => !/\bstroke="(?!none")/.test(readFileSync(`${REPO}${file}`, "utf8")));
  it("redraws most of the committed drawings made of filled outlines", () => {
    const redrawn = filled.filter(({ file }) => committedRow(file).grid === 3);
    expect(redrawn.length).toBeGreaterThan(filled.length * 0.8);
  });
});

describe("viewBoxSize", () => {
  it("reads the width and height of the root viewBox", () => {
    expect(viewBoxSize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="78 140 720 1012.5">')).toEqual({
      width: 720,
      height: 1012.5,
    });
  });

  it("throws when there is no viewBox", () => {
    expect(() => viewBoxSize("<svg>")).toThrow(/viewBox/);
  });
});

describe("viewBoxOf", () => {
  it("reads all four numbers of the root viewBox, the origin included", () => {
    expect(viewBoxOf('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-78 140.5 720 1012.5">')).toEqual([
      -78, 140.5, 720, 1012.5,
    ]);
  });

  it("throws when there is no viewBox", () => {
    expect(() => viewBoxOf("<svg>")).toThrow(/viewBox/);
  });
});

describe("drawingAddress", () => {
  it("stays the same for the same drawing and changes with its bytes, at the same path", () => {
    const file = drawingFile("abc", "front");
    const address = drawingAddress(file, "<svg/>");
    expect(address).toMatch(/^\/drawings\/abc\/sketch\/abc-sketch-front\.svg\?v=[0-9a-f]{6}$/);
    expect(drawingAddress(file, "<svg/>")).toBe(address);
    expect(drawingAddress(file, "<svg />")).not.toBe(address);
  });
});

/** `svg` without its root's frame. */
const frameless = (svg: string) =>
  svg.replace(/^<svg\b[^>]*>/, (root) => root.replace(/\s(?:viewBox|width|height)="[^"]*"/g, ""));

/** A path's points, with 100 on each curve in place of its handles. */
function pointsOn(d: string): number[] {
  let [x, y, handleX, handleY] = [0, 0, 0, 0];
  return absolutePoints(d).flatMap(({ cmd, pts }) => {
    const [endX = x, endY = y] = pts.slice(-2);
    const [qx = 0, qy = 0] = pts;
    const handles =
      cmd === "S"
        ? [2 * x - handleX, 2 * y - handleY, ...pts]
        : cmd === "Q"
          ? [(x + 2 * qx) / 3, (y + 2 * qy) / 3, (endX + 2 * qx) / 3, (endY + 2 * qy) / 3]
          : pts;
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = handles;
    const curve = cmd === "C" || cmd === "S" || cmd === "Q";
    const on = (t: number, [a, b, c, e]: readonly [number, number, number, number]) =>
      (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * e;
    const drawn = curve
      ? Array.from({ length: 101 }, (_, k) => [on(k / 100, [x, x1, x2, endX]), on(k / 100, [y, y1, y2, endY])]).flat()
      : pts;
    [handleX, handleY] = curve && cmd !== "Q" ? [x2, y2] : [endX, endY];
    [x, y] = [endX, endY];
    return drawn;
  });
}

/** How far inside `frame` the ink of `svg` ends on each side: its paths' points and half their strokes. */
function margins(svg: string, [x, y, width, height]: ViewBox): number[] {
  const inked = [...svg.matchAll(/<path\b([^>]*)>/g)].flatMap(([, attributes = ""]) => {
    const half = Number(/\sstroke-width="([^"]*)"/.exec(attributes)?.[1] ?? 0) / 2;
    if (!half && /\sfill="(?:none|#fff(?:fff)?)"/i.test(attributes)) return [];
    const points = pointsOn(/\sd="([^"]*)"/.exec(attributes)?.[1] ?? "");
    return points.map((n, i) => ({ n, half, down: i % 2 === 1 }));
  });
  const edge = (down: boolean, side: 1 | -1) =>
    inked.reduce((most, p) => (p.down === down ? Math.max(most, side * p.n + p.half) : most), Number.NEGATIVE_INFINITY);
  return [-edge(false, -1) - x, x + width - edge(false, 1), -edge(true, -1) - y, y + height - edge(true, 1)];
}

describe("inkFrame: the frame a page draws a drawing in", () => {
  const svg = (paths: string, viewBox = "0 0 100 200") => `<svg viewBox="${viewBox}">${paths}</svg>`;

  it("ends at the ink, half its strokes included, out to whole units", () => {
    expect(inkFrame(svg('<path d="M10 20L30 20L30 60Z"/>'))).toEqual([10, 20, 20, 40]);
    expect(inkFrame(svg('<path stroke-width="5" d="M10 20L30.2 60"/>'))).toEqual([7, 17, 26, 46]);
    // A curve ends short of its handles.
    expect(inkFrame(svg('<path d="M-4,20 C-9 10 30 10 30 60Z"/>', "-10 0 100 200"))).toEqual([-5, 14, 35, 46]);
    expect(inkFrame(svg('<path stroke-width="4" d="M50 20C90 20 90 60 50 60S10 100 50 100"/>'))).toEqual([
      18, 18, 64, 84,
    ]);
    expect(inkFrame(svg('<path d="M50 20S90 60 50 60"/>'))).toEqual([50, 20, 18, 40]);
    expect(inkFrame(svg('<path d="M10 20C20 30 30 40 40 50L10 50"/>'))).toEqual([10, 20, 30, 30]);
    expect(inkFrame(svg('<path stroke-width="4" d="M10 50Q50 10 90 50S90 90 50 70"/>'))).toEqual([8, 28, 84, 50]);
  });

  it("counts no white ground and no unpainted path, and counts white drawn with a stroke", () => {
    const ink = '<path d="M10 20L30 20L30 60Z"/>';
    const all = 'd="M0 0L100 0L100 200Z"';
    for (const ground of [`fill="#fff" ${all}`, `fill="#FFFFFF" ${all}`, `fill="none" ${all}`])
      expect(inkFrame(svg(`<path ${ground}/>${ink}`)), ground).toEqual([10, 20, 20, 40]);
    expect(inkFrame(svg(`<path fill="none" stroke-width="2" ${all}/>${ink}`))).toEqual([-1, -1, 102, 202]);
  });

  it("refuses a drawing it cannot measure, or with no ink, and says what it found", () => {
    const d = 'd="M10 20L30 20L30 60Z"';
    const unsized = "a stroked path without its own stroke-width";
    for (const [content, found] of [
      [`<path transform="scale(2)" ${d}/>`, 'transform="scale(2)"'],
      [`<circle r="9"/><path ${d}/>`, "<circle"],
      [`<g stroke-width="9"><path ${d}/></g>`, '<g stroke-width="9"'],
      [`<path stroke="#111" ${d}/>`, unsized],
      [`<path fill="none" stroke="#111" d="M0 0L90 190"/><path ${d}/>`, unsized],
      [`<path fill="#fff" stroke="#111" d="M0 0L90 190"/><path ${d}/>`, unsized],
      [`<g fill="none" stroke="#111"><path d="M0 0L90 190"/><path stroke-width="2" ${d}/></g>`, unsized],
      [`<g stroke="#111"><path fill="none" d="M0 0L90 190"/></g><path ${d}/>`, unsized],
      [`<path mask="url(#a)" ${d}/>`, 'mask="url(#a)"'],
      ['<path d="M10 20l5 5"/>', "the path command l"],
      ['<path d="M10 20H30V60Z"/>', "the path command H"],
      ['<path d="M10 20A5 5 0 0 1 20 20Z"/>', "the path command A"],
      [`<path fill="#fff" ${d}/>`, "no ink"],
      ['<path d="M10 20"/>', "no ink"],
    ] as const)
      expect(() => inkFrame(svg(content)), content).toThrow(`cannot trim its frame to its ink: found ${found}`);
  });

  it("trims every committed drawing", { timeout: 60_000 }, () => {
    for (const file of committedSketches()) {
      const { frame: whole, grid } = committedRow(file);
      const committed = viewBoxOf(readFileSync(`${REPO}${file}`, "utf8")).map((n) => n / grid) as [...ViewBox];
      expect(committed[2] * committed[3], file).toBeLessThan(whole[2] * whole[3]);
    }
  });
});

describe("reframe", () => {
  it("changes the frame alone, on the served drawing's own grid", () => {
    const served = '<svg xmlns="x" width="100" height="200" viewBox="0 0 300 600"><path width="4" d="M0 0"/></svg>';
    expect(reframe(served, [0, 0, 100, 200], [10, 20, 30, 40])).toBe(
      '<svg xmlns="x" viewBox="30 60 90 120"><path width="4" d="M0 0"/></svg>',
    );
  });
});

describe("loadDrawings", () => {
  const dir = mkdtempSync(join(tmpdir(), "cj-drawing-export-"));
  let catalogue: PublicCatalogue;
  try {
    const file = join(dir, "catalogue.json");
    execFileSync("bun", [join(REPO, "packages/pipeline/src/cli/export.ts"), file]);
    catalogue = JSON.parse(readFileSync(file, "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // A bag's sets load together: its own, then any true of one version only.
  const bagOf = (key: string) => key.replace(/#.*/, "");
  const slugs = [...new Set(Object.keys(DRAWINGS).map(bagOf))];
  it.each(slugs.map((slug) => ({ slug, mapped: Object.entries(DRAWINGS).filter(([key]) => bagOf(key) === slug) })))(
    "loads the declared views of mapped bag $slug from the repository, cleaned, with their sizes",
    ({ slug, mapped }) => {
      // Its product's other sizes load with it, since the largest of them sets its class.
      const product = productOf(slug);
      const models = catalogue.models.filter((model) => model.slug === slug);
      const others = catalogue.models.filter(
        (model) => product && model.slug !== slug && productOf(model.slug) === product,
      );
      const all = loadDrawings(REPO, [...models, ...others], REAL);
      // Checked before this bag's are picked out, which would hide another's.
      const loadedSlugs = [slug, ...others.map((model) => model.slug)];
      expect(strays(all, loadedSlugs)).toEqual([]);
      const folders = mapped.map(([, code]) => `drawings/${code}/`);
      const own = <T>(found: Map<string, T>) =>
        new Map([...found].filter(([path]) => folders.some((folder) => path.replace(/^\//, "").startsWith(folder))));
      const ownSets = <T>(found: Record<string, T>) =>
        Object.fromEntries(Object.entries(found).filter(([key]) => bagOf(key) === slug));
      const [files, pictures] = [own(all.files), own(all.pictures)];
      const loaded = { sets: ownSets(all.sets), states: ownSets(all.states) };
      const sets = everySet(loaded);
      expect(Object.keys(sets)).toEqual(mapped.map(([key]) => key));
      expect(Object.keys(loaded.states)).toEqual(Object.keys(sets).filter(isState));
      // A state's lone side is no picture to share.
      const pictured = mapped.filter(([key, code]) => !(isState(key) && expectedViews(code).join() === "side"));
      expect([...pictures.keys()]).toEqual(pictured.map(([key]) => (sets[key]?.iso ?? sets[key]?.front)?.src));
      let count = 0;
      for (const [key, code] of mapped) {
        const extras =
          models[0]?.drawings.filter((d) => setKey(slug, d) === key && (d.view === "packed" || d.view === "open")) ??
          [];
        const set = sets[key];
        const address = (view: View) => servedAddress(files, drawingFile(code, view));
        expect(set?.front?.src).toBe(expectedViews(code).includes("front") ? address("front") : undefined);
        // Only a state may be a ¾ or a side alone.
        expect(set?.front !== undefined || isState(key)).toBe(true);
        expect(set?.side?.src).toBe(referenceFor(code) === "front" ? undefined : address("side"));
        expect((set?.front ?? set?.iso ?? set?.side)?.width).toBeGreaterThan(0);
        expect(set?.back?.src).toBe(expectedViews(code).includes("back") ? address("back") : undefined);
        expect(set?.iso?.src).toBe(expectedViews(code).includes("iso") ? address("iso") : undefined);
        for (const [i, extra] of extras.entries()) {
          const drawing = extra.view === "packed" ? set?.packed : set?.open?.[i];
          expect(drawing?.src).toBe(servedAddress(files, extra.file));
        }
        count += expectedViews(code).length + extras.length;
      }
      expect(files.size).toBe(count);
      for (const [name, text] of files) {
        expect(name).toMatch(/^drawings\/[a-z0-9-]+\/sketch\/[a-z0-9-]+\.svg$/);
        expect(text.startsWith("<svg")).toBe(true);
        expect(text).not.toMatch(/<metadata|c2pa/);
        expect(text, name).toBe(readFileSync(`${REPO}${name}`, "utf8"));
        const [frame, { grid }] = [viewBoxOf(text), committedRow(name)];
        for (const margin of margins(text, frame)) {
          expect(margin / grid, name).toBeGreaterThan(-0.5);
          expect(margin / grid, name).toBeLessThan(1.5);
        }
      }
      // A sharing card is drawn in the raw drawing's whole frame.
      const shown = pictured.map(([, code]) =>
        drawingFile(code, expectedViews(code).includes("iso") ? "iso" : "front"),
      );
      expect([...pictures.values()].map(frameless)).toEqual(shown.map((file) => frameless(files.get(file) ?? "")));
      expect([...pictures.values()].map(viewBoxOf)).toEqual(
        shown.map((file) => committedRow(file).frame.map((n) => n * committedRow(file).grid)),
      );
    },
  );

  it("notices a set, file, source or picture of a bag that was not loaded", () => {
    const slug = "example-bag";
    const [[key = "", code = ""] = []] = Object.entries(DRAWINGS);
    const path = `drawings/${code}/sketch/${code}-sketch-front.svg`;
    const none = { sets: {}, states: {}, files: new Map(), sources: [], pictures: new Map() };
    const drawing = { src: `/${path}`, width: 1, height: 1 };
    for (const [planted, found] of [
      [{ sets: { [key]: { front: drawing } } }, key],
      [{ states: { [`${key}#Open`]: { front: drawing } } }, `${key}#Open`],
      [{ files: new Map([[path, "<svg/>"]]) }, path],
      [{ sources: [path] }, path],
      [{ pictures: new Map([[`/${path}`, "<svg/>"]]) }, `/${path}`],
    ] as const) {
      const loaded = { ...none, ...planted } as unknown as Loaded;
      expect(strays(loaded, [slug])).toEqual([found]);
      expect(strays(loaded, [key])).toEqual([]);
    }
  });

  it("takes two bags for sizes of one product only where their maker is one too", () => {
    const named = (brand: string, name: string) => ({ brand, name });
    const [small, large] = [named("Example", "Gear Day Pack 20L"), named("Example", "Gear Day Pack 30L")];
    // The maker and the name read the same one after the other.
    const other = named("Example Gear", "Day Pack 40L");
    expect(namedAlike([small, other, large])).toEqual([[small, large], [other]]);
  });

  it("reads Compact, Full and a laptop's inches as sizes, and no other word", () => {
    const named = (name: string) => ({ brand: "Example", name });
    const sizes = ["Compact", "Full", "16-inch", "16 inch", "16″", "14″ 16L", "20L"].map((size) =>
      named(`Field Messenger ${size}`),
    );
    expect(namedAlike(sizes)).toEqual([sizes]);
    const others = ["Field Messenger Fuller", "Field Messenger Slim", "Field Messenger Inch", "Field Tote Compact"];
    expect(namedAlike([...sizes, ...others.map(named)])).toHaveLength(1 + others.length);
  });

  it("draws the sizes of one product in one class, each no more than 5 % over its class's limit", () => {
    const drawn = catalogue.models.filter((model) => slugs.includes(model.slug));
    const shared = productSizes(catalogue.models, REAL);
    const longest = (model: (typeof drawn)[number]) =>
      Math.max(
        ...model.builds.flatMap(({ dimensionsMm: size }) =>
          size ? [chosenFor(model.slug)?.length ?? size.height, size.width] : [],
        ),
      );
    const classOf = (model: (typeof drawn)[number]) =>
      drawingClass(
        { sizes: model.builds.map((build) => build.dimensionsMm), chosen: chosenFor(model.slug) },
        shared.get(model.slug),
      );
    // A class the owner chose stands in for the one its size gives.
    const alone = (model: (typeof drawn)[number]) => chosenFor(model.slug)?.class ?? sizeClass(longest(model));
    for (const model of drawn) expect(longest(model), model.slug).toBeLessThanOrEqual((classOf(model) ?? 0) * 1.05);
    const crossing = namedAlike(drawn).filter((sizes) => new Set(sizes.map(alone)).size > 1);
    // The bags whose own sets name one product in their `measures.json`.
    const grouped = [...new Set(shared.values())].map((sizes) =>
      [...shared.keys()].filter((slug) => shared.get(slug) === sizes),
    );
    const listed = (rows: readonly (readonly string[])[]) =>
      rows.map((row) => [...row].sort(byName).join(" ")).sort(byName);
    expect(listed(crossing.map((sizes) => sizes.map((model) => model.slug)))).toEqual(listed(grouped));
    for (const bags of grouped) {
      const sizes = drawn.filter((model) => bags.includes(model.slug));
      const limit = sizeClass(Math.max(...sizes.map(longest)));
      for (const model of sizes) expect(classOf(model), model.slug).toBe(limit);
    }
  });

  it("has the front's edges for the bags wider than tall, those whose back lies down, and no other", () => {
    // Each version counts for the set it is drawn by: its own, or else the bag's.
    const sets = catalogue.models.flatMap(({ slug, builds, drawings }) =>
      builds
        .filter(({ dimensionsMm: size }) => size && size.width > size.height)
        .flatMap((build) => DRAWINGS[setKey(slug, drawings.find(({ version }) => version === build.slug) ?? {})] ?? []),
    );
    const edged = Object.keys(MEASURES).filter((code) => MEASURES[code]?.front?.left !== undefined);
    // Such a back is drawn as wide as the front, however tall the bag is.
    const lying = Object.keys(MEASURES).filter((code) => MEASURES[code]?.back?.upright);
    expect(edged.sort(byName)).toEqual([...new Set([...sets, ...lying])].sort(byName));
  });

  it("draws every bag wider than tall within 12 % of its published proportions, but the versions its set records", () => {
    // Its height line shows the difference. Compare a new one with its photo before you record it in `measures.json`.
    expect(proportionFaults(catalogue.models, REAL)).toEqual({ unrecorded: [], needless: [] });
  });
});

describe("the record of a drawing that departs from its published proportions", () => {
  const size = (width: number) => ({ height: 100, width, depth: 50 });
  const sling = {
    slug: "example-sling",
    builds: [
      { slug: "example-sling-black", dimensionsMm: size(200) },
      { slug: "example-sling-white", dimensionsMm: size(230) },
    ],
    drawings: [{}],
  };
  // Its body is 200 wide for a height of 100.
  const front = { of: "00000000", top: 0, bottom: 100, left: 0, right: 200, middle: 100 };
  const faults = (versions: string[] | undefined, model: Parameters<typeof proportionFaults>[0][number] = sling) =>
    proportionFaults([model], {
      folders: { "example-sling": "sling", "example-sling#example-sling-white": "sling-white" },
      measures: { sling: { front, ...(versions && { proportions: { versions, reason: "As its photo shows it." } }) } },
    });
  const none = { unrecorded: [], needless: [] };

  it("stops on a version over 12 % off that its set does not record, and passes one it does", () => {
    expect(faults(undefined)).toEqual({ ...none, unrecorded: ["sling: example-sling-white"] });
    expect(faults(["example-sling-white"])).toEqual(none);
  });

  it("stops on a record that no version needs: one within 12 %, one the bag does not have, and one given twice", () => {
    for (const needless of ["example-sling-black", "example-sling-gold", "example-sling-white"])
      expect(faults(["example-sling-white", needless])).toEqual({ ...none, needless: [`sling: ${needless}`] });
    const near = { ...sling, builds: [{ slug: "example-sling-white", dimensionsMm: size(224) }] };
    expect(faults(undefined, near)).toEqual(none);
    expect(faults(["example-sling-white"], near)).toEqual({ ...none, needless: ["sling: example-sling-white"] });
  });

  it("holds a version to the record of the set it is drawn by", () => {
    const own = { ...sling, drawings: [{}, { version: "example-sling-white" }] };
    const drawn = (code: string) =>
      proportionFaults([own], {
        folders: { "example-sling": "sling", "example-sling#example-sling-white": "sling-white" },
        measures: {
          sling: { front },
          "sling-white": { front },
          [code]: { front, proportions: { versions: ["example-sling-white"], reason: "As its photo shows it." } },
        },
      });
    expect(drawn("sling-white")).toEqual(none);
    expect(drawn("sling")).toEqual({
      unrecorded: ["sling-white: example-sling-white"],
      needless: ["sling: example-sling-white"],
    });
  });
});

describe("drawing classes", () => {
  it("puts a bag exactly on a limit in the class below, but 40 cm in the class above, and stops over 80 cm", () => {
    expect([300, 301, 399, 400, 600, 601, 800].map(sizeClass)).toEqual([300, 400, 400, 600, 600, 800, 800]);
    expect(() => sizeClass(801)).toThrow(/801 mm, is over the largest drawing class/);
  });

  it("goes by the longest side of any version, and gives a bag with no size no class", () => {
    expect(drawingClass({ sizes: [null, { height: 290, width: 200 }, { height: 200, width: 410 }] })).toBe(600);
    expect(drawingClass({ sizes: [null] })).toBeUndefined();
  });

  it("goes by the height or the class chosen for a bag instead of its published size", () => {
    const sizes = [{ height: 640, width: 280 }];
    expect(drawingClass({ sizes })).toBe(800);
    expect(drawingClass({ sizes, chosen: { length: 475, reason: "Drawn rolled." } })).toBe(600);
    expect(drawingClass({ sizes, chosen: { class: 600, reason: "Beside its smaller size." } })).toBe(600);
  });

  it("gives every size of one product the class of its largest, as that is drawn", () => {
    const small = { sizes: [{ height: 290, width: 200 }] };
    const large = { sizes: [{ height: 200, width: 410 }, null] };
    const rolled = { sizes: [{ height: 640, width: 280 }], chosen: { length: 590, reason: "Drawn rolled." } };
    for (const bag of [small, large, rolled]) expect(drawingClass(bag, [small, large, rolled])).toBe(600);
    expect(drawingClass(small)).toBe(300);
    expect(drawingClass({ sizes: [null] }, [small, large])).toBeUndefined();
  });

  it("stops on a bag wider than tall whose body's edges are missing or not even about its middle", () => {
    // Its set has its own name.
    const slug = "aer-go-sling-2";
    const code = slug;
    const { left = 0, right = 0 } = committedBody(code, "front");
    const none = { left: undefined, right: undefined };
    const load = (edges: object, size = { height: 130, width: 240 }) => {
      const models = approvals(REPO)
        .filter((model) => model.slug === slug)
        .map((model) => ({ ...model, builds: [{ dimensionsMm: size }] }));
      return () => loadDrawings(REPO, models, real({ [code]: { front: edges } }));
    };
    const front = drawingFile(code, "front");
    expect(load({ left, right })).not.toThrow();
    expect(load(none)).toThrow(
      `${front}: a bag wider than tall needs its body's left and right edges in its measures.json`,
    );
    expect(load(none, { height: 100, width: 90 })).not.toThrow();
    expect(load({ left, right: right + (right - left) * 0.03 })).toThrow(/is not its body's/);
    expect(load({ left, right }, { height: 130, width: 810 })).toThrow(`${front}: its longest side, 810 mm`);
  });
});

describe("drawingKeys: the sets a catalogue's bags need", () => {
  const pouch = {
    slug: "example-pouch",
    builds: [{ slug: "example-pouch-black" }, { slug: "example-pouch-white" }],
    drawings: [{}, {}, { version: "example-pouch-white" }, { version: "example-pouch-white" }],
  };
  const pack = { slug: "example-pack", builds: [{ slug: "example-pack" }], drawings: [{}] };
  const needed = ["example-pouch", "example-pouch#example-pouch-white", "example-pack"];

  it("is each bag's own set, and one for each version its drawings name", () => {
    expect(drawingKeys([pouch, pack])).toEqual(needed);
    expect(drawingKeys([{ ...pack, drawings: [] }])).toEqual(["example-pack"]);
  });

  it("needs a set for the expanded size only when a drawing is marked as expanded", () => {
    const own = { ...pack, drawings: [{}, { expanded: false }] };
    const expanding = { ...pack, drawings: [{}, { expanded: true }, { expanded: true }] };
    expect(drawingKeys([own])).toEqual(["example-pack"]);
    expect(drawingKeys([expanding])).toEqual(["example-pack", "example-pack#expanded"]);
  });

  it("refuses a drawing of a version the bag does not have, another bag's included", () => {
    for (const version of ["example-pouch-gold", "example-pack"])
      expect(() => drawingKeys([{ ...pouch, drawings: [{}, { version }] }, pack])).toThrow(
        `example-pouch: a drawing names unknown version ${version}`,
      );
  });

  it.each([
    ["an unknown bag", [...needed, "example-tote"]],
    ["an unknown bag's version", [...needed, "example-tote#example-pouch-white"]],
    ["an unknown version", [...needed, "example-pouch#example-pouch-gold"]],
    ["a real version no drawing names", [...needed, "example-pouch#example-pouch-black"]],
    ["an expanded size no drawing is marked with", [...needed, "example-pack#expanded"]],
    ["a bag's own set missing", needed.filter((key) => key !== "example-pouch")],
    ["a version's set missing", needed.filter((key) => !key.includes("#"))],
  ])("does not match a table with %s", (_, keys) => {
    expect(new Set(keys)).not.toEqual(new Set(drawingKeys([pouch, pack])));
  });
});

describe("loadDrawings without the extra views", () => {
  it("builds a set from the front and side alone when the back and ¾ files are missing, and still needs both", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const repo = mkdtempSync(join(tmpdir(), "cj-drawings-"));
    try {
      for (const code of Object.values(DRAWINGS)) {
        mkdirSync(join(repo, "drawings", code, "sketch"), { recursive: true });
        for (const view of ["front", "side"] as const) {
          writeFileSync(join(repo, drawingFile(code, view)), SVG);
        }
      }
      prepareFixtures(repo);
      const { files, pictures, ...loaded } = loadDrawings(repo, approvals(`${repo}/`), filled(repo));
      const sets = everySet(loaded);
      expect(files.size).toBe(Object.keys(DRAWINGS).length * 2);
      expect([...pictures.keys()]).toEqual(Object.keys(DRAWINGS).map((key) => sets[key]?.front?.src));
      for (const set of Object.values(sets)) expect([set.back, set.iso]).toEqual([undefined, undefined]);
      const [code] = Object.values(DRAWINGS);
      const approved = approvals(`${repo}/`);
      rmSync(join(repo, drawingFile(code ?? "", "side")));
      expect(() => loadDrawings(repo, approved, filled(repo))).toThrow(/side/);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe("loadDrawings reads only the catalogue's approved drawings (35 r8, P1)", () => {
  async function fullRepo(): Promise<{ repo: string; done: () => void }> {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const root = mkdtempSync(join(tmpdir(), "cj-drawings-approved-"));
    for (const code of Object.values(DRAWINGS)) {
      mkdirSync(join(root, "drawings", code, "sketch"), { recursive: true });
      for (const view of ["front", "side", "back", "iso"] as const)
        writeFileSync(join(root, drawingFile(code, view)), SVG);
    }
    prepareFixtures(root);
    return { repo: `${root}/`, done: () => rmSync(root, { recursive: true, force: true }) };
  }
  const [[slug, code] = ["", ""]] = Object.entries(DRAWINGS);

  it("requires an explicit exception for a three-view set, and sizes each view by its own body", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { rmSync, writeFileSync } = await import("node:fs");
      const approved = approvals(repo).filter((m) => m.slug === slug);
      const noSide = (bodies: object = {}) => filled(repo, { [code]: { none: ["side"], ...bodies } });
      expect(() => loadDrawings(repo, approved, noSide())).toThrow(/conflicts/);
      rmSync(repo + drawingFile(code, "side"));
      prepareFixtures(repo);
      expect(() => loadDrawings(repo, [{ slug, drawings: [] }], filled(repo))).toThrow(/sketch-side/);
      const three = approvals(repo).filter((m) => m.slug === slug);
      expect(() => loadDrawings(repo, three, filled(repo))).toThrow(/sketch-side/);
      const bodies = { front: { top: 2, bottom: 18 }, back: { top: 5, bottom: 15 } };
      const { sets, files } = loadDrawings(repo, three, noSide(bodies));
      expect(files.size).toBe(3);
      expect(sets[slug]?.side).toBeUndefined();
      expect(sets[slug]?.front).toMatchObject({ scale: 1.25, below: 2 });
      expect(sets[slug]?.back).toMatchObject({ scale: 2, below: 5 });
      expect(sets[slug]?.iso?.scale).toBe(1);
      writeFileSync(repo + drawingFile(code, "side"), SVG);
      prepareFixtures(repo);
      const restored = loadDrawings(repo, approved, filled(repo, { [code]: bodies }));
      expect(restored.files.size).toBe(4);
      expect(restored.sets[slug]?.side?.src).toBe(servedAddress(restored.files, drawingFile(code, "side")));
      expect(restored.sets[slug]?.side?.scale).toBe(1);
      expect(restored.sets[slug]?.front.scale).toBe(sets[slug]?.front.scale);
      expect(restored.sets[slug]?.back?.scale).toBe(sets[slug]?.back?.scale);
      rmSync(repo + drawingFile(code, "side"));
      prepareFixtures(repo);
      rmSync(repo + drawingFile(code, "iso"));
      expect(() =>
        loadDrawings(
          repo,
          approvals(repo).filter((m) => m.slug === slug),
          noSide(),
        ),
      ).toThrow(/sketch-iso/);
    } finally {
      done();
    }
  });

  it("names the file and the colour of a white fill", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { writeFileSync } = await import("node:fs");
      const file = drawingFile(code, "back");
      const approved = approvals(repo).filter((m) => m.slug === slug);
      const rows = `${repo}drawings/${code}/sketch/prepared.json`;
      const white = SVG.replace("</svg>", '<path fill="#fff" d="M0 0L1 1Z"/></svg>');
      const listed = readRows(code, readFileSync(rows, "utf8"));
      const row = listed[`${code}-sketch-back.svg`] as PreparedRow;
      writeFileSync(rows, writeRows({ ...listed, [`${code}-sketch-back.svg`]: { ...row, file: digest(white) } }));
      writeFileSync(repo + file, white);
      expect(() => loadDrawings(repo, approved, filled(repo))).toThrow(`${file}: not a plain drawing: fill="#fff"`);
    } finally {
      done();
    }
  });

  it("accepts a front and ¾ alone only for a set that declares both its side and its back absent", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { rmSync } = await import("node:fs");
      const without = (...none: View[]) => filled(repo, { [code]: { none, front: { top: 2, bottom: 18 } } });
      const views = (...names: View[]) => [
        { slug, drawings: names.map((view) => ({ view: CATALOGUE_VIEW[view], file: drawingFile(code, view) })) },
      ];
      const pair = views("front", "iso");
      rmSync(repo + drawingFile(code, "side"));
      prepareFixtures(repo);
      const three = views("front", "back", "iso");
      expect(() => loadDrawings(repo, three, without("side", "back"))).toThrow(/back view conflicts/);
      rmSync(repo + drawingFile(code, "back"));
      prepareFixtures(repo);
      expect(() => loadDrawings(repo, pair, without("side"))).toThrow(/sketch-back/);
      expect(() => loadDrawings(repo, pair, without())).toThrow(/sketch-side/);
      const { sets, files, pictures } = loadDrawings(repo, pair, without("side", "back"));
      const [front, iso] = [drawingFile(code, "front"), drawingFile(code, "iso")];
      expect(new Set(files.keys())).toEqual(new Set([front, iso]));
      // The body is 16 of the frame's 20 units, so the front is drawn 20 / 16 of the published height.
      expect(sets[slug]).toEqual({
        front: { src: servedAddress(files, front), width: 10, height: 20, scale: 1.25, below: 2, middle: 5 },
        iso: { src: servedAddress(files, iso), width: 10, height: 20, scale: 1 },
      });
      expect([...pictures.keys()]).toEqual([servedAddress(files, iso)]);
      rmSync(repo + iso);
      expect(() => loadDrawings(repo, views("front"), without("side", "back"))).toThrow(/sketch-iso/);
      rmSync(repo + front);
      expect(() => loadDrawings(repo, views(), without("side", "back"))).toThrow(/sketch-front/);
    } finally {
      done();
    }
  });

  it("accepts a front, side and ¾ for a set that declares its back absent, and no back then", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { rmSync } = await import("node:fs");
      const bodies = { front: { top: 2, bottom: 18 }, side: { top: 5, bottom: 15 } };
      const tables = filled(repo, { [code]: { none: ["back"], ...bodies } });
      const approved = () => approvals(repo).filter((m) => m.slug === slug);
      expect(() => loadDrawings(repo, approved(), tables)).toThrow(/back view conflicts/);
      rmSync(repo + drawingFile(code, "back"));
      prepareFixtures(repo);
      const { sets, files } = loadDrawings(repo, approved(), tables);
      const views = (["front", "side", "iso"] as const).map((view) => drawingFile(code, view));
      expect(new Set(files.keys())).toEqual(new Set(views));
      expect(sets[slug]?.back).toBeUndefined();
      expect(sets[slug]?.front).toMatchObject({ scale: 1.25, below: 2 });
      expect(sets[slug]?.side).toMatchObject({ scale: 2, below: 5 });
      rmSync(repo + drawingFile(code, "side"));
      expect(() => loadDrawings(repo, approved(), tables)).toThrow(/sketch-side/);
    } finally {
      done();
    }
  });

  it("accepts a front alone only for a set that declares its side, back and ¾ absent", async () => {
    const { repo, done } = await fullRepo();
    try {
      const none = ["side", "back", "iso"];
      const alone = filled(repo, { [code]: { none, front: { top: 2, bottom: 18 } } });
      const views = (...names: View[]) => [
        { slug, drawings: names.map((view) => ({ view: CATALOGUE_VIEW[view], file: drawingFile(code, view) })) },
      ];
      expect(() => loadDrawings(repo, views("front", "iso"), alone)).toThrow(/iso view conflicts/);
      const front = drawingFile(code, "front");
      const { sets, files, pictures } = loadDrawings(repo, views("front"), alone);
      expect([...files.keys()]).toEqual([front]);
      expect(sets[slug]).toEqual({
        front: { src: servedAddress(files, front), width: 10, height: 20, scale: 1.25, below: 2, middle: 5 },
      });
      expect([...pictures.keys()]).toEqual([servedAddress(files, front)]);
    } finally {
      done();
    }
  });

  it("gives a front and back the scale, base and middle of the body measured in them, in a trimmed frame too", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { rmSync, writeFileSync } = await import("node:fs");
      rmSync(repo + drawingFile(code, "side"));
      prepareFixtures(repo);
      const models = approvals(repo)
        .filter((m) => m.slug === slug)
        .map((m) => ({ ...m, builds: [{ dimensionsMm: { height: 100, width: 200 } }] }));
      const front = { top: 8, bottom: 12, middle: 6, left: 3, right: 9 };
      const tables = () => filled(repo, { [code]: { none: ["side"], front, back: { top: 4, bottom: 14 } } });
      const set = loadDrawings(repo, models, tables()).sets[slug];
      expect(set?.front).toMatchObject({ scale: 5, below: 8, middle: 6 });
      expect(set?.back).toMatchObject({ scale: 2 });
      // 2 units off the left and 8 off the top.
      writeFileSync(
        repo + drawingFile(code, "front"),
        SVG.replace(/ d="[^"]*"/, ' d="M2.0 8.0L10.0 8.0L10.0 20.0L2.0 20.0Z"'),
      );
      prepareFixtures(repo);
      const trimmed = loadDrawings(repo, models, tables()).sets[slug]?.front;
      expect(trimmed).toMatchObject({ width: 8, height: 12, scale: 3, below: 8, middle: 4 });
    } finally {
      done();
    }
  });

  it.each(["packed", "open"] as const)(
    "loads %s only with approval for the exact file, without a scale",
    async (view) => {
      const { repo, done } = await fullRepo();
      try {
        const file = drawingFile(code, view);
        const { writeFileSync } = await import("node:fs");
        writeFileSync(repo + file, SVG);
        prepareFixtures(repo);
        const [model] = approvals(repo);
        if (!model) throw new Error("missing fixture");
        const load = (path: string) =>
          loadDrawings(
            repo,
            [
              {
                slug,
                drawings: [...model.drawings, { view, file: path, ...(view === "open" ? { label: "Pocket" } : {}) }],
              },
            ],
            filled(repo),
          );
        const without = loadDrawings(repo, [model], filled(repo));
        expect(without.files.has(file)).toBe(false);
        const wrong = drawingFile("other", view);
        expect(() => load(wrong)).toThrow(`${slug}: expected ${file}, got ${wrong}`);
        expect(() =>
          loadDrawings(
            repo,
            [
              {
                slug,
                drawings: [
                  ...model.drawings,
                  { view: "open", file: drawingFile(code, "open"), label: "Pocket" },
                  { view: "packed", file: drawingFile(code, "packed") },
                ],
              },
            ],
            filled(repo),
          ),
        ).toThrow(/unscaled/);
        const { sets, files, pictures } = load(file);
        expect(pictures).toEqual(without.pictures);
        expect(drawingViews(sets[slug])).toEqual(drawingViews(without.sets[slug]));
        const expected = { src: servedAddress(files, file), width: 10, height: 20, scale: 1 };
        expect(sets[slug]?.[view]).toEqual(view === "open" ? [{ ...expected, label: "Pocket" }] : expected);
        expect(files.size).toBe(5);
      } finally {
        done();
      }
    },
  );

  it("pairs open drawings with their labels in record order and requires consecutive files", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { writeFileSync } = await import("node:fs");
      const [model] = approvals(repo);
      if (!model) throw new Error("missing fixture");
      const open = (file: string, label: string) => ({ view: "open" as const, file, label });
      const first = open(drawingFile(code, "open"), "Main compartment");
      const second = open(drawingFile(code, "open-2"), "Front pockets");
      const third = open(drawingFile(code, "open-3"), "Card slots");
      const rows = [second, first, third];
      for (const { file } of rows) writeFileSync(repo + file, SVG);
      prepareFixtures(repo);
      const load = (extras: typeof rows) =>
        loadDrawings(repo, [{ slug, drawings: [...model.drawings, ...extras] }], filled(repo));
      const { sets, files } = load(rows);
      expect(sets[slug]?.open?.map(({ src, label }) => [src, label])).toEqual(
        rows.map(({ file, label }) => [servedAddress(files, file), label]),
      );
      expect(() => load([first, third])).toThrow(`expected ${second.file}, got ${third.file}`);
      expect(() => load([first, open(first.file, "Pocket")])).toThrow(`expected ${second.file}, got ${first.file}`);
      expect(() => load([...rows, open(first.file.replace("open.svg", "open-4.svg"), "Pocket")])).toThrow(
        /up to three open/,
      );
    } finally {
      done();
    }
  });

  it("assembles every mapped bag's set from its own files when the build loads them all in one call", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { files, ...loaded } = loadDrawings(repo, approvals(repo), filled(repo));
      const sets = everySet(loaded);
      expect(new Set(Object.keys(sets))).toEqual(new Set(Object.keys(DRAWINGS)));
      for (const [mapped, mappedCode] of Object.entries(DRAWINGS)) {
        const set = sets[mapped];
        for (const view of ["front", "side", "back", "iso"] as const) {
          expect(set?.[view]?.src, `${mapped} ${view}`).toBe(servedAddress(files, drawingFile(mappedCode, view)));
        }
      }
      expect(files.size).toBe(Object.keys(DRAWINGS).length * 4);
    } finally {
      done();
    }
  });

  it("never reads, emits or hands a card a refused back view, even though its file is on disk", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { sets, files, sources } = loadDrawings(repo, approvals(repo, new Set([`${slug} back`])), filled(repo));
      const back = drawingFile(code, "back");
      expect(files.has(back)).toBe(false);
      expect(sources).not.toContain(`${repo}${back}`);
      expect(sets[slug]?.back).toBeUndefined();
      expect(sets[slug]?.iso?.src).toBe(servedAddress(files, drawingFile(code, "iso")));
      expect(files.size).toBe(Object.keys(DRAWINGS).length * 4 - 1);
    } finally {
      done();
    }
  });

  it("serves each drawing exactly as it is committed", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { files } = loadDrawings(repo, approvals(repo), filled(repo));
      for (const [file, text] of files) expect(text, file).toBe(readFileSync(repo + file, "utf8"));
    } finally {
      done();
    }
  });

  it("stops on a set whose drawings are not the ones the import tool wrote, naming the file", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { renameSync, rmSync, writeFileSync } = await import("node:fs");
      const load = () => loadDrawings(repo, approvals(repo), filled(repo));
      const [back, packed] = [drawingFile(code, "back"), drawingFile(code, "packed")];
      const rows = `${repo}drawings/${code}/sketch/prepared.json`;
      const prepared = readFileSync(repo + back, "utf8");

      writeFileSync(repo + back, SVG);
      expect(load, "a raw drawing in place of its prepared one").toThrow(`${back}: it is not the file in its row`);
      writeFileSync(repo + back, prepared);
      expect(load).not.toThrow();

      writeFileSync(repo + packed, prepared);
      expect(load, "a drawing no page shows").toThrow(`${code}-sketch-packed.svg: it has no row`);
      rmSync(repo + packed);

      const approved = approvals(repo);
      renameSync(repo + back, `${repo}back.svg`);
      expect(() => loadDrawings(repo, approved, filled(repo)), "a row left behind").toThrow(
        `${code}-sketch-back.svg: it has a row in prepared.json but no file`,
      );
      renameSync(`${repo}back.svg`, repo + back);

      rmSync(rows);
      expect(load, "a set without rows").toThrow(/-sketch-\w+\.svg: it has no row/);
    } finally {
      done();
    }
  });

  it("gives a model with a refused front or side view no drawing set and emits none of its files", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { sets, files } = loadDrawings(repo, approvals(repo, new Set([`${slug} side`])), filled(repo));
      expect(sets[slug]).toBeUndefined();
      expect([...files.keys()].filter((file) => file.startsWith(`drawings/${code}/`))).toEqual([]);
    } finally {
      done();
    }
  });

  it("emits nothing for a model the catalogue does not list", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { sets, files } = loadDrawings(
        repo,
        approvals(repo).filter((model) => model.slug !== slug),
        filled(repo),
      );
      expect(sets[slug]).toBeUndefined();
      expect([...files.keys()].filter((file) => file.startsWith(`drawings/${code}/`))).toEqual([]);
    } finally {
      done();
    }
  });
});

describe("readSvgFile: regular files only, never more than the cap (35 r8, P2)", () => {
  async function tempFile(): Promise<{ dir: string; done: () => void }> {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "cj-svg-read-"));
    return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
  }

  it("reads a drawing whole when it is within the cap", async () => {
    const { writeFileSync } = await import("node:fs");
    const { dir, done } = await tempFile();
    try {
      writeFileSync(`${dir}/a.svg`, '<svg viewBox="0 0 1 1"/>');
      expect(readSvgFile(inputReader(dir, ""), "a.svg", "drawing")).toBe('<svg viewBox="0 0 1 1"/>');
    } finally {
      done();
    }
  });

  it("refuses a 64 MB file after reading at most the cap and one byte", async () => {
    const { closeSync, openSync, truncateSync } = await import("node:fs");
    const { dir, done } = await tempFile();
    try {
      closeSync(openSync(`${dir}/big.svg`, "w"));
      truncateSync(`${dir}/big.svg`, 64 * 1024 * 1024);
      let read = 0;
      const counting = (fd: number, buffer: Uint8Array, offset: number, length: number) => {
        const n = readSync(fd, buffer, offset, length, null);
        read += n;
        return n;
      };
      expect(() => readSvgFile(inputReader(dir, "", { read: counting }), "big.svg", "drawing")).toThrow(
        /^not a plain drawing: it is larger than 1,000,000 bytes$/,
      );
      expect(read).toBeLessThanOrEqual(MAX_DRAWING_BYTES + 1);
    } finally {
      done();
    }
  });

  it("refuses a symbolic link, a folder and a missing file", async () => {
    const { mkdirSync, symlinkSync, writeFileSync } = await import("node:fs");
    const { dir, done } = await tempFile();
    try {
      writeFileSync(`${dir}/a.svg`, '<svg viewBox="0 0 1 1"/>');
      symlinkSync(`${dir}/a.svg`, `${dir}/link.svg`);
      mkdirSync(`${dir}/folder.svg`);
      expect(() => readSvgFile(inputReader(dir, ""), "link.svg", "figure")).toThrow(/^not a figure: it is a link$/);
      expect(() => readSvgFile(inputReader(dir, ""), "folder.svg", "drawing")).toThrow(
        /^not a plain drawing: it is not a regular file$/,
      );
      expect(() => readSvgFile(inputReader(dir, ""), "gone.svg", "drawing")).toThrow(
        /^not a plain drawing: there is no such file$/,
      );
    } finally {
      done();
    }
  });

  it("refuses an approved drawing over the cap in loadDrawings, naming the file", async () => {
    const { mkdirSync, truncateSync, writeFileSync } = await import("node:fs");
    const { dir, done } = await tempFile();
    try {
      const [[slug, code] = ["", ""]] = Object.entries(DRAWINGS);
      mkdirSync(`${dir}/drawings/${code}/sketch`, { recursive: true });
      for (const view of ["front", "side"] as const) writeFileSync(`${dir}/${drawingFile(code, view)}`, SVG);
      prepareFixtures(dir);
      truncateSync(`${dir}/${drawingFile(code, "side")}`, 64 * 1024 * 1024);
      const models = [
        {
          slug,
          drawings: [
            { view: "front", file: drawingFile(code, "front") },
            { view: "side", file: drawingFile(code, "side") },
          ],
        },
      ];
      expect(() => loadDrawings(`${dir}/`, models, filled(dir))).toThrow(
        new RegExp(`${drawingFile(code, "side")}: not a plain drawing: it is larger than 1,000,000 bytes`),
      );
    } finally {
      done();
    }
  });
});

describe("loadDrawings reads through the guarded reader (35 r9, P1)", () => {
  it("refuses an approved drawing whose set folder is a link, without reading it", async () => {
    const { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const root = mkdtempSync(join(tmpdir(), "cj-linked-set-"));
    const elsewhere = mkdtempSync(join(tmpdir(), "cj-elsewhere-"));
    try {
      const [[slug, code] = ["", ""]] = Object.entries(DRAWINGS);
      mkdirSync(join(elsewhere, "sketch"), { recursive: true });
      for (const view of ["front", "side"] as const) {
        writeFileSync(join(elsewhere, "sketch", `${code}-sketch-${view}.svg`), '<svg viewBox="0 0 10 20"/>');
      }
      mkdirSync(join(root, "drawings"));
      symlinkSync(elsewhere, join(root, "drawings", code));
      const models = [
        {
          slug,
          drawings: (["front", "side"] as const).map((view) => ({ view, file: drawingFile(code, view) })),
        },
      ];
      expect(() => loadDrawings(`${root}/`, models, filled(root))).toThrow(
        new RegExp(`^drawings/${code}/sketch: it is a link$`),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });
});

describe("cleanDrawing: what the corrected CT21 Plus side view adds", () => {
  const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`;
  const DEFS =
    '<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="10" height="10"><rect width="10" height="10"' +
    ' fill="#fff"/><polygon points="1,1 2,1 2,2" fill="#000"/></mask><clipPath id="c" clipPathUnits="userSpaceOnUse">' +
    '<polygon points="0,0 5,0 5,5"/></clipPath></defs>';

  it("keeps a path masked and clipped by ids in the file, inside a group with an id and a translate", () => {
    const ok = svg(
      `<path mask="url(#m)" fill="#111" fill-rule="evenodd" d="M0 0L1 1Z"/>${DEFS}` +
        '<g id="top-handle" transform="translate(-91,-24.5)"><path clip-path="url(#c)" fill="#111" d="M0 0L1 1Z"/></g>',
    );
    expect(cleanDrawing(ok)).toBe(ok);
  });

  it("refuses a mask or clip-path that is not url(#id) of an id in the file", () => {
    const cases: Array<[string, RegExp]> = [];
    for (const attribute of ["mask", "clip-path"]) {
      for (const value of [
        "#c",
        "c",
        "url(other.svg#c)",
        "url(https://example.com/c)",
        "url( #c)",
        "url(#c )",
        "url('#c')",
        "url(#c) ",
        "none",
      ]) {
        cases.push([svg(`${DEFS}<path ${attribute}="${value}" d="M0 0"/>`), new RegExp(`invalid value ${attribute}=`)]);
      }
      cases.push([
        svg(`${DEFS}<path ${attribute}="url(#missing)" d="M0 0"/>`),
        /a reference to an id of 7 characters that no element in the file defines/,
      ]);
    }
    cases.push([
      svg('<rect fill="url(#nowhere)"/>'),
      /a reference to an id of 7 characters that no element in the file defines/,
    ]);
    cases.push([
      svg('<defs><pattern id="p" href="#gone"/></defs>'),
      /a reference to an id of 4 characters that no element in the file defines/,
    ]);
    expectRefused(cases);
  });

  it("names a refused attribute value's length, never its text, so no excerpt reaches a public build log (35 r9)", () => {
    const secret = "url(https://private.example.com/a?token=CANARY-0123456789)";
    let message = "";
    try {
      cleanDrawing(svg(`<g fill="${secret}"/>`));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/invalid value fill= \(\d+ characters\) on <g>/);
    expect(message).not.toContain("CANARY");
    expect(message).not.toContain("private.example.com");
  });

  it("refuses clip-path on anything but a path, and a group id or clip unit outside their rules", () => {
    const clip = 'clip-path="url(#c)"';
    expectRefused([
      [svg(`${DEFS}<g ${clip}/>`), ATTRIBUTE("clip-path", "g")],
      [svg(`${DEFS}<rect ${clip}/>`), ATTRIBUTE("clip-path", "rect")],
      [svg(`${DEFS}<circle ${clip}/>`), ATTRIBUTE("clip-path", "circle")],
      [svg(`${DEFS}<line ${clip}/>`), ATTRIBUTE("clip-path", "line")],
      [svg(`${DEFS}<polygon ${clip}/>`), ATTRIBUTE("clip-path", "polygon")],
      [svg(`<defs><mask id="n" ${clip}/>${DEFS.slice(6)}`), ATTRIBUTE("clip-path", "mask")],
      [svg('<g id="a b"/>'), /^not a plain drawing: invalid value id= \(3 characters\) on <g>/],
      [svg('<g id="1a"/>'), /invalid value id= \(2 characters\) on <g>/],
      [svg('<clipPath id="c" clipPathUnits="userspace"/>'), /invalid value clipPathUnits/],
      [svg('<clipPath id="c" transform="translate(1,1)"/>'), ATTRIBUTE("transform", "clipPath")],
    ]);
  });

  it("holds only shapes inside a clipPath", () => {
    expectRefused([
      [svg('<clipPath id="c"><g/></clipPath>'), /element <g> is not allowed inside <clipPath>/],
      [svg('<clipPath id="c"><clipPath id="d"/></clipPath>'), /element <clipPath> is not allowed inside <clipPath>/],
      [svg('<clipPath id="c"><mask id="d"/></clipPath>'), /element <mask> is not allowed inside <clipPath>/],
      [svg('<clipPath id="c"><title>t</title></clipPath>'), /element <title> is not allowed inside <clipPath>/],
    ]);
  });
});

describe("cleanDrawing: what the CT21 Plus side view v2 adds", () => {
  const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`;
  const handle = (attributes: string, path = '<path stroke-width="5" d="M1,1 V9"/>') =>
    svg(`<g id="top-handle" ${attributes}>${path}</g>`);

  it("keeps a stroked group, dashed paths, curve and line commands, and a path inside a mask", () => {
    const ok = svg(
      '<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="10" height="10">' +
        '<rect x="0" y="0" width="10" height="10" fill="#fff"/><path fill="#000" d="M1,1 H9 V9 H1 Z"/></mask></defs>' +
        '<path mask="url(#m)" fill="#111" d="M0 0L1 1Z"/>' +
        '<g id="top-handle" fill="none" stroke="#111" stroke-linecap="round" stroke-linejoin="round">' +
        '<path stroke-width="5" d="M1,9 V2 Q1,1 2,1 H8 Q9,1 9,2 V9"/>' +
        '<path stroke-width="2" stroke-dasharray="4 3" d="M2,2 L8,8 M8,2 l-6,6"/>' +
        '<path stroke-width="4.8" d="M2,5 C3,8 7,8 8,5 c.5-1 1-2 1.5-2 q1 1 2 2 h1 v1"/></g>',
    );
    expect(cleanDrawing(ok)).toBe(ok);
  });

  it("refuses a group fill or stroke that is not a colour, and a line cap or join outside their sets", () => {
    expectRefused([
      [handle('fill="url(#m)"'), /invalid value fill= \(7 characters\) on <g>/],
      [handle('fill="javascript:alert(1)"'), /invalid value fill=/],
      [handle('fill="red"'), /invalid value fill=/],
      [handle('stroke="url(https://example.com/p)"'), /invalid value stroke=/],
      [handle('stroke="javascript:x"'), /invalid value stroke=/],
      [handle('stroke-linecap="url(#m)"'), /invalid value stroke-linecap=/],
      [handle('stroke-linejoin="arcs"'), /invalid value stroke-linejoin=/],
      [handle('stroke-dasharray="4 3"'), ATTRIBUTE("stroke-dasharray", "g")],
    ]);
  });

  it("refuses a dash pattern with letters, a negative dash, a unit or a run of separators", () => {
    const dashed = (value: string) => svg(`<path stroke-dasharray="${value}" d="M0 0L1 1"/>`);
    expect(cleanDrawing(dashed("4,3 .5 10"))).toBe(dashed("4,3 .5 10"));
    expectRefused(
      ["4 a", "none", "-4 3", "4 -3", "4px 3", "4  3", "4, 3", "url(#m)", "javascript:x", "", "4 3 "].map((value) => [
        dashed(value),
        /invalid value stroke-dasharray=/,
      ]),
    );
  });

  it("refuses curve and line commands with junk characters in the path data", () => {
    expectRefused(
      ["M0,0 C1,1 2,2 3,3;", "M0,0 Q1,1 2,2 #", "M0,0 H10 V10 x", "M0 0 L1 1 url(#m)", "M0,0 C1,1 2,2 3,3 <"].map(
        (d) => [svg(`<path d="${d}"/>`), /invalid value d=|a malformed/],
      ),
    );
  });

  it("holds only shapes inside a mask", () => {
    expectRefused([
      [svg('<mask id="m"><g/></mask>'), /element <g> is not allowed inside <mask>/],
      [svg('<mask id="m"><mask id="n"/></mask>'), /element <mask> is not allowed inside <mask>/],
      [svg('<mask id="m"><title>t</title></mask>'), /element <title> is not allowed inside <mask>/],
    ]);
  });
});

describe("a title holds text only, checked in the tokenizer's one pass (35 r8, P2)", () => {
  const head = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1" width="40" height="20">';

  it("refuses a long figure title followed by a nested element without rescanning it", () => {
    const svg = `${head}<title>${"a ".repeat(200_000)}<g></g></title><rect/></svg>`;
    expect(() => cleanFigure(svg)).toThrow(/^not a figure: element <g> is not allowed inside <title>/);
  });

  it("refuses any element inside a drawing's or a figure's title", () => {
    expect(() => cleanDrawing('<svg viewBox="0 0 1 1"><title>A<rect/></title></svg>')).toThrow(
      /^not a plain drawing: element <rect> is not allowed inside <title>/,
    );
    expect(() => cleanFigure(`${head}<title>T<text x="0" y="0">B</text></title></svg>`)).toThrow(
      /element <text> is not allowed inside <title>/,
    );
  });

  it("still needs a title with text in a figure, and finds a long one in linear time", () => {
    expect(() => cleanFigure(`${head}<title>${" ".repeat(200_000)}</title><rect/></svg>`)).toThrow(/no <title>/);
    expect(() => cleanFigure(`${head}<title></title><rect/></svg>`)).toThrow(/no <title>/);
    const long = `${head}<title>${" ".repeat(200_000)}T</title><rect/></svg>`;
    expect(cleanFigure(long).width).toBe(40);
  });
});

describe("a refusal prints only allow-listed names, else a name's length and place (35 r10, P3)", () => {
  const CANARY = `CJ-CANARY-${"x".repeat(300)}`;
  const name = CANARY.toLowerCase().replace(/[^a-z]/g, "q");
  it.each([
    [
      "an element",
      `<svg viewBox="0 0 1 1"><${name}/></svg>`,
      /an element not on the allow-list \(a name of 310 characters\) is not allowed \(line 1, column 24\)/,
    ],
    [
      "an end tag",
      `<svg viewBox="0 0 1 1"><g></${name}></svg>`,
      /<\/\(a name of 310 characters\)> closes <g> \(line 1, column 27\)/,
    ],
    [
      "an attribute",
      `<svg viewBox="0 0 1 1"><path ${name}="1"/></svg>`,
      /an attribute not on the allow-list \(a name of 310 characters\) is not allowed on <path> \(line 1, column 30\)/,
    ],
    [
      "a reference",
      `<svg viewBox="0 0 1 1"><rect fill="url(#${name})"/></svg>`,
      /a reference to an id of 310 characters that no element in the file defines/,
    ],
  ])("for %s: no text of the name, its length and line and column", (_case, svg, reason) => {
    let message = "";
    try {
      cleanDrawing(svg);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(reason);
    expect(message).not.toContain(name.slice(0, 20));
  });

  it("names an allow-listed element or attribute refused where it stands", () => {
    expect(() => cleanDrawing('<svg viewBox="0 0 1 1"><rect d="M0 0"/></svg>')).toThrow(
      /attribute d is not allowed on <rect>/,
    );
    expect(() => cleanDrawing('<svg viewBox="0 0 1 1"><title><g/></title></svg>')).toThrow(
      /element <g> is not allowed inside <title>/,
    );
  });
});

describe("cleanFigure: the figures' allow-list", () => {
  const root =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1" width="40" height="20" fill="#fff" stroke="#182739"' +
    ' font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="11.5" font-weight="800"' +
    ' text-anchor="middle" letter-spacing=".38">';
  const figure = (inner: string) => `${root}<title>T</title>${inner}</svg>`;

  function expectFigureRefused(cases: Array<[svg: string, reason: RegExp]>): void {
    for (const [svg, reason] of cases) {
      let message = "";
      try {
        cleanFigure(svg);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message, svg).toMatch(/^not a figure: /);
      expect(message, svg).toMatch(reason);
    }
  }

  it("keeps what the committed figures use: text, a clip path by url(#id), font and stroke attributes, µ and ·", () => {
    const svg = figure(
      '<g transform="matrix(1,0,.62,-.34,14,48.6)" fill="#eef3f6" stroke-width=".8" stroke-opacity=".6">' +
        '<clipPath id="a"><rect width="2" height="1"/></clipPath><g clip-path="url(#a)">' +
        '<path d="M0 0H2" vector-effect="non-scaling-stroke" stroke-dasharray="4 2.5"/></g></g>' +
        '<line x1="0" y1="0" x2="2" y2="1" vector-effect="non-scaling-stroke" stroke-opacity="1"/>' +
        '<circle cx="1" cy="1" r="1" stroke="#e8501a" stroke-width="1.7"/>' +
        '<text x="1" y="1" fill="#c2410c" stroke="none" font-size="10.5" letter-spacing=".525">161 µm · 1.14</text>',
    );
    expect(cleanFigure(svg)).toEqual({ text: svg, width: 40, height: 20 });
  });

  it("needs the SVG namespace on the root, so the figure renders when opened on its own (r19, P3)", () => {
    const bare = '<svg viewBox="0 0 2 1" width="40" height="20"><title>T</title><rect width="2" height="1"/></svg>';
    expectFigureRefused([
      [bare, /^not a figure: its root needs xmlns="http:\/\/www\.w3\.org\/2000\/svg"$/],
      [bare.replace("<svg ", '<svg xmlns="http://www.w3.org/1999/xhtml" '), /invalid value xmlns/],
      [bare.replace("<svg ", '<svg xmlns="" '), /invalid value xmlns/],
      [bare.replace("<rect ", '<rect xmlns="http://www.w3.org/2000/svg" '), /xmlns/],
    ]);
    const namespaced = bare.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');
    expect(cleanFigure(namespaced)).toEqual({ text: namespaced, width: 40, height: 20 });
  });

  it("refuses CSS, script, animation, markup and references, as a drawing does", () => {
    expectFigureRefused([
      [figure("<style>rect{fill:red}</style>"), ELEMENT("style")],
      [figure('<rect style="fill:red"/>'), ATTRIBUTE("style", "rect")],
      [figure('<text x="0" y="0" style="animation:s 1s">A</text>'), ATTRIBUTE("style", "text")],
      [figure("<script>x()</script>"), ELEMENT("script")],
      [figure('<text x="0" y="0"><animate attributeName="x" to="1"/>A</text>'), ELEMENT("animate")],
      [figure('<text x="0" y="0"><tspan>A</tspan></text>'), ELEMENT("tspan")],
      [figure('<text x="0" y="0"><a href="https://example.com">A</a></text>'), ELEMENT("a")],
      [figure('<image href="https://example.com/a.png"/>'), ELEMENT("image")],
      [figure('<use href="#a"/>'), ELEMENT("use")],
      [figure("<foreignObject></foreignObject>"), ELEMENT("foreignObject")],
      [figure("<!-- a -->"), /a comment/],
      [figure('<text x="0" y="0">A &amp; B</text>'), REFERENCE],
      [figure('<text x="0" y="0">&#x41;</text>'), REFERENCE],
      [figure('<text x="0" y="0" onclick="x()">A</text>'), ATTRIBUTE("onclick", "text")],
      [figure('<g clip-path="url(other.svg#a)"/>'), /invalid value clip-path/],
      [figure('<g clip-path="url( #a)"/>'), /invalid value clip-path/],
      [figure('<text x="0" y="0" fill="url(https://example.com/p)">A</text>'), /invalid value fill/],
      [figure('<clipPath id="a b"/>'), /invalid value id/],
      [`${root.replace('font-family="system', 'font-family="url(x),system')}<title>T</title></svg>`, /font-family/],
      [`${root.replace('font-weight="800"', 'font-weight="bold;x"')}<title>T</title></svg>`, /font-weight/],
    ]);
  });

  it("allows a few non-ASCII characters in a title or text, never in a name, a value or between tags", () => {
    expect(cleanFigure(figure('<text x="0" y="0">49 × 32 – 20 °C “µ”</text>')).width).toBe(40);
    expectFigureRefused([
      [figure('<text x="0" y="0">a‮b</text>'), /non-ASCII/],
      [figure('<text x="0" y="0">a​b</text>'), /non-ASCII/],
      [figure('<text x="0" y="0">a­b</text>'), /non-ASCII/],
      [figure('<text x="0" y="0">\u{1F600}</text>'), /non-ASCII/],
      [figure('<text x="0" y="0">a\u0007</text>'), /non-ASCII or control/],
      [figure('<text x="0" y="0" fill="#fff·">A</text>'), /non-ASCII/],
      [figure(" <rect/>"), /text outside a <title> or <text>/],
      [figure("<rect/><µ:script/>"), ELEMENT("µ:script")],
      [figure("<g>A</g>"), /text outside a <title> or <text>/],
    ]);
    expectRefused([['<svg viewBox="0 0 1 1"><title>161 µm</title></svg>', /non-ASCII/]]);
  });

  it("refuses a figure larger than the drawings' cap before reading it", () => {
    expectFigureRefused([[figure(`<path d="M0 0${" L1 1".repeat(250_000)}"/>`), /larger than 1,000,000 bytes/]]);
  });
});

describe("cleanFigure", () => {
  const figure = (inner: string, root = "") =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1" width="40" height="20"${root}><title>T</title>${inner}</svg>`;

  it("keeps a plain figure with its title and returns its size", () => {
    expect(cleanFigure(figure('<rect width="2" height="1"/>'))).toEqual({
      text: figure('<rect width="2" height="1"/>'),
      width: 40,
      height: 20,
    });
  });

  it.each([
    ["a <style> element", figure("<style>rect{fill:red}</style><rect/>"), ELEMENT("style")],
    ["a style attribute", figure('<rect style="fill:red"/>'), ATTRIBUTE("style", "rect")],
    ["a style attribute on the root", figure("<rect/>", ' style="color:red"'), ATTRIBUTE("style", "svg")],
    ["CSS keyframes", figure("<rect/><desc>@keyframes s{to{opacity:0}}</desc>"), ELEMENT("desc")],
    [
      "a CSS animation",
      figure('<rect class="x"/><desc>rect{animation: s 1s infinite}</desc>'),
      /attribute class is not allowed on <rect>/,
    ],
    [
      "CSS keyframes in a style element",
      figure("<style>@keyframes s{to{opacity:0}} rect{animation:s 1s}</style><rect/>"),
      ELEMENT("style"),
    ],
  ])("refuses %s", (_case, svg, error) => {
    expect(() => cleanFigure(svg)).toThrow(error);
  });
});

describe("checkBody: a view's body fits the drawing it was measured on", () => {
  const body = { top: 10, bottom: 90, middle: 50 };

  it("accepts one that does", () => {
    expect(() => checkBody({ ...body, top: 0, bottom: 100 }, "front", vb(100))).not.toThrow();
    expect(() => checkBody(body, "back", vb(100))).not.toThrow();
  });

  it("refuses one outside its frame or upside down, naming the view", () => {
    expect(() => checkBody({ ...body, bottom: 120 }, "front", vb(100))).toThrow(/front.*within 0-100/);
    expect(() => checkBody({ ...body, top: 60, bottom: 40 }, "back", vb(100))).toThrow(/back.*top first/);
    expect(() => checkBody({ ...body, top: -1 }, "side", vb(100))).toThrow(/side.*within 0-100/);
  });

  it("refuses a middle outside the drawing", () => {
    for (const middle of [0, 100])
      expect(() => checkBody({ ...body, middle }, "side", vb(200))).toThrow(/side view's body middle .* within 0-100/);
  });

  it("refuses left and right edges outside the drawing", () => {
    for (const view of ["front", "back"] as const) {
      expect(() => checkBody({ ...body, left: 0, right: 100 }, view, vb(200))).not.toThrow();
      for (const edges of [
        { left: -50, right: 150 },
        { left: -1, right: 99 },
        { left: 1, right: 101 },
      ])
        expect(() => checkBody({ ...body, ...edges }, view, vb(200))).toThrow(/left and right edges .* within 0-100/);
    }
  });

  it("has every front, side and back view inside the committed drawing", () => {
    for (const code of Object.values(DRAWINGS))
      for (const view of expectedViews(code))
        if (view !== "iso")
          expect(
            () => checkBody(committedBody(code, view), view, committedViewBox(code, view)),
            `${code} ${view}`,
          ).not.toThrow();
  });

  it("has measures only for the drawing sets the records name, each with its reference view", () => {
    const measured = readdirSync(`${REPO}drawings`).filter((code) =>
      existsSync(`${REPO}drawings/${code}/sketch/measures.json`),
    );
    expect(measured.sort()).toEqual(Object.values(DRAWINGS).sort());
    for (const code of measured) {
      const { none = [], chosen, product, volume, proportions, iso, ...bodies } = MEASURES[code] ?? {};
      // Only a state may be a ¾ alone, with no body to measure.
      if (none.includes("front")) continue;
      expect(bodies[referenceFor(code)], code).toBeDefined();
      if (none.includes("side") && none.includes("back")) expect(Object.keys(bodies), code).toEqual(["front"]);
      else expect(Object.keys(bodies).length, code).toBeGreaterThan(1);
    }
  });
});

describe("loadDrawings: the drawing that was measured", () => {
  it("records with every measured view the mark of the committed drawing, and measures every body drawn", () => {
    for (const code of Object.values(DRAWINGS)) {
      const { none, chosen, product, volume, proportions, ...views } = MEASURES[code] ?? {};
      for (const [view, { of }] of Object.entries(views) as [View, { of: string }][])
        expect(of, `${code} ${view}`).toBe(measureMark(committedRow(drawingFile(code, view))));
      expect(new Set(Object.keys(views).filter((view) => view !== "iso")), code).toEqual(
        new Set(expectedViews(code).filter((view) => view !== "iso")),
      );
    }
  });

  it.each(["front", "side", "back", "iso"] as const)(
    "stops on a %s measured on a drawing since redrawn in the same frame, or in another frame",
    (view) => {
      const file = drawingFile("ct21p", view);
      const { raw, frame } = committedRow(file);
      const length = view === "iso" ? { length: Math.round(frame[3] / 2) } : {};
      const load = (of: string) => () =>
        loadDrawings(REPO, only("ct21p"), real({ ct21p: { [view]: { of, ...length } } }));
      const mark = measureMark({ raw, frame });
      expect(load(mark)).not.toThrow();
      const stop = `${file}: the drawing is not the one that was measured: measure it again, then write ${mark} for its ${view} view in measures.json`;
      expect(load(measureMark({ raw: digest(raw), frame })), "redrawn").toThrow(stop);
      for (const place of [0, 1, 2, 3]) {
        const other = frame.map((n, i) => (i === place ? n + 1 : n)) as [...ViewBox];
        expect(load(measureMark({ raw, frame: other })), `frame ${other.join(" ")}`).toThrow(stop);
      }
    },
  );

  it("checks a side's body when its drawing loads (36 r2, P3)", () => {
    expect(() => loadDrawings(REPO, only("ct21p"), real({ ct21p: { side: { top: -5 } } }))).toThrow(
      /ct21p-sketch-side\.svg: the side view's body \[-5, /,
    );
  });

  it("draws the body of every front, side and back exactly as tall as its height line, and a lying back as wide as its front", () => {
    const sets = everySet(loadCommitted());
    for (const [slug, code] of Object.entries(DRAWINGS)) {
      const set = sets[slug];
      if (!set) throw new Error(`no set for ${slug}`);
      for (const view of ["front", "side", "back"] as const) {
        const drawing = set[view];
        if (!drawing) continue;
        const { top, bottom } = committedBody(code, view);
        expect((drawing.scale ?? 1) * ((bottom - top) / drawing.height), `${code} ${view}`).toBeCloseTo(
          bodyShare(code, view),
          10,
        );
      }
    }
  });
});

describe("loadDrawings: the measures must match the drawings", () => {
  it("draws nothing of a view the catalogue refuses, and the others the same without it", () => {
    const refused = only("ct21p", approvals(REPO, new Set(["ctactical-ct21-plus back"])));
    const { back: _, ...others } = committedSets()["ctactical-ct21-plus"] as DrawingSet;
    const { sets } = loadDrawings(REPO, refused, REAL);
    expect(sets["ctactical-ct21-plus"]).toEqual(others);
  });

  it("stops on measures of a set no bag's record names", () => {
    expect(() => loadDrawings(REPO, approvals(REPO), real({ nope: { ...MEASURES.ct21p } }))).toThrow(
      "drawings/nope/sketch/measures.json: no bag's record names this set",
    );
  });

  it("gives a ¾ its body's length, and stops on one that cannot match it to the front's body", () => {
    const models = only("mmtm");
    const slug = models[0]?.slug ?? "";
    const of = measureMark(committedRow(drawingFile("mmtm", "iso")));
    const load =
      (length?: number, change: object = {}) =>
      () =>
        loadDrawings(
          REPO,
          models.map((model) => ({ ...model, ...change })),
          real({ mmtm: { iso: length === undefined ? undefined : { of, length } } }),
        ).sets[slug]?.iso;
    const { width = 0, height = 0 } = load()() ?? {};
    const length = Math.round(height / 2);
    expect(load(length)()?.body).toBe(length);
    expect(load()()).not.toHaveProperty("body");
    expect(load(Math.ceil(Math.hypot(width, height)) + 1)).toThrow(/is longer than the drawing/);
    for (const view of ["front", "iso"] as const) {
      const drawings = models[0]?.drawings.filter((d) => d.view !== CATALOGUE_VIEW[view]);
      expect(load(length, { drawings }), view).toThrow(`${drawingFile("mmtm", view)}: a bag with a ¾ length needs`);
    }
    // The Momentum's edges are not measured: its height sizes it, so only a version wider than tall or with no size stops.
    const sized = (dimensionsMm: { height: number; width: number } | null) => ({ builds: [{ dimensionsMm }] });
    expect(load(length, sized({ height: 500, width: 300 }))()?.body).toBe(length);
    for (const size of [{ height: 300, width: 500 }, null])
      expect(load(length, sized(size))).toThrow(/needs its body.* in .*measures\.json/);
  });

  it("stops on a front, side or back that was never measured, so has nothing to size it by", () => {
    const load = (changes: Parameters<typeof real>[0]) => () => loadDrawings(REPO, only("mmtm"), real(changes));
    expect(load({})).not.toThrow();
    for (const view of ["front", "side", "back"] as const)
      expect(load({ mmtm: { [view]: undefined } }), view).toThrow(
        `${drawingFile("mmtm", view)}: the ${view} view has no measures in measures.json`,
      );
  });

  it("stops on a drawing set that was never measured", () => {
    const { mmtm: _, ...measures } = MEASURES;
    expect(() => loadDrawings(REPO, approvals(REPO), { ...REAL, measures })).toThrow(
      "drawings/mmtm/sketch/measures.json: there is no such file",
    );
  });

  it("checks a view's body middle when its drawing loads", () => {
    const [, , width] = committedViewBox("mmtm", "front");
    expect(() => loadDrawings(REPO, only("mmtm"), real({ mmtm: { front: { middle: width } } }))).toThrow(
      /mmtm-sketch-front\.svg: the front view's body middle/,
    );
  });
});

describe("loadDrawings: base alignment", () => {
  it("gives every level front, side and back its body's base in the trimmed frame, and a ¾ none", () => {
    const sets = everySet(loadCommitted());
    for (const [slug, code] of Object.entries(DRAWINGS)) {
      for (const view of ["front", "side", "back", "iso"] as const) {
        const drawing = sets[slug]?.[view];
        if (!drawing) continue;
        const file = drawingFile(code, view);
        const { frame: whole, grid } = committedRow(file);
        const trim = viewBoxOf(readFileSync(`${REPO}${file}`, "utf8")).map((n) => n / grid) as [...ViewBox];
        const body = view === "iso" ? undefined : committedBody(code, view);
        if (!body) {
          expect(drawing.below, `${code} ${view}`).toBeUndefined();
          continue;
        }
        const foot = trim[1] + trim[3] - whole[1];
        expect(drawing.below, `${code} ${view}`).toBeCloseTo(Math.max(0, foot - body.bottom), 10);
        // At any height the px under the base are that share of the drawing, so the base stands where it was measured.
        const px = (170 * bodyShare(code, view)) / (body.bottom - body.top);
        expect(viewSize(drawing, 170).height, `${code} ${view}`).toBe(Math.round(trim[3] * px));
        expect(Math.abs(viewHang(drawing, 170) - (foot - body.bottom) * px), `${code} ${view}`).toBeLessThan(1);
      }
    }
  });
});
