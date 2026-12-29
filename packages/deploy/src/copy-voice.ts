import type { IdiomHit, Meter } from "./copy-idiom.ts";
import {
  CLAIM_TAG_RULE,
  doubledWords,
  extendsWord,
  find,
  GAP,
  hasIdiom,
  idiomHits,
  isAllowedClaimTag,
  isClaimTag,
  isOversizedClaimTag,
  NAME_SPACE,
  oversizedClaimTag,
  readable,
  withoutFootnote,
} from "./copy-idiom.ts";
import { decodeNamedReferences } from "./named-refs.ts";
import type { Problem } from "./problems.ts";
import { MAX_FILE_BYTES, MAX_SITE_BYTES, MAX_SITE_FILES } from "./seal.ts";
import type { WalkEntry } from "./walk.ts";
import { byCodeUnit, readWalkedEntry, WalkLimitExceeded, walkTree } from "./walk.ts";

/**
 * `copy-check` reads every built page as a reader gets it and runs three rule groups on its text (site audit F-6,
 * `docs/writing.md`): process voice (`COPY_VOICE_RULES`, below), AI idiom (`IDIOM_RULES` in `copy-idiom.ts`) and the
 * claim-tag allow-list (`CLAIM_TAGS`). Process voice reads all reader text except quoted citation titles (`data-cite`);
 * the AI idiom group and the allow-list also leave out other sourced text by element (`isSourced`).
 *
 * Process voice (`copy-voice`): reader copy states what is, never how it was found, chosen or checked (site audit 0.16, AGENTS.md
 * "Reader copy states what is"). Reads the built pages as a reader gets them, so page code, data and fabric notes
 * are all covered. Each pattern is matched case-insensitively after typographic apostrophes and quotes are folded.
 * When a review finds a new phrasing, add it here with a new id. An id is fixed once given: a report names the rule by
 * it, never by the page's words (security review r5). A test holds every pattern to the AI idiom group's linear shape
 * (`copy-idiom.ts`), apart from two older, still linear exceptions: the trailing `\w*` of `could-not-find` and the
 * `\d+` of `sources-agree`. The scan's step counts assume that linearity (`VoiceSteps`).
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
  {
    id: "page-sources",
    pattern:
      /\b(?:the )?(?:numbers|figures|specs) on this page come from\b|\bthe figures are DP's own, from\b|\bthat's covered once, for all\b/i,
  },
  // Gate r4: how the sources were checked ("I opened each one on 23 Oct 2026").
  { id: "opened-each", pattern: /\bI (?:opened|read|visited|checked) (?:each|every|all)\b/i },
  // The house date form is "23 Oct 2026": a full month name marks copy written outside it (May is the same in both).
  {
    id: "full-month-date",
    pattern: /\b\d{1,2} (?:January|February|March|April|June|July|August|September|October|November|December) \d{4}\b/i,
  },
  // Settle-r1 (71@voice-sol): how the figures were checked, and why a table lists what it lists.
  { id: "every-number-checked", pattern: /\bevery (?:number|figure|claim) was checked against\b/i },
  { id: "so-tables-list", pattern: /\bso (?:the comparison tables? (?:lists?|shows?)|its other cells read)\b/i },
  // 73@voice-sol r1: which fabrics share a table, where the known facts came from, what gave the notes their topics.
  {
    id: "table-selection",
    pattern: /\bfabrics share a table only where\b|\bwhere two sources disagree, both are shown\b/i,
  },
  { id: "everything-known-from", pattern: /\bso almost everything known comes from\b/i },
  { id: "topic-outline", pattern: /\bgave (?:these|the) notes their topic outline\b/i },
  // 73@voice-sol r2: why the hub groups fabrics as it does, where a table's figures can sit, whose spelling is used.
  { id: "fabric-grouping", pattern: /\b(?:these pages sort bag fabrics|the grouping is mine)\b/i },
  { id: "same-column", pattern: /\bnone of these (?:numbers|figures|results) can sit in the same column\b/i },
  { id: "above-come-from", pattern: /\bthe (?:weights|figures|numbers) above (?:come from|were taken from)\b/i },
  { id: "and-so-do-i", pattern: /\b(?:write|spell) [^.!?\n]{1,45}, and so do I\b/i },
  // 73@voice-sol r3: a page's own conventions, how the comparison page and a worked table were put together.
  { id: "editorial-frame", pattern: /\bthese pages call it\b|\bwhere a fabric note covers a term in full\b/i },
  { id: "comparison-page-assembly", pattern: /\bthe comparison page (?:groups every fabric|sets all the)\b/i },
  { id: "my-arithmetic-rows", pattern: /\bthe first (?:three|3) rows are my arithmetic\b/i },
  // 73@voice-sol r11: where the page files each fabric, said instead of linking the fabric's name.
  { id: "own-pages-covered-below", pattern: /\bhave their own pages?[;,.] [^.!?\n]{1,60}\bis covered below\b/i },
  // 73@voice-sol r12: a ranking within the page's own list, and a check narrated as having nothing to check.
  { id: "listed-ranking", pattern: /\bthe lightest fabric listed\b|\bamong the pack-weight fabrics listed\b/i },
  { id: "nothing-to-check-against", pattern: /\bso there(?:'s| is) nothing to check(?: [^.!?\n]{1,40})? against\b/i },
  // 73@voice-sol r13: how a table's units were assembled from what each source printed.
  { id: "where-source-printed", pattern: /\bwhere that(?:'s| is) what the (?:shop|source|maker) printed\b/i },
  // 73@voice-sol r14: a search across a site's pages, and a detour into how a source was reached.
  { id: "no-page-listed", pattern: /\bno [^.!?\n]{0,40}\bpages? (?:lists?|listed|mentions?|mentioned)\b/i },
  { id: "watch-for-the-hyphen", pattern: /\bwatch for the hyphen\b/i },
  // Task 101 (71, 72 and 73@voice-sol): the page describing its own tables, lists and citations. "The comparison tables
  // list" and "are listed below" stay allowed: approved copy uses both.
  {
    id: "page-points-at-itself",
    pattern:
      /\bthe (?:comparison )?tables? (?:gives?|shows?)\b|\b(?:lines|pairing|references|sites|names) below\b(?! \d)|\b(?:is|are) (?:matched |given |shown )?below(?=[.;,]|$)|\bmore on (?:this|these|that|it) below\b|(?<=^|[.!?] )below (?:is|are)\b|\bthe cited\b|\bcited (?:here|under|above|below)\b/i,
  },
];

/** The rules' patterns, in rule order. */
export const COPY_VOICE_PATTERNS: readonly RegExp[] = COPY_VOICE_RULES.map((rule) => rule.pattern);

export interface VoiceFinding {
  /** The id of the rule that matched (`COPY_VOICE_RULES`, `IDIOM_RULES` and the scans in `copy-idiom.ts`, or `claim-tag`). */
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
const READ_META = new Set(["description", "og:description", "og:image:alt"]);

/** Marks a block boundary while the text is collected; a newline in the markup is only white space. */
const BREAK = "\u0000";

/**
 * The end tag of each skipped element: its name in any case, then white space, `/` or `>`. Spelt out, not built from
 * `SKIPPED`, so the test that pins every pattern in this module sees each one.
 */
const SKIPPED_END: Readonly<Record<string, RegExp>> = {
  script: /<\/script(?=[\s/>])/gi,
  style: /<\/style(?=[\s/>])/gi,
  template: /<\/template(?=[\s/>])/gi,
};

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

/**
 * The renderer's mark on an element whose whole text is a source's name from our records, which the build holds it to
 * (`apps/web/build/source-names.ts`). The words of a name may repeat ("Half Half Travel"); no other rule is turned off.
 * An element with anything but plain text inside, or text not spaced as a name is, is read as unmarked.
 */
export const NAME_MARK = "data-name";

/** Whether `raw` has no space at either end and single plain spaces inside, as a name in the records does. */
const isSpaced = (raw: string, meter: Meter): boolean => lines(raw, meter)[0] === fold(decodeReferences(raw));

/** A link's label with `name` joined by `NAME_SPACE` wherever it stands there as whole words. */
const joinName = (label: string, name: string): string =>
  label.replaceAll(name, (found, at: number) =>
    extendsWord(label.charAt(at - 1)) || extendsWord(label.charAt(at + name.length))
      ? found
      : found.replaceAll(" ", NAME_SPACE),
  );

/**
 * The elements whose text is someone else's words, which the AI idiom group and the claim-tag allow-list leave out
 * (site-written text only, `docs/writing.md`): quotations (`blockquote`, `q`, or any element marked `data-quoted`, such as a
 * spec-table column that gives a maker's own spelling), "Maker says" lines (`.maker-says`), and reference and source
 * lists (`.refs`, `.srclist`). Process voice still reads them; only `data-cite` titles are exempt from it.
 */
const SOURCED_ELEMENTS = new Set(["blockquote", "q"]);
const SOURCED_CLASSES = new Set(["maker-says", "refs", "srclist"]);
export const QUOTED_MARK = "data-quoted";

function isSourced(name: string, attrs: ReadonlyMap<string, string>): boolean {
  if (SOURCED_ELEMENTS.has(name) || attrs.has(QUOTED_MARK)) return true;
  return (attrs.get("class") ?? "").split(/\s+/).some((token) => SOURCED_CLASSES.has(token));
}

/** Elements with no end tag: never the start of a sourced element, which would otherwise run to the page's end. */
const VOID = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

/** Italic elements: one whose whole text is a parenthetical is a claim tag. */
const ITALIC = new Set(["em", "i"]);

/**
 * The most characters, and markup pieces, an italic element may hold to be read whole as a claim tag: tags are short.
 * A longer one is read only at its two ends, up to `MAX_TAG_CHARS` characters over `MAX_TAG_PARTS` pieces each
 * (`italicEnd`), so the work per element stays bounded however the page nests its italics.
 */
const MAX_TAG_CHARS = 200;
const MAX_TAG_PARTS = 400;

/**
 * One end of an italic element's text too long to read whole: up to `MAX_TAG_CHARS` characters of `parts` from `from`
 * onwards (`head`) or back from the last part (`tail`), over at most `MAX_TAG_PARTS` parts, as a reader gets them.
 */
function italicEnd(parts: readonly string[], from: number, end: "head" | "tail", meter: Meter): string {
  let text = "";
  if (end === "head") {
    const stop = Math.min(parts.length, from + MAX_TAG_PARTS);
    for (let i = from; i < stop && text.length < MAX_TAG_CHARS; i++) {
      meter.steps += 1;
      text += (parts[i] ?? "").slice(0, MAX_TAG_CHARS - text.length);
    }
  } else {
    const stop = Math.max(from, parts.length - MAX_TAG_PARTS);
    for (let i = parts.length - 1; i >= stop && text.length < MAX_TAG_CHARS; i--) {
      meter.steps += 1;
      text = (parts[i] ?? "").slice(-(MAX_TAG_CHARS - text.length)) + text;
    }
  }
  return readable(lines(text.replaceAll(BREAK, " "), meter).join(" "));
}

/** Table cells: the one element whose lone em dash is a placeholder for an empty value, not prose. */
const CELLS = new Set(["td", "th"]);

/** The most characters, and pieces, a table cell may hold to be checked for a lone placeholder dash. */
const MAX_CELL_CHARS = 16;
const MAX_CELL_PARTS = 32;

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
  // Double quotation marks keep their direction here; `fold` folds them where the text wants plain ones.
  return decodeNamedReferences(numeric).replace(/&(?:lsquo|rsquo|ldquo|rdquo);/g, (ref) =>
    ref === "&lsquo;" || ref === "&rsquo;" ? "'" : ref === "&ldquo;" ? "“" : "”",
  );
}

/**
 * Typographic apostrophes and quotes read as their plain forms. With `keepDouble`, curly double quotation marks keep
 * their direction, for the idiom text: `maskQuoted` closes a `“` only on a `”`, so a straight inch mark inside one
 * stays quoted (73 gate r3, P2).
 */
function fold(text: string, keepDouble = false): string {
  // A double prime (`16″`) is a measurement, not a quotation mark: folded to `"`, it would close a quotation early.
  const single = text.replace(/[‘’ʼ′]/g, "'");
  return keepDouble ? single : single.replace(/[“”]/g, '"');
}

/**
 * Text as a reader gets it: references decoded, quotes folded (double ones kept curly with `keepDouble`, see `fold`),
 * white space collapsed, one line per block. The passes are linear in `raw`, whose length goes to `meter`.
 */
function lines(raw: string, meter: Meter = { steps: 0 }, keepDouble = false): string[] {
  meter.steps += raw.length + 1;
  return fold(decodeReferences(raw), keepDouble)
    .split(BREAK)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "");
}

/** A page's reader text, and whether the whole page was read (see `readPage`). */
interface PageText {
  text: string;
  /** The same text without sourced elements (`isSourced`): what the AI idiom group reads. */
  idiom: string;
  /** Each italic parenthetical in `idiom`'s elements, as a reader gets it: the claim tags. */
  claimTags: string[];
  /**
   * False when the page ends inside a tag, a comment, a declaration, a skipped element or an exempt link, or a sourced
   * element (`isSourced`) never closes: the rest went unread.
   */
  complete: boolean;
}

const INCOMPLETE: PageText = { text: "", idiom: "", claimTags: [], complete: false };

/**
 * The page's text as a reader gets it, one line per block, with tags, comments, scripts and styles removed, character
 * references decoded and apostrophes and quotes folded. The text of marked citation links is dropped (`isCitation`).
 * The values of `aria-label`, `title`, `alt` and `placeholder` and the meta descriptions and sharing image alt follow the body
 * text, one line each, collected apart from it so they never split a visible sentence. A page that ends inside a tag,
 * a comment or declaration, a script, style or template, or a citation link, or whose sourced element never closes,
 * is not complete. A sourced block ends a line in both texts; an inline sourced span or a citation title leaves `GAP`
 * in the idiom text (`copy-idiom.ts`), never in the reader text.
 *
 * One forward pass (security review r5, P2): each search for a `<`, a token's end or a skipped element's end tag starts
 * where the last one ended, so every character is examined a bounded number of times (`readingSteps`).
 */
function readPage(html: string, meter: Meter = { steps: 0 }): PageText {
  const parts: string[] = [];
  const attributeLines: string[] = [];
  let exempt: { name: string; depth: number } | null = null;
  // The AI idiom group's text: the same as `parts`, less sourced elements (`quoted`), with its length so far.
  const idiomParts: string[] = [];
  let idiomLength = 0;
  let quoted: { name: string; depth: number } | null = null;
  // The element the last tag opened, when it marks a name (`NAME_MARK`), and the marked names whose own words repeat.
  let marked: string | null = null;
  const names = new Set<string>();
  // Which `attributeLines` are a link's `aria-label`.
  const linkLabels = new Set<number>();
  const toIdiom = (text: string) => {
    if (exempt !== null || quoted !== null) return;
    idiomParts.push(text);
    idiomLength += text.length;
  };
  // Open italic elements, by where their text starts in `idiomParts` (-1 when it starts inside sourced text), and where
  // the first `<sup>` inside each starts and ends (-1 for none, or not yet closed; `supDepth` counts the `<sup>`s open
  // inside it): footnote numbers are known by that markup (73 gate r2, P3), and the text after it closes is the
  // italic's own (73 gate r3, P3).
  const italics: { name: string; part: number; at: number; sup: number; supEnd: number; supDepth: number }[] = [];
  // Open table cells, by where their text starts in `idiomParts`: a cell that holds only an em dash leaves it out.
  const cells: { part: number; at: number }[] = [];
  const claimTags: string[] = [];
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
    const run = html.slice(last, open);
    if (exempt === null) parts.push(run);
    const isName = token.kind === "tag" && token.closing && token.name === marked && isSpaced(run, meter);
    marked = null;
    toIdiom(isName ? run.replaceAll(" ", NAME_SPACE) : run);
    if (isName && doubledWords(run, meter).length > 0) names.add(run);
    last = from = token.end;
    if (token.kind === "other") continue;
    const { name, closing } = token;
    meter.steps += token.rawAttrs.length;
    const attrs = closing ? new Map<string, string>() : attributes(token.rawAttrs);
    if (!closing && attrs.has(NAME_MARK)) marked = name;
    if (!closing)
      for (const value of attributeText(name, attrs)) {
        if (name === "a" && value === attrs.get("aria-label")) linkLabels.add(attributeLines.length);
        attributeLines.push(value);
      }
    // Before the sourced-element check, which may end this token's turn: every cell that opens also closes here.
    if (closing && CELLS.has(name)) {
      const cell = cells.pop();
      if (
        cell !== undefined &&
        idiomLength - cell.at <= MAX_CELL_CHARS &&
        idiomParts.length - cell.part <= MAX_CELL_PARTS &&
        readable(lines(idiomParts.slice(cell.part).join("").replaceAll(BREAK, " "), meter).join(" ")) === "—"
      ) {
        // An empty value's placeholder, not prose: the em dash check never sees it (73 gate r1, P3).
        for (let i = cell.part; i < idiomParts.length; i++) {
          meter.steps += 1;
          idiomLength -= (idiomParts[i] ?? "").length;
          idiomParts[i] = "";
        }
      }
    }
    if (quoted !== null && name === quoted.name && !token.selfClosing) {
      quoted.depth += closing ? -1 : 1;
      if (quoted.depth === 0) {
        quoted = null;
        // A sourced block ends a line in every group's text; an inline one leaves a gap in the idiom text only.
        if (BLOCKS.has(name)) {
          if (exempt === null) parts.push(BREAK);
          toIdiom(BREAK);
        } else {
          toIdiom(GAP);
        }
        // A sourced italic element closes its italic too, so a stray end tag later finds nothing open to read.
        if (ITALIC.has(name) && italics.at(-1)?.name === name) italics.pop();
        continue;
      }
    }
    const innermost = italics.at(-1);
    if (name === "sup" && !token.selfClosing && innermost !== undefined && innermost.supEnd === -1) {
      if (!closing && innermost.sup === -1) innermost.sup = idiomParts.length;
      if (innermost.sup !== -1) innermost.supDepth += closing ? -1 : 1;
      if (innermost.sup !== -1 && innermost.supDepth === 0) innermost.supEnd = idiomParts.length;
    }
    if (ITALIC.has(name) && !token.selfClosing) {
      if (!closing) {
        const read = exempt === null && quoted === null;
        italics.push({ name, part: read ? idiomParts.length : -1, at: idiomLength, sup: -1, supEnd: -1, supDepth: 0 });
      } else if (italics.at(-1)?.name === name) {
        const italic = italics.pop();
        if (
          italic !== undefined &&
          italic.part !== -1 &&
          exempt === null &&
          quoted === null &&
          idiomLength - italic.at <= MAX_TAG_CHARS &&
          idiomParts.length - italic.part <= MAX_TAG_PARTS
        ) {
          const text = (from: number, to?: number) =>
            lines(idiomParts.slice(from, to).join("").replaceAll(BREAK, " "), meter).join(" ");
          const tag =
            italic.sup === -1
              ? readable(text(italic.part))
              : italic.supEnd === -1
                ? withoutFootnote(text(italic.part, italic.sup), text(italic.sup))
                : withoutFootnote(text(italic.part, italic.sup), text(italic.sup, italic.supEnd), text(italic.supEnd));
          if (isClaimTag(tag)) claimTags.push(tag);
        } else if (italic !== undefined && italic.part !== -1 && exempt === null && quoted === null) {
          // Too long to be one of the six: a parenthetical this long is reported, never skipped (73 gate r1, P3).
          const head = italicEnd(idiomParts, italic.part, "head", meter);
          if (isOversizedClaimTag(head, italicEnd(idiomParts, italic.part, "tail", meter))) {
            claimTags.push(oversizedClaimTag(head));
          }
        }
      }
    }
    if (exempt !== null) {
      if (name === exempt.name && !token.selfClosing) exempt.depth += closing ? -1 : 1;
      if (exempt.depth === 0) {
        exempt = null;
        parts.push(" ");
        toIdiom(GAP);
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
    if (BLOCKS.has(name)) {
      parts.push(BREAK);
      toIdiom(BREAK);
    }
    if (!closing && CELLS.has(name) && !token.selfClosing) cells.push({ part: idiomParts.length, at: idiomLength });
    if (!closing && quoted === null && !token.selfClosing && !VOID.has(name) && isSourced(name, attrs)) {
      quoted = { name, depth: 1 };
    }
  }
  // A sourced element the page never closes would leave the rest of the page out of the idiom check: unread.
  if (exempt !== null || quoted !== null) return INCOMPLETE;
  parts.push(html.slice(last));
  toIdiom(html.slice(last));
  const attributeTexts = lines(attributeLines.join(BREAK), meter);
  const text = [...lines(parts.join(""), meter), ...attributeTexts].join("\n");
  // A link's label repeats the name its text marks ("Half Half Travel on the …"), and no element can mark it there.
  for (const i of names.size > 0 ? linkLabels : [])
    for (const name of names) attributeLines[i] = joinName(attributeLines[i] ?? "", name);
  const idiom = [
    ...lines(idiomParts.join(""), meter, true).filter((line) => readable(line) !== ""),
    ...lines(attributeLines.join(BREAK), meter),
  ].join("\n");
  return { text, idiom, claimTags, complete: true };
}

/** The page's text as a reader gets it (see `readPage`); empty for a page that is not complete. */
export function readerText(html: string): string {
  return readPage(html).text;
}

/**
 * How many characters reading `html` examined: the work bound that tests hold the reader to, as a count rather than a
 * time (security review r5, P2). It counts the tokenizer's searches and scans and the text they pass on, not the
 * phrase matching after it.
 */
export function readingSteps(html: string): number {
  const meter = { steps: 0 };
  readPage(html, meter);
  return meter.steps;
}

/**
 * The work of one phrase scan, as counts rather than times, so a test can bound it on a busy machine (security review
 * P2): `reading` is the characters the reader examined (`readingSteps`), with the text it passed on; `matching` is the
 * start positions the phrase patterns were tried at, the characters the idiom scans examined and the claim tags checked,
 * plus the characters and steps spent finding each finding's sentence.
 *
 * The counts bound the scanner's own loops, and they bound the whole scan only while every rule pattern is linear: a
 * pattern that backtracks along the line (an unbounded `.*` or `[^…]*` followed by more pattern) costs the regular
 * expression engine time quadratic in the line's length that no count sees. The `COPY_VOICE_RULES` test in
 * `packages/checks/test/copy-voice.test.ts` refuses any unbounded quantifier but the two linear ones the rules use now,
 * `packages/checks/test/copy-check.test.ts` pins every pattern in this module and `copy-idiom.ts`, and a CPU-time
 * ceiling in each catches what the counts miss.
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
 * The findings in `text`, one per sentence (the first hit in it, by `hitsOf`), in page order: each names the rule, the
 * matched words and the sentence they sit in. The work is added to `matching` (`VoiceSteps`).
 */
function sentenceFindings(
  text: string,
  hitsOf: (line: string, matching: Meter) => IdiomHit[],
  matching: Meter = { steps: 0 },
): VoiceFinding[] {
  const findings: VoiceFinding[] = [];
  for (const line of text.split("\n")) {
    const hits = hitsOf(line, matching);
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
  return findings;
}

/** Every research or selection phrase in one line; the start positions each pattern was tried at go to `matching`. */
function voiceHits(line: string, matching: Meter): IdiomHit[] {
  const hits: IdiomHit[] = [];
  for (const { id, pattern } of COPY_VOICE_RULES) {
    matching.steps += line.length + 1;
    for (const match of line.matchAll(new RegExp(pattern.source, "gi")))
      hits.push({ at: match.index, rule: id, phrase: match[0] });
  }
  return hits;
}

/** A finding for each claim tag on the page that is not one of the hub's six; each tag checked goes to `matching`. */
function claimTagFindings(tags: readonly string[], matching: Meter = { steps: 0 }): VoiceFinding[] {
  matching.steps += tags.length;
  return tags
    .filter((tag) => !isAllowedClaimTag(tag))
    .map((tag) => ({ rule: CLAIM_TAG_RULE, phrase: tag, sentence: tag }));
}

/**
 * Every finding on a built page, all three rule groups: process voice, then AI idiom, then claim tags, each in page
 * order with one finding per sentence; and whether it read the page.
 */
function copyOfPage(
  html: string,
  reading: Meter = { steps: 0 },
  matching: Meter = { steps: 0 },
): { findings: VoiceFinding[]; complete: boolean } {
  const page = readPage(html, reading);
  const findings = [
    ...sentenceFindings(page.text, voiceHits, matching),
    ...sentenceFindings(page.idiom, idiomHits, matching).map((finding) => ({
      ...finding,
      phrase: readable(finding.phrase),
      sentence: readable(finding.sentence),
    })),
    ...claimTagFindings(page.claimTags, matching),
  ];
  return { findings, complete: page.complete };
}

/** Every research or selection phrase in a built page's reader text, one per sentence (none for an incomplete page). */
export function findProcessVoice(html: string): VoiceFinding[] {
  return sentenceFindings(readPage(html).text, voiceHits);
}

/** The work `findProcessVoice` does on `html` (`VoiceSteps`): the bound that tests hold it to. */
export function findingSteps(html: string): VoiceSteps {
  const reading = { steps: 0 };
  const matching = { steps: 0 };
  sentenceFindings(readPage(html, reading).text, voiceHits, matching);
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
    COPY_VOICE_PATTERNS.some((pattern: RegExp) => {
      const at = line.search(pattern);
      meter.steps += (at === -1 ? line.length : at) + 1;
      return at !== -1;
    }),
  );
}

/** Every finding of all three rule groups on a built page, one per sentence per group (none for an incomplete page). */
export function findCopyProblems(html: string): VoiceFinding[] {
  return copyOfPage(html).findings;
}

/** The work `findCopyProblems` does on `html` (`VoiceSteps`): the bound that tests hold it to. */
export function copyProblemSteps(html: string): VoiceSteps {
  const reading = { steps: 0 };
  const matching = { steps: 0 };
  copyOfPage(html, reading, matching);
  return { reading: reading.steps, matching: matching.steps };
}

/**
 * Whether a read page breaks any rule of the three groups: the gate's form, which stops at the first line, pattern or
 * tag that does, so the work up to there goes to `matching` (`VoiceSteps`).
 */
function hasCopyProblemIn(page: PageText, matching: Meter = { steps: 0 }): boolean {
  return (
    hasProcessVoiceText(page.text, matching) ||
    page.idiom.split("\n").some((line) => hasIdiom(line, matching)) ||
    page.claimTags.some((tag) => {
      matching.steps += 1;
      return !isAllowedClaimTag(tag);
    })
  );
}

/** Whether a built page breaks any rule of the three groups. */
export function hasCopyProblem(html: string): boolean {
  return hasCopyProblemIn(readPage(html));
}

/** The work `hasCopyProblem` does on `html` (`VoiceSteps`): the bound that tests hold it to. */
export function copyGateSteps(html: string): VoiceSteps {
  const reading = { steps: 0 };
  const matching = { steps: 0 };
  hasCopyProblemIn(readPage(html, reading), matching);
  return { reading: reading.steps, matching: matching.steps };
}

export interface SiteVoice {
  /** How many `.html` pages were read: a caller refuses a scan that read none. */
  pages: number;
  /** The first `MAX_REPORTED_FINDINGS` findings in path order, each phrase and sentence cut to `MAX_FINDING_CHARS`. */
  findings: (VoiceFinding & { file: string })[];
  /** Findings past the cap: counted, not kept. */
  omitted: number;
  /**
   * Built pages that could not be read (a link or special file), or that end inside a comment, a skipped element or
   * a citation link, or whose sourced element never closes: a caller fails on any, as they went unchecked.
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
  /** Lower the retained-findings cap (tests); never raises it above `MAX_REPORTED_FINDINGS`. */
  maxFindings?: number;
}

/**
 * The most findings a local scan keeps (73@security-sol r1, P2). Every page may be within the size caps and still hold
 * thousands of short failing sentences; kept whole, their diagnostics could outgrow memory or the engine's string
 * limit before the report is written. Past the cap the scan only counts, and the run still fails.
 */
export const MAX_REPORTED_FINDINGS = 500;

/** The most characters of a kept finding's phrase or sentence; a longer one is cut and marked with "…". */
export const MAX_FINDING_CHARS = 500;

/** `text` cut to `MAX_FINDING_CHARS`, copied so a kept finding does not hold its whole page in memory. */
function bounded(text: string): string {
  if (text.length <= MAX_FINDING_CHARS) return text;
  return `${Array.from(text.slice(0, MAX_FINDING_CHARS)).join("")}…`;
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

/** Every built page under `siteDir`, by its path, sorted, with each finding of the three groups. For local runs. */
export function scanSiteCopy(siteDir: string, limits?: SiteVoiceLimits): SiteVoice {
  const maxFindings = Math.min(limits?.maxFindings ?? MAX_REPORTED_FINDINGS, MAX_REPORTED_FINDINGS);
  let pages = 0;
  let omitted = 0;
  const findings: SiteVoice["findings"] = [];
  const unread: string[] = [];
  for (const { path, html } of builtPages(siteDir, limits)) {
    if (html === undefined) {
      unread.push(path);
      continue;
    }
    pages += 1;
    const copy = copyOfPage(html);
    if (!copy.complete) unread.push(path);
    for (const finding of copy.findings) {
      if (findings.length >= maxFindings) omitted += 1;
      else
        findings.push({
          file: path,
          rule: finding.rule,
          phrase: bounded(finding.phrase),
          sentence: bounded(finding.sentence),
        });
    }
  }
  return { pages, findings, omitted, unread };
}

/**
 * The pages that fail, without their text: each page is read once and stops at its first phrase. For the gate and CI,
 * whose logs are public: a caller prints these paths only through its own opaque references, or counts them.
 */
export function siteCopyFailures(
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
    else if (hasCopyProblemIn(read)) failing.push(path);
  }
  return { pages, failing, unread };
}

/**
 * The gate's form: one `copy-check` problem per page with a finding of any of the three groups, or that could not be
 * read whole. Pages are public, but the gate logs only paths, by opaque reference.
 */
export function copyCheckProblems(siteDir: string): Problem[] {
  const scan = siteCopyFailures(siteDir);
  const files = new Set([...scan.failing, ...scan.unread]);
  return [...files].sort(byCodeUnit).map((path): Problem => ({ path, rule: "copy-check" }));
}
