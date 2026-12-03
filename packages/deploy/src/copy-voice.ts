import { decodeNamedReferences } from "./named-refs.ts";
import type { Problem } from "./problems.ts";
import { MAX_FILE_BYTES, MAX_SITE_BYTES, MAX_SITE_FILES } from "./seal.ts";
import type { WalkEntry } from "./walk.ts";
import { byCodeUnit, readWalkedEntry, WalkLimitExceeded, walkTree } from "./walk.ts";

/**
 * `copy-voice`: reader copy states what is, never how it was found, chosen or checked (site audit 0.16, AGENTS.md
 * "Reader copy states what is"). Reads the built pages as a reader gets them, so page code, data and fabric notes
 * are all covered. Each pattern is matched case-insensitively after typographic apostrophes and quotes are folded.
 * When a review finds a new phrasing, add it here with a new id. An id is fixed once given: a report names the rule by
 * it, never by the page's words (security review r5). Keep each pattern linear: no unbounded quantifier (`*`, `+`,
 * `{n,}`) beyond the two the rules use now, as the scan's step counts assume (`VoiceSteps`); a test enforces it.
 */
export const COPY_VOICE_RULES: readonly { id: string; pattern: RegExp }[] = [
  { id: "left-out", pattern: /\bleft out\b/i },
  { id: "leaving-out", pattern: /\bleaving (?:it|them|this) out\b/i },
  {
    id: "could-not-find",
    pattern:
      /\b(?:I|we) (?:couldn't|could not|didn't|did not|haven't|have not|can't|cannot) (?:find|found|confirm|open|see|locate)\w*/i,
  },
  { id: "that-i-could", pattern: /\bthat I could (?:reach|open|find)\b/i },
  { id: "cannot-be-sure", pattern: /\bI (?:can'?t|cannot) (?:be sure|tell)\b/i },
  { id: "found-none", pattern: /\bI found (?:no|nothing|none)\b/i },
  { id: "when-i-checked", pattern: /\b(?:when|as of when) I checked\b/i },
  { id: "my-search", pattern: /\bmy (?:search|research)\b/i },
  { id: "not-exhaustive", pattern: /\bnot exhaustive\b/i },
  { id: "treat-as-not-found", pattern: /\btreat (?:that|this) as "?not found/i },
  { id: "my-call", pattern: /\bmy call\b/i },
  { id: "as-i-get-to", pattern: /\bas I get to\b/i },
  { id: "ill-add", pattern: /\b(?:I'll|I will|we'll|we will) add\b/i },
  {
    id: "goes-in",
    pattern:
      /\b(?:it|they) (?:will )?go(?:es)? in(?:to (?:the|this) (?:chart|table|list|page|site))?(?=[.!?;]|$)|\bwill be added\b/i,
  },
  { id: "no-sign-that", pattern: /\bno sign that\b/i },
  { id: "looked-for", pattern: /\b(?:we|I) (?:looked|searched) (?:for|everywhere)\b/i },
  {
    id: "sources-agree",
    pattern:
      /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:(?:owner )?reviews?|reviewers|owners|sources)(?: and owners)? agree/i,
  },
  // Voice review r4: a table's selection rationale, agreement claimed for the cited sources, the page's own sourcing.
  { id: "only-shown", pattern: /\bso only\b[^.!?\n]{1,60}\bis shown\b/i },
  { id: "cited-consistent", pattern: /\b(?:maker opinion|sources?|evidence) cited here (?:is|are) consistent\b/i },
  { id: "page-sources", pattern: /\b(?:the )?(?:numbers|figures|specs) on this page come from\b/i },
  // Gate r4: how the sources were checked ("I opened each one on 23 Oct 2026").
  { id: "opened-each", pattern: /\bI (?:opened|read|visited|checked) (?:each|every|all)\b/i },
  // The house date form is "23 Oct 2026": a full month name marks copy written outside it (May is the same in both).
  {
    id: "full-month-date",
    pattern: /\b\d{1,2} (?:January|February|March|April|June|July|August|September|October|November|December) \d{4}\b/i,
  },
];

/** The rules' patterns, in rule order. */
export const COPY_VOICE_PATTERNS: readonly RegExp[] = COPY_VOICE_RULES.map((rule) => rule.pattern);

export interface VoiceFinding {
  /** The id of the rule that matched (`COPY_VOICE_RULES`). */
  rule: string;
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

/** The end tag of each skipped element: its name in any case, then white space, `/` or `>`. */
const SKIPPED_END: Readonly<Record<string, RegExp>> = Object.fromEntries(
  [...SKIPPED].map((name) => [name, new RegExp(`</${name}(?=[\\s/>])`, "gi")]),
);

/** One token of markup found at a `<`, or why the `<` opens none. */
type Token =
  /** A `<` that opens no tag (`5 < 6`, `</ x>`): it is text, and the search goes on from the next character. */
  | { kind: "text" }
  /** A tag, comment or declaration that the page ends inside (no `>`, `-->` or closing quote after it). */
  | { kind: "incomplete" }
  /** A comment or declaration, which holds no reader text; `end` is the index just past it. */
  | { kind: "other"; end: number }
  /** A start or end tag; `end` is the index just past its `>`. */
  | { kind: "tag"; end: number; closing: boolean; name: string; rawAttrs: string; selfClosing: boolean };

/** What a page's reading has examined so far: each character it compared, so a test can bound the work. */
interface Meter {
  steps: number;
}

/** The index of `needle` at or after `at` in `html`, or -1; the characters searched are added to `meter`. */
function find(html: string, needle: string, at: number, meter: Meter): number {
  const found = html.indexOf(needle, at);
  meter.steps += (found === -1 ? html.length : found) - at + 1;
  return found;
}

const NAME_START = /[A-Za-z]/;
const NAME_CHAR = /[A-Za-z0-9-]/;

/**
 * The token at the `<` at `open`. A comment runs to its first `-->` and a declaration (`<!…`) to its first `>`. A tag
 * is `<`, an optional `/`, a name (a letter, then letters, digits and `-`), then everything to the first `>` outside a
 * quoted value: any quote in a tag opens a value that runs to the same quote. Reads forward only and stops at the
 * first `>`, `-->` or quote it needs, so it never examines a character past where the token ends; when the page ends
 * first, the token is incomplete and the reading stops there (security review r5, P2: the regular expression this
 * replaced retried from every later `<`, so a tail of unterminated tag starts took time quadratic in its length).
 */
function tokenAt(html: string, open: number, meter: Meter): Token {
  if (html.startsWith("<!--", open)) {
    const close = find(html, "-->", open + 4, meter);
    return close === -1 ? { kind: "incomplete" } : { kind: "other", end: close + 3 };
  }
  if (html.charAt(open + 1) === "!") {
    const close = find(html, ">", open + 2, meter);
    return close === -1 ? { kind: "incomplete" } : { kind: "other", end: close + 1 };
  }
  const closing = html.charAt(open + 1) === "/";
  const nameStart = open + (closing ? 2 : 1);
  if (!NAME_START.test(html.charAt(nameStart))) return { kind: "text" };
  let i = nameStart + 1;
  while (i < html.length && NAME_CHAR.test(html.charAt(i))) i++;
  meter.steps += i - nameStart;
  const name = html.slice(nameStart, i).toLowerCase();
  const attrsStart = i;
  for (; i < html.length; i++) {
    meter.steps += 1;
    const c = html.charAt(i);
    if (c === ">") {
      const rawAttrs = html.slice(attrsStart, i);
      return { kind: "tag", end: i + 1, closing, name, rawAttrs, selfClosing: rawAttrs.endsWith("/") };
    }
    if (c === '"' || c === "'") {
      const quote = find(html, c, i + 1, meter);
      if (quote === -1) return { kind: "incomplete" };
      i = quote;
    }
  }
  return { kind: "incomplete" };
}

/**
 * Where the skipped element `name` whose start tag ended at `at` ends: the index just past its end tag's `>`, or -1 when
 * the page ends first. Searches forward once for the end tag and once for its `>`.
 */
function skippedEnd(html: string, name: string, at: number, meter: Meter): number {
  const pattern = SKIPPED_END[name];
  if (pattern === undefined) return -1;
  pattern.lastIndex = at;
  const tag = pattern.exec(html)?.index ?? -1;
  meter.steps += (tag === -1 ? html.length : tag) - at + 1;
  if (tag === -1) return -1;
  const close = find(html, ">", tag + 2 + name.length, meter);
  return close === -1 ? -1 : close + 1;
}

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
  /**
   * False when the page ends inside a tag, a comment, a declaration, a skipped element or an exempt link: the rest
   * went unread.
   */
  complete: boolean;
}

const INCOMPLETE: PageText = { text: "", complete: false };

/**
 * The page's text as a reader gets it, one line per block, with tags, comments, scripts and styles removed, character
 * references decoded and apostrophes and quotes folded. The text of marked citation links is dropped (`isCitation`).
 * The values of `aria-label`, `title`, `alt` and `placeholder` and the meta and `og:` descriptions follow the body
 * text, one line each, collected apart from it so they never split a visible sentence. A page that ends inside a tag,
 * a comment or declaration, a script, style or template, or a citation link is not complete.
 *
 * One forward pass (security review r5, P2): each search for a `<`, a token's end or a skipped element's end tag starts
 * where the last one ended, so every character is examined a bounded number of times (`readingSteps`).
 */
function readPage(html: string, meter: Meter = { steps: 0 }): PageText {
  const parts: string[] = [];
  const attributeLines: string[] = [];
  let exempt: { name: string; depth: number } | null = null;
  // The end of the last token, where the text not yet copied starts; and where the search for the next `<` starts.
  let last = 0;
  let from = 0;
  for (let open = find(html, "<", from, meter); open !== -1; open = find(html, "<", from, meter)) {
    const token = tokenAt(html, open, meter);
    if (token.kind === "incomplete") return INCOMPLETE;
    if (token.kind === "text") {
      from = open + 1;
      continue;
    }
    if (exempt === null) parts.push(html.slice(last, open));
    last = from = token.end;
    if (token.kind === "other") continue;
    const { name, closing } = token;
    meter.steps += token.rawAttrs.length;
    const attrs = closing ? new Map<string, string>() : attributes(token.rawAttrs);
    if (!closing) attributeLines.push(...attributeText(name, attrs));
    if (exempt !== null) {
      if (name === exempt.name && !token.selfClosing) exempt.depth += closing ? -1 : 1;
      if (exempt.depth === 0) {
        exempt = null;
        parts.push(" ");
      }
      continue;
    }
    if (!closing && SKIPPED.has(name)) {
      const end = skippedEnd(html, name, last, meter);
      if (end === -1) return INCOMPLETE;
      last = from = end;
      continue;
    }
    if (!closing && isCitation(name, attrs)) {
      exempt = { name, depth: 1 };
      continue;
    }
    if (BLOCKS.has(name)) parts.push(BREAK);
  }
  if (exempt !== null) return INCOMPLETE;
  parts.push(html.slice(last));
  const text = [...lines(parts.join("")), ...lines(attributeLines.join(BREAK))].join("\n");
  return { text, complete: true };
}

/** The page's text as a reader gets it (see `readPage`); empty for a page that is not complete. */
export function readerText(html: string): string {
  return readPage(html).text;
}

/**
 * How many characters reading `html` examined: the work bound that tests hold the reader to, as a count rather than a
 * time (security review r5, P2). It counts the tokenizer's searches and scans, not the phrase matching after it.
 */
export function readingSteps(html: string): number {
  const meter = { steps: 0 };
  readPage(html, meter);
  return meter.steps;
}

/**
 * The work of one phrase scan, as counts rather than times, so a test can bound it on a busy machine (security review
 * P2): `reading` is the characters the reader examined (`readingSteps`); `matching` is the start positions the phrase
 * patterns were tried at, plus the characters and steps spent finding each finding's sentence.
 *
 * The counts bound the scanner's own loops, and they bound the whole scan only while every rule pattern is linear: a
 * pattern that backtracks along the line (an unbounded `.*` or `[^…]*` followed by more pattern) costs the regular
 * expression engine time quadratic in the line's length that no count sees. The `COPY_VOICE_RULES` test in
 * `packages/checks/test/copy-voice.test.ts` refuses any unbounded quantifier but the two linear ones the rules use now,
 * and a CPU-time ceiling there catches what the counts miss.
 */
export interface VoiceSteps {
  reading: number;
  matching: number;
}

/**
 * Where each sentence of `line` ends: the index just past each stop (`.`, `!` or `?` before white space or the line's
 * end), then the line's length. Found once per line, so every excerpt costs a binary search, not a rescan.
 */
function sentenceEnds(line: string, meter: Meter): number[] {
  meter.steps += line.length + 1;
  const ends: number[] = [];
  for (const stop of line.matchAll(/[.!?](?=\s|$)/g)) ends.push(stop.index + 1);
  if (ends.at(-1) !== line.length) ends.push(line.length);
  return ends;
}

/** The index of the sentence holding `at`: the first whose end lies past it. */
function sentenceAt(ends: readonly number[], at: number, meter: Meter): number {
  let low = 0;
  let high = ends.length - 1;
  while (low < high) {
    meter.steps += 1;
    const mid = (low + high) >> 1;
    if ((ends[mid] ?? 0) > at) high = mid;
    else low = mid + 1;
  }
  return low;
}

/**
 * Every research or selection phrase in a built page's reader text, one per sentence (the first phrase in it), in page
 * order, and whether it read the page. The work is added to `reading` and `matching` (`VoiceSteps`).
 */
function voiceOfPage(
  html: string,
  reading: Meter = { steps: 0 },
  matching: Meter = { steps: 0 },
): { findings: VoiceFinding[]; complete: boolean } {
  const { text, complete } = readPage(html, reading);
  const findings: VoiceFinding[] = [];
  for (const line of text.split("\n")) {
    const hits: { at: number; rule: string; phrase: string }[] = [];
    for (const { id, pattern } of COPY_VOICE_RULES) {
      matching.steps += line.length + 1;
      for (const match of line.matchAll(new RegExp(pattern.source, "gi")))
        hits.push({ at: match.index, rule: id, phrase: match[0] });
    }
    if (hits.length === 0) continue;
    const ends = sentenceEnds(line, matching);
    const seen = new Set<number>();
    hits.sort((a, b) => {
      matching.steps += 1;
      return a.at - b.at;
    });
    for (const hit of hits) {
      const index = sentenceAt(ends, hit.at, matching);
      if (seen.has(index)) continue;
      seen.add(index);
      const start = index === 0 ? 0 : (ends[index - 1] ?? 0);
      const end = ends[index] ?? line.length;
      matching.steps += end - start;
      findings.push({ rule: hit.rule, phrase: hit.phrase, sentence: line.slice(start, end).trim() });
    }
  }
  return { findings, complete };
}

/** Every research or selection phrase in a built page's reader text, one per sentence (none for an incomplete page). */
export function findProcessVoice(html: string): VoiceFinding[] {
  return voiceOfPage(html).findings;
}

/** The work `findProcessVoice` does on `html` (`VoiceSteps`): the bound that tests hold it to. */
export function findingSteps(html: string): VoiceSteps {
  const reading = { steps: 0 };
  const matching = { steps: 0 };
  voiceOfPage(html, reading, matching);
  return { reading: reading.steps, matching: matching.steps };
}

/** Whether a page's reader text has any research or selection phrase: the gate's form, which stops at the first. */
export function hasProcessVoice(html: string): boolean {
  return hasProcessVoiceText(readPage(html).text);
}

/** The work `hasProcessVoice` does on `html` (`VoiceSteps`): the bound that tests hold it to. */
export function gateSteps(html: string): VoiceSteps {
  const reading = { steps: 0 };
  const matching = { steps: 0 };
  hasProcessVoiceText(readPage(html, reading).text, matching);
  return { reading: reading.steps, matching: matching.steps };
}

/**
 * Whether any line of `text` holds a phrase: stops at the first line and pattern that match, and each pattern stops at
 * its first match, so the positions it was tried at are added to `meter` up to there.
 */
function hasProcessVoiceText(text: string, meter: Meter = { steps: 0 }): boolean {
  return text.split("\n").some((line) =>
    COPY_VOICE_PATTERNS.some((pattern) => {
      const at = line.search(pattern);
      meter.steps += (at === -1 ? line.length : at) + 1;
      return at !== -1;
    }),
  );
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

export interface SiteVoiceLimits {
  /** Lower the entry-count limit (tests); never raises it above `MAX_SITE_FILES`. */
  maxFiles?: number;
  /** Lower the per-file size limit (tests); never raises it above `MAX_FILE_BYTES`. */
  maxFileBytes?: number;
  /** Lower the total-size limit (tests); never raises it above `MAX_SITE_BYTES`. */
  maxTotalBytes?: number;
}

/**
 * Each built page under `siteDir` in path order, with its text, or `undefined` for one that could not be read.
 * Enforces the seal's entry-count, per-file and total-byte caps before allocating buffers so the standalone scanner
 * cannot be exhausted by an oversized build tree (security-sol P2).
 */
export function* builtPages(
  siteDir: string,
  limits: SiteVoiceLimits = {},
): Generator<{ path: string; html: string | undefined }> {
  const maxFiles = Math.min(limits.maxFiles ?? MAX_SITE_FILES, MAX_SITE_FILES);
  const maxFileBytes = Math.min(limits.maxFileBytes ?? MAX_FILE_BYTES, MAX_FILE_BYTES);
  const maxTotalBytes = Math.min(limits.maxTotalBytes ?? MAX_SITE_BYTES, MAX_SITE_BYTES);
  let entries: WalkEntry[];
  try {
    entries = walkTree(siteDir, {}, { maxEntries: maxFiles });
  } catch (error) {
    if (error instanceof WalkLimitExceeded) {
      yield { path: ".", html: undefined };
      return;
    }
    throw error;
  }
  const [root] = entries;
  if (entries.length === 1 && root?.path === "." && root.kind !== "file") {
    yield { path: ".", html: undefined };
    return;
  }
  const files = entries.filter((e) => e.kind === "file");
  if (files.length > maxFiles || files.reduce((n, f) => n + f.stat.size, 0) > maxTotalBytes) {
    yield { path: ".", html: undefined };
    return;
  }
  let total = 0;
  const htmlEntries = entries.filter((e) => e.path.endsWith(".html")).sort((a, b) => byCodeUnit(a.path, b.path));
  for (const entry of htmlEntries) {
    // A link, hard link or special file named like a page is not read here (the seal refuses it): it went unchecked.
    if (entry.kind !== "file") {
      yield { path: entry.path, html: undefined };
      continue;
    }
    const budget = Math.min(maxFileBytes, maxTotalBytes - total);
    if (entry.stat.size > budget) {
      yield { path: entry.path, html: undefined };
      continue;
    }
    const read = readWalkedEntry(entry, budget);
    if (!read.ok) {
      yield { path: entry.path, html: undefined };
      continue;
    }
    total += read.bytes.length;
    yield { path: entry.path, html: new TextDecoder().decode(read.bytes) };
  }
}

/** Every built page under `siteDir`, by its path, sorted, with each sentence found. For local runs. */
export function scanSiteVoice(siteDir: string, limits?: SiteVoiceLimits): SiteVoice {
  let pages = 0;
  const findings: SiteVoice["findings"] = [];
  const unread: string[] = [];
  for (const { path, html } of builtPages(siteDir, limits)) {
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
export function siteVoiceFailures(
  siteDir: string,
  limits?: SiteVoiceLimits,
): { pages: number; failing: string[]; unread: string[] } {
  let pages = 0;
  const failing: string[] = [];
  const unread: string[] = [];
  for (const { path, html } of builtPages(siteDir, limits)) {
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
