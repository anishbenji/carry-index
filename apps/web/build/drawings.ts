import { readFileSync } from "node:fs";
import type { DrawingSet } from "../src/drawings.ts";
import { DRAWINGS, drawingFile, VIEWS } from "../src/drawings.ts";

/** An XML namespace prefix an element name may carry (`<svg:script>` is still a script). */
const PREFIX = String.raw`(?:[\w.-]+:)?`;
const SCRIPTED = new RegExp(String.raw`<${PREFIX}(?:script|foreignObject)\b|\son[a-z]+\s*=`, "i");
const ANIMATION = new RegExp(String.raw`<${PREFIX}(?:animate\w*|set)\b`, "i");
const STYLE = new RegExp(String.raw`<${PREFIX}style\b[^>]*>([\s\S]*?)<\/${PREFIX}style\s*>`, "gi");
const XML_ENTITIES: Readonly<Record<string, string>> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };

/** The character a numeric reference or CSS escape names; U+FFFD for zero or anything past Unicode, as parsers do. */
const codePoint = (n: number): string => String.fromCodePoint(n > 0 && n <= 0x10ffff ? n : 0xfffd);

/** Text as an XML parser hands it on: character and predefined entity references decoded, CDATA marks dropped. */
function xmlText(raw: string): string {
  return raw
    .replace(/&#x([\da-f]+);/gi, (_, hex: string) => codePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => codePoint(Number(dec)))
    .replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) => XML_ENTITIES[name] ?? "")
    .replace(/<!\[CDATA\[|\]\]>/g, "");
}

/** Text as CSS reads it, after `xmlText`: comments dropped, escapes decoded. */
function cssText(raw: string): string {
  return xmlText(raw)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\\([\da-f]{1,6})\s?/gi, (_, hex: string) => codePoint(Number.parseInt(hex, 16)))
    .replace(/\\(.)/g, "$1");
}

/**
 * A committed sketch, made ready to ship as an `<img>`: the `<metadata>` element (a C2PA provenance manifest in most
 * of them) and its namespace are dropped, so nothing rides along that the page does not show. Throws unless what is
 * left is a plain drawing: an `<svg>` root with no script, event handler, foreign content, animation element,
 * stylesheet `@import` or reference to another file (a same-document `#id` reference, such as a pattern fill, is
 * allowed). (An `<img>` never runs an SVG's script; this keeps the shipped file plain anyway.)
 */
export function cleanDrawing(svg: string): string {
  const cleaned = svg.replace(/<metadata\b[\s\S]*?<\/metadata>/g, "").replace(/\s+xmlns:c2pa="[^"]*"/g, "");
  // References are looked for in the whole file as CSS would read it, so a style body, a style attribute and a
  // presentation attribute are all decoded (decoding text CSS never reads can only make the check stricter).
  const decoded = cssText(cleaned);
  const problem = !cleaned.startsWith("<svg")
    ? "it has no <svg> root"
    : SCRIPTED.test(cleaned)
      ? "it holds a script, an event handler or foreign content"
      : ANIMATION.test(cleaned)
        ? "it holds an animation element"
        : [...cleaned.matchAll(STYLE)].some((m) => /@import/i.test(cssText(m[1] ?? "")))
          ? "its stylesheet has an @import"
          : /\b(?:xlink:)?href\s*=\s*["'](?!#)/i.test(decoded) || /url\(\s*["']?(?!#)/i.test(decoded)
            ? "it references another file"
            : undefined;
  if (problem) throw new Error(`not a plain drawing: ${problem}`);
  return cleaned;
}

/** How many numbers each path command this build rewrites takes (M's extra pairs are implicit lines). */
const ARITY: Readonly<Record<string, number>> = { M: 2, L: 2, Q: 4, Z: 0 };
/** One command letter or one number, with the separators before it. */
const PATH_TOKEN = /[\s,]*(?:([A-Za-z])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?))/y;
/** A number this build can rewrite without rounding: whole, or with one decimal (the drawings' 0.1 precision). */
const TENTHS = /^-?(?:\d+(?:\.\d)?|\.\d)$/;

/** A whole number of tenths, written as short as SVG allows: `-.5`, `12`, `3.4`. */
function tenths(n: number): string {
  const size = Math.abs(n);
  const whole = Math.floor(size / 10);
  const digit = size % 10;
  const text = digit === 0 ? String(whole) : whole === 0 ? `.${digit}` : `${whole}.${digit}`;
  return n < 0 ? `-${text}` : text;
}

/** Path data split into commands, numbers in whole tenths, or undefined if `relativePathData` cannot rewrite it. */
function parsePathData(d: string): Array<{ letter: string; args: number[] }> | undefined {
  const commands: Array<{ letter: string; args: number[] }> = [];
  PATH_TOKEN.lastIndex = 0;
  let end = 0;
  for (let match = PATH_TOKEN.exec(d); match; match = PATH_TOKEN.exec(d)) {
    end = PATH_TOKEN.lastIndex;
    const [, letter, number] = match;
    if (letter !== undefined) {
      if (ARITY[letter] === undefined) return undefined;
      commands.push({ letter, args: [] });
    } else {
      const last = commands.at(-1);
      if (!last || number === undefined || !TENTHS.test(number)) return undefined;
      last.args.push(Math.round(Number(number) * 10));
    }
  }
  if (d.slice(end).trim() !== "" || commands[0]?.letter !== "M") return undefined;
  for (const { letter, args } of commands) {
    const arity = ARITY[letter] ?? 0;
    if (arity === 0 ? args.length > 0 : args.length === 0 || args.length % arity !== 0) return undefined;
  }
  return commands;
}

/**
 * The same path in relative commands (`m`, `l`, `q`, `z`), which are shorter because each step is small while the
 * drawings' absolute coordinates have four digits. Coordinates stay whole tenths, so every absolute point the
 * output describes is exactly the input's. Handles absolute M (with implicit lines), L, Q and Z with whole or
 * one-decimal numbers, which is all the committed drawings use; any other path data comes back unchanged.
 */
export function relativePathData(d: string): string {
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
    implicit = letter === "m" ? "l" : letter === "z" ? "" : letter;
  };
  let [x, y, startX, startY] = [0, 0, 0, 0];
  for (const { letter, args } of commands) {
    if (letter === "Z") {
      write("z", []);
      [x, y] = [startX, startY];
      continue;
    }
    const arity = ARITY[letter] ?? 2;
    for (let i = 0; i < args.length; i += arity) {
      const moveto = letter === "M" && i === 0;
      write(
        moveto ? "m" : letter === "Q" ? "q" : "l",
        args.slice(i, i + arity).map((v, k) => v - (k % 2 === 0 ? x : y)),
      );
      x = args[i + arity - 2] ?? x;
      y = args[i + arity - 1] ?? y;
      if (moveto) [startX, startY] = [x, y];
    }
  }
  return out;
}

/** The drawing with every `<path>`'s data rewritten by `relativePathData`; nothing else changes. */
export function compactDrawing(svg: string): string {
  return svg.replace(/<path\b[^>]*>/g, (tag) =>
    tag.replace(/(\sd\s*=\s*")([^"]*)"/, (_, before: string, d: string) => `${before}${relativePathData(d)}"`),
  );
}

/** The width and height of the root element's viewBox, for the `<img>` size (no layout shift). */
export function viewBoxSize(svg: string): { width: number; height: number } {
  const match = /<svg\b[^>]*\sviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(svg);
  if (!match?.[1] || !match[2]) throw new Error("drawing has no viewBox");
  return { width: Number(match[1]), height: Number(match[2]) };
}

/**
 * Reads the front and side views of every mapped bag from the repository at `repo` and returns each bag's drawing
 * set (keyed by model slug) and the cleaned files to emit, keyed by their site path. Throws, naming the file, on a
 * missing or unusable drawing.
 */
export function loadDrawings(repo: string): {
  sets: Record<string, DrawingSet>;
  files: Map<string, string>;
  sources: string[];
} {
  const sets: Record<string, DrawingSet> = {};
  const files = new Map<string, string>();
  const sources: string[] = [];
  for (const [slug, code] of Object.entries(DRAWINGS)) {
    const set: Partial<DrawingSet> = {};
    for (const view of VIEWS) {
      const file = drawingFile(code, view);
      const source = `${repo.replace(/\/?$/, "/")}${file}`;
      let text: string;
      try {
        text = compactDrawing(cleanDrawing(readFileSync(source, "utf8")));
        set[view] = { src: `/${file}`, ...viewBoxSize(text) };
      } catch (error) {
        throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
      files.set(file, text);
      sources.push(source);
    }
    if (set.front && set.side) sets[slug] = { front: set.front, side: set.side };
  }
  return { sets, files, sources };
}
