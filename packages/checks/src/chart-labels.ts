/**
 * Round reference values on charts (site audit 0.18, F-3): every reference value a reader sees on a chart (gridlines,
 * tick labels and density lines) is a round number in the unit shown, never a value converted from the other unit and
 * printed with its decimals. This reads a built page as the reader gets it, so it catches a converted value whatever
 * code drew the chart, future charts included.
 *
 * Every `<text>` inside an inline `<svg>` counts as a reference label, except data labels (`DATA_LABEL_CLASSES`, the
 * model names beside the dots). One that shows a decimal number with a unit fails; the exception is a pound tick at an
 * exact quarter pound on the pouches page or an exact half pound elsewhere. So is a half litre in the caption of a broken
 * axis, which is a step of the axis and never a converted value.
 */

/** Classes that mark a chart's data labels (a mark's name), which are not reference values. */
export const DATA_LABEL_CLASSES: readonly string[] = ["lbl"];

/**
 * A decimal number followed by a unit, as a whole word: the shape of a converted reference value. The unit must not run
 * on into another letter, so "v2.0 Layout" and "1.5 gsm" are not units, while "2.2 lbs" and "1.5 grams" are.
 */
export const CONVERTED_VALUE = /\d+\.\d+\s*(g\/L|L\/lb|L|kg|lbs?|grams?|g|oz)(?![A-Za-z])/;

/** Whether the whole label is a pound tick on this page’s weight scale. */
const isPoundTick = (label: string, file?: string): boolean => {
  const pounds = /^(\d+\.\d+) ?lb$/.exec(label)?.[1];
  return pounds !== undefined && Number.isInteger(Number(pounds) * (file === "pouches.html" ? 4 : 2));
};

/** Whether the whole label says what a broken axis leaves out, between whole or half litres. */
const isOmission = (label: string): boolean => /^\d+(?:\.5)?–\d+(?:\.5)? L omitted$/.test(label);

export interface ChartLabelFinding {
  /** The label as the page shows it, whitespace collapsed. */
  label: string;
  /** The part of it that looks converted. */
  match: string;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** HTML's other named space entities, each read as a plain space too. */
const SPACE_ENTITY = /^(?:ensp|emsp|numsp|puncsp|thinsp|hairsp|(?:VeryThin|Thin|Medium|NonBreaking)Space)$/i;

/** A character reference's character, or the reference as written when it names no Unicode code point. */
const fromCode = (whole: string, code: number): string =>
  code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;

const decode = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref.startsWith("#x") || ref.startsWith("#X")) return fromCode(whole, Number.parseInt(ref.slice(2), 16));
    if (ref.startsWith("#")) return fromCode(whole, Number.parseInt(ref.slice(1), 10));
    return SPACE_ENTITY.test(ref) ? " " : (ENTITIES[ref.toLowerCase()] ?? whole);
  });

const classesOf = (attributes: string): string[] =>
  (
    /\sclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i
      .exec(attributes)
      ?.slice(1)
      .find((v) => v !== undefined) ?? ""
  )
    .split(/\s+/)
    .filter(Boolean);

const isAsciiSpace = (ch: string): boolean => ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f";

/** Lowercases ASCII A–Z while preserving UTF-16 indices (unlike `toLowerCase()`, which expands e.g. U+0130). */
const asciiLower = (text: string): string => {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : text.charAt(i);
  }
  return out;
};

/** Index of the closing `>` of a `</title...>` tag at or after `from`, or -1 when none follows. */
const findTitleClose = (lower: string, from: number): number => {
  let pos = lower.indexOf("</title", from);
  while (pos !== -1) {
    let end = pos + 7;
    while (end < lower.length && isAsciiSpace(lower.charAt(end))) end++;
    if (lower.charAt(end) === ">") return end;
    pos = lower.indexOf("</title", pos + 7);
  }
  return -1;
};

/**
 * Visible text inside an SVG `<text>` element: skips `<title>...</title>` tooltip spans and strips other markup tags
 * (such as nested `<tspan>`s) in one linear pass.
 */
const visibleLabelText = (inner: string): string => {
  const lower = asciiLower(inner);
  let out = "";
  let inTag = false;
  let hasTitleClose = true;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner.charAt(i);
    if (!inTag && ch === "<") {
      if (hasTitleClose && lower.startsWith("<title", i)) {
        const next = lower.charAt(i + 6);
        if (next === ">" || next === "/" || isAsciiSpace(next)) {
          const openEnd = lower.indexOf(">", i + 6);
          if (openEnd !== -1 && inner.charAt(openEnd - 1) !== "/") {
            const closeEnd = findTitleClose(lower, openEnd + 1);
            if (closeEnd !== -1) {
              i = closeEnd;
              continue;
            }
            hasTitleClose = false;
          }
        }
      }
      inTag = true;
      continue;
    }
    if (inTag) {
      if (ch === ">") inTag = false;
      continue;
    }
    out += ch;
  }
  return out;
};

/** Every reference label inside the page's inline SVGs that shows a converted value, in page order. */
export function chartReferenceLabelFindings(html: string, file?: string): ChartLabelFinding[] {
  const findings: ChartLabelFinding[] = [];
  for (const svg of html.matchAll(/<svg\b[^>]*>([\s\S]*?)<\/svg\s*>/gi)) {
    for (const text of (svg[1] ?? "").matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text\s*>/gi)) {
      if (classesOf(text[1] ?? "").some((name) => DATA_LABEL_CLASSES.includes(name))) continue;
      // A `<title>` is a tooltip, not the drawn label; nested `<tspan>`s are part of it. Entities are decoded before
      // spaces are collapsed, so an encoded narrow space ("&#8239;") reads as the raw one does.
      const label = decode(visibleLabelText(text[2] ?? ""))
        .replace(/\s+/g, " ")
        .trim();
      const match = CONVERTED_VALUE.exec(label);
      if (match === null || isPoundTick(label, file) || isOmission(label)) continue;
      findings.push({ label, match: match[0] });
    }
  }
  return findings;
}
