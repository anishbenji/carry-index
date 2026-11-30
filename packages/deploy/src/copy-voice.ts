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

function attribute(attrs: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(attrs);
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : undefined;
}

/**
 * Text inside source and citation links is other people's words (a review's title, a video's name), so it is exempt
 * by element: an outbound link (`href` starting `http:` or `https:`), with its attributes. The site's own words beside
 * those links, in the reference lists included, are read like any other text, as are links inside the site.
 */
function isCitation(name: string, attrs: string): boolean {
  return name === "a" && /^\s*https?:/i.test(attribute(attrs, "href") ?? "");
}

/** The attribute values a reader meets on this element, and the page description, each as a line of its own. */
function attributeText(name: string, attrs: string): string[] {
  const values: string[] = [];
  if (name === "meta") {
    const key = (attribute(attrs, "name") ?? attribute(attrs, "property") ?? "").toLowerCase();
    if (READ_META.has(key)) values.push(attribute(attrs, "content") ?? "");
  }
  for (const key of READ_ATTRIBUTES) {
    const value = attribute(attrs, key);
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

/** A page's reader text, and whether the whole page was read (see `readPage`). */
interface PageText {
  text: string;
  /** False when the page ends inside a comment, a skipped element or an exempt link: the rest went unread. */
  complete: boolean;
}

/**
 * The page's text as a reader gets it, one line per block, with tags, comments, scripts and styles removed, character
 * references decoded and apostrophes and quotes folded. Outbound citation links are dropped (`isCitation`); the
 * values of `aria-label`, `title`, `alt` and `placeholder` and the meta and `og:` descriptions are read as lines of
 * their own. A page that ends inside a comment, a script, style or template, or an outbound link is not complete.
 */
function readPage(html: string): PageText {
  const parts: string[] = [];
  let exempt: { name: string; depth: number } | null = null;
  let last = 0;
  const token = new RegExp(TOKEN.source, "g");
  for (let match = token.exec(html); match !== null; match = token.exec(html)) {
    if (exempt === null) parts.push(html.slice(last, match.index));
    last = match.index + match[0].length;
    const [whole, slash, rawName, attrs = ""] = match;
    if (rawName === undefined) {
      if (whole.startsWith("<!--") && !whole.endsWith("-->")) return { text: "", complete: false };
      continue;
    }
    const name = rawName.toLowerCase();
    const closing = slash === "/";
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
    if (!closing) for (const value of attributeText(name, attrs)) parts.push(BREAK, value, BREAK);
  }
  if (exempt !== null) return { text: "", complete: false };
  parts.push(html.slice(last));
  const text = fold(decodeReferences(parts.join("")))
    .split(BREAK)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "")
    .join("\n");
  return { text, complete: true };
}

/** The page's text as a reader gets it (see `readPage`); empty for a page that is not complete. */
export function readerText(html: string): string {
  return readPage(html).text;
}

/** The sentence around `start`..`end` in `line`: from the end of the previous sentence to the next stop. */
function sentenceAround(line: string, start: number, end: number): string {
  let from = 0;
  for (const stop of line.slice(0, start).matchAll(/[.!?]\s/g)) from = stop.index + stop[0].length;
  const next = /[.!?](?=\s|$)/.exec(line.slice(end));
  const to = next === null ? line.length : end + next.index + 1;
  return line.slice(from, to).trim();
}

/** Every research or selection phrase in a built page's reader text, in page order, and whether it read the page. */
function voiceOfPage(html: string): { findings: VoiceFinding[]; complete: boolean } {
  const { text, complete } = readPage(html);
  const findings: { at: number; line: number; finding: VoiceFinding }[] = [];
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    for (const pattern of COPY_VOICE_PATTERNS) {
      const global = new RegExp(pattern.source, "gi");
      for (const match of line.matchAll(global)) {
        const phrase = match[0];
        const sentence = sentenceAround(line, match.index, match.index + phrase.length);
        findings.push({ at: match.index, line: index, finding: { phrase, sentence } });
      }
    }
  });
  return { findings: findings.sort((a, b) => a.line - b.line || a.at - b.at).map((f) => f.finding), complete };
}

/** Every research or selection phrase in a built page's reader text, in page order (none for an incomplete page). */
export function findProcessVoice(html: string): VoiceFinding[] {
  return voiceOfPage(html).findings;
}

export interface SiteVoice {
  /** How many `.html` pages were read: a caller refuses a scan that read none. */
  pages: number;
  findings: (VoiceFinding & { file: string })[];
  /**
   * Built pages that could not be read (a link or special file), or that end inside a comment, a skipped element or
   * an outbound link: a caller fails on any, as they went unchecked.
   */
  unread: string[];
}

/** Every built page under `siteDir`, by its path, sorted. Links and special files are left to the seal. */
export function scanSiteVoice(siteDir: string): SiteVoice {
  let pages = 0;
  const findings: SiteVoice["findings"] = [];
  const unread: string[] = [];
  const entries = walkTree(siteDir).filter((e) => e.path.endsWith(".html"));
  for (const entry of entries.sort((a, b) => byCodeUnit(a.path, b.path))) {
    // A link, hard link or special file named like a page is not read here (the seal refuses it): it went unchecked.
    const bytes = entry.kind === "file" ? readWalkedFile(entry) : undefined;
    if (!bytes) {
      unread.push(entry.path);
      continue;
    }
    pages += 1;
    const voice = voiceOfPage(new TextDecoder().decode(bytes));
    if (!voice.complete) unread.push(entry.path);
    for (const finding of voice.findings) findings.push({ file: entry.path, ...finding });
  }
  return { pages, findings, unread };
}

/** The gate's form: one `copy-voice` problem per page with a finding. Pages are public, but the gate logs only paths. */
export function copyVoiceProblems(siteDir: string): Problem[] {
  const scan = scanSiteVoice(siteDir);
  const files = new Set([...scan.findings.map((f) => f.file), ...scan.unread]);
  return [...files].map((path): Problem => ({ path, rule: "copy-voice" }));
}
