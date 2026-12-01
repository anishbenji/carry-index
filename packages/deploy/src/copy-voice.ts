import { decodeNamedReferences } from "./named-refs.ts";
import type { Problem } from "./problems.ts";
import { byCodeUnit, readWalkedFile, walkTree } from "./walk.ts";

/**
 * `copy-voice`: reader copy states what is, never how it was found, chosen or checked (site audit 0.16, AGENTS.md
 * "Reader copy states what is"). Reads the built pages as a reader gets them, so page code, data and fabric notes
 * are all covered. Each pattern is matched case-insensitively after typographic apostrophes and quotes are folded.
 * When a review finds a new phrasing, add it here.
 */
export const COPY_VOICE_PATTERNS: readonly RegExp[] = [
  /\bleft out\b/i,
  /\bleaving (?:it|them|this) out\b/i,
  /\b(?:I|we) (?:couldn't|could not|didn't|did not|haven't|have not|can't|cannot) (?:find|found|confirm|open|see|locate)\w*/i,
  /\bthat I could (?:reach|open|find)\b/i,
  /\bI (?:can'?t|cannot) (?:be sure|tell)\b/i,
  /\bI found (?:no|nothing|none)\b/i,
  /\b(?:when|as of when) I checked\b/i,
  /\bmy (?:search|research)\b/i,
  /\bnot exhaustive\b/i,
  /\btreat (?:that|this) as "?not found/i,
  /\bmy call\b/i,
  /\bas I get to\b/i,
  /\bI'll add\b/i,
  /\bno sign that\b/i,
  /\b(?:we|I) (?:looked|searched) (?:for|everywhere)\b/i,
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:reviews|reviewers|owners|sources)(?: and owners)? agree/i,
  // Voice review r4: a table's selection rationale, agreement claimed for the cited sources, the page's own sourcing.
  /\bso only\b[^.!?\n]{1,60}\bis shown\b/i,
  /\b(?:maker opinion|sources?|evidence) cited here (?:is|are) consistent\b/i,
  /\b(?:the )?(?:numbers|figures|specs) on this page come from\b/i,
  // Gate r4: how the sources were checked ("I opened each one on 23 Oct 2026").
  /\bI (?:opened|read|visited|checked) (?:each|every|all)\b/i,
  // The house date form is "23 Oct 2026": a full month name marks copy written outside it (May is the same in both).
  /\b\d{1,2} (?:January|February|March|April|June|July|August|September|October|November|December) \d{4}\b/i,
];

export interface VoiceFinding {
  /** The matched words, as the page shows them (apostrophes and quotes folded). */
  phrase: string;
  /** The sentence the phrase sits in, so the fix is obvious. */
  sentence: string;
}

/**
 * Elements whose text never reaches the reader as page copy. Their content is jumped over to the closing tag, never
 * read as markup, so a `<!--` or `<a` inside a script cannot hide the rest of the page. `noscript` is read: readers
 * without scripts see it.
 */
const SKIPPED = new Set(["script", "style", "template"]);

/** Elements that start a new line of text: a phrase is never read across two of them. */
const BLOCKS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "body",
  "br",
  "button",
  "caption",
  "dd",
  "desc",
  "details",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "head",
  "header",
  "hr",
  "html",
  "label",
  "legend",
  "li",
  "main",
  "nav",
  "ol",
  "option",
  "p",
  "pre",
  "section",
  "select",
  "summary",
  "table",
  "td",
  "text",
  "th",
  "title",
  "tr",
  "ul",
]);

/** Attributes whose values readers meet (read aloud, shown on hover, in an empty field, or when an image fails). */
const READ_ATTRIBUTES = ["aria-label", "title", "alt", "placeholder"] as const;

/** Meta tags whose content readers meet: the description in search results and in a shared link's preview. */
const READ_META = new Set(["description", "og:description"]);

/** Marks a block boundary while the text is collected; a newline in the markup is only white space. */
const BREAK = "\u0000";

const TOKEN = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

/** One attribute: its name, then an optional value, double-quoted, single-quoted or bare (HTML's attribute syntax). */
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** A tag's attributes by lower-case name, the first of a repeated name winning as in HTML; a bare attribute is "". */
function attributes(attrs: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const match of attrs.matchAll(ATTRIBUTE)) {
    const name = (match[1] ?? "").toLowerCase();
    if (name !== "" && !out.has(name)) out.set(name, match[2] ?? match[3] ?? match[4] ?? "");
  }
  return out;
}

/**
 * The renderer's mark on a link whose text is a quoted citation title: another publisher's words (a review's or a
 * video's title, a source's name and title), shown as published.
 */
export const CITATION_MARK = "data-cite";

/**
 * Only a quoted citation title is exempt: an outbound link (`href` starting `http:` or `https:`) that the renderer
 * marked with `data-cite`. Its text is skipped; its attributes are the site's words and are read. Every other link,
 * outbound ones included, is read like any other text, as are the site's own words beside citations.
 */
function isCitation(name: string, attrs: ReadonlyMap<string, string>): boolean {
  return name === "a" && attrs.has(CITATION_MARK) && /^\s*https?:/i.test(attrs.get("href") ?? "");
}

/** The attribute values a reader meets on this element, and the page description. */
function attributeText(name: string, attrs: ReadonlyMap<string, string>): string[] {
  const values: string[] = [];
  if (name === "meta") {
    const key = (attrs.get("name") ?? attrs.get("property") ?? "").toLowerCase();
    if (READ_META.has(key)) values.push(attrs.get("content") ?? "");
  }
  for (const key of READ_ATTRIBUTES) {
    const value = attrs.get(key);
    if (value !== undefined) values.push(value);
  }
  return values.filter((value) => value.trim() !== "");
}

const NUMERIC = /&#(?:[xX]([0-9A-Fa-f]{1,6})|([0-9]{1,7}));/g;

function decodeReferences(text: string): string {
  const numeric = text.replace(NUMERIC, (whole, hex: string | undefined, dec: string | undefined) => {
    const code = hex === undefined ? Number(dec) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
  return decodeNamedReferences(numeric).replace(/&(?:lsquo|rsquo|ldquo|rdquo);/g, (ref) =>
    ref === "&lsquo;" || ref === "&rsquo;" ? "'" : '"',
  );
}

/** Typographic apostrophes and quotes read as their plain forms. */
function fold(text: string): string {
  return text.replace(/[‘’ʼ′]/g, "'").replace(/[“”″]/g, '"');
}

/** Text as a reader gets it: references decoded, quotes folded, white space collapsed, one line per block. */
function lines(raw: string): string[] {
  return fold(decodeReferences(raw))
    .split(BREAK)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "");
}

/** A page's reader text, and whether the whole page was read (see `readPage`). */
interface PageText {
  text: string;
  /** False when the page ends inside a comment, a skipped element or an exempt link: the rest went unread. */
  complete: boolean;
}

/**
 * The page's text as a reader gets it, one line per block, with tags, comments, scripts and styles removed, character
 * references decoded and apostrophes and quotes folded. The text of marked citation links is dropped (`isCitation`).
 * The values of `aria-label`, `title`, `alt` and `placeholder` and the meta and `og:` descriptions follow the body
 * text, one line each, collected apart from it so they never split a visible sentence. A page that ends inside a
 * comment, a script, style or template, or a citation link is not complete.
 */
function readPage(html: string): PageText {
  const parts: string[] = [];
  const attributeLines: string[] = [];
  let exempt: { name: string; depth: number } | null = null;
  let last = 0;
  const token = new RegExp(TOKEN.source, "g");
  for (let match = token.exec(html); match !== null; match = token.exec(html)) {
    if (exempt === null) parts.push(html.slice(last, match.index));
    last = match.index + match[0].length;
    const [whole, slash, rawName, rawAttrs = ""] = match;
    if (rawName === undefined) {
      if (whole.startsWith("<!--") && !whole.endsWith("-->")) return { text: "", complete: false };
      continue;
    }
    const name = rawName.toLowerCase();
    const closing = slash === "/";
    const attrs = closing ? new Map<string, string>() : attributes(rawAttrs);
    if (!closing) attributeLines.push(...attributeText(name, attrs));
    if (exempt !== null) {
      if (name === exempt.name && !whole.endsWith("/>")) exempt.depth += closing ? -1 : 1;
      if (exempt.depth === 0) {
        exempt = null;
        parts.push(" ");
      }
      continue;
    }
    if (!closing && SKIPPED.has(name)) {
      const end = new RegExp(`</${name}(?=[\\s/>])[^>]*>`, "gi");
      end.lastIndex = last;
      const close = end.exec(html);
      if (close === null) return { text: "", complete: false };
      last = close.index + close[0].length;
      token.lastIndex = last;
      continue;
    }
    if (!closing && isCitation(name, attrs)) {
      exempt = { name, depth: 1 };
      continue;
    }
    if (BLOCKS.has(name)) parts.push(BREAK);
  }
  if (exempt !== null) return { text: "", complete: false };
  parts.push(html.slice(last));
  const text = [...lines(parts.join("")), ...lines(attributeLines.join(BREAK))].join("\n");
  return { text, complete: true };
}

/** The page's text as a reader gets it (see `readPage`); empty for a page that is not complete. */
export function readerText(html: string): string {
  return readPage(html).text;
}

/**
 * Where each sentence of `line` ends: the index just past each stop (`.`, `!` or `?` before white space or the line's
 * end), then the line's length. Found once per line, so every excerpt costs a binary search, not a rescan.
 */
function sentenceEnds(line: string): number[] {
  const ends: number[] = [];
  for (const stop of line.matchAll(/[.!?](?=\s|$)/g)) ends.push(stop.index + 1);
  if (ends.at(-1) !== line.length) ends.push(line.length);
  return ends;
}

/** The index of the sentence holding `at`: the first whose end lies past it. */
function sentenceAt(ends: readonly number[], at: number): number {
  let low = 0;
  let high = ends.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((ends[mid] ?? 0) > at) high = mid;
    else low = mid + 1;
  }
  return low;
}

/**
 * Every research or selection phrase in a built page's reader text, one per sentence (the first phrase in it), in page
 * order, and whether it read the page.
 */
function voiceOfPage(html: string): { findings: VoiceFinding[]; complete: boolean } {
  const { text, complete } = readPage(html);
  const findings: VoiceFinding[] = [];
  for (const line of text.split("\n")) {
    const hits: { at: number; phrase: string }[] = [];
    for (const pattern of COPY_VOICE_PATTERNS) {
      for (const match of line.matchAll(new RegExp(pattern.source, "gi")))
        hits.push({ at: match.index, phrase: match[0] });
    }
    if (hits.length === 0) continue;
    const ends = sentenceEnds(line);
    const seen = new Set<number>();
    for (const hit of hits.sort((a, b) => a.at - b.at)) {
      const index = sentenceAt(ends, hit.at);
      if (seen.has(index)) continue;
      seen.add(index);
      const sentence = line.slice(index === 0 ? 0 : (ends[index - 1] ?? 0), ends[index]).trim();
      findings.push({ phrase: hit.phrase, sentence });
    }
  }
  return { findings, complete };
}

/** Every research or selection phrase in a built page's reader text, one per sentence (none for an incomplete page). */
export function findProcessVoice(html: string): VoiceFinding[] {
  return voiceOfPage(html).findings;
}

/** Whether a page's reader text has any research or selection phrase: the gate's form, which stops at the first. */
export function hasProcessVoice(html: string): boolean {
  return hasProcessVoiceText(readPage(html).text);
}

function hasProcessVoiceText(text: string): boolean {
  return text.split("\n").some((line) => COPY_VOICE_PATTERNS.some((pattern) => pattern.test(line)));
}

export interface SiteVoice {
  /** How many `.html` pages were read: a caller refuses a scan that read none. */
  pages: number;
  findings: (VoiceFinding & { file: string })[];
  /**
   * Built pages that could not be read (a link or special file), or that end inside a comment, a skipped element or
   * a citation link: a caller fails on any, as they went unchecked.
   */
  unread: string[];
}

/** Each built page under `siteDir` in path order, with its text, or `undefined` for one that could not be read. */
function* builtPages(siteDir: string): Generator<{ path: string; html: string | undefined }> {
  const entries = walkTree(siteDir).filter((e) => e.path.endsWith(".html"));
  for (const entry of entries.sort((a, b) => byCodeUnit(a.path, b.path))) {
    // A link, hard link or special file named like a page is not read here (the seal refuses it): it went unchecked.
    const bytes = entry.kind === "file" ? readWalkedFile(entry) : undefined;
    yield { path: entry.path, html: bytes ? new TextDecoder().decode(bytes) : undefined };
  }
}

/** Every built page under `siteDir`, by its path, sorted, with each sentence found. For local runs. */
export function scanSiteVoice(siteDir: string): SiteVoice {
  let pages = 0;
  const findings: SiteVoice["findings"] = [];
  const unread: string[] = [];
  for (const { path, html } of builtPages(siteDir)) {
    if (html === undefined) {
      unread.push(path);
      continue;
    }
    pages += 1;
    const voice = voiceOfPage(html);
    if (!voice.complete) unread.push(path);
    for (const finding of voice.findings) findings.push({ file: path, ...finding });
  }
  return { pages, findings, unread };
}

/**
 * The pages that fail, without their text: each page is read once and stops at its first phrase. For the gate and CI,
 * whose logs are public: a caller prints these paths only through its own opaque references, or counts them.
 */
export function siteVoiceFailures(siteDir: string): { pages: number; failing: string[]; unread: string[] } {
  let pages = 0;
  const failing: string[] = [];
  const unread: string[] = [];
  for (const { path, html } of builtPages(siteDir)) {
    if (html === undefined) {
      unread.push(path);
      continue;
    }
    pages += 1;
    const read = readPage(html);
    if (!read.complete) unread.push(path);
    else if (hasProcessVoiceText(read.text)) failing.push(path);
  }
  return { pages, failing, unread };
}

/** The gate's form: one `copy-voice` problem per page with a finding. Pages are public, but the gate logs only paths. */
export function copyVoiceProblems(siteDir: string): Problem[] {
  const scan = siteVoiceFailures(siteDir);
  const files = new Set([...scan.failing, ...scan.unread]);
  return [...files].sort(byCodeUnit).map((path): Problem => ({ path, rule: "copy-voice" }));
}
