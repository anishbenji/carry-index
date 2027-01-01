import { createHash } from "node:crypto";
import type { InputReader } from "../../../packages/deploy/src/repo-read.ts";
import { inputReader, RepoInputError } from "../../../packages/deploy/src/repo-read.ts";
import {
  bodyMm,
  checkDrawnSizes,
  DEPTH_LABEL_PX,
  drawnSize,
  LIST_VIEW_WIDTH,
  PAGE_VIEW_WIDTH,
  PHONE_VIEW_WIDTH,
  pageScale,
} from "../src/drawing-scale.ts";
import { setKey } from "../src/drawing-sets.ts";
import type { Body, Drawing, DrawingSet, PageSet, SizedBag, ViewBox } from "../src/drawings.ts";
import {
  checkBody,
  checkBodyEdges,
  drawingClass,
  drawingFile,
  EXTRA_VIEWS,
  OPEN_VIEWS,
  VIEWS,
} from "../src/drawings.ts";
import { formatCm } from "../src/listing-view.ts";
import type { DrawingTables } from "./drawing-tables.ts";
import type { PreparedRow, PreparedRows } from "./prepared-drawings.ts";
import { digest, measureMark, PREPARED_ROWS, readRows } from "./prepared-drawings.ts";
import { lighterAtEdge } from "./site.ts";

/** A drawing file larger than this stops the build before it is read (the largest committed sketch is 235 kB). */
export const MAX_DRAWING_BYTES = 1_000_000;

const NUMBER = String.raw`-?(?:\d+(?:\.\d+)?|\.\d+)`;
const ID = "[A-Za-z][A-Za-z0-9_-]*";
const IS_NUMBER = new RegExp(`^${NUMBER}$`);
const IS_COLOUR = /^(?:#[0-9A-Fa-f]{3}|#[0-9A-Fa-f]{6}|none)$/;
/** White or near-white: every channel at `e0` or above. */
const IS_LIGHT = /^#(?:[EFef]{3}|(?:[EFef][0-9A-Fa-f]){3})$/;
const IS_URL_ID = new RegExp(`^url\\(#${ID}\\)$`);
/** Numbers separated by exactly one space or comma (no run of separators, so the pattern cannot backtrack). */
const IS_NUMBER_LIST = new RegExp(`^${NUMBER}(?:[ ,]${NUMBER})*$`);
/** Non-negative numbers separated by exactly one space or comma: a dash pattern. */
const IS_DASHES = /^(?:\d+(?:\.\d+)?|\.\d+)(?:[ ,](?:\d+(?:\.\d+)?|\.\d+))*$/;
const IS_TRANSFORM = new RegExp(
  `^(?:matrix\\(${NUMBER}(?:[ ,]${NUMBER}){5}\\)|translate\\(${NUMBER}(?:[ ,]${NUMBER})?\\))$`,
);

type ValueRule = (value: string) => boolean;
const number: ValueRule = (v) => IS_NUMBER.test(v);
const colour: ValueRule = (v) => IS_COLOUR.test(v);
const paint: ValueRule = (v) => IS_COLOUR.test(v) || IS_URL_ID.test(v);
const oneOf =
  (...words: string[]): ValueRule =>
  (v) =>
    words.includes(v);

/**
 * The allow-list: the elements the committed sketches use, each with the attributes it may carry and a rule for each
 * attribute's value. Built from all 61 files under `drawings/<set>/sketch/` (29 Nov 2026), plus what the owner's
 * corrected CT21 Plus side view uses (a `<clipPath>`, `mask`, `clip-path` and `stroke-dasharray` on a path, `id`
 * and inherited fill and stroke on a group, a path inside a `<mask>`); anything else
 * stops the build. References are only a literal `#id` (`href`) or `url(#id)` (`fill`, `mask`, `clip-path`), each to
 * an id defined in the same file; there is no `style`.
 */
const ALLOWED: Readonly<Record<string, Readonly<Record<string, ValueRule>>>> = {
  svg: {
    xmlns: oneOf("http://www.w3.org/2000/svg"),
    viewBox: (v) => new RegExp(`^${NUMBER} ${NUMBER} ${NUMBER} ${NUMBER}$`).test(v),
    width: number,
    height: number,
    "data-flipped": (v) => /^[A-Za-z0-9 .,:;()-]*$/.test(v),
  },
  title: {},
  g: {
    class: (v) => new RegExp(`^${ID}(?: ${ID})*$`).test(v),
    id: (v) => new RegExp(`^${ID}$`).test(v),
    mask: (v) => IS_URL_ID.test(v),
    transform: (v) => IS_TRANSFORM.test(v),
    // Inherited by a group's paths (the CT21 Plus side view's stroked handle): no paint server, only a colour.
    fill: colour,
    stroke: colour,
    "stroke-linejoin": oneOf("round", "miter", "bevel"),
    "stroke-linecap": oneOf("round", "butt", "square"),
  },
  defs: {},
  path: {
    d: (v) => /^[MmLlHhVvCcSsQqTtAaZz0-9.,+eE \t\r\n\f-]*$/.test(v),
    fill: paint,
    "fill-rule": oneOf("evenodd", "nonzero"),
    stroke: colour,
    "stroke-width": number,
    "stroke-linejoin": oneOf("round", "miter", "bevel"),
    "stroke-linecap": oneOf("round", "butt", "square"),
    mask: (v) => IS_URL_ID.test(v),
    "clip-path": (v) => IS_URL_ID.test(v),
    "stroke-dasharray": (v) => IS_DASHES.test(v),
  },
  circle: { cx: number, cy: number, r: number, fill: paint, opacity: number },
  line: {
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    stroke: colour,
    "stroke-width": number,
    "stroke-linecap": oneOf("round", "butt", "square"),
  },
  polygon: { points: (v) => IS_NUMBER_LIST.test(v), fill: paint },
  rect: { x: number, y: number, width: number, height: number, fill: paint },
  pattern: {
    id: (v) => new RegExp(`^${ID}$`).test(v),
    width: number,
    height: number,
    patternUnits: oneOf("userSpaceOnUse", "objectBoundingBox"),
    href: (v) => new RegExp(`^#${ID}$`).test(v),
    patternTransform: (v) => IS_TRANSFORM.test(v),
  },
  mask: {
    id: (v) => new RegExp(`^${ID}$`).test(v),
    maskUnits: oneOf("userSpaceOnUse", "objectBoundingBox"),
    x: number,
    y: number,
    width: number,
    height: number,
  },
  clipPath: {
    id: (v) => new RegExp(`^${ID}$`).test(v),
    clipPathUnits: oneOf("userSpaceOnUse", "objectBoundingBox"),
  },
};

/** What a `<clipPath>` or `<mask>` may hold: shapes only, no group, nested clip or mask, or text. */
const CLIP_SHAPES: ReadonlySet<string> = new Set(["path", "rect", "circle", "line", "polygon"]);

const LINECAP = oneOf("round", "butt", "square");
const strokeExtras = { "stroke-opacity": number, "vector-effect": oneOf("non-scaling-stroke") };

/**
 * The fabric-note figures' allow-list (`content/materials/figures/`): the drawings' `ALLOWED` plus what the 16
 * committed figures use and the bag drawings do not (29 Nov 2026): `<text>` and `<clipPath>`, inherited paint and
 * font attributes on the root and groups, dashes, opacities and `vector-effect`. The same fail-closed rules hold:
 * no `style`, script, animation, comment or reference beyond a literal `url(#id)` (`clip-path`, `fill`, `mask`).
 */
const FIGURE_ALLOWED: Readonly<Record<string, Readonly<Record<string, ValueRule>>>> = {
  ...ALLOWED,
  svg: {
    ...ALLOWED.svg,
    fill: paint,
    stroke: colour,
    "stroke-width": number,
    "stroke-linecap": LINECAP,
    "stroke-linejoin": oneOf("round", "miter", "bevel"),
    "font-family": (v) => /^[A-Za-z0-9 ,-]+$/.test(v),
    "font-size": number,
    "font-weight": oneOf("400", "500", "600", "700", "800"),
    "letter-spacing": number,
    "text-anchor": oneOf("start", "middle", "end"),
  },
  g: {
    ...ALLOWED.g,
    fill: paint,
    "fill-opacity": number,
    stroke: colour,
    "stroke-width": number,
    "stroke-linecap": LINECAP,
    "stroke-opacity": number,
    "clip-path": (v) => IS_URL_ID.test(v),
  },
  path: { ...ALLOWED.path, ...strokeExtras },
  rect: { ...ALLOWED.rect, ...strokeExtras, stroke: colour, "stroke-width": number },
  line: { ...ALLOWED.line, ...strokeExtras },
  circle: { ...ALLOWED.circle, stroke: colour, "stroke-width": number },
  text: { x: number, y: number, fill: paint, stroke: colour, "font-size": number, "letter-spacing": number },
};

/**
 * The characters beyond ASCII a figure's `<title>` or `<text>` may hold: printable Latin-1 (`µ`, `·`, `×`, `°`;
 * not the soft hyphen), the en and em dashes, curly quotes, bullet, ellipsis, primes and the minus sign. Never in a
 * name, an attribute value or anywhere else.
 */
const isFigureTextCharacter = (c: string): boolean =>
  /^[\u00a0-\u00ac\u00ae-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u2032\u2033\u2212]$/.test(c);

/** What one kind of file may hold, for `readDrawing`. */
interface Profile {
  /** How a refusal starts: "not a plain drawing" or "not a figure". */
  label: string;
  elements: Readonly<Record<string, Readonly<Record<string, ValueRule>>>>;
  /** The elements whose text content is kept; any other text must be whitespace. */
  text: ReadonlySet<string>;
  /** The non-ASCII characters that text content may hold; undefined for none. */
  textCharacter?: (c: string) => boolean;
  /** Set where a white or near-white fill or stroke outside a `<mask>` is refused. */
  noLight?: true;
}

const DRAWING: Profile = { label: "not a plain drawing", elements: ALLOWED, text: new Set(["title"]) };
/** A drawing that can ship: `DRAWING` with the colour rule. */
const SHIPPED: Profile = { ...DRAWING, noLight: true };
const FIGURE: Profile = {
  label: "not a figure",
  elements: FIGURE_ALLOWED,
  text: new Set(["title", "text"]),
  textCharacter: isFigureTextCharacter,
};

/** XML's whitespace: space, tab, CR and LF. */
const isSpace = (c: string | undefined): boolean => c === " " || c === "\t" || c === "\n" || c === "\r";
/** A character that ends a name: whitespace or markup. Anything else, including `:` and non-ASCII, is part of it. */
const endsName = (c: string | undefined): boolean => c === undefined || isSpace(c) || "/>=\"'<&".includes(c);

class DrawingProblem extends Error {
  constructor(svg: string, at: number, reason: string, label = DRAWING.label) {
    const before = svg.slice(0, at);
    const line = before.split("\n").length;
    const column = at - before.lastIndexOf("\n");
    super(`${label}: ${reason} (line ${line}, column ${column})`);
  }
}

/** Where each `<path>`'s `d` value sits in the text, for compaction. */
interface PathData {
  start: number;
  end: number;
}

/** Every element and attribute name on either allow-list: the only names a refusal prints (35 r10). */
const LISTED_ELEMENTS: ReadonlySet<string> = new Set([...Object.keys(ALLOWED), ...Object.keys(FIGURE_ALLOWED)]);
const LISTED_ATTRIBUTES: ReadonlySet<string> = new Set(
  [ALLOWED, FIGURE_ALLOWED].flatMap((list) => Object.values(list).flatMap((rules) => Object.keys(rules))),
);

/** Whether a refusal may print `name`: an element or attribute name on either allow-list. */
export function isAllowListedName(kind: "element" | "attribute", name: string): boolean {
  return (kind === "element" ? LISTED_ELEMENTS : LISTED_ATTRIBUTES).has(name);
}

/** `name` for a message: as written when it is on an allow-list, else only its length (35 r10). */
const shownName = (kind: "element" | "attribute", name: string): string =>
  isAllowListedName(kind, name) ? name : `(a name of ${name.length} characters)`;

/**
 * Reads a cleaned drawing once, left to right, and throws a `DrawingProblem` (with line and column) at the first
 * thing the allow-list does not hold: an element or attribute not listed for it, a value its rule refuses, a value
 * not in double quotes, a character or entity reference, a comment, CDATA, a processing instruction or a DOCTYPE,
 * text outside a `<title>` (or, for a figure, a `<text>`), a non-ASCII or control character (a figure's text may
 * hold the few `isFigureTextCharacter` allows), a nested or second `<svg>`, anything but a shape inside a
 * `<clipPath>`, a reference (`href="#id"`, `url(#id)`) to an id the file does not define, anything not closed, or,
 * under `noLight`, a white or near-white fill or stroke outside a `<mask>`. `profile` says
 * which allow-list applies: the bag drawings' (the default) or the figures'. Returns where each path's `d` value is.
 * Linear in the file's length.
 */
function readDrawing(svg: string, profile: Profile = DRAWING, found?: { title: boolean }): PathData[] {
  const fail = (at: number, reason: string) => new DrawingProblem(svg, at, reason, profile.label);
  if (!svg.startsWith("<svg") || !endsName(svg[4])) throw fail(0, "it has no <svg> root");
  for (let i = 0; i < svg.length; i++) {
    const code = svg.charCodeAt(i);
    const c = svg[i] ?? "";
    if ((code > 0x7e && !profile.textCharacter?.(c)) || (code < 0x20 && !isSpace(c))) {
      throw fail(i, "a non-ASCII or control character");
    }
  }
  const paths: PathData[] = [];
  const ids = new Set<string>();
  const references: Array<{ id: string; at: number }> = [];
  const open: string[] = [];
  let rootClosed = false;
  let at = 0;
  const readName = (from: number): string => {
    let end = from;
    while (!endsName(svg[end])) end++;
    return svg.slice(from, end);
  };
  const skipSpace = (from: number): number => {
    let i = from;
    while (isSpace(svg[i])) i++;
    return i;
  };
  while (at < svg.length) {
    const c = svg[at];
    if (c === "&") throw fail(at, "a character or entity reference");
    if (c !== "<") {
      let end = at;
      while (end < svg.length && svg[end] !== "<" && svg[end] !== "&") end++;
      const text = svg.slice(at, end);
      const inText = profile.text.has(open.at(-1) ?? "");
      // A title with text, noted in this one pass (35 r8: a regex over the file was quadratic on a long title).
      if (found && open.at(-1) === "title" && /\S/.test(text)) found.title = true;
      if (!inText && !/^[ \t\r\n]*$/.test(text)) {
        const where = profile === FIGURE ? "a <title> or <text>" : "a <title>";
        throw fail(at, rootClosed ? "content after the root" : `text outside ${where}`);
      }
      at = end;
      continue;
    }
    const next = svg[at + 1];
    if (next === "!") {
      const reason = svg.startsWith("<!--", at)
        ? "a comment"
        : svg.startsWith("<![CDATA[", at)
          ? "a CDATA section"
          : svg.startsWith("<!DOCTYPE", at)
            ? "a DOCTYPE"
            : "a markup declaration";
      throw fail(at, reason);
    }
    if (next === "?") throw fail(at, "a processing instruction");
    if (next === "/") {
      const name = readName(at + 2);
      const close = skipSpace(at + 2 + name.length);
      if (svg[close] !== ">") throw fail(at, `a malformed end tag </${shownName("element", name)}>`);
      const top = open.pop();
      if (top !== name) {
        const end = shownName("element", name);
        throw fail(at, top ? `</${end}> closes <${top}>` : `</${end}> has no open element`);
      }
      if (open.length === 0) rootClosed = true;
      at = close + 1;
      continue;
    }
    const name = readName(at + 1);
    if (rootClosed) throw fail(at, "content after the root");
    const rules = Object.hasOwn(profile.elements, name) ? profile.elements[name] : undefined;
    if (!rules || (name === "svg") !== (open.length === 0)) {
      throw fail(
        at,
        isAllowListedName("element", name)
          ? `element <${name}> is not allowed`
          : `an element not on the allow-list (a name of ${name.length} characters) is not allowed`,
      );
    }
    const parent = open.at(-1);
    // A title holds text only (35 r8).
    if (parent === "title") throw fail(at, `element <${name}> is not allowed inside <title>`);
    if ((parent === "clipPath" || parent === "mask") && !CLIP_SHAPES.has(name)) {
      throw fail(at, `element <${name}> is not allowed inside <${parent}>`);
    }
    let i = at + 1 + name.length;
    const seen = new Set<string>();
    for (;;) {
      const spaced = skipSpace(i);
      if (svg.startsWith("/>", spaced)) {
        if (open.length === 0) rootClosed = true;
        i = spaced + 2;
        break;
      }
      if (svg[spaced] === ">") {
        open.push(name);
        i = spaced + 1;
        break;
      }
      if (spaced === i || spaced >= svg.length) throw fail(spaced, `a malformed <${name}> tag`);
      const attribute = readName(spaced);
      if (!attribute) throw fail(spaced, `a malformed <${name}> tag`);
      const rule = Object.hasOwn(rules, attribute) ? rules[attribute] : undefined;
      if (!rule) {
        throw fail(
          spaced,
          isAllowListedName("attribute", attribute)
            ? `attribute ${attribute} is not allowed on <${name}>`
            : `an attribute not on the allow-list (a name of ${attribute.length} characters) is not allowed on <${name}>`,
        );
      }
      if (seen.has(attribute)) {
        throw fail(spaced, `attribute ${attribute} appears more than once on <${name}>`);
      }
      seen.add(attribute);
      const equals = skipSpace(spaced + attribute.length);
      if (svg[equals] !== "=") throw fail(spaced, `attribute ${attribute} has no value`);
      const quote = skipSpace(equals + 1);
      if (svg[quote] !== '"') throw fail(quote, "attribute values must be double-quoted");
      const end = svg.indexOf('"', quote + 1);
      if (end < 0) throw fail(quote, "an attribute value is not closed");
      const value = svg.slice(quote + 1, end);
      const reference = value.indexOf("&");
      if (reference >= 0) throw fail(quote + 1 + reference, "a character or entity reference");
      const odd = value.search(/[^\t\n\r\x20-\x7e]/);
      if (odd >= 0) throw fail(quote + 1 + odd, "a non-ASCII or control character");
      if (value.includes("<") || !rule(value)) {
        // The value's length only, never its text: a refusal is printed to the public build log (35 r9).
        throw fail(spaced, `invalid value ${attribute}= (${value.length} characters) on <${name}>`);
      }
      // Dark mode inverts the whole drawing, so a light shape turns into a dark block. In a mask, white is what shows.
      if (profile.noLight && /^(?:fill|stroke)$/.test(attribute) && parent !== "mask" && IS_LIGHT.test(value)) {
        throw fail(spaced, `${attribute}="${value}" on <${name}>: a drawing may not use white or near-white`);
      }
      if (name === "path" && attribute === "d") paths.push({ start: quote + 1, end });
      if (attribute === "id") ids.add(value);
      // The value rules let a reference through only as `#id` (href) or `url(#id)`; note which id it names.
      const target = attribute === "href" ? value.slice(1) : /^url\(#([^)]*)\)$/.exec(value)?.[1];
      if (target !== undefined) references.push({ id: target, at: spaced });
      i = end + 1;
    }
    at = i;
  }
  if (open.length > 0) throw fail(svg.length, `<${open.at(-1)}> is not closed`);
  for (const { id, at: where } of references) {
    if (!ids.has(id)) {
      throw fail(where, `a reference to an id of ${id.length} characters that no element in the file defines`);
    }
  }
  return paths;
}

/** The text without each `<metadata …>…</metadata>` element; the same matches as the regex it replaces, in linear time. */
function stripMetadata(svg: string): string {
  const close = "</metadata>";
  let out = "";
  let from = 0;
  let search = 0;
  for (;;) {
    const open = svg.indexOf("<metadata", search);
    if (open < 0) break;
    if (/\w/.test(svg[open + 9] ?? "")) {
      search = open + 1;
      continue;
    }
    const end = svg.indexOf(close, open);
    if (end < 0) break;
    out += svg.slice(from, open);
    from = end + close.length;
    search = from;
  }
  return out + svg.slice(from);
}

/** The text without each ` xmlns:c2pa="…"` (one or more whitespace characters before it), in linear time. */
function stripC2paNamespace(svg: string): string {
  const key = 'xmlns:c2pa="';
  let out = "";
  let from = 0;
  let search = 0;
  for (;;) {
    const at = svg.indexOf(key, search);
    if (at < 0) break;
    let start = at;
    while (start > from && /\s/.test(svg[start - 1] ?? "")) start--;
    const end = svg.indexOf('"', at + key.length);
    if (start === at || end < 0) {
      search = at + 1;
      continue;
    }
    out += svg.slice(from, start);
    from = end + 1;
    search = from;
  }
  return out + svg.slice(from);
}

/**
 * A committed sketch, made ready to ship as an `<img>`. A file over `MAX_DRAWING_BYTES` stops the build unread.
 * The `<metadata>` element (a C2PA provenance manifest in most) and its `xmlns:c2pa` namespace are dropped, so
 * nothing rides along that the page does not show; then the rest must pass the allow-list (`ALLOWED`, read by
 * `readDrawing`), or the build stops naming the line and column of the first problem.
 */
export function cleanDrawing(svg: string): string {
  return cleanAs(svg, SHIPPED);
}

/** `cleanDrawing` without the colour rule, for a drawing that is only looked at, never shipped. */
export function cleanForViewing(svg: string): string {
  return cleanAs(svg, DRAWING);
}

/** `cleanDrawing` for any profile: the size cap, the metadata strip, then the profile's allow-list. */
function cleanAs(svg: string, profile: Profile, found?: { title: boolean }): string {
  if (svg.length > MAX_DRAWING_BYTES || Buffer.byteLength(svg, "utf8") > MAX_DRAWING_BYTES) {
    throw new Error(`${profile.label}: it is larger than ${MAX_DRAWING_BYTES.toLocaleString("en")} bytes`);
  }
  const cleaned = stripC2paNamespace(stripMetadata(svg));
  readDrawing(cleaned, profile, found);
  return cleaned;
}

const LINE = /<line x1="([^"]*)" y1="([^"]*)" x2="([^"]*)" y2="([^"]*)"([^>]*\/>)/g;

/**
 * Writes each self-closing `<line/>` as the same stroke in the shorter `<path>` form. One path per line: joining
 * several into one saves more but changes how their edges blend.
 */
export const shortLines = (svg: string): string =>
  svg.replace(LINE, (_, x1, y1, x2, y2, rest) => {
    const end = y1 === y2 ? `H${x2}` : x1 === x2 ? `V${y2}` : `L${x2} ${y2}`;
    return `<path d="M${x1} ${y1}${end}"${rest}`;
  });

/**
 * A fabric-note figure (`content/materials/figures/`), made ready to ship as an `<img>`: cleaned as `cleanDrawing`
 * cleans a sketch, but read against the figures' allow-list (`FIGURE_ALLOWED`), so it holds no CSS (no `<style>` or
 * `style` attribute), script, animation, comment or reference to another file; with a `<title>` that says what it
 * shows, the SVG namespace on the root, and its rendered size as whole-pixel `width` and `height` on the root, which
 * the page's `<img>` repeats so the figure shifts nothing as it loads.
 */
export function cleanFigure(svg: string): { text: string; width: number; height: number } {
  const found: { title: boolean } = { title: false };
  const text = cleanAs(svg, FIGURE, found);
  const root = /^<svg\b[^>]*>/.exec(text)?.[0] ?? "";
  const width = /\swidth="([1-9]\d*)"/.exec(root)?.[1];
  const height = /\sheight="([1-9]\d*)"/.exec(root)?.[1];
  if (!width || !height) throw new Error("not a figure: its root needs a whole-pixel width and height");
  if (!found.title) throw new Error("not a figure: it has no <title>");
  // A figure is also served as a file of its own, where an SVG without its namespace renders blank.
  if (!/\sxmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(root)) {
    throw new Error('not a figure: its root needs xmlns="http://www.w3.org/2000/svg"');
  }
  return { text, width: Number(width), height: Number(height) };
}

/** How many numbers each path command this build rewrites takes (M's extra pairs are implicit lines). */
const ARITY: Readonly<Record<string, number>> = { M: 2, L: 2, Q: 4, Z: 0 };
const [SPACE, COMMA, MINUS, POINT, ZERO] = [0x20, 0x2c, 0x2d, 0x2e, 0x30];
const isDigit = (code: number): boolean => code >= ZERO && code <= 0x39;

/** One command of path data: its letter and its numbers, in whole tenths. */
interface PathCommand {
  letter: string;
  args: number[];
}

/** A whole number of tenths, written as short as SVG allows: `-.5`, `12`, `3.4`. */
function tenths(n: number): string {
  const size = Math.abs(n);
  const whole = Math.floor(size / 10);
  const digit = size % 10;
  const text = digit === 0 ? String(whole) : whole === 0 ? `.${digit}` : `${whole}.${digit}`;
  return n < 0 ? `-${text}` : text;
}

/**
 * Path data split into commands, numbers in whole tenths, or undefined if it is malformed or holds anything but
 * absolute M, L, Q and Z. A number finer than a tenth is refused too, or rounded to one when `round` is true.
 */
function parsePathData(d: string, round = false): PathCommand[] | undefined {
  // Read by character code: a regular expression per number took a third of the time a build spends on its drawings.
  const commands: PathCommand[] = [];
  let args: number[] | undefined;
  let afterNumber = false;
  let at = 0;
  for (;;) {
    let commas = 0;
    let code = d.charCodeAt(at);
    while (code === SPACE || code === COMMA || (code >= 0x09 && code <= 0x0d && code !== 0x0b)) {
      if (code === COMMA) commas++;
      code = d.charCodeAt(++at);
    }
    const isNumber = isDigit(code) || code === MINUS || code === POINT;
    // SVG's grammar allows one comma, with any spaces around it, only between two numbers.
    if (commas > 1 || (commas === 1 && !(afterNumber && isNumber))) return undefined;
    if (at >= d.length) break;
    afterNumber = isNumber;
    if (!isNumber) {
      const letter = d.charAt(at++);
      if (ARITY[letter] === undefined) return undefined;
      args = [];
      commands.push({ letter, args });
      continue;
    }
    // Digits, or a point with digits after it, or both; no exponent, which ends the number and is no command.
    const start = at;
    const negative = code === MINUS;
    if (negative) code = d.charCodeAt(++at);
    let value = 0;
    let digits = 0;
    for (; isDigit(code); digits++) {
      value = value * 10 + code - ZERO;
      code = d.charCodeAt(++at);
    }
    let decimals = 0;
    if (code === POINT) {
      code = d.charCodeAt(++at);
      for (; isDigit(code); decimals++) {
        if (decimals === 0) value = value * 10 + code - ZERO;
        code = d.charCodeAt(++at);
      }
      if (decimals === 0) return undefined;
    } else value *= 10;
    if (!args || digits + decimals === 0 || (decimals > 1 && !round)) return undefined;
    // Past 14 digits the sum above is no longer exact, and past one decimal it is not yet rounded.
    if (digits > 14 || decimals > 1) args.push(Math.round(Number(d.slice(start, at)) * 10));
    else args.push(negative ? -value : value);
  }
  if (commands[0]?.letter !== "M") return undefined;
  for (const { letter, args } of commands) {
    const arity = ARITY[letter] ?? 0;
    if (arity === 0 ? args.length > 0 : args.length === 0 || args.length % arity !== 0) return undefined;
  }
  return commands;
}

/** One outline of a line path: its points in whole tenths of a viewBox unit, and whether a Z closes it. */
export interface Outline {
  points: Array<readonly [x: number, y: number]>;
  closed: boolean;
}

/**
 * The outlines of path data made only of absolute M, lines and Z, or undefined for any other, read by the one path
 * grammar this build has (`parsePathData`, which `round` is passed to).
 */
export function lineOutlines(d: string, round = false): Outline[] | undefined {
  const outlines: Outline[] = [];
  for (const { letter, args } of parsePathData(d, round) ?? []) {
    if (letter === "M") outlines.push({ points: [], closed: false });
    const outline = outlines.at(-1);
    // A line after a Z starts where the closed outline did: no drawing has one, so it is not read.
    if (letter === "Q" || !outline || outline.closed) return undefined;
    if (letter === "Z") outline.closed = true;
    for (let i = 0; i < args.length; i += 2) outline.points.push([args[i] ?? 0, args[i + 1] ?? 0]);
  }
  return outlines.length > 0 ? outlines : undefined;
}

/**
 * The same path in relative commands (`m`, `l`, `q`, `z`), which are shorter because each step is small while the
 * drawings' absolute coordinates have four digits. Coordinates stay whole tenths, so every absolute point the
 * output describes is exactly the input's. Handles absolute M (with implicit lines), L, Q and Z with whole or
 * one-decimal numbers, which is all the committed drawings use; any other path data, malformed path data, or a
 * path the relative form would not shorten comes back unchanged.
 *
 * A browser adds the steps up in 32-bit floats, so rounding builds up along a path. Where that would put a point
 * more than `drift` units from where its absolute coordinates do, the command is written absolute, which starts the
 * sum afresh.
 */
export function relativePathData(d: string, drift = Number.POSITIVE_INFINITY): string {
  const commands = parsePathData(d);
  if (!commands) return d;
  let out = "";
  let previous = "";
  let implicit = "";
  const write = (letter: string, numbers: number[]): void => {
    if (letter !== implicit) {
      out += letter;
      previous = "";
    }
    for (const n of numbers) {
      const text = tenths(n);
      const joined = previous === "" || text.startsWith("-") || (text.startsWith(".") && previous.includes("."));
      out += joined ? text : ` ${text}`;
      previous = text;
    }
    implicit = letter === "m" ? "l" : letter === "M" ? "L" : letter === "z" ? "" : letter;
  };
  let [x, y, startX, startY] = [0, 0, 0, 0];
  const float = (n: number): number => Math.fround(n / 10);
  let [drawnX, drawnY, drawnStartX, drawnStartY] = [0, 0, 0, 0];
  for (const { letter, args } of commands) {
    if (letter === "Z") {
      write("z", []);
      [x, y, drawnX, drawnY] = [startX, startY, drawnStartX, drawnStartY];
      continue;
    }
    const arity = ARITY[letter] ?? 2;
    for (let i = 0; i < args.length; i += arity) {
      const moveto = letter === "M" && i === 0;
      const command = moveto ? "M" : letter === "Q" ? "Q" : "L";
      const points = args.slice(i, i + arity);
      const steps = points.map((v, k) => v - (k % 2 === 0 ? x : y));
      let drawn = steps.map((v, k) => Math.fround((k % 2 === 0 ? drawnX : drawnY) + float(v)));
      if (drawn.some((v, k) => Math.abs(v - float(points[k] ?? 0)) > drift)) {
        write(command, points);
        drawn = points.map(float);
      } else write(command.toLowerCase(), steps);
      [x, y] = [points.at(-2) ?? x, points.at(-1) ?? y];
      [drawnX, drawnY] = [drawn.at(-2) ?? drawnX, drawn.at(-1) ?? drawnY];
      if (moveto) [startX, startY, drawnStartX, drawnStartY] = [x, y, drawnX, drawnY];
    }
  }
  return out.length < d.length ? out : d;
}

/**
 * The drawing with the `d` value of each `<path>` element, as `readDrawing` finds them, rewritten by `rewrite`; nothing
 * else changes. Undefined when it has no path, or when `rewrite` returns undefined for any of them. Throws, as
 * `cleanDrawing` does, on a drawing `profile`'s allow-list refuses.
 */
export function rewritePaths(
  svg: string,
  rewrite: (d: string) => string | undefined,
  profile: Profile = DRAWING,
): string | undefined {
  let out = "";
  let from = 0;
  for (const { start, end } of readDrawing(svg, profile)) {
    const d = rewrite(svg.slice(start, end));
    if (d === undefined) return undefined;
    out += svg.slice(from, start) + d;
    from = end;
  }
  return from === 0 ? undefined : out + svg.slice(from);
}

/**
 * How far, in viewBox units, a stroked path's points may drift. The tip inside a stroke's sharp corner can jump by
 * most of a pixel for a move of two thousandths, where a filled edge only changes shade. A 32-bit float holds
 * coordinates of 1,024 to 2,048 to about this precision, so a smaller limit would gain next to nothing.
 */
const STROKE_DRIFT = 0.0001;
/** The same for a filled path: a few thousand short steps can otherwise carry an edge a visible part of a pixel. */
const FILL_DRIFT = 0.01;

/** The drawing with each path rewritten by `relativePathData`; a drawing the allow-list refuses throws. */
export function compactDrawing(svg: string): string {
  const drift = /\sstroke="/.test(svg) ? STROKE_DRIFT : FILL_DRIFT;
  return rewritePaths(svg, (d) => relativePathData(d, drift)) ?? svg;
}

/** How many steps of the served drawings' grid one viewBox unit of the committed drawing is divided into. */
const GRID = 3;
/** Some of the attributes `ALLOWED` lists for an element, with their rules. */
const only = (element: string, ...names: string[]): Readonly<Record<string, ValueRule>> =>
  Object.fromEntries(Object.entries(ALLOWED[element] ?? {}).filter(([name]) => names.includes(name)));
/** The only elements and attributes a drawing may have for `gridDrawing` to rewrite it. */
const PLAIN: Profile = {
  ...DRAWING,
  elements: {
    svg: only("svg", "xmlns", "viewBox"),
    title: only("title"),
    path: only("path", "d", "fill", "fill-rule"),
  },
};

/** The outline a thickened drawing's paths have. Its joins are round: a sharp one's tip can jump when a point moves. */
const OUTLINE = /(\sstroke="#111" stroke-width=")(\d+(?:\.\d+)?)(" stroke-linejoin="round")/g;

type GridPoint = readonly [x: number, y: number];

/** Whether `p` lies on the straight line from `a` to `b`, between them (a hairpin's tip is on the line, not between). */
function between(a: GridPoint, p: GridPoint, b: GridPoint): boolean {
  const [ax, ay, bx, by] = [p[0] - a[0], p[1] - a[1], b[0] - p[0], b[1] - p[1]];
  return ax * by === ay * bx && ax * bx + ay * by > 0;
}

/** Twice the signed area, or an upper bound on ink when opposite turns could cancel. */
function twiceArea(points: readonly GridPoint[], bound = false): number {
  const [ox, oy] = points[0] ?? [0, 0];
  let sum = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const [ax, ay] = points[i] as GridPoint;
    const [bx, by] = points[i + 1] as GridPoint;
    const triangle = (ax - ox) * (by - oy) - (bx - ox) * (ay - oy);
    sum += bound ? Math.abs(triangle) : triangle;
  }
  return sum;
}

/** Whether every point lies on one straight line, so a filled outline draws no ink. */
function collinear(points: readonly GridPoint[]): boolean {
  const first = points[0];
  if (!first) return true;
  const second = points.find(([x, y]) => x !== first[0] || y !== first[1]);
  if (!second) return true;
  const [dx, dy] = [second[0] - first[0], second[1] - first[1]];
  return points.every(([x, y]) => (x - first[0]) * dy === (y - first[1]) * dx);
}

/**
 * Path data on the grid, in whole numbers, or undefined when it holds anything but M, lines and Z or when rounding
 * would flatten more than the drawing’s remaining allowance.
 */
function gridPathData(d: string, budget: { remaining: number }): string | undefined {
  const outlines = lineOutlines(d);
  if (!outlines) return undefined;
  const parts: string[] = [];
  let flattened = false;
  let survives = false;
  for (const { points, closed } of outlines) {
    // The points are in whole tenths of a unit.
    const onGrid = points
      .map(([x, y]): GridPoint => [Math.round((x * GRID) / 10), Math.round((y * GRID) / 10)])
      .filter((p, i, all) => i === 0 || p[0] !== all[i - 1]?.[0] || p[1] !== all[i - 1]?.[1]);
    const kept = onGrid.filter((p, i) => {
      const [a, b] = [onGrid[i - 1], onGrid[i + 1]];
      return !a || !b || !between(a, p, b);
    });
    if (twiceArea(kept) !== 0) survives = true;
    else if (!collinear(points)) {
      if (!closed || kept.length < 2 || !collinear(kept)) return undefined;
      budget.remaining -= twiceArea(points, true);
      if (budget.remaining < 0) return undefined;
      flattened = true;
    }
    parts.push(`M${kept.map((p) => p.join(" ")).join(" ")}${closed ? "Z" : ""}`);
  }
  // Never erase a whole path, even if it is small.
  return flattened && !survives ? undefined : parts.join("");
}

// Twice 0.30 square units in square tenths, shared by every path in the drawing.
const FLATTEN_LIMIT = 60;

/**
 * A drawing made only of filled line paths (`PLAIN`), each with an `OUTLINE` or none, redrawn on a grid of a third of a viewBox unit: the viewBox and
 * every coordinate are multiplied by `GRID` and the coordinates rounded to whole numbers, which compress far better
 * than tenths; then a point that repeats the one before it, or lies between its neighbours, is dropped. No point moves
 * by more than a sixth of a unit each way, a few hundredths of a pixel at card size. A drawing whose viewBox is not in
 * whole numbers comes back unchanged. In a large enough frame, closed outlines may flatten to lines only if their area
 * totals at most 0.30 square units and a filled outline survives in the same path. A ring thinner than the rounding, drawn as two
 * outlines or as two turns of one, can still close. Throws, as `cleanDrawing` does, on a drawing the allow-list refuses.
 */
export function gridDrawing(svg: string): string {
  const budget = { remaining: FLATTEN_LIMIT };
  let redrawn: string | undefined;
  try {
    readDrawing(svg.replace(OUTLINE, ""), PLAIN);
    redrawn = rewritePaths(svg, (d) => gridPathData(d, budget));
  } catch (error) {
    if (!(error instanceof DrawingProblem)) throw error;
    // `PLAIN` is part of the allow-list, so only a drawing it refuses still has to be read against the whole of it.
    readDrawing(svg);
  }
  if (redrawn === undefined) return svg;
  const viewBox = viewBoxOf(svg);
  // Below the smallest approved frame (593 × 993, rounded down), a speck could be visible.
  if (budget.remaining < FLATTEN_LIMIT && viewBox[2] * viewBox[3] < 580_000) return svg;
  // Whole numbers scale exactly, so the drawing keeps its proportions.
  if (!viewBox.every(Number.isInteger)) return svg;
  return redrawn
    .replace(/(\sviewBox=")[^"]*"/, `$1${viewBox.map((n) => n * GRID).join(" ")}"`)
    .replace(OUTLINE, (_, before, width, after) => `${before}${+(width * GRID).toFixed(2)}${after}`);
}

/**
 * A cleaned drawing as the site serves it: in relative commands, on the grid when rounding stays within the area limit and makes
 * the file smaller to download. Mesh can go the other way: equal shapes compress well until rounding makes them differ.
 */
export function servedDrawing(cleaned: string): string {
  const plain = compactDrawing(cleaned);
  const onGrid = gridDrawing(cleaned);
  if (onGrid === cleaned) return plain;
  const gridded = compactDrawing(onGrid);
  return lighterAtEdge(gridded, plain) ? gridded : plain;
}

/**
 * The address pages give a drawing: its path and a short hash of the bytes served there. A redrawn file keeps its path
 * and is cached for a day or more (`public/_headers`), so without the hash a returning reader would get the new page
 * with the old drawing. The server ignores the query, so the plain path still works.
 */
export const drawingAddress = (file: string, served: string): string =>
  `/${file}?v=${createHash("sha256").update(served).digest("hex").slice(0, 6)}`;

/** The root element's viewBox, all four numbers: what each body box records it was measured on. */
export function viewBoxOf(svg: string): ViewBox {
  const match = /<svg\b[^>]*\sviewBox="\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(svg);
  if (!match?.[1] || !match[2] || !match[3] || !match[4]) throw new Error("drawing has no viewBox");
  return [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
}

/**
 * The viewBox of a cleaned drawing trimmed to its ink: every point of its paths, its curves as far as they reach, and
 * half the stroke round them, out to whole units. White and `none` fills are no ink. Throws on anything but upright
 * paths of absolute points, each stroked one with its own stroke width: untrimmed, its width line would stand too low.
 */
export function inkFrame(cleaned: string): ViewBox {
  const [left, top, right, bottom] = inkBounds(cleaned);
  const [x, y] = [Math.floor(left), Math.floor(top)];
  return [x, y, Math.ceil(right) - x, Math.ceil(bottom) - y];
}

/** The least and the most one coordinate of a cubic curve reaches, from its start `a`, handles `b` and `c`, and end `d`. */
function curveEnds(a: number, b: number, c: number, d: number): [number, number] {
  // The curve turns where its slope, p·t² + q·t + r, is 0; this form of the roots also holds when p is 0.
  const [p, q, r] = [d - 3 * c + 3 * b - a, 2 * (c - 2 * b + a), b - a];
  const k = -(q + (q < 0 ? -1 : 1) * Math.sqrt(q * q - 4 * p * r)) / 2;
  const turns = [k / p, r / k].filter((t) => t > 0 && t < 1);
  const at = turns.map((t) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d);
  return [Math.min(a, d, ...at), Math.max(a, d, ...at)];
}

/** The left, top, right and bottom of a drawing's ink. Relative steps, as in a prepared drawing, only when asked for. */
function inkBounds(cleaned: string, relative = false): [number, number, number, number] {
  const refuse = (found: string): never => {
    throw new Error(`cannot trim its frame to its ink: found ${found}`);
  };
  const unread =
    /<(?!\/?(?:svg|title|g|path)\b)[^\s/>]+|\s(?:transform|mask|clip-path)="[^"]*"|<(?:svg|g)\b[^>]*\sstroke-width="[^"]*"/.exec(
      cleaned,
    );
  if (unread) refuse(unread[0].trim());
  const inherited = /<(?:svg|g)\b[^>]*\sstroke="(?!none")/.test(cleaned) ? "a group's" : "none";
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [, attributes = ""] of cleaned.matchAll(/<path\b([^>]*)>/g)) {
    const value = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(attributes)?.[1];
    if (value("stroke-width") === undefined && (value("stroke") ?? inherited) !== "none")
      refuse("a stroked path without its own stroke-width");
    const stroke = Number(value("stroke-width") ?? 0) / 2;
    if (!stroke && /^(?:none|#fff(?:fff)?)$/i.test(value("fill") ?? "")) continue;
    const d = value("d") ?? "";
    const command = (relative ? /[^MLCQSTZmlqz\d\s.,-]/ : /[^MLCQSTZ\d\s.,-]/).exec(d);
    if (command) refuse(`the path command ${command[0]}`);
    // Where a relative step counts from, and where the path goes back to when it closes.
    let [fromX, fromY, startX, startY] = [0, 0, 0, 0];
    let [letter, i, x, y] = ["", 0, 0, 0];
    // The last handle of a `C` or `S`, which the next `S` mirrors. A curve is read whole, all the numbers it takes.
    let [handleX, handleY, takes] = [0, 0, 0];
    const curve: number[] = [];
    for (const [token] of d.matchAll(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)/g)) {
      if (token >= "A") {
        if (letter !== "C" && letter !== "S") [handleX, handleY] = [fromX, fromY];
        [letter, i, takes] = [token, 0, token === "C" ? 6 : "QqS".includes(token) ? 4 : 0];
        if (token === "z" || token === "Z") [fromX, fromY] = [startX, startY];
        continue;
      }
      const isStep = letter >= "a";
      if (takes) {
        // Both points of a relative curve count from where the curve starts.
        curve.push(Number(token) + (isStep ? (curve.length % 2 ? fromY : fromX) : 0));
        if (curve.length < takes) continue;
        const points = curve.splice(0);
        const [[qx = 0, qy = 0], [endX = 0, endY = 0]] = [points, points.slice(-2)];
        if (letter === "S") points.unshift(2 * fromX - handleX, 2 * fromY - handleY);
        // A `Q` is the `C` with handles two thirds of the way from its ends to its one.
        else if (takes === 4)
          points.unshift(...[fromX + 2 * qx, fromY + 2 * qy, endX + 2 * qx, endY + 2 * qy].map((n) => n / 3));
        const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = points;
        const [across, down] = [curveEnds(fromX, x1, x2, endX), curveEnds(fromY, y1, y2, endY)];
        [left, right] = [Math.min(left, across[0] - stroke), Math.max(right, across[1] + stroke)];
        [top, bottom] = [Math.min(top, down[0] - stroke), Math.max(bottom, down[1] + stroke)];
        [handleX, handleY, fromX, fromY] = [x2, y2, endX, endY];
        continue;
      }
      if (i % 2 === 0) {
        x = Number(token) + (isStep ? fromX : 0);
        if (x - stroke < left) left = x - stroke;
        if (x + stroke > right) right = x + stroke;
      } else {
        y = Number(token) + (isStep ? fromY : 0);
        if (y - stroke < top) top = y - stroke;
        if (y + stroke > bottom) bottom = y + stroke;
        [fromX, fromY] = [x, y];
        if (i === 1 && (letter === "m" || letter === "M")) [startX, startY] = [x, y];
      }
      i++;
    }
  }
  return Number.isFinite(left) && right > left && bottom > top ? [left, top, right, bottom] : refuse("no ink");
}

/** How far a trimmed frame may pass the raw one: a stroke that touches the raw edge goes over it, out to a whole unit. */
const FRAME_PASS = 2;
/** Approved drawings whose own frame cuts a stroke at the top, by file name, and how far theirs may pass it there. */
const TOP_PASS: Readonly<Record<string, number>> = {
  "matador-30l-packable-duffel-sketch-front.svg": 4,
  "matador-30l-packable-duffel-sketch-iso.svg": 4,
};
/** Raw units the grid's rounding can put ink outside its frame, and that rounding and whole units can leave inside it. */
const [INK_OUTSIDE, INK_INSIDE] = [0.2, 1.2];

/**
 * Throws, saying why, unless a drawing's file is one the import tool wrote for its row. What it cannot see is whether the
 * raw drawing is the approved one, or was damaged since: only preparing it again shows that (`prepare-cli.ts`).
 */
export function checkPrepared(text: string, { frame, grid, file }: PreparedRow, name: string): void {
  if (digest(text) !== file) throw new Error("it is not the file in its row: prepare it again from its raw drawing");
  if (cleanDrawing(text) !== text) throw new Error("it is not cleaned");
  if (compactDrawing(text) !== text) throw new Error("its paths are not shortened: it is not prepared");
  const trim = viewBoxOf(text).map((n) => n / grid) as [number, number, number, number];
  if (!trim.every(Number.isInteger)) throw new Error(`its frame is not on a grid of ${grid}`);
  const over = [frame[0] - trim[0], trim[0] + trim[2] - frame[0] - frame[2], trim[1] + trim[3] - frame[1] - frame[3]];
  const above = frame[1] - trim[1];
  if (above > (TOP_PASS[name] ?? FRAME_PASS) || over.some((units) => units > FRAME_PASS))
    throw new Error("its frame passes the raw frame in its row");
  const [left, top, right, bottom] = inkBounds(text, true).map((n) => n / grid) as [number, number, number, number];
  const gaps = [left - trim[0], top - trim[1], trim[0] + trim[2] - right, trim[1] + trim[3] - bottom];
  if (gaps.some((gap) => gap < -INK_OUTSIDE || gap > INK_INSIDE)) throw new Error("its frame does not fit its ink");
}

/**
 * The rows of a set's `prepared.json`, whose text is `rows`. Throws, naming the file, on a drawing among `names` without a
 * row and on a row without a drawing.
 */
function rowsFor(set: string, names: readonly string[], rows: string | undefined): PreparedRows {
  const read = rows === undefined ? {} : readRows(set, rows);
  const bare = names.find((name) => !read[name]);
  if (bare)
    throw new Error(`${bare}: it has no row in ${PREPARED_ROWS}: prepare it with tools/drawings/prepare-cli.ts`);
  const gone = Object.keys(read).find((name) => !names.includes(name));
  if (gone) throw new Error(`${gone}: it has a row in ${PREPARED_ROWS} but no file`);
  return read;
}

/** Checks all of a set's drawings, by file name, against their rows, and returns the rows. Throws, naming the file. */
export function checkPreparedSet(
  set: string,
  texts: ReadonlyMap<string, string>,
  rows: string | undefined,
): PreparedRows {
  const read = rowsFor(set, [...texts.keys()], rows);
  for (const [name, text] of texts)
    try {
      checkPrepared(text, read[name] as PreparedRow, name);
    } catch (error) {
      throw new Error(`${name}: ${error instanceof Error ? error.message : error}`);
    }
  return read;
}

/** `served`, a drawing whose cleaned file's frame is `whole`, in the frame `trimmed`; nothing else of it changes. */
export function reframe(served: string, whole: ViewBox, trimmed: ViewBox): string {
  const grid = viewBoxOf(served)[2] / whole[2];
  return served.replace(/^<svg\b[^>]*>/, (root) =>
    root
      .replace(/\s(?:width|height)="[^"]*"/g, "")
      .replace(/(\sviewBox=")[^"]*/, `$1${trimmed.map((n) => n * grid).join(" ")}`),
  );
}

/** A prepared drawing with its raw frame put back, which trimming took off. */
export const inRawFrame = (text: string, { frame, grid }: PreparedRow): string =>
  text.replace(/(\sviewBox=")[^"]*/, `$1${frame.map((n) => n * grid).join(" ")}`);

/** The width and height of the root element's viewBox, for the `<img>` size (no layout shift). */
export function viewBoxSize(svg: string): { width: number; height: number } {
  const [, , width, height] = viewBoxOf(svg);
  return { width, height };
}

/**
 * A drawing or figure file's text, read through the repository's guarded reader (35 r8, r9): a regular file inside
 * the reader's folder, with no link anywhere below the repository root, read no further than `MAX_DRAWING_BYTES`
 * and one byte. A refusal names the cleaner's label and the reason ("not a figure: it is a link").
 */
export function readSvgFile(
  reader: InputReader,
  path: string,
  kind: "drawing" | "figure",
  missing?: () => never,
): string {
  try {
    return reader.read(path, MAX_DRAWING_BYTES);
  } catch (error) {
    if (error instanceof RepoInputError && error.code === "missing" && missing) missing();
    if (error instanceof RepoInputError) {
      throw new Error(`${kind === "figure" ? FIGURE.label : DRAWING.label}: ${error.reason}`);
    }
    throw error;
  }
}

/** The catalogue's name for each view (`publicModel.drawings[].view`); the build's `iso` is the three-quarter view. */
const CATALOGUE_VIEW = {
  front: "front",
  side: "side",
  back: "back",
  iso: "three-quarter",
  packed: "packed",
} as const;
type CatalogueView = keyof typeof CATALOGUE_VIEW;

type PublicSize = { height: number; width: number; depth?: number };
type DrawnModel = {
  slug: string;
  brand?: string;
  drawings: readonly {
    view: string;
    file: string;
    label?: string | undefined;
    version?: string | undefined;
    expanded?: true | undefined;
    state?: string | undefined;
  }[];
  builds?: readonly {
    slug?: string;
    dimensionsMm: PublicSize | null;
    converted?: { dimensions: boolean };
    capacityLitres?: number | null;
    compressesTo?: { litres: number } | undefined;
    expandsTo?: { litres?: number; size?: { mm: PublicSize } | undefined } | undefined;
  }[];
};

/**
 * Each set a bag has as a model of its own, under its key (`setKey`), with the sizes it is drawn for. A bag
 * with several shows them together, so each is `whole`: a row that is not a file of its own set stops the build.
 */
function drawnSets(
  model: DrawnModel,
  folders: DrawingTables["folders"],
): (DrawnModel & { whole?: true; state?: true })[] {
  const { slug, drawings, builds = [] } = model;
  if (!drawings.some(({ version, expanded, state }) => version || expanded || state)) return [model];
  const claimed = new Set(drawings.map(({ version }) => version));
  return [...new Set(drawings.map((row) => setKey(slug, row)))].map((key) => {
    const rows = drawings.filter((row) => setKey(slug, row) === key);
    const code = folders[key];
    if (!code) throw new Error(`${slug}: no drawing set for ${rows[0]?.file}`);
    const files = Object.keys(CATALOGUE_VIEW).map((view) => {
      const known = view as CatalogueView;
      return `${CATALOGUE_VIEW[known]} ${drawingFile(code, known)}`;
    });
    // The open views are checked with every bag's, in `loadDrawings`.
    const stray = rows.find(({ view, file }) => view !== "open" && !files.includes(`${view} ${file}`));
    if (stray) throw new Error(`${key}: ${stray.file} is not the ${stray.view} view of its drawing set, ${code}`);
    const { version, expanded, state } = rows[0] ?? {};
    return {
      slug: key,
      whole: true as const,
      ...(state && { state: true as const }),
      drawings: rows,
      // The bag's published sizes are not of a state.
      builds: state
        ? []
        : expanded
          ? builds.map(({ expandsTo }) => ({ dimensionsMm: expandsTo?.size?.mm ?? null }))
          : builds.filter((b) => (version ? version === b.slug : !claimed.has(b.slug))),
    };
  });
}

/**
 * The sizes of each product whose bags share a class (`product` in `measures.json`, one maker's), under the slug of every
 * one of them. Throws on a product of one bag, which is how a misspelt one shows too.
 */
export function productSizes(
  catalogue: readonly DrawnModel[],
  { folders, measures }: DrawingTables,
): Map<string, readonly SizedBag[]> {
  const products = new Map<string, { slug: string; product: string; at: string; bag: SizedBag }[]>();
  // The tables can name more bags than a catalogue of some of them has. The site's own build gives every bag.
  const partial = new Set<string>();
  for (const [slug, code] of Object.entries(folders)) {
    const { product, chosen } = measures[code] ?? {};
    if (!product) continue;
    const at = `drawings/${code}/sketch/measures.json: the "product" "${product}"`;
    if (slug.includes("#")) throw new Error(`${at} belongs in the bag's own set`);
    if (chosen?.class)
      throw new Error(`${at} gives the bag the class of its largest size, and "chosen" another: remove one`);
    const model = catalogue.find((each) => each.slug === slug);
    if (!model) {
      partial.add(product);
      continue;
    }
    const key = JSON.stringify([model.brand, product]);
    const bag = { sizes: (model.builds ?? []).map((build) => build.dimensionsMm), chosen };
    products.set(key, [...(products.get(key) ?? []), { slug, product, at, bag }]);
  }
  const shared = new Map<string, readonly SizedBag[]>();
  for (const sizes of products.values()) {
    const [first] = sizes;
    if (first && sizes.length === 1 && !partial.has(first.product))
      throw new Error(`${first.at} is on no other bag of its maker: check its spelling, or remove it`);
    const bags = sizes.map(({ bag }) => bag);
    for (const { slug } of sizes) shared.set(slug, bags);
  }
  return shared;
}

/** Throws unless a set showing its bag at `litres` is the bag's own, and its page can say so truthfully. */
function checkVolume(litres: number, key: string, { slug, drawings, builds }: DrawnModel): void {
  const at = `"volume" in measures.json, ${litres} L,`;
  const [only, ...others] = builds ?? [];
  // The sets of a bag with several versions go by those, and two full sets by the two volumes its sizes are of.
  if (key !== slug || others.length || drawings.some(({ expanded }) => expanded))
    throw new Error(`${at} is only for the own set of a bag with one version and no full set of it expanded`);
  const own = only?.capacityLitres;
  const [least, most] = [only?.compressesTo?.litres ?? own, only?.expandsTo?.litres ?? own];
  // The two checks below need the whole bag, which a catalogue of drawings alone doesn't give. The site's own build does.
  if (builds && !drawings.some(({ state }) => state))
    throw new Error(`${at} would never be shown: only a bag also drawn in another state captions its own set`);
  if (builds && (!least || !most || litres < least || litres > most))
    throw new Error(`${at} must be in the bag's published range, ${least ?? "none"} to ${most ?? "none"} L`);
  if (drawings.some(({ state }) => state === `${litres} L`)) throw new Error(`${at} is also that of another drawing`);
}

/**
 * A view as the page draws it, in the part `trim` of its committed frame `whole`: its body exactly as tall as its height
 * line, and where that body's base and middle stand in the part.
 */
function trimmedDrawing(src: string, whole: ViewBox, trim: ViewBox, body?: Body): Drawing {
  const [left, top] = [trim[0] - whole[0], trim[1] - whole[1]];
  const [, , width, height] = trim;
  const drawing: Drawing = { src, width, height, scale: height / (body ? body.bottom - body.top : whole[3]) };
  if (body) {
    drawing.below = Math.max(0, top + height - body.bottom);
    drawing.middle = body.middle - left;
  }
  return drawing;
}

/**
 * Reads, for every set in `folders`, the views the validated catalogue approves for it (`models[].drawings`: the site's
 * own drawings, `permission: own`) from the repository at `repo`, and returns each bag's drawing set (keyed by model
 * slug) and the cleaned files to emit, keyed by their site path. A view the catalogue does not list, a refused one
 * included, is never read, emitted or handed to a card, even when its file is on disk; a model without
 * approval for all its required views gets no set and no files (35 r8). Each view is sized by its body, as `measures`
 * has it. Throws, naming the file, on an approved drawing that is missing or unusable, or that is not the one measured.
 * The files are emitted as they are committed: the import tool prepared them (`tools/drawings/prepare.ts`), and one it did
 * not write stops the build.
 */
export function loadDrawings(
  repo: string,
  catalogue: readonly DrawnModel[],
  { folders, measures }: DrawingTables,
): {
  sets: Record<string, DrawingSet>;
  /** The sets of the bags' states, kept apart so that only a bag's own page can draw one. */
  states: Record<string, PageSet>;
  files: Map<string, string>;
  sources: string[];
  /** Each bag's sharing drawing, its three-quarter view or else its front, in its raw frame. */
  pictures: Map<string, string>;
} {
  const models = catalogue.flatMap((bag) => drawnSets(bag, folders).map((model) => ({ ...model, bag })));
  // Every set with measures must be a bag's, so no entry is silently never applied.
  const codes = new Set(Object.values(folders));
  for (const code of Object.keys(measures))
    if (!codes.has(code)) throw new Error(`drawings/${code}/sketch/measures.json: no bag's record names this set`);
  // Without its middles a set's width and depth lines would sit under the sketch, straps and all.
  for (const code of codes)
    if (!measures[code]) throw new Error(`drawings/${code}/sketch/measures.json: there is no such file`);
  const products = productSizes(catalogue, { folders, measures });
  const sets: Record<string, DrawingSet> = {};
  const states: Record<string, PageSet> = {};
  const pictures = new Map<string, string>();
  const files = new Map<string, string>();
  // Every drawing is read through the repository's guarded reader (35 r9); `sources` is what it read.
  const drawings = inputReader(repo, "drawings");
  const sources = drawings.files;
  for (const { slug, drawings } of models) {
    const extras = drawings.filter((d) => d.view === "packed" || d.view === "open");
    if (!extras.length) continue;
    const code = folders[slug];
    if (!code) throw new Error(`${slug}: no drawing set for ${extras[0]?.file}`);
    const packed = extras.some((d) => d.view === "packed");
    if ((packed && extras.length > 1) || extras.length > OPEN_VIEWS.length)
      throw new Error(`${slug}: unscaled drawings must be one packed or up to three open`);
    const expected = (packed ? ["packed" as const] : OPEN_VIEWS.slice(0, extras.length)).map((view) =>
      drawingFile(code, view),
    );
    for (const extra of extras) {
      const index = expected.indexOf(extra.file);
      if (index < 0) throw new Error(`${slug}: expected ${expected.join(" or ")}, got ${extra.file}`);
      expected.splice(index, 1);
    }
  }
  const approved = new Map(models.map((model) => [model.slug, model.drawings]));
  const sizes = new Map(models.map(({ slug, builds = [] }) => [slug, builds.map((build) => build.dimensionsMm)]));
  const bags = new Map(models.map(({ slug, bag }) => [slug, bag]));
  const whole = new Set(models.flatMap((model) => (model.whole ? [model.slug] : [])));
  const stateKeys = new Set(models.flatMap((model) => (model.state ? [model.slug] : [])));
  for (const [slug, code] of Object.entries(folders)) {
    const listed = approved.get(slug) ?? [];
    const isApproved = (view: CatalogueView) =>
      listed.some((d) => d.view === CATALOGUE_VIEW[view] && d.file === drawingFile(code, view));
    const measured = measures[code] ?? {};
    const absent = measured.none ?? [];
    const bag = bags.get(slug);
    const isState = stateKeys.has(slug);
    const lengthMm = isState ? measured.chosen?.length : undefined;
    if (isState && lengthMm === undefined)
      throw new Error(`${code}: a state of a bag needs its length as "chosen" in measures.json`);
    if (bag && bag.slug !== slug && !isState && measured.chosen)
      throw new Error(`${code}: "chosen" in measures.json belongs in the bag's own set, or a state's`);
    // The bag's own set chooses for all its sets, whichever its page opens on. A state follows its class, not its height.
    const chosen = measures[folders[bag?.slug ?? slug] ?? ""]?.chosen;
    if (approved.has(slug) && absent.includes("front") && !isState)
      throw new Error(`${code}: only a state of a bag may be a ¾ or a side alone`);
    const noSide = absent.includes("side");
    for (const view of absent)
      if (listed.some((d) => d.view === CATALOGUE_VIEW[view]))
        throw new Error(`${code}: ${view} view conflicts with "none" in measures.json`);
    // The export drops missing files. Distinguish that from an unapproved view without reading its contents.
    const required = (noSide ? [...VIEWS, ...EXTRA_VIEWS] : VIEWS).filter((view) => !absent.includes(view));
    if (approved.has(slug)) {
      for (const view of required) {
        if (
          !isApproved(view) &&
          !drawings
            .list(`${code}/sketch`)
            .some((entry) => entry.kind === "file" && entry.name === `${code}-sketch-${view}.svg`)
        )
          throw new Error(`${drawingFile(code, view)}: missing required drawing`);
      }
    }
    const isoBody = measured.iso?.length;
    const unmatched = (["front", "iso"] as const).find((view) => !isApproved(view));
    if (isoBody !== undefined && approved.has(slug) && unmatched)
      throw new Error(`${drawingFile(code, unmatched)}: a bag with a ¾ length needs its front and its ¾`);
    const refused = required.find((view) => !isApproved(view));
    if (refused && whole.has(slug))
      throw new Error(`${drawingFile(code, refused)}: a bag with several drawing sets needs each of them whole`);
    if (refused) continue;
    const sketches = drawings.list(`${code}/sketch`).flatMap(({ kind, name }) => (kind === "file" ? name : []));
    const rows = rowsFor(
      code,
      sketches.filter((name) => name.endsWith(".svg")),
      sketches.includes(PREPARED_ROWS)
        ? drawings.read(`${code}/sketch/${PREPARED_ROWS}`, MAX_DRAWING_BYTES)
        : undefined,
    );
    const set: Partial<DrawingSet> = {};
    const published = sizes.get(slug) ?? [];
    const approvedViews = ([...VIEWS, ...EXTRA_VIEWS, "packed"] as const)
      .filter(isApproved)
      .map((view) => ({ view, file: drawingFile(code, view) }));
    const interiors = listed.filter((d) => d.view === "open").map((d) => ({ ...d, view: "open" as const }));
    for (const item of [...approvedViews, ...interiors]) {
      const { view, file } = item;
      let text: string;
      try {
        text = readSvgFile(drawings, file.slice("drawings/".length), "drawing");
        const name = file.slice(`drawings/${code}/sketch/`.length);
        const row = rows[name] as PreparedRow;
        checkPrepared(text, row, name);
        const viewBox = row.frame;
        const [left, top, width, height] = viewBoxOf(text);
        const trim: ViewBox = [left / row.grid, top / row.grid, width / row.grid, height / row.grid];
        const isBody = view === "front" || view === "side" || view === "back";
        const body = isBody ? measured[view] : undefined;
        // A view is sized by its body, so one that was never measured has no size.
        if (isBody && !body) throw new Error(`the ${view} view has no measures in measures.json`);
        const [measure, mark] = [view === "iso" ? measured.iso : body, measureMark(row)];
        if (measure && measure.of !== mark)
          throw new Error(
            `the drawing is not the one that was measured: measure it again, then write ${mark} for its ${view} view ` +
              "in measures.json",
          );
        const src = drawingAddress(file, text);
        if (view === "open") {
          if (!item.label) throw new Error("missing open drawing label");
          set.open ??= [];
          set.open.push({ ...trimmedDrawing(src, viewBox, trim), label: item.label });
        } else if (view === "packed") set.packed = trimmedDrawing(src, viewBox, trim);
        else {
          if (body) checkBody(body, view, viewBox);
          set[view] = trimmedDrawing(src, viewBox, trim, body);
          if (view === (isApproved("iso") ? "iso" : "front")) pictures.set(src, inRawFrame(text, row));
        }
      } catch (error) {
        // The file and the reason only: no cause chain in a public build log (35 r9).
        throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
      }
      files.set(file, text);
    }
    try {
      // One class for the whole bag, from the size each version's page opens on: an expanded drawing shares its scale.
      const opening = (bag?.builds ?? []).map((build) => build.dimensionsMm);
      if (bag?.builds && chosen && !opening.some(Boolean))
        throw new Error(
          `${folders[bag.slug]}: "chosen" in measures.json has no effect while the bag publishes no size: remove it, or record the bag's dimensions`,
        );
      const limit = drawingClass({ sizes: opening, chosen }, products.get(bag?.slug ?? slug));
      if (limit) set.limit = limit;
      if (chosen?.length && !isState) set.drawnMm = chosen.length;
      if (lengthMm) set.lengthMm = lengthMm;
      if (measured.volume && bag) {
        checkVolume(measured.volume, slug, bag);
        set.litres = measured.volume;
      }
      if (published.some((size) => size && size.width > size.height)) checkBodyEdges(measured.front);
    } catch (error) {
      throw new Error(`${drawingFile(code, "front")}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (set.front) {
      const { left, right, top = 0, bottom = 0 } = measured.front ?? {};
      const isWide = left !== undefined && right !== undefined;
      if (isWide) set.front.aspect = (right - left) / (bottom - top);
      if (set.iso && isoBody !== undefined) {
        // A tall bag's body is as long as its published height; any other's length is its width in the drawing.
        if (!isWide && published.length && !published.some((size) => size && size.height >= size.width))
          throw new Error(
            `${drawingFile(code, "front")}: a bag with a ¾ length needs its body's left and right edges in measures.json`,
          );
        const most = Math.hypot(set.iso.width, set.iso.height);
        if (isoBody > most)
          throw new Error(
            `${drawingFile(code, "iso")}: its body, ${isoBody} long in measures.json, is longer than the drawing, ${Math.round(most)}`,
          );
        set.iso.body = isoBody;
      }
      const lying = measured.back?.upright ? measured.back : undefined;
      if (set.back && lying)
        try {
          // The bag's height says nothing of this view, so it is drawn as wide as the front.
          if (!isWide)
            throw new Error("a back drawn lying down needs the front's left and right edges in measures.json");
          // Only the versions that expand are drawn expanded.
          const sized = listed.some(({ expanded }) => expanded) ? "some" : "every";
          if (published.length && !published[sized](Boolean))
            throw new Error("its upright line is the bag's depth, and a version it draws publishes no size");
          checkBodyEdges(measured.front);
          checkBodyEdges(lying);
          const width = (lying.right ?? 0) - (lying.left ?? 0);
          set.back.scale = (set.back.height * (set.front.aspect ?? 1)) / width;
          set.back.upright = lying.upright;
        } catch (error) {
          throw new Error(`${drawingFile(code, "back")}: ${error instanceof Error ? error.message : String(error)}`);
        }
      const { front, side: profile, back, iso: perspective, ...extra } = set;
      const drawn: DrawingSet = {
        front,
        ...(profile && { side: profile }),
        ...(back && { back }),
        ...(perspective && { iso: perspective }),
        ...extra,
      };
      if (isState) {
        states[slug] = drawn;
        continue;
      }
      sets[slug] = drawn;
      try {
        // No list draws the expanded bag, and `pageScale` limits how wide its own page draws it.
        if (!listed.some(({ expanded }) => expanded)) checkDrawnSizes(drawn, published);
      } catch (error) {
        throw new Error(`${drawingFile(code, "front")}: ${error instanceof Error ? error.message : String(error)}`);
      }
    } else if (set.iso) {
      const { front: _front, side: _side, back: _back, iso, ...extra } = set;
      states[slug] = { iso, ...extra };
    } else if (set.side) {
      const { front: _front, side, back: _back, iso: _iso, ...extra } = set;
      states[slug] = { side, ...extra };
    }
  }
  for (const { slug, drawings: rows, builds = [], state, bag } of models) {
    const set = sets[slug];
    if (state || !set?.back?.upright) continue;
    // Every version counts as the one the page opens on, since any size of any set can lower the scale they share.
    const page = pageScale(
      models
        .filter((model) => model.bag === bag)
        .flatMap(({ slug, builds = [] }) =>
          (builds.length ? builds : [{ dimensionsMm: null }]).map((build) => ({
            set: sets[slug] ?? states[slug],
            builds: [build],
          })),
        ),
    );
    const places: [times: number, widest: number][] = [[page, PAGE_VIEW_WIDTH]];
    // No list draws the expanded bag.
    if (!rows.some(({ expanded }) => expanded)) places.push([1, LIST_VIEW_WIDTH]);
    for (const { dimensionsMm, converted } of builds) {
      if (!dimensionsMm?.depth) continue;
      const { depth } = dimensionsMm;
      const shortest = Math.min(
        ...places.map(
          ([times, widest]) =>
            (Math.round(depth * (drawnSize(set, dimensionsMm, times).pxPerMm ?? 0)) * PHONE_VIEW_WIDTH) / widest,
        ),
      );
      const label = formatCm(depth, converted?.dimensions ?? false);
      const needed = DEPTH_LABEL_PX[label.includes(".") ? "decimal" : "whole"];
      // The label would stretch its line past the depth it states.
      if (shortest < needed)
        throw new Error(
          `${drawingFile(folders[slug] ?? "", "back")}: a phone draws its ${label} depth ${Math.floor(shortest)} px long, under the ${needed} px its label needs: leave the back out`,
        );
    }
  }
  // Opening its zips makes a bag deeper and no taller, so an expanded side stands as tall as the bag's own. A state is one
  // where its side is its only view to scale, as `drawingsOf` in the export has it.
  for (const [key, state] of Object.entries(states)) {
    if (state.front || !state.side) continue;
    const slug = bags.get(key)?.slug ?? "";
    const own = sets[slug];
    if (!own?.side) throw new Error(`${folders[key]}: an expanded side needs the bag's own side beside it`);
    const size = sizes.get(slug)?.find(Boolean);
    if (!size) continue;
    const height = bodyMm(own, size);
    if (state.lengthMm !== Math.round(height))
      throw new Error(
        `${folders[key]}: the "length" in measures.json must be ${Math.round(height)}, the height in mm the bag's own side is drawn at`,
      );
    state.lengthMm = height;
  }
  return { sets, states, files, sources: [...sources], pictures };
}
