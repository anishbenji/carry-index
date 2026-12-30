// @vitest-environment node

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, readSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PublicCatalogue } from "@cj/schema";
import { beforeAll, describe, expect, it } from "vitest";
import { inputReader } from "../../../packages/deploy/src/repo-read.ts";
import { imageSource, sheetDrawings } from "../../../tools/drawings/compare-cli.ts";
import { BODY_FINGERPRINTS } from "../build/drawing-fingerprints.ts";
import {
  cleanDrawing,
  cleanFigure,
  compactDrawing,
  drawingAddress,
  fingerprint,
  gridDrawing,
  inkFrame,
  isAllowListedName,
  lineOutlines,
  loadDrawings,
  MAX_DRAWING_BYTES,
  readSvgFile,
  reframe,
  relativePathData,
  servedDrawing,
  viewBoxOf,
  viewBoxSize,
} from "../build/drawings.ts";
import { edgeBytes } from "../build/site.ts";
import { drawingViews, viewHang, viewSize } from "../src/drawing-scale.ts";
import { setKey } from "../src/drawing-sets.ts";
import type { BodyBox, BodyBoxes, BodyEdges, DrawingSet, View, ViewBox } from "../src/drawings.ts";
import {
  BODY_BOXES,
  BODY_CENTRES,
  BODY_EDGES,
  bodyTilt,
  checkBodyBox,
  checkBodyCentre,
  DRAWING_FAMILIES,
  DRAWINGS,
  DRAWN_HEIGHTS,
  drawingClass,
  drawingFile,
  EXTRA_VIEWS,
  shiftClass,
  sizeClass,
  tiltedCss,
  VIEWS,
} from "../src/drawings.ts";
import { drawingKeys } from "./drawing-keys.ts";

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

const viewBoxes = new Map<string, ViewBox>();
function committedViewBox(code: string, view: View): ViewBox {
  const file = drawingFile(code, view);
  const box = viewBoxes.get(file) ?? viewBoxOf(cleanedSketch(file));
  viewBoxes.set(file, box);
  return box;
}

function committedBox<V extends View>(code: string, view: V): NonNullable<BodyBoxes[V]> {
  const box = BODY_BOXES[code]?.[view];
  if (!box) throw new Error(`${code} has no ${view} body box`);
  return box;
}

const vb = (height: number): ViewBox => [0, 0, 100, height];

const CATALOGUE_VIEW = { front: "front", side: "side", back: "back", iso: "three-quarter" } as const;

const referenceFor = (code: string) => (BODY_CENTRES[code]?.side === null ? "front" : "side");
// Read the records independently: the catalogue export drops missing files.
const { parse } = createRequire(join(REPO, "packages/pipeline/package.json"))("yaml") as {
  parse(text: string): { model: { id: string; drawings?: DrawingRecord[] } };
};
type DrawingRecord = { file: string; view: string; version?: string; expanded?: true; state?: string };
const declared = new Map<string, { file: string; view: string }[]>();
for (const path of readdirSync(join(REPO, "data/bags"), { recursive: true, encoding: "utf8" })) {
  if (!path.endsWith(".yaml")) continue;
  const { model } = parse(readFileSync(join(REPO, "data/bags", path), "utf8"));
  // A bag's own set, then one for each version its rows name.
  const rows = model.drawings ?? [];
  for (const key of new Set([model.id, ...rows.map((row) => setKey(model.id, row))])) {
    const code = DRAWINGS[key];
    if (code)
      declared.set(
        code,
        rows.filter((row) => setKey(model.id, row) === key),
      );
  }
}
function expectedViews(code: string) {
  const drawings = declared.get(code);
  if (!drawings) throw new Error(`No drawing record for ${code}`);
  return [...VIEWS, ...EXTRA_VIEWS].filter((view) => drawings.some((d) => d.view === CATALOGUE_VIEW[view]));
}

/** Ink out to every edge, so its trimmed frame is its whole frame. */
const SVG = '<svg viewBox="0 0 10 20"><path d="M0 0L10 0L10 20L0 20Z"/></svg>';

const SYNTHETIC_CENTRES = Object.fromEntries(
  Object.values(DRAWINGS).map((code) => [code, { front: [5, 10], side: [5, 10], back: [5, 10] }] as const),
);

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
  committed ??= loadDrawings(REPO, approvals(REPO), BODY_BOXES, BODY_CENTRES, (text) => text);
  return committed;
};
const committedSets = () => loadCommitted().sets;
// Four tests read these sets; no one of them should pay for reading every drawing inside its own time limit.
beforeAll(() => void committedSets());

const COMPACTED_TODAY = new Set([
  "cicada",
  "cpp2",
  "ct15l",
  "ct15p",
  "ct21l",
  "ct21p",
  "ctb26",
  "dfly",
  "edx",
  "slite",
  "tp4",
  "wlh30",
]);

// Independent of the build's converter, so the two cannot share a mistake.
function absolutePoints(d: string, add = (a: number, b: number) => a + b): Array<{ cmd: string; pts: number[] }> {
  const tokens = d.match(/[MLQCSZmlqcsz]|[-+]?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const out: Array<{ cmd: string; pts: number[] }> = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let cmd = "";
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i] ?? "";
    if (/[A-Za-z]/.test(token)) {
      cmd = token;
      i++;
      if (cmd === "Z" || cmd === "z") {
        out.push({ cmd: "Z", pts: [] });
        x = startX;
        y = startY;
        continue;
      }
    } else if (cmd === "M") cmd = "L";
    else if (cmd === "m") cmd = "l";
    const rel = cmd === cmd.toLowerCase();
    const count = { Q: 4, S: 4, C: 6 }[cmd.toUpperCase()] ?? 2;
    const args = tokens.slice(i, i + count).map(Number);
    i += count;
    const pts = args.map((v, k) => (rel ? add(k % 2 === 0 ? x : y, v) : v));
    out.push({ cmd: cmd.toUpperCase(), pts });
    x = pts[count - 2] ?? x;
    y = pts[count - 1] ?? y;
    if (cmd === "M" || cmd === "m") {
      startX = x;
      startY = y;
    }
  }
  return out;
}

// Four tests read the forms of every committed drawing, so each drawing is redrawn once for all of them.
const forms = new Map<string, { before: string; after: string; ungridded: string }>();
const formsOf = (file: string) => {
  let form = forms.get(file);
  if (!form) {
    const before = cleanedSketch(file);
    form = { before, after: servedDrawing(before), ungridded: compactDrawing(before) };
    forms.set(file, form);
  }
  return form;
};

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
  const committed = Object.values(DRAWINGS).flatMap((code) =>
    expectedViews(code).map((view) => ({ code, view, file: drawingFile(code, view) })),
  );

  it.each(committed)(
    "changes only the path data of the committed drawing $code $view, recovering each absolute point within 0.05",
    ({ code, file }) => {
      const { before, ungridded: after } = formsOf(file);
      const strip = (svg: string) => svg.replace(/(<path\b[^>]*\sd=")[^"]*"/g, '$1"');
      expect(strip(after), file).toBe(strip(before));
      const [inputs, outputs] = [pathData(before), pathData(after)];
      expect(outputs.length, file).toBe(inputs.length);
      for (const [k, d] of inputs.entries()) {
        if (/[^MLQZmlqz\d\s,.eE+-]/.test(d)) {
          expect(outputs[k], `${file} path ${k}`).toBe(d);
          continue;
        }
        const want = absolutePoints(d);
        const got = absolutePoints(outputs[k] ?? "");
        expect(got.map((c) => c.cmd).join(""), file).toBe(want.map((c) => c.cmd).join(""));
        const worst = Math.max(
          0,
          ...want.flatMap((c, n) => c.pts.map((v, m) => Math.abs(v - (got[n]?.pts[m] ?? NaN)))),
        );
        expect(worst, `${file} path ${k}`).toBeLessThanOrEqual(0.05);
      }
      expect(after.length, file).toBeLessThanOrEqual(before.length);
      if (COMPACTED_TODAY.has(code)) expect(after.length, file).toBeLessThan(before.length * 0.7);
    },
  );

  it("still covers every drawing set it covered when compaction was added", () => {
    expect([...COMPACTED_TODAY].filter((code) => !Object.values(DRAWINGS).includes(code))).toEqual([]);
  });

  // `gridDrawing` leaves a fractional frame off the grid, and only the slow browser comparison sees what that costs.
  it("has a whole-number frame on every committed drawing", () => {
    const fractional = committedSketches().filter(
      (file) => !viewBoxOf(readFileSync(`${REPO}${file}`, "utf8")).every(Number.isInteger),
    );
    expect(fractional).toEqual([]);
  });

  it("keeps a stroked path where the source draws it when a browser adds its steps up in 32-bit floats", () => {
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

function outlines(d: string): Array<Array<[number, number]>> {
  const out: Array<Array<[number, number]>> = [];
  for (const { cmd, pts } of absolutePoints(d)) {
    if (cmd === "M") out.push([]);
    const outline = out.at(-1);
    if (cmd === "Z") outline?.push([...(outline[0] as [number, number])]);
    else outline?.push([pts[0] ?? Number.NaN, pts[1] ?? Number.NaN]);
  }
  return out;
}

function toSegment(p: [number, number], a: [number, number], b: [number, number]): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function strayPoint(points: Array<[number, number]>, outline: Array<[number, number]>): [number, number] | undefined {
  let at = 0;
  return points.find((p) => {
    const away = () =>
      toSegment(p, outline[at] as [number, number], outline[at + 1] ?? (outline[at] as [number, number]));
    while (at < outline.length - 1 && away() > 1 / 3) at++;
    return away() > 1 / 3;
  });
}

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
  it.each(committed)("keeps the shape of $code $view as served: every point within 1/3 of a unit", ({ file }) => {
    const { before, after, ungridded } = formsOf(file);
    if (after === ungridded) {
      expect(after).toBe(ungridded);
      return;
    }
    expect(viewBoxOf(after)).toEqual(viewBoxOf(before).map((n) => n * 3));
    const [inputs, outputs] = [pathData(before).flatMap(outlines), pathData(after).flatMap(outlines)];
    expect(outputs.length, file).toBe(inputs.length);
    for (const [k, input] of inputs.entries()) {
      const output = (outputs[k] ?? []).map(([x, y]): [number, number] => [x / 3, y / 3]);
      const missed = strayPoint(input, output) ?? strayPoint(output, input);
      if (missed) expect.fail(`${file} outline ${k}: the point ${missed} is more than 1/3 of a unit away`);
      const end = output.at(-1) as [number, number];
      expect(Math.hypot(end[0] - (input.at(-1)?.[0] ?? 0), end[1] - (input.at(-1)?.[1] ?? 0))).toBeLessThan(1 / 3);
    }
  });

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
    const before = cleanDrawing(readFileSync(`${REPO}${drawingFile("ctb26", "front")}`, "utf8"));
    const after = servedDrawing(before);
    expect(viewBoxOf(after)).toEqual(viewBoxOf(before).map((n) => n * 3));
    expect(edgeBytes(after)).toBeLessThan(0.75 * edgeBytes(compactDrawing(before)));
    const other = plain("M2089.6 1905 2089.5 1904.2 2089.6 1903.7 2089.8 1904.7Z", "1349 1674 907 1390");
    expect(gridDrawing(other)).toBe(other);
  });

  // The grid is for filled outlines: a drawing with a stroke keeps its own lines, so it is not one the grid can redraw.
  const filled = committed.filter(({ file }) => !/\bstroke="(?!none")/.test(formsOf(file).before));
  it("redraws most of the committed drawings made of filled outlines, so the test above checks the grid", () => {
    const redrawn = filled.filter(({ file }) => formsOf(file).after !== formsOf(file).ungridded);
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

/** How far inside `frame` the ink of `svg` ends on each side: its paths' points and half their strokes. */
function margins(svg: string, [x, y, width, height]: ViewBox): number[] {
  const inked = [...svg.matchAll(/<path\b([^>]*)>/g)].flatMap(([, attributes = ""]) => {
    const half = Number(/\sstroke-width="([^"]*)"/.exec(attributes)?.[1] ?? 0) / 2;
    if (!half && /\sfill="(?:none|#fff(?:fff)?)"/i.test(attributes)) return [];
    const points = absolutePoints(/\sd="([^"]*)"/.exec(attributes)?.[1] ?? "").flatMap(({ pts }) => pts);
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
    expect(inkFrame(svg('<path d="M-4,20 C-9 10 30 10 30 60Z"/>', "-10 0 100 200"))).toEqual([-9, 10, 39, 50]);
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

  it("trims every committed drawing", () => {
    for (const file of committedSketches()) {
      const cleaned = cleanedSketch(file);
      const [whole, frame] = [viewBoxOf(cleaned), inkFrame(cleaned)];
      expect(frame[2] * frame[3], file).toBeLessThan(whole[2] * whole[3]);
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
      const models = catalogue.models.filter((model) => model.slug === slug);
      const { files, pictures, ...loaded } = loadDrawings(REPO, models);
      const sets = everySet(loaded);
      expect(Object.keys(sets)).toEqual(mapped.map(([key]) => key));
      expect(Object.keys(loaded.states)).toEqual(Object.keys(sets).filter(isState));
      expect([...pictures.keys()]).toEqual(mapped.map(([key]) => (sets[key]?.iso ?? sets[key]?.front)?.src));
      let count = 0;
      for (const [key, code] of mapped) {
        const extras =
          models[0]?.drawings.filter((d) => setKey(slug, d) === key && (d.view === "packed" || d.view === "open")) ??
          [];
        const set = sets[key];
        const address = (view: View) => servedAddress(files, drawingFile(code, view));
        expect(set?.front?.src).toBe(expectedViews(code).includes("front") ? address("front") : undefined);
        // Only a state may be a ¾ alone.
        expect(set?.front !== undefined || isState(key)).toBe(true);
        expect(set?.side?.src).toBe(referenceFor(code) === "front" ? undefined : address("side"));
        expect((set?.front ?? set?.iso)?.width).toBeGreaterThan(0);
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
        const { before, after } = formsOf(name);
        expect(frameless(text), name).toBe(frameless(after));
        const [frame, grid] = [viewBoxOf(text), viewBoxOf(after)[2] / viewBoxOf(before)[2]];
        for (const margin of margins(text, frame)) {
          expect(margin / grid, name).toBeGreaterThan(-0.5);
          expect(margin / grid, name).toBeLessThan(1.5);
        }
      }
      // A sharing card is drawn from the whole committed frame.
      expect([...pictures.values()]).toEqual(
        mapped.map(
          ([, code]) => formsOf(drawingFile(code, expectedViews(code).includes("iso") ? "iso" : "front")).before,
        ),
      );
    },
  );

  it("draws the sizes of one product in one class, each no more than 5 % over its class's limit", () => {
    const drawn = catalogue.models.filter((model) => slugs.includes(model.slug));
    const longest = (model: (typeof drawn)[number]) =>
      Math.max(
        ...model.builds.flatMap(({ dimensionsMm: size }) =>
          size ? [DRAWN_HEIGHTS[model.slug] ?? size.height, size.width] : [],
        ),
      );
    const classOf = (model: (typeof drawn)[number]) =>
      drawingClass(
        model.slug,
        model.builds.map((build) => build.dimensionsMm),
      );
    const products = new Map<string, typeof drawn>();
    for (const model of drawn) {
      // Sizes of one product differ by its volume, its size or a word such as Max in its name.
      const name = model.name.replace(
        /\b(?:\d+(?:\.\d+)?\s?L?|S|M|L|XL|Small|Medium|Large|Max|Mini|Pro|Plus|Camera Edition|V\d)\b/gi,
        "",
      );
      const key = `${model.brand} ${name.replace(/\s+/g, " ").trim()}`;
      products.set(key, [...(products.get(key) ?? []), model]);
      expect(longest(model), model.slug).toBeLessThanOrEqual((classOf(model) ?? 0) * 1.05);
    }
    const crossing = [...products.values()].filter(
      (sizes) => new Set(sizes.map((m) => sizeClass(longest(m)))).size > 1,
    );
    const listed = (rows: readonly (readonly string[])[]) =>
      rows.map((row) => [...row].sort(byName).join(" ")).sort(byName);
    expect(listed(crossing.map((sizes) => sizes.map((model) => model.slug)))).toEqual(
      listed(DRAWING_FAMILIES.map(({ bags }) => bags)),
    );
    for (const { limit, bags, reason } of DRAWING_FAMILIES) {
      const sizes = drawn.filter((model) => bags.includes(model.slug));
      for (const model of sizes) expect(classOf(model), model.slug).toBe(limit);
      if (!reason) expect(sizeClass(Math.max(...sizes.map(longest))), bags[0]).toBe(limit);
    }
  });

  it("has the body's edges for the bags wider than tall and no other", () => {
    // Each version counts for the set it is drawn by: its own, or else the bag's.
    const sets = catalogue.models.flatMap(({ slug, builds, drawings }) =>
      builds
        .filter(({ dimensionsMm: size }) => size && size.width > size.height)
        .flatMap((build) => DRAWINGS[setKey(slug, drawings.find(({ version }) => version === build.slug) ?? {})] ?? []),
    );
    expect(Object.keys(BODY_EDGES).sort(byName)).toEqual([...new Set(sets)].sort(byName));
  });

  it("draws every bag wider than tall within 12 % of its published proportions, but the ones named", () => {
    // Its height line shows the difference. Compare a new one with its photo before you add it here.
    const known = {
      "aer-travel-sling-2": ["aer-travel-sling-2-cordura-1680d", "aer-travel-sling-2-x-pac-vx42"],
      "bellroy-classic-sling-7l": ["bellroy-classic-sling-7l-canva-weave"],
      // Drawn as the front of the maker's photos has them, wider for their height than published.
      "bellroy-lite-sling-7l": ["bellroy-lite-sling-7l-dura-lite-nylon", "bellroy-lite-sling-7l-dura-lite-ripstop"],
      "bellroy-lite-sling-mini-4l": [
        "bellroy-lite-sling-mini-4l-dura-lite-nylon",
        "bellroy-lite-sling-mini-4l-dura-lite-ripstop",
      ],
      "bellroy-transit-sling-5l": ["bellroy-transit-sling-5l-recycled-dura-weave"],
      "bellroy-venture-ready-duffel-40l": ["bellroy-venture-ready-duffel-40l-baida-nylon"],
      "carryology-essentials-sling": ["carryology-essentials-sling-baida-nylon"],
      "dsptch-unit-shoulder-bag": [
        "dsptch-unit-shoulder-bag-cordura-500d",
        "dsptch-unit-shoulder-bag-epx200",
        "dsptch-unit-shoulder-bag-epx400",
        "dsptch-unit-shoulder-bag-ultra",
        "dsptch-unit-shoulder-bag-x50",
      ],
      // Drawn as its photo has it, taller than the 60 mm published for these two; the X-Pac's 64 mm is near enough.
      "evergoods-civic-access-pouch-0-5l": ["civic-access-pouch-0-5l", "civic-access-pouch-0-5l-waxed-canvas"],
      "evergoods-civic-access-sling-2l": [
        "evergoods-civic-access-sling-2l-ballistic-840d",
        "evergoods-civic-access-sling-2l-x-pac-x42",
      ],
      "evergoods-civic-daily-tote-24l": ["evergoods-civic-daily-tote-24l-840d-ballistic-nylon"],
      "evergoods-transit-duffel-25l": ["transit-duffel-25l-nylon", "transit-duffel-25l-x-pac"],
      "evergoods-transit-duffel-35l": ["transit-duffel-35l-nylon", "transit-duffel-35l-x-pac"],
      "niid-neo-n1l": ["niid-neo-n1l-neo-shield"],
      // Taller for its width in the maker's photo than its published size.
      "patagonia-black-hole-duffel-40l": ["patagonia-black-hole-duffel-40l-900d"],
      "peak-design-travel-duffel-50l": ["travel-duffel-50l-versa-shell-600d", "travel-duffel-50l-x-pac-vx21"],
      "peak-design-travel-duffel-65l": ["travel-duffel-65l-versa-shell-600d"],
      "peak-design-travel-duffel-80l": ["travel-duffel-80l-versa-shell-600d"],
      // Drawn as the front of the maker's photo has them, wider for their height than published.
      "pioneer-carry-commuter-zip-wallet": [
        "pioneer-carry-commuter-zip-wallet-10xd",
        "pioneer-carry-commuter-zip-wallet-3xd",
      ],
      "pioneer-carry-safari-sling": ["pioneer-carry-safari-sling-mandarin-840"],
      "piorama-adjustable-bag-a10": ["piorama-adjustable-bag-a10"],
      "thule-aion-sling-2l": ["thule-aion-sling-2l-waxed-p600-canvas"],
      "tomtoc-wander-t26-5-5l": ["tomtoc-wander-t26-5-5l-cordura-ballistic", "tomtoc-wander-t26-5-5l-x-pac"],
    };
    // Each version against the set it is drawn by: its own, or else the bag's; and the expanded set against that size.
    const off = catalogue.models.flatMap(({ slug, builds, drawings }) =>
      builds.flatMap((build) => {
        const own = drawings.find(({ version }) => version === build.slug);
        const sizes = [[setKey(slug, own ?? {}), build.dimensionsMm] as const];
        if (drawings.some(({ expanded }) => expanded))
          sizes.push([setKey(slug, { expanded: true }), build.expandsTo?.size?.mm ?? null]);
        return sizes.flatMap(([key, size]) => {
          const code = DRAWINGS[key] ?? "";
          const [edges, box] = [BODY_EDGES[code], BODY_BOXES[code]?.front];
          if (!edges || !box || !size) return [];
          // The height line is as long as the height the bag is drawn at, published or not.
          const tall = DRAWN_HEIGHTS[slug] ?? size.height;
          const ratio = (((edges[1] - edges[0]) / (box[1] - box[0])) * tall) / size.width;
          return Math.max(ratio, 1 / ratio) > 1.12 ? [[key, build.slug]] : [];
        });
      }),
    );
    expect(off.sort()).toEqual(Object.entries(known).flatMap(([set, versions]) => versions.map((each) => [set, each])));
  });
});

describe("drawing classes", () => {
  it("puts a bag exactly on a limit in the class below, but 40 cm in the class above, and stops over 80 cm", () => {
    expect([300, 301, 399, 400, 600, 601, 800].map(sizeClass)).toEqual([300, 400, 400, 600, 600, 800, 800]);
    expect(() => sizeClass(801)).toThrow(/801 mm, is over the largest drawing class/);
  });

  it("goes by the longest side of any version, and gives a bag with no size no class", () => {
    expect(drawingClass("made-up", [null, { height: 290, width: 200 }, { height: 200, width: 410 }])).toBe(600);
    expect(drawingClass("made-up", [null])).toBeUndefined();
  });

  it("goes by the height a bag is drawn at where that is not its published one", () => {
    const published = [{ height: 640, width: 280 }];
    expect(drawingClass("made-up", published)).toBe(800);
    expect(drawingClass("heimplanet-carry-essentials-commuter-pack-18l", published)).toBe(600);
  });

  // The other tests read the table, so a changed height would pass them. The owner approved each row and its height.
  it("draws only the bags the owner approved at another height, each at the height approved", () => {
    expect(DRAWN_HEIGHTS).toEqual({ "heimplanet-carry-essentials-commuter-pack-18l": 475 });
  });

  it("stops on a bag wider than tall whose body's edges are missing or not even about its middle", () => {
    // Its set has its own name.
    const slug = "aer-go-sling-2";
    const code = slug;
    const [left, right] = BODY_EDGES[code] as BodyEdges;
    const load = (edges: typeof BODY_EDGES, size = { height: 130, width: 240 }) => {
      const models = approvals(REPO)
        .filter((model) => model.slug === slug)
        .map((model) => ({ ...model, builds: [{ dimensionsMm: size }] }));
      return () => loadDrawings(REPO, models, undefined, undefined, undefined, undefined, edges);
    };
    const front = drawingFile(code, "front");
    expect(load({ [code]: [left, right] })).not.toThrow();
    expect(load({})).toThrow(`${front}: a bag wider than tall needs its body's left and right edges in BODY_EDGES`);
    expect(load({}, { height: 100, width: 90 })).not.toThrow();
    expect(load({ [code]: [left, right + (right - left) * 0.03] })).toThrow(/is not its body centre/);
    expect(load({ [code]: [left, right] }, { height: 130, width: 810 })).toThrow(`${front}: its longest side, 810 mm`);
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
      const { files, pictures, ...loaded } = loadDrawings(repo, approvals(`${repo}/`), {}, SYNTHETIC_CENTRES);
      const sets = everySet(loaded);
      expect(files.size).toBe(Object.keys(DRAWINGS).length * 2);
      expect([...pictures.keys()]).toEqual(Object.keys(DRAWINGS).map((key) => sets[key]?.front?.src));
      for (const set of Object.values(sets)) expect([set.back, set.iso]).toEqual([undefined, undefined]);
      const [code] = Object.values(DRAWINGS);
      const approved = approvals(`${repo}/`);
      rmSync(join(repo, drawingFile(code ?? "", "side")));
      expect(() => loadDrawings(repo, approved, {}, SYNTHETIC_CENTRES)).toThrow(/side/);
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
    return { repo: `${root}/`, done: () => rmSync(root, { recursive: true, force: true }) };
  }
  const [[slug, code] = ["", ""]] = Object.entries(DRAWINGS);

  it("requires an explicit exception for a three-view set, and sizes each view by its own body", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { rmSync, writeFileSync } = await import("node:fs");
      const approved = approvals(repo).filter((m) => m.slug === slug);
      const centres = { ...SYNTHETIC_CENTRES, [code]: { front: [5, 10], side: null, back: [5, 10] } } as const;
      expect(() => loadDrawings(repo, approved, {}, centres)).toThrow(/conflicts/);
      rmSync(repo + drawingFile(code, "side"));
      expect(() => loadDrawings(repo, [{ slug, drawings: [] }], {}, SYNTHETIC_CENTRES)).toThrow(/sketch-side/);
      const three = approvals(repo).filter((m) => m.slug === slug);
      expect(() => loadDrawings(repo, three, {}, SYNTHETIC_CENTRES)).toThrow(/sketch-side/);
      const boxes = { [code]: { front: [2, 18, [0, 0, 10, 20]], back: [5, 15, [0, 0, 10, 20]] } } as const;
      const { sets, files } = loadDrawings(repo, three, boxes, centres);
      expect(files.size).toBe(3);
      expect(sets[slug]?.side).toBeUndefined();
      expect(sets[slug]?.front).toMatchObject({ scale: 1.25, below: 2 });
      expect(sets[slug]?.back).toMatchObject({ scale: 2, below: 5 });
      expect(sets[slug]?.iso?.scale).toBe(1);
      writeFileSync(repo + drawingFile(code, "side"), SVG);
      const restored = loadDrawings(
        repo,
        approved,
        { [code]: { ...boxes[code], side: [0, 20, [0, 0, 10, 20]] } },
        SYNTHETIC_CENTRES,
      );
      expect(restored.files.size).toBe(4);
      expect(restored.sets[slug]?.side?.src).toBe(servedAddress(restored.files, drawingFile(code, "side")));
      expect(restored.sets[slug]?.side?.scale).toBe(1);
      expect(restored.sets[slug]?.front.scale).toBe(sets[slug]?.front.scale);
      expect(restored.sets[slug]?.back?.scale).toBe(sets[slug]?.back?.scale);
      rmSync(repo + drawingFile(code, "side"));
      rmSync(repo + drawingFile(code, "iso"));
      expect(() =>
        loadDrawings(
          repo,
          approvals(repo).filter((m) => m.slug === slug),
          {},
          centres,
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
      writeFileSync(repo + file, SVG.replace("</svg>", '<path fill="#fff" d="M0 0L1 1Z"/></svg>'));
      expect(() => loadDrawings(repo, approved, {}, SYNTHETIC_CENTRES)).toThrow(
        `${file}: not a plain drawing: fill="#fff"`,
      );
    } finally {
      done();
    }
  });

  it("accepts a front and ¾ alone only for a set that declares both its side and its back absent", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { rmSync } = await import("node:fs");
      const row = (back: readonly [number, number] | null) =>
        ({ ...SYNTHETIC_CENTRES, [code]: { front: [5, 10], side: null, back } }) as const;
      const boxes = { [code]: { front: [2, 18, [0, 0, 10, 20]] } } as const;
      const views = (...names: View[]) => [
        { slug, drawings: names.map((view) => ({ view: CATALOGUE_VIEW[view], file: drawingFile(code, view) })) },
      ];
      const pair = views("front", "iso");
      rmSync(repo + drawingFile(code, "side"));
      expect(() => loadDrawings(repo, views("front", "back", "iso"), boxes, row(null))).toThrow(/back view conflicts/);
      rmSync(repo + drawingFile(code, "back"));
      expect(() => loadDrawings(repo, pair, boxes, row([5, 10]))).toThrow(/sketch-back/);
      expect(() => loadDrawings(repo, pair, boxes, SYNTHETIC_CENTRES)).toThrow(/sketch-side/);
      const { sets, files, pictures } = loadDrawings(repo, pair, boxes, row(null));
      const [front, iso] = [drawingFile(code, "front"), drawingFile(code, "iso")];
      expect(new Set(files.keys())).toEqual(new Set([front, iso]));
      // The body is 16 of the frame's 20 units, so the front is drawn 20 / 16 of the published height.
      expect(sets[slug]).toEqual({
        front: { src: servedAddress(files, front), width: 10, height: 20, scale: 1.25, below: 2, middle: 5 },
        iso: { src: servedAddress(files, iso), width: 10, height: 20, scale: 1 },
      });
      expect([...pictures.keys()]).toEqual([servedAddress(files, iso)]);
      rmSync(repo + iso);
      expect(() => loadDrawings(repo, views("front"), boxes, row(null))).toThrow(/sketch-iso/);
      rmSync(repo + front);
      expect(() => loadDrawings(repo, views(), boxes, row(null))).toThrow(/sketch-front/);
    } finally {
      done();
    }
  });

  it("accepts a front alone only for a set that declares its side, back and ¾ absent", async () => {
    const { repo, done } = await fullRepo();
    try {
      const row = { ...SYNTHETIC_CENTRES, [code]: { front: [5, 10], side: null, back: null, iso: null } } as const;
      const boxes = { [code]: { front: [2, 18, [0, 0, 10, 20]] } } as const;
      const views = (...names: View[]) => [
        { slug, drawings: names.map((view) => ({ view: CATALOGUE_VIEW[view], file: drawingFile(code, view) })) },
      ];
      expect(() => loadDrawings(repo, views("front", "iso"), boxes, row)).toThrow(/iso view conflicts/);
      const front = drawingFile(code, "front");
      const { sets, files, pictures } = loadDrawings(repo, views("front"), boxes, row);
      expect([...files.keys()]).toEqual([front]);
      expect(sets[slug]).toEqual({
        front: { src: servedAddress(files, front), width: 10, height: 20, scale: 1.25, below: 2, middle: 5 },
      });
      expect([...pictures.keys()]).toEqual([servedAddress(files, front)]);
    } finally {
      done();
    }
  });

  it("gives a tilted front and back their lines' place and scale, and a level one none", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { rmSync, writeFileSync } = await import("node:fs");
      rmSync(repo + drawingFile(code, "side"));
      const models = approvals(repo)
        .filter((m) => m.slug === slug)
        .map((m) => ({ ...m, builds: [{ dimensionsMm: { height: 100, width: 200 } }] }));
      const centres = { ...SYNTHETIC_CENTRES, [code]: { front: [6, 10], side: null, back: [5, 10] } } as const;
      const boxes = { [code]: { front: [8, 12, [0, 0, 10, 20], 45], back: [4, 14, [0, 0, 10, 20]] } } as const;
      const set = loadDrawings(repo, models, boxes, centres).sets[slug];
      expect(set?.front.tilt).toEqual({ angle: 45, base: expect.closeTo(0.1, 10), middle: 0.05, span: 2 });
      expect(set?.front.scale).toBe(5);
      expect(set?.back).toMatchObject({ scale: 2 });
      expect(set?.back?.tilt).toBeUndefined();
      // A trimmed frame moves the point its lines turn about, and not the place they mark: 1 unit left and 4 down here.
      writeFileSync(repo + drawingFile(code, "front"), SVG.replace(/ d="[^"]*"/, ' d="M0 8L8 8L8 20L0 20Z"'));
      const trimmed = loadDrawings(repo, models, boxes, centres).sets[slug]?.front;
      expect([trimmed?.width, trimmed?.height, trimmed?.scale]).toEqual([8, 12, 3]);
      const [middle, right] = [Math.SQRT1_2, 0.05 * 20];
      expect(trimmed?.tilt).toEqual({
        angle: 45,
        base: expect.closeTo((2 - 4 * middle - 1 * middle) / 12, 10),
        middle: expect.closeTo((right + 1 * middle - 4 * middle) / 12, 10),
        span: 2,
      });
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
            {},
            SYNTHETIC_CENTRES,
          );
        const without = loadDrawings(repo, [model], {}, SYNTHETIC_CENTRES);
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
            {},
            SYNTHETIC_CENTRES,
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
      const load = (extras: typeof rows) =>
        loadDrawings(repo, [{ slug, drawings: [...model.drawings, ...extras] }], {}, SYNTHETIC_CENTRES);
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
      const { files, ...loaded } = loadDrawings(repo, approvals(repo), {}, SYNTHETIC_CENTRES);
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
      const { sets, files, sources } = loadDrawings(
        repo,
        approvals(repo, new Set([`${slug} back`])),
        {},
        SYNTHETIC_CENTRES,
      );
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

  it("stops on a drawing whose ink it cannot measure, naming the file and what it found", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { writeFileSync } = await import("node:fs");
      const file = drawingFile(code, "iso");
      writeFileSync(repo + file, SVG.replace(/<path.*\/>/, '<g transform="translate(1 1)">$&</g>'));
      expect(() => loadDrawings(repo, approvals(repo), {}, SYNTHETIC_CENTRES)).toThrow(
        `${file}: cannot trim its frame to its ink: found transform="translate(1 1)"`,
      );
    } finally {
      done();
    }
  });

  it("gives a model with a refused front or side view no drawing set and emits none of its files", async () => {
    const { repo, done } = await fullRepo();
    try {
      const { sets, files } = loadDrawings(repo, approvals(repo, new Set([`${slug} side`])), {}, SYNTHETIC_CENTRES);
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
        {},
        SYNTHETIC_CENTRES,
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
    const { closeSync, mkdirSync, openSync, truncateSync, writeFileSync } = await import("node:fs");
    const { dir, done } = await tempFile();
    try {
      const [[slug, code] = ["", ""]] = Object.entries(DRAWINGS);
      mkdirSync(`${dir}/drawings/${code}/sketch`, { recursive: true });
      writeFileSync(`${dir}/${drawingFile(code, "front")}`, SVG);
      closeSync(openSync(`${dir}/${drawingFile(code, "side")}`, "w"));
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
      expect(() => loadDrawings(`${dir}/`, models, {}, SYNTHETIC_CENTRES)).toThrow(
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
      expect(() => loadDrawings(`${root}/`, models)).toThrow(
        new RegExp(`^${drawingFile(code, "front")}: not a plain drawing: it is a link$`),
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

describe("checkBodyBox: a body's box fits the drawing it was measured on", () => {
  it("accepts one that does, and a view or a set without one", () => {
    const v100 = vb(100);
    expect(() => checkBodyBox({ front: [0, 100, v100] }, "front", v100)).not.toThrow();
    expect(() => checkBodyBox({ side: [10, 90, v100] }, "back", v100)).not.toThrow();
    expect(() => checkBodyBox(undefined, "front", v100)).not.toThrow();
  });

  it("refuses a box outside its viewBox, upside down or measured on another drawing, naming the view", () => {
    const [v100, v110] = [vb(100), vb(110)];
    expect(() => checkBodyBox({ front: [10, 120, v100] }, "front", v100)).toThrow(/front.*within 0-100/);
    expect(() => checkBodyBox({ back: [60, 40, v100] }, "back", v100)).toThrow(/back.*top first/);
    expect(() => checkBodyBox({ side: [-1, 90, v100] }, "side", v100)).toThrow(/side.*within 0-100/);
    expect(() => checkBodyBox({ side: [10, 90, v100] }, "side", v110)).toThrow(/side.*remeasure this body box/);
  });

  it("refuses a box whose viewBox differs from the drawing's in any of its four numbers, not only its height", () => {
    const measured: ViewBox = [200, 100, 600, 900];
    const boxes = { front: [10, 890, measured] } as const;
    expect(() => checkBodyBox(boxes, "front", measured)).not.toThrow();
    for (const changed of [
      [200, 110, 600, 900],
      [190, 100, 600, 900],
      [200, 100, 610, 900],
    ] as const) {
      expect(() => checkBodyBox(boxes, "front", changed), changed.join(" ")).toThrow(
        /the front view's body box was measured on the viewBox 200 100 600 900, not .*: remeasure this body box/,
      );
    }
  });

  it("never measures a ¾ view: a box on one stops the build", () => {
    expect(() => checkBodyBox({ iso: [10, 90, vb(100)] }, "iso", vb(100))).toThrow(/¾/);
    for (const [code, set] of Object.entries(BODY_BOXES)) expect(set.iso, code).toBeUndefined();
  });

  it("records boxes only for mapped drawing sets, each with its reference box", () => {
    const codes = new Set(Object.values(DRAWINGS));
    for (const [code, boxes] of Object.entries(BODY_BOXES)) {
      expect(codes.has(code), code).toBe(true);
      expect(boxes[referenceFor(code)], code).toBeDefined();
      const { side, back } = BODY_CENTRES[code] ?? {};
      if (side === null && back === null) expect(Object.keys(boxes), code).toEqual(["front"]);
      else expect(Object.keys(boxes).length, code).toBeGreaterThan(1);
    }
  });
});

describe("loadDrawings: body boxes", () => {
  it("stops on a body box measured on another drawing, naming the file", () => {
    const side = committedBox("ct21p", "side");
    const committed = committedBox("ct21p", "front");
    const [minX, minY, width, height] = committed[2];
    const front = [committed[0], committed[1], [minX, minY, width, height - 1]] as const;
    expect(() => loadDrawings(REPO, only("ct21p"), { ct21p: { side, front } })).toThrow(
      /ct21p-sketch-front\.svg: .*remeasure this body box/,
    );
  });

  it("stops on a body box whose drawing's viewBox moved without changing its height (36 r2, P2)", () => {
    const front = committedBox("ct21l", "front");
    const [minX, minY, width, height] = front[2];
    const moved = { ...BODY_BOXES.ct21l, front: [front[0], front[1], [minX, minY - 10, width, height]] as const };
    expect(() => loadDrawings(REPO, only("ct21l"), { ...BODY_BOXES, ct21l: moved })).toThrow(
      /ct21l-sketch-front\.svg: the front view's body box was measured on the viewBox .*: remeasure this body box/,
    );
  });

  it("records with every box the full viewBox of the committed drawing it was measured on", () => {
    for (const [code, boxes] of Object.entries(BODY_BOXES)) {
      for (const [view, box] of Object.entries(boxes) as [View, (typeof boxes)[View]][]) {
        expect(box?.[2], `${code} ${view}`).toEqual(committedViewBox(code, view));
      }
    }
  });

  it("checks a side box when its drawing loads, though no other approved view has a box (36 r2, P3)", () => {
    const side = committedBox("ct21p", "side");
    expect(() => loadDrawings(REPO, only("ct21p"), { ct21p: { side: [-5, side[1], side[2]] } })).toThrow(
      /ct21p-sketch-side\.svg: the side view's body box/,
    );
    const [minX, minY, width] = side[2];
    expect(() =>
      loadDrawings(REPO, only("ct21p"), { ct21p: { side: [side[0], side[1], [minX, minY, width, 900]] } }),
    ).toThrow(/ct21p-sketch-side\.svg: .*remeasure this body box/);
    expect(() => loadDrawings(REPO, only("ct21p"), { ct21p: { side } })).not.toThrow();
  });

  it("draws the body of every front, side and back exactly as tall as its height line", () => {
    const sets = everySet(loadCommitted());
    for (const [slug, code] of Object.entries(DRAWINGS)) {
      const set = sets[slug];
      if (!set) throw new Error(`no set for ${slug}`);
      for (const view of ["front", "side", "back"] as const) {
        const drawing = set[view];
        if (!drawing) continue;
        const [top, bottom] = committedBox(code, view);
        expect((drawing.scale ?? 1) * ((bottom - top) / drawing.height), `${code} ${view}`).toBeCloseTo(1, 10);
      }
    }
  });
});

describe("a bag drawn at an angle", () => {
  const box: BodyBox = [40, 60, vb(100), 40];

  it("keeps its body's place and turn, with the longest published width over the height", () => {
    const sizes = [{ height: 200, width: 300 }, null, { height: 200, width: 500 }];
    const tilt = bodyTilt(box, [55, 100], sizes);
    expect(tilt).toEqual({ angle: 40, base: expect.closeTo(0.1, 10), middle: 0.05, span: 2.5 });
    expect(bodyTilt([40, 60, vb(100)], [55, 100], sizes)).toBeUndefined();
    expect(bodyTilt(box, [55, 100], [null])).toBeUndefined();
  });

  it.each([0, 90, -120, Number.NaN])("refuses %d degrees", (angle) => {
    expect(() => checkBodyBox({ front: [40, 60, vb(100), angle] }, "front", vb(100))).toThrow(/degrees/);
  });

  it("adds the lines' rules only to a sheet that draws one", () => {
    const level = { src: "/a.svg", width: 10, height: 10 };
    const tilt = bodyTilt(box, [55, 100], [{ height: 200, width: 300 }]);
    if (!tilt) throw new Error("not tilted");
    expect(tiltedCss([undefined, { front: level, side: level }])).toBe("");
    expect(tiltedCss([{ front: level, back: { ...level, tilt }, iso: level }])).toContain(".tilt-line");
  });
});

describe("checkBodyCentre", () => {
  it("has a middle for every front, side and back view, measured on the committed drawing", () => {
    for (const code of Object.values(DRAWINGS)) {
      for (const view of expectedViews(code).filter((view) => view !== "iso")) {
        const width = committedViewBox(code, view)[2];
        expect(() => checkBodyCentre(BODY_CENTRES[code], view, width), `${code} ${view}`).not.toThrow();
      }
    }
  });

  it("stops on a view without a middle, one measured at another width and one outside the drawing", () => {
    expect(() => checkBodyCentre(undefined, "front", 100)).toThrow(/front view has no body centre/);
    expect(() => checkBodyCentre({ back: [50, 100] }, "back", 101)).toThrow(/remeasure/);
    expect(() => checkBodyCentre({ side: [100, 100] }, "side", 100)).toThrow(/within 0-100/);
  });
});

describe("loadDrawings: the body tables must match the drawings", () => {
  it("draws nothing of a view the catalogue refuses, and the others the same without it", () => {
    const refused = only("ct21p", approvals(REPO, new Set(["ctactical-ct21-plus back"])));
    const { back: _, ...others } = committedSets()["ctactical-ct21-plus"] as DrawingSet;
    const { sets } = loadDrawings(REPO, refused, BODY_BOXES, BODY_CENTRES, (text) => text);
    expect(sets["ctactical-ct21-plus"]).toEqual(others);
  });

  it("stops on a code in the table that is not a mapped drawing set", () => {
    expect(() => loadDrawings(REPO, approvals(REPO), { ...BODY_BOXES, nope: { side: [1, 2, [0, 0, 3, 3]] } })).toThrow(
      /BODY_BOXES.*nope.*DRAWINGS/,
    );
  });

  it("gives a ¾ its approved share, and stops on one for a set that is not mapped or that is not above 0", () => {
    const models = only("mmtm");
    const args = [BODY_BOXES, BODY_CENTRES, (text: string) => text] as const;
    const load = (shares: Record<string, number>) => () =>
      loadDrawings(REPO, models, ...args, undefined, undefined, shares);
    const iso = (shares: Record<string, number>) => load(shares)().sets[models[0]?.slug ?? ""]?.iso;
    expect(iso({ mmtm: 0.7 })?.share).toBe(0.7);
    expect(iso({})).not.toHaveProperty("share");
    expect(load({ nope: 0.7 })).toThrow(/ISO_SHARES.*nope.*DRAWINGS/);
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(load({ mmtm: bad })).toThrow(/ISO_SHARES row for mmtm/);
  });

  it("gives a ¾ its body's length, and stops on a row that cannot match it to the front's body", () => {
    const models = only("mmtm");
    const slug = models[0]?.slug ?? "";
    const load =
      (bodies: Record<string, number>, change: object = {}, shares: Record<string, number> = {}) =>
      () =>
        loadDrawings(
          REPO,
          models.map((model) => ({ ...model, ...change })),
          BODY_BOXES,
          BODY_CENTRES,
          (text) => text,
          undefined,
          undefined,
          shares,
          bodies,
        ).sets[slug]?.iso;
    const { width = 0, height = 0 } = load({})() ?? {};
    const length = Math.round(height / 2);
    expect(load({ mmtm: length })()?.body).toBe(length);
    expect(load({})()).not.toHaveProperty("body");
    expect(load({ nope: length })).toThrow(/ISO_BODY_LENGTHS.*nope.*DRAWINGS/);
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(load({ mmtm: bad })).toThrow(/ISO_BODY_LENGTHS row for mmtm/);
    expect(load({ mmtm: Math.ceil(Math.hypot(width, height)) + 1 })).toThrow(/is longer than the drawing/);
    expect(load({ mmtm: length }, {}, { mmtm: 0.7 })).toThrow(/ISO_BODY_LENGTHS and ISO_SHARES/);
    for (const view of ["front", "iso"] as const) {
      const drawings = models[0]?.drawings.filter((d) => d.view !== CATALOGUE_VIEW[view]);
      expect(load({ mmtm: length }, { drawings }), view).toThrow(`${drawingFile("mmtm", view)}: a bag in ISO_BODY_`);
    }
    // The Momentum has no BODY_EDGES row: its height sizes it, so only a version wider than tall or with no size stops.
    const sized = (dimensionsMm: { height: number; width: number } | null) => ({ builds: [{ dimensionsMm }] });
    expect(load({ mmtm: length }, sized({ height: 500, width: 300 }))()?.body).toBe(length);
    for (const size of [{ height: 300, width: 500 }, null])
      expect(load({ mmtm: length }, sized(size))).toThrow(/needs its body.* in BODY_EDGES/);
  });

  it("stops on a front, side or back that has no body box to size it by", () => {
    const { mmtm, ...rest } = BODY_BOXES;
    const load = (boxes: typeof BODY_BOXES) => () =>
      loadDrawings(REPO, only("mmtm"), boxes, BODY_CENTRES, (text) => text, BODY_FINGERPRINTS, {});
    expect(load(BODY_BOXES)).not.toThrow();
    for (const view of ["front", "side", "back"] as const) {
      const { [view]: _, ...others } = mmtm as BodyBoxes;
      expect(load({ ...rest, mmtm: others }), view).toThrow(`the ${view} view has no body box in BODY_BOXES`);
    }
  });

  it("stops on a drawing set whose body middles were never measured", () => {
    const { mmtm, ...rest } = BODY_CENTRES;
    expect(() => loadDrawings(REPO, approvals(REPO), BODY_BOXES, rest)).toThrow(/"mmtm".*BODY_CENTRES/);
  });

  it("checks the body middles of a set that has no body boxes", () => {
    const { mmtm, ...rest } = BODY_CENTRES;
    if (!mmtm?.front) throw new Error("the Momentum has no body middles");
    const wrong = { ...rest, mmtm: { ...mmtm, front: [mmtm.front[0], mmtm.front[1] + 1] as const } };
    expect(() => loadDrawings(REPO, only("mmtm"), {}, wrong)).toThrow(/mmtm-sketch-front\.svg/);
  });
});

describe("loadDrawings: base alignment", () => {
  it("gives every level front, side and back its body's base in the trimmed frame, and a ¾ or a tilted view none", () => {
    const sets = everySet(loadCommitted());
    for (const [slug, code] of Object.entries(DRAWINGS)) {
      for (const view of ["front", "side", "back", "iso"] as const) {
        const drawing = sets[slug]?.[view];
        if (!drawing) continue;
        const { before } = formsOf(drawingFile(code, view));
        const box = view === "iso" ? undefined : BODY_BOXES[code]?.[view];
        if (!box || box[3] !== undefined) {
          expect(drawing.below, `${code} ${view}`).toBeUndefined();
          continue;
        }
        const [whole, trim] = [viewBoxOf(before), inkFrame(before)];
        const foot = trim[1] + trim[3] - whole[1];
        expect(drawing.below, `${code} ${view}`).toBeCloseTo(Math.max(0, foot - box[1]), 10);
        // At any height the px under the base are that share of the drawing, so the base stands where the box says.
        const px = 170 / (box[1] - box[0]);
        expect(viewSize(drawing, 170).height, `${code} ${view}`).toBe(Math.round(trim[3] * px));
        expect(Math.abs(viewHang(drawing, 170) - (foot - box[1]) * px), `${code} ${view}`).toBeLessThan(1);
      }
    }
  });
});

describe("BODY_FINGERPRINTS", () => {
  const [slug, code] = ["ctactical-ct21-plus", "ct21p"];

  it("names every committed front, side and back the site measures a body on, and no other", () => {
    const named = Object.entries(BODY_FINGERPRINTS).map(([set, views]) => [set, new Set(Object.keys(views ?? {}))]);
    const measured = Object.values(DRAWINGS).map((set) => [
      set,
      new Set(expectedViews(set).filter((view) => view !== "iso" && BODY_BOXES[set]?.[view as "front"])),
    ]);
    expect(Object.fromEntries(named)).toEqual(Object.fromEntries(measured));
  });

  it("stops the build on a body redrawn inside the same frame, naming the file and what to do", () => {
    const load = (front: string) =>
      loadDrawings(REPO, only(code), BODY_BOXES, BODY_CENTRES, (text) => text, {
        ...BODY_FINGERPRINTS,
        [code]: { ...BODY_FINGERPRINTS[code], front },
      });
    const { before } = formsOf(drawingFile(code, "front"));
    const redrawn = before.replace(/ d="M(\d)/, (_, digit: string) => ` d="M${(Number(digit) + 1) % 10}`);
    expect(redrawn).not.toBe(before);
    expect(viewBoxOf(redrawn)).toEqual(viewBoxOf(before));
    expect(load(fingerprint(before)).sets[slug]).toBeDefined();
    expect(() => load(fingerprint(redrawn))).toThrow(
      new RegExp(`ct21p-sketch-front\\.svg: .*BODY_BOXES.*write ${fingerprint(before)} for its front view`),
    );
  });
});

describe("tiltedCss and shiftClass", () => {
  it("returns the digit classes with the rules of a tilted bag's lines, and nothing for a page without one", () => {
    const level = Object.values(committedSets());
    const [set] = level;
    if (!set) throw new Error("no committed set");
    expect(tiltedCss([undefined, ...level])).toBe("");
    const tilt = { angle: 45, base: 0.1, middle: 0.05, span: 2 };
    const css = tiltedCss([set, { ...set, front: { ...set.front, tilt } }]);
    expect(tiltedCss([{ front: set.front, back: { ...set.front, tilt }, iso: set.front }])).toBe(css);
    expect(css).toContain(".tilt-line>span{");
    expect(css).toContain(".ga1{--ga:1}");
    expect(css).toContain(".gd9{--gd:9}");
    expect(css).toContain(".gm{--gm:-1}");
    expect(css).not.toContain(".ga0");
    expect(css).not.toContain(".gb0");
    expect(css).not.toContain(".gc0");
    expect(css).not.toContain(".gd0");
  });

  it("encodes shifts into digit classes and stops out-of-range or non-finite values", () => {
    expect(shiftClass(0)).toBeUndefined();
    expect(shiftClass(-0.004)).toBeUndefined();
    expect(shiftClass(0.19)).toBe("gc1 gd9");
    expect(shiftClass(-0.19)).toBe("gc1 gd9 gm");
    expect(shiftClass(0.2)).toBe("gc2");
    expect(shiftClass(-0.2)).toBe("gc2 gm");
    expect(shiftClass(7.06)).toBe("gb7 gd6");
    expect(shiftClass(9.47)).toBe("gb9 gc4 gd7");
    expect(shiftClass(10)).toBe("ga1");
    expect(shiftClass(99.99)).toBe("ga9 gb9 gc9 gd9");
    expect(shiftClass(-99.99)).toBe("ga9 gb9 gc9 gd9 gm");
    for (const bad of [100, -100, 99.995, -99.995, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => shiftClass(bad), String(bad)).toThrow(/outside the digit classes/);
    }
  });
});
