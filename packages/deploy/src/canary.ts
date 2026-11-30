import { decodeNamedReferences } from "./named-refs.ts";
import type { Problem, Rule } from "./problems.ts";
import { byCodeUnit, readWalkedFile, walkTree } from "./walk.ts";

/** Must never appear in anything deployed. Public by design: knowing it helps no one. */
export const CANARY_MARKER = "CJ-CANARY-";

/** Planted in fields the site renders, so a fixture build proves the scan can see rendered data. */
export const PUBLIC_MARKER = "CJ-PUBLIC-";

export interface ScanOptions {
  /** Fixture builds only: fail unless `PUBLIC_MARKER` appears somewhere in the folder. */
  requirePublicMarker?: boolean;
}

/**
 * Check 2 on a folder (a sealed bundle's `site/`, or a fixture build): every file is searched for `CANARY_MARKER`
 * plain, JSON-escaped, URL-encoded, as HTML entities and in base64; plus two heuristic scans, email shapes and local
 * path prefixes (`/Users/`, `/home/`, `C:\Users\`). Problems name the path and rule only. Sorted by path.
 */
export async function scanBundle(dir: string, options: ScanOptions = {}): Promise<Problem[]> {
  const problems: Problem[] = [];
  let sawPublicMarker = false;
  for (const entry of walkTree(dir)) {
    if (entry.kind === "symlink") problems.push({ path: entry.path, rule: "symlink" });
    else if (entry.kind === "hardlink") problems.push({ path: entry.path, rule: "hard-link" });
    else if (entry.kind === "special") problems.push({ path: entry.path, rule: "special-file" });
    else {
      const bytes = readWalkedFile(entry);
      if (!bytes) {
        problems.push({ path: entry.path, rule: "special-file" });
        continue;
      }
      const text = new TextDecoder().decode(bytes);
      // A page or a drawing is also read as it is shown: tags removed and the text around them joined, so markup
      // inside an address or a marker (`<wbr>`, `<span>`) cannot hide it (sol security r4, S6-6); and again with the
      // white space between tags dropped first, so text split across adjacent labels (`<text>` on separate lines, in
      // an `.svg` or drawn inline in a page) is read whole (35 r14, P2). Each is read two ways, as markup with a stray
      // `<` would be by the scan (`textOf`) and by a browser (`textAsParsed`, 35 r15 Claude, P2), and a reading the
      // same as another is decoded once. The raw scan stays.
      const forms = MARKUP.test(entry.path) ? [...decodedForms(text), ...markupForms(text)] : decodedForms(text);
      // The path is the public URL: it gets the canary and email scans too (sol security r4, S6-7).
      const pathRules = hits(decodedForms(entry.path)).filter((rule) => rule === "canary" || rule === "email");
      for (const rule of new Set([...hits(forms), ...pathRules])) problems.push({ path: entry.path, rule });
      sawPublicMarker ||= forms.some((form) => form.includes(PUBLIC_MARKER));
    }
  }
  if (options.requirePublicMarker && !sawPublicMarker) problems.push({ path: ".", rule: "public-marker-missing" });
  return problems.sort((a, b) => byCodeUnit(a.path, b.path) || byCodeUnit(a.rule, b.rule));
}

/** The files read as markup as well as raw: pages and SVG drawings. */
const MARKUP = /\.(?:html|svg)$/;

/** The decoded forms of a page or drawing read as text, each distinct reading once. */
function markupForms(markup: string): string[] {
  const joined = markup.replace(/>\s+</g, "><");
  // A CDATA section reads differently in HTML, in SVG and as a scan that drops it (35 r18): all three when there is
  // one, and only the first otherwise, as the three are then the same. When `<style` or `<script` appears, also add
  // the `html` reading without raw-text skipping so `<style/>` in SVG or `<style>` in `<title>` never drops text
  // before a later `</style>` (35 r18 Claude, P2).
  const cdata: readonly CdataReading[] = markup.includes("<![CDATA[") ? ["html", "svg", "dropped"] : ["html"];
  const parsed = cdata.flatMap((reading) => [
    textAsParsed(markup, reading, reading === "html"),
    textAsParsed(joined, reading, reading === "html"),
  ]);
  if (/<(?:style|script)[\t\n\f\r />]/i.test(markup)) {
    parsed.push(textAsParsed(markup, "html", false), textAsParsed(joined, "html", false));
  }
  const readings = new Set([textOf(markup), textOf(joined), ...parsed, textByAngle(markup), textByAngle(joined)]);
  return [...readings].flatMap(decodedForms);
}

/**
 * How `textAsParsed` reads `<![CDATA[…]]>`: as HTML does outside SVG, a bogus comment to the next `>` (and a
 * `<style>` or `<script>` body is raw text); as SVG does, a section whose text is kept; or dropped whole, the reading
 * before 35 r18, kept so the text on each side of a section is still read joined.
 */
type CdataReading = "html" | "svg" | "dropped";

/**
 * Removes every `<…>` span up to its first `>`, ignoring quotes, in one O(n) forward pass (35 r16 Claude, P2).
 * Catches markers split by bogus comments (`</ a="x>`), malformed `=`/`"` placement (`<b ="x>`, `<a x=y="z>`),
 * or quotes inside comments without ever rescanning past an unclosed `<`.
 */
function textByAngle(markup: string): string {
  let out = "";
  let copied = 0;
  let open = markup.indexOf("<");
  while (open !== -1) {
    const close = markup.indexOf(">", open + 1);
    if (close === -1) break;
    out += markup.slice(copied, open);
    copied = close + 1;
    open = markup.indexOf("<", copied);
  }
  return out + markup.slice(copied);
}

/**
 * The text with every tag removed and the text around it joined, in one pass over the markup (35 r15, P2). A tag runs
 * from `<` to the next `>`, its quoted attribute values (`aria-label="a > b"`) skipped whole. A `<` that meets
 * another `<` before its `>`, in a quoted value or not (an SVG attribute may not hold one), is not a tag: it is kept
 * as text and the scan goes on from that next `<`, so nothing is read twice and the text after a stray `<` is still
 * read. A `<` with no `>` after it is kept as text with the rest of the file.
 */
function textOf(markup: string): string {
  let out = "";
  let copied = 0;
  let open = markup.indexOf("<");
  while (open !== -1) {
    const end = tagEnd(markup, open);
    if (end.close !== undefined) {
      out += markup.slice(copied, open);
      copied = end.close + 1;
      open = markup.indexOf("<", copied);
    } else open = end.next;
  }
  return out + markup.slice(copied);
}

/**
 * Where the tag opened by the `<` at `open` ends: `close`, the index of its `>`; or `next`, the index of a `<` met
 * first (-1 when the markup ends first). Reads each character after `open` at most once.
 */
function tagEnd(markup: string, open: number): { close: number; next?: never } | { close?: never; next: number } {
  for (let i = open + 1; i < markup.length; i++) {
    const c = markup[i];
    if (c === ">") return { close: i };
    if (c === "<") return { next: i };
    if (c === '"' || c === "'") {
      i++;
      while (i < markup.length && markup[i] !== c && markup[i] !== "<") i++;
      if (markup[i] === "<") return { next: i };
    }
  }
  return { next: -1 };
}

/**
 * The text as a browser reads it: every tag removed and the text around it joined, in one forward pass over the markup
 * (35 r15 Claude, P2). As in an HTML or SVG parser, a `<` opens a tag only before a letter, `/`, `!` or `?`; any other
 * `<` (`5 < 6`) is text. A tag runs to the first `>` outside a quoted value, and a `<` inside it (`<x<y>`,
 * `<wbr x <b>`) is part of it. A quote opens a value only straight after `=` (white space between allowed), so the
 * `'` in `title=it's` is a plain character, and the value (`title="a<b"`, `aria-label="a > b"`) runs to its matching
 * quote. A quote that never closes is a plain character, and the tag ends at the next `>`. When no `>` ends a tag,
 * the rest of the file is kept as text.
 *
 * A comment ends as HTML ends one (35 r18): `<!-->` and `<!--->` at once, else at the first `-->` or `--!>`. A CDATA
 * section is read as `cdata` says. In the `html` reading a `<style>` or `<script>` body is raw text, skipped to its
 * end tag (any case, then white space, `/` or `>`) so a `<!--` or `<` in it cannot throw off the rest; one with no end
 * tag is read as markup. The scan never moves back, and each search for `<`, `>`, a quote, a comment's or section's
 * end or a raw-text end tag starts past where the last one of its kind ended, so every character is read a fixed
 * number of times.
 */
function textAsParsed(markup: string, cdata: CdataReading, rawText = cdata === "html"): string {
  let out = "";
  let copied = 0;
  let from = 0;
  // The first `>` after the current tag's `<`, kept across tags; -1 once none is left.
  let nextGt = 0;
  // For each quote character, the last place it was found; -1 once none is left.
  const nextQuote = { '"': 0, "'": 0 };
  // The last place each comment end, the CDATA end and each raw-text end tag was found; -1 once none is left.
  const ends = { "-->": 0, "--!>": 0, "]]>": 0 };
  const rawEnds = { style: 0, script: 0 };
  const after = (key: keyof typeof ends, at: number): number => {
    if (ends[key] !== -1 && ends[key] < at) ends[key] = markup.indexOf(key, at);
    return ends[key];
  };
  for (;;) {
    const open = markup.indexOf("<", from);
    if (open === -1) break;
    if (!TAG_START.test(markup.charAt(open + 1))) {
      from = open + 1;
      continue;
    }
    if (markup.startsWith("<!--", open)) {
      const end = commentEnd(markup, open, after);
      if (end === -1) break;
      out += markup.slice(copied, open);
      copied = from = end;
      continue;
    }
    if (cdata !== "html" && markup.startsWith("<![CDATA[", open)) {
      const end = after("]]>", open + 9);
      if (end === -1) break;
      out += markup.slice(copied, open) + (cdata === "svg" ? markup.slice(open + 9, end) : "");
      copied = from = end + 3;
      continue;
    }
    if (nextGt !== -1 && nextGt <= open) nextGt = markup.indexOf(">", open + 1);
    if (nextGt === -1) break;
    const second = markup.charAt(open + 1);
    const bogus = second === "?" || second === "!" || (second === "/" && !/[A-Za-z]/.test(markup.charAt(open + 2)));
    let close = bogus ? nextGt : tagClose(markup, open, nextQuote);
    if (close === -1) break;
    const raw = rawText && !bogus ? rawTextName(markup, open) : undefined;
    if (raw !== undefined) {
      const endTag = rawTextEnd(markup, raw, close + 1, rawEnds);
      if (endTag !== -1) {
        close = tagClose(markup, endTag, nextQuote);
        if (close === -1) break;
      }
    }
    out += markup.slice(copied, open);
    copied = from = close + 1;
  }
  return out + markup.slice(copied);
}

/**
 * Where the comment opened by the `<!--` at `open` ends (the index after it), or -1 when the markup ends first:
 * `<!-->` and `<!--->` end at once, as in HTML; any other at the first `-->` or `--!>` after its `<!--`.
 */
function commentEnd(markup: string, open: number, after: (key: "-->" | "--!>", at: number) => number): number {
  if (markup.charAt(open + 4) === ">") return open + 5;
  if (markup.startsWith("->", open + 4)) return open + 6;
  const dashes = after("-->", open + 4);
  const bang = after("--!>", open + 4);
  if (dashes === -1) return bang === -1 ? -1 : bang + 4;
  return bang === -1 || dashes < bang ? dashes + 3 : bang + 4;
}

/** The element whose body HTML reads as raw text, when the start tag at `open` is one: `style` or `script`. */
function rawTextName(markup: string, open: number): "style" | "script" | undefined {
  for (const name of ["style", "script"] as const) {
    const next = markup.charAt(open + 1 + name.length);
    if (markup.slice(open + 1, open + 1 + name.length).toLowerCase() === name && RAW_TEXT_NAME_END.has(next)) {
      return name;
    }
  }
  return undefined;
}

/** What may follow a raw-text element's name in its start or end tag: ASCII white space, `/` or `>`. */
const RAW_TEXT_NAME_END = new Set(["\t", "\n", "\f", "\r", " ", "/", ">"]);

const RAW_TEXT_END = { style: /<\/style[\t\n\f\r />]/gi, script: /<\/script[\t\n\f\r />]/gi };

/**
 * The index of the `<` of the first `</style` or `</script` end tag (as `name` says) at or after `at`, or -1 when there
 * is none; `found` carries each name's last-found place across calls, so the markup is searched once per name.
 */
function rawTextEnd(markup: string, name: "style" | "script", at: number, found: Record<"style" | "script", number>) {
  if (found[name] !== -1 && found[name] < at) {
    const pattern = RAW_TEXT_END[name];
    pattern.lastIndex = at;
    found[name] = pattern.exec(markup)?.index ?? -1;
  }
  return found[name];
}

/** What may follow a `<` that opens a tag: a letter (an element), `/` (an end tag), `!` or `?` (a declaration). */
const TAG_START = /^[A-Za-z/!?]$/;

/** The white space HTML allows between an attribute's `=` and its value. */
const ASCII_SPACE = new Set(["\t", "\n", "\f", "\r", " "]);

/**
 * The index of the `>` that ends the tag opened by the `<` at `open`, or -1 when the markup ends first. Tracks HTML's
 * tag-name, attribute-name, before-value and unquoted-value states explicitly (35 Sol r5, P2) so `=` inside a tag name
 * (`<a="z>`), at an attribute start (`<b ="x>`), or inside an unquoted value (`<a x=y="z>`) never opens a quoted value.
 * Reads each character after `open` at most once; `nextQuote` carries each quote's last-found place across calls.
 */
function tagClose(markup: string, open: number, nextQuote: { '"': number; "'": number }): number {
  let state: "name" | "space" | "attr" | "after-attr" | "before-value" | "unquoted" = "name";
  const start = open + (markup.charAt(open + 1) === "/" ? 2 : 1);
  for (let i = start; i < markup.length; i++) {
    const c = markup.charAt(i);
    if (c === ">") return i;
    if (state === "before-value") {
      if (ASCII_SPACE.has(c)) continue;
      if (c === '"' || c === "'") {
        if (nextQuote[c] !== -1 && nextQuote[c] <= i) nextQuote[c] = markup.indexOf(c, i + 1);
        state = "space";
        // A value that closes is skipped whole; one that never does leaves its quote as a plain character.
        if (nextQuote[c] !== -1) i = nextQuote[c];
        continue;
      }
      state = "unquoted";
      continue;
    }
    if (state === "unquoted") {
      if (ASCII_SPACE.has(c)) state = "space";
      continue;
    }
    if (ASCII_SPACE.has(c)) {
      if (state === "name") state = "space";
      else if (state === "attr") state = "after-attr";
      continue;
    }
    if (c === "/") {
      state = "space";
      continue;
    }
    if (state === "name") continue;
    if (state === "space") {
      // `=` at attribute start (`<b ="x>`) becomes the attribute name per HTML spec, not an equals before a value.
      state = "attr";
      continue;
    }
    if (c === "=") state = "before-value";
    else if (state === "after-attr") state = "attr";
  }
  return -1;
}

/** How many rounds of decoding to apply, so a marker encoded twice (an entity inside a URL) is still found. */
const DECODE_ROUNDS = 3;

/**
 * The text as stored, then repeatedly with JSON and JavaScript escapes, percent-encoding and numeric HTML entities
 * decoded. Each decoder leaves what it does not recognise unchanged.
 */
function decodedForms(text: string): string[] {
  const forms = [text];
  let current = text;
  for (let round = 0; round < DECODE_ROUNDS; round++) {
    const next = decodeEntities(decodePercent(decodeEscapes(current)));
    if (next === current) break;
    forms.push(next);
    current = next;
  }
  return forms;
}

const fromCode = (code: number): string => (code <= 0x10ffff ? String.fromCodePoint(code) : "");

// Leading zeros are allowed in every numeric form, as HTML and JavaScript allow them (Neon N3).
function decodeEscapes(text: string): string {
  return text
    .replace(/\\u\{0*([0-9a-fA-F]{1,6})\}/g, (_m, hex: string) => fromCode(Number.parseInt(hex, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex: string) => fromCode(Number.parseInt(hex, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_m, hex: string) => fromCode(Number.parseInt(hex, 16)))
    .replace(/\\\//g, "/");
}

function decodePercent(text: string): string {
  return text.replace(/%([0-9a-fA-F]{2})/g, (_m, hex: string) => fromCode(Number.parseInt(hex, 16)));
}

function decodeEntities(text: string): string {
  return decodeNamedReferences(text)
    .replace(/&#[xX]0*([0-9a-fA-F]{1,6});?/g, (_m, hex: string) => fromCode(Number.parseInt(hex, 16)))
    .replace(/&#0*([0-9]{1,7});?/g, (_m, dec: string) => fromCode(Number.parseInt(dec, 10)));
}

/**
 * The parts of the canary's base64 encoding that do not depend on what comes before it, for each of the three
 * byte alignments, in the standard and the URL-safe alphabet. A character is kept only when all six of its bits
 * come from the marker.
 */
const CANARY_BASE64: readonly string[] = [0, 1, 2].flatMap((offset) => {
  const encoded = btoa("\0".repeat(offset) + CANARY_MARKER);
  const first = Math.ceil((offset * 8) / 6);
  const last = Math.floor(((offset + CANARY_MARKER.length) * 8) / 6);
  const stable = encoded.slice(first, last);
  return [stable, stable.replaceAll("+", "-").replaceAll("/", "_")];
});

/**
 * An address shape. Every part is bounded at its RFC 5321 length (local part 64, label 63, at most ten labels), so
 * the match is linear in the input. A domain may start with a digit (`163.com`), but then its last label must not be
 * a file extension, so `icon@2x.png` and `sprite@3x.webp` are not hits; `pkg@1.2.3` has no alphabetic last label.
 */
const EMAIL =
  /[A-Za-z0-9._%+-]{1,64}@([A-Za-z0-9])[A-Za-z0-9-]{0,62}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.([A-Za-z]{2,63})(?![A-Za-z0-9-])/g;
const FILE_EXTENSIONS = new Set(
  "avif bmp css gif htm html ico jpeg jpg js json map mjs mp3 mp4 pdf png svg txt wasm webm webp woff woff2 xml".split(
    " ",
  ),
);

function hasEmail(text: string): boolean {
  if (!text.includes("@")) return false;
  for (const match of text.matchAll(EMAIL)) {
    const [, first, last] = match;
    if (first && /[A-Za-z]/.test(first)) return true;
    if (last && !FILE_EXTENSIONS.has(last.toLowerCase())) return true;
  }
  return false;
}
/**
 * A macOS or Linux home folder, or a Windows one with single or JSON-doubled backslashes. The Unix prefixes must
 * not follow a word character, dot or hyphen, so a web address such as `example.com/home/` is not a hit while
 * `file:///Users/` is.
 */
const LOCAL_PATH = /(?<![\w.-])\/(?:Users|home)\/[^/\s]|\b[A-Za-z]:\\{1,2}Users\\{1,2}/;

/** The rules a file's text breaks, each at most once. */
function hits(forms: readonly string[]): Rule[] {
  const found: Rule[] = [];
  const canary = CANARY_MARKER.toLowerCase();
  if (forms.some((f) => f.toLowerCase().includes(canary) || CANARY_BASE64.some((b) => f.includes(b)))) {
    found.push("canary");
  }
  if (forms.some(hasEmail)) found.push("email");
  if (forms.some((f) => LOCAL_PATH.test(f))) found.push("local-path");
  return found;
}
