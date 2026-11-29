import { readFileSync } from "node:fs";
import type { DrawingSet } from "../src/drawings.ts";
import { DRAWINGS, drawingFile, VIEWS } from "../src/drawings.ts";

/**
 * A committed sketch, made ready to ship as an `<img>`: the `<metadata>` element (a C2PA provenance manifest in most
 * of them) and its namespace are dropped, so nothing rides along that the page does not show. Throws unless what is
 * left is a plain drawing: an `<svg>` root with no script, event handler, foreign content or reference to another
 * file (a same-document `#id` reference, such as a pattern fill, is allowed). (An `<img>` never runs an SVG's script; this keeps the shipped file plain anyway.)
 */
export function cleanDrawing(svg: string): string {
  const cleaned = svg.replace(/<metadata\b[\s\S]*?<\/metadata>/g, "").replace(/\s+xmlns:c2pa="[^"]*"/g, "");
  const problem = !cleaned.startsWith("<svg")
    ? "it has no <svg> root"
    : /<script\b|<foreignObject\b|\son[a-z]+\s*=/i.test(cleaned)
      ? "it holds a script, an event handler or foreign content"
      : /\b(?:xlink:)?href\s*=\s*["'](?!#)/i.test(cleaned) || /url\(\s*["']?(?!#)/i.test(cleaned)
        ? "it references another file"
        : undefined;
  if (problem) throw new Error(`not a plain drawing: ${problem}`);
  return cleaned;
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
        text = cleanDrawing(readFileSync(source, "utf8"));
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
