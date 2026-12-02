import { decodeNamedReferences, NAMED_REFERENCES } from "./named-refs.ts";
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
      // The public contact alias is blanked first wherever it stands alone as a browser shows it, so joining text
      // across tags cannot glue it to a label before it (`<h2>Contact</h2><p>hello@…`) and fail every deploy of
      // /about (site audit 66, P2); an inline tag next to it is not a boundary (66 r3).
      const isMarkup = MARKUP.test(entry.path);
      const forms = isMarkup
        ? [...decodedForms(text), ...markupForms(text, entry.path.endsWith(".svg"))]
        : decodedForms(text);
      // The path is the public URL: it gets the canary and email scans too (sol security r4, S6-7).
      const pathRules = hits(decodedForms(entry.path), true).filter((rule) => rule === "canary" || rule === "email");
      for (const rule of new Set([...hits(forms, !isMarkup), ...pathRules])) problems.push({ path: entry.path, rule });
      sawPublicMarker ||= forms.some((form) => form.includes(PUBLIC_MARKER));
    }
  }
  if (options.requirePublicMarker && !sawPublicMarker) problems.push({ path: ".", rule: "public-marker-missing" });
  return problems.sort((a, b) => byCodeUnit(a.path, b.path) || byCodeUnit(a.rule, b.rule));
}

/** The files read as markup as well as raw: pages and SVG drawings. */
const MARKUP = /\.(?:html|svg)$/;

/**
 * The decoded forms of a page or drawing (`svg`: an `.svg` file) read as text, each distinct reading once. The public
 * contact alias is blanked where it stands alone (`withoutStandaloneAlias`) in the markup as written and, separately,
 * in the markup with the white space between tags dropped, as that reading joins adjacent labels: an alias that a
 * label before it (`<text>owner</text>\n<text>hello@…`) joins into another mailbox there is kept and fails (site
 * audit 66 r7, P2).
 */
function markupForms(original: string, svg: boolean): string[] {
  const markup = withoutStandaloneAlias(original, svg);
  const joined = withoutStandaloneAlias(original.replace(/>\s+</g, "><"), svg);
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

/**
 * The site's one public contact alias (ADR-0033; AGENTS.md, "The privacy wall"), the single address the built site
 * may hold, on /about and in /.well-known/security.txt. Allowed only as an exact, case-sensitive match of a whole
 * address standing alone (`STANDALONE_ALIAS`): other addresses at the domain, subdomains, longer local parts or
 * domains, and other spellings (an upper-case local part may be a different mailbox) still fail. The CI step "No email addresses in tracked files"
 * allows the same string, and a T10 test checks the two agree.
 */
export const PUBLIC_CONTACT_ALIAS = "hello@carryjournal.com";

/**
 * A character a local part may hold: RFC 5322's `atext` plus `.`, and any character at or above U+0080, as an
 * internationalised mailbox (RFC 6531) may hold (`éhello@…`; site audit 66 r3, P3).
 */
const LOCAL_PART_CHAR = /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~\u0080-\uFFFF-]/;

/**
 * A character that goes on with the domain straight after the alias: a letter, digit or `-`, or any character at or
 * above U+0080 (an internationalised label, or non-ASCII punctuation glued to the address; owner decision, 1 Dec 2026).
 */
const DOMAIN_CHAR = /[A-Za-z0-9\u0080-\uFFFF-]/;

/** A character that, after a `.`, starts another label: a letter or digit, or any character at or above U+0080. */
const LABEL_START = /[A-Za-z0-9\u0080-\uFFFF]/;

/**
 * The start of a character reference (`&` before a letter or `#`), which straight after the alias may go on with the
 * domain even without its `;` (`&eacute`, `&#46`), and the end of one, which straight before it may be any character
 * (site audit 66 r5). The alias is never allowed beside either.
 */
const REFERENCE_START = /&[A-Za-z#]/;
const REFERENCE_END = /&#?[A-Za-z0-9]+;/;

/**
 * The alias where it stands alone in text (site audit 66, security P2): the character before it is not one a local
 * part may hold (`LOCAL_PART_CHAR`; so `o'hello@…`, `bounce=hello@…`, `x!hello@…` and `éhello@…`, other mailboxes, do
 * not count; `mailto:` does), and the text after it does not go on with the domain (`DOMAIN_CHAR`, or a `.` before
 * `LABEL_START`, as when the domain is carryjournal.com.a.b or carryjournal.com.рф). Any non-ASCII character straight
 * after it counts, so copy must not glue non-ASCII punctuation to the address (a curly quote, an em dash or a no-break
 * space): put ASCII punctuation, a space or a tag between. Nor may a character reference stand straight before or
 * after it (`REFERENCE_END`, `REFERENCE_START`), so a page cannot show it in angle brackets (`&lt;hello@…&gt;`); nor a
 * `@` straight after it (a second domain), nor `"@`. Matched only at `lastIndex`. A quoted local part that holds it
 * (`"hello@… x"@other`) is checked apart, by `inQuotedLocalPart`, so the alias is allowed only as the complete mailbox.
 */
const STANDALONE_ALIAS = new RegExp(
  `(?<!${LOCAL_PART_CHAR.source}|${REFERENCE_END.source})${PUBLIC_CONTACT_ALIAS.replaceAll(".", "\\.")}(?!${DOMAIN_CHAR.source}|\\.${LABEL_START.source}|${REFERENCE_START.source}|@|"@)`,
  "y",
);

/**
 * The markup with each alias that stands alone as a browser shows it replaced by a space, so a tag-stripped reading
 * cannot join it to a label in the element before or after it (`<h2>Contact</h2><p>hello@…`). Tags and comments next
 * to the alias are looked through (site audit 66 r3): only the start or end of the file, or an attribute-free tag that
 * starts a new line in a browser, separates it from the text beside it. Before it that is a bare start tag of a block
 * element or a line break (`BLOCK_START`); after it, such a start tag, `</p>` or `</br>` (site audit 66 r5 and r8).
 * Any tag with attributes (`hidden`, `style`, `class`, `id`) or any other tag is
 * walked past, failing closed: an inline tag (`<a>`, `<span>`, `<wbr>`, `<b>`), a comment, an end tag a browser may
 * drop as stray (`owner.</div>hello@…`) and every table part (a stray `<td>` is dropped, and text inside a `<table>`
 * is moved out before it). So `o'<wbr>hello@…` and `hello@…<wbr>.example.org` keep the alias and fail as the longer
 * address they show. A character reference beside it keeps it too (`o&#39;<wbr>hello@…`, `hello@…&eacute`). Failing
 * closed where a browser may join the text after all (automated security review, 66 r3): no element is a boundary in
 * an SVG drawing (`svg`) or after the first inline `<svg>` or `<math>` start tag in a page, and the alias is never blanked beside a CDATA section,
 * whose text SVG shows.
 */
function withoutStandaloneAlias(markup: string, svg: boolean): string {
  const found = [...markup.matchAll(ALIAS_IN_MARKUP)];
  if (found.length === 0) return markup;
  const tags = tagSpans(markup, svg);
  const text = shownText(markup, tags);
  let out = "";
  let copied = 0;
  for (const match of found) {
    const at = match.index;
    const end = at + match[0].length;
    if (
      standsAloneBefore(markup, at, tags) &&
      standsAloneAfter(markup, end, tags) &&
      !inQuotedLocalPart(text.shown, text.at(at), text.at(end))
    ) {
      out += `${markup.slice(copied, at)} `;
      copied = end;
    }
  }
  return out + markup.slice(copied);
}

/**
 * The alias as markup may write it: each character as itself or as a character reference (`&#64;`, `&#64`, `&#x40;`,
 * `&commat;`), all of which a browser shows as the same alias (site audit 66 r6 and r8). Numeric references without a
 * trailing semicolon match only when not followed by another digit of the same radix, matching `decodeEntities`.
 */
const ALIAS_IN_MARKUP = new RegExp(
  [...PUBLIC_CONTACT_ALIAS]
    .map((c) => {
      const code = c.charCodeAt(0);
      const hex = code.toString(16).replace(/[a-f]/g, (d) => `[${d}${d.toUpperCase()}]`);
      const names = Object.entries(NAMED_REFERENCES)
        .filter(([, value]) => value === c)
        .map(([name]) => `&${name};`);
      return `(?:${[c === "." ? "\\." : c, `&#0*${code}(?:;|(?![0-9]))`, `&#[xX]0*${hex}(?:;|(?![0-9A-Fa-f]))`, ...names].join("|")})`;
    })
    .join(""),
  "g",
);

/**
 * The most a quoted local part may hold on each side of the alias: RFC 5321 allows a local part 64 octets, less the
 * alias and the two quotes, 40. Looking no further keeps the check linear in the file (site audit 66 r7, P3); the CI
 * step's `quoted` pattern uses the same bound.
 */
export const QUOTED_SPAN = 64 - PUBLIC_CONTACT_ALIAS.length - 2;

/**
 * One character of text as a browser shows it, by position: the character, `null` where it may be any character (a
 * character reference, a CDATA section, an element whose content is not shown), `undefined` past either end.
 */
type Shown = (i: number) => string | null | undefined;

/**
 * Whether the alias shown from `start` to `end` sits in a complete quoted mailbox, so is not the whole of it (site audit
 * 66 r6 and r7, P2): a quote at most `QUOTED_SPAN` characters before it, and at most `QUOTED_SPAN` after it a quote
 * followed by `@` and a domain (`atDomain`). Between the alias and that closing quote, a quote is passed only when a
 * backslash stands before it (`\"`, counted as one), as the CI step's `(\\"|[^"])` reads it, so every quote counts
 * as a possible closing one. Copy that names the alias and then quotes a handle with no domain (`"@handle"`) is not
 * one. Looks at most about twice `QUOTED_SPAN` characters and one domain label: linear in the file.
 */
function inQuotedLocalPart(shown: Shown, start: number, end: number, stopAtNewline = false): boolean {
  let opened = false;
  for (let i = start - 1; i >= start - 1 - QUOTED_SPAN && !opened; i--) {
    const c = shown(i);
    if (c === undefined || (stopAtNewline && (c === "\n" || c === "\r"))) return false;
    opened = c === null || c === '"';
  }
  if (!opened) return false;
  let units = 0;
  for (let i = end; ; i++) {
    const c = shown(i);
    if (c === undefined || (stopAtNewline && (c === "\n" || c === "\r"))) return false;
    if (c === null || c === '"') {
      if (atDomain(shown, i + 1, stopAtNewline)) return true;
      if (c === '"') {
        const before = i > end ? shown(i - 1) : undefined;
        if (before !== "\\" && before !== null) return false;
        continue;
      }
    }
    if (++units > QUOTED_SPAN) return false;
  }
}

/** Max length of a bracketed SMTP address literal matched by `atDomain` and the CI `quoted` pattern. */
const ADDRESS_LITERAL_SPAN = 128;

/**
 * Whether an `@` and a domain or SMTP address literal start at `i`: either a bracketed literal (`@[127.0.0.1]`,
 * `@[IPv6:…]`, up to `ADDRESS_LITERAL_SPAN` characters) or a label's first character (`LABEL_START`), more of it
 * (`DOMAIN_CHAR`), a `.` and the next label's first character. A character that may be any (`null`) is taken as
 * whatever fails closed.
 */
function atDomain(shown: Shown, i: number, stopAtNewline = false): boolean {
  const at = shown(i);
  if (at !== "@" && at !== null) return false;
  let c = shown(i + 1);
  if (c === null) return true;
  if (c === undefined) return false;
  if (c === "[") {
    let len = 0;
    for (let j = i + 2; len <= ADDRESS_LITERAL_SPAN; j++, len++) {
      const ch = shown(j);
      if (ch === null) return true;
      if (ch === undefined || (stopAtNewline && (ch === "\n" || ch === "\r"))) return false;
      if (ch === "]") return len > 0;
    }
    return false;
  }
  if (!LABEL_START.test(c)) return false;
  let j = i + 2;
  for (c = shown(j); c !== undefined && c !== null && DOMAIN_CHAR.test(c); c = shown(++j));
  if (c === null) return true;
  if (c !== ".") return false;
  const next = shown(j + 1);
  return next === null || (next !== undefined && LABEL_START.test(next));
}

/** A character reference as `shownText` reads it: one shown character, with its `;` or without. Matched at `lastIndex`. */
const REFERENCE = /&(?:#[xX][0-9A-Fa-f]*|#[0-9]*|[A-Za-z][A-Za-z0-9]*);?/y;

/**
 * The text of the markup as a browser shows it, for `inQuotedLocalPart`, in one pass: tags and comments dropped, a
 * character reference, a CDATA section or a tag of one of `HIDDEN_CONTENT` read as one character that may be any; and
 * `at(i)`, the index in it of the first shown character at or after markup index `i`.
 */
function shownText(markup: string, tags: ReturnType<typeof tagSpans>): { shown: Shown; at: (i: number) => number } {
  const chars: (string | null)[] = [];
  const index = new Int32Array(markup.length + 1);
  let i = 0;
  while (i < markup.length) {
    let next = i + 1;
    const tag = tags.byStart.get(i);
    if (tag !== undefined) {
      next = tag.end;
      if (tag.joins) chars.push(null);
    } else if (markup.charAt(i) === "&" && REFERENCE_START.test(markup.slice(i, i + 2))) {
      REFERENCE.lastIndex = i;
      next = i + (REFERENCE.exec(markup)?.[0].length ?? 1);
      chars.push(null);
    } else chars.push(markup.charAt(i));
    index.fill(tag !== undefined && !tag.joins ? chars.length : chars.length - 1, i, next);
    i = next;
  }
  index[markup.length] = chars.length;
  return { shown: (k) => (k >= 0 && k < chars.length ? chars[k] : undefined), at: (k) => index[k] ?? chars.length };
}

/**
 * The HTML elements whose start tag always starts a new line in a browser: block elements and `br`. Not `title` (not
 * shown), nor `html`, `head` or `body` (ignored inside a body, so the text around them is joined), nor any table part
 * (a stray one is dropped, and text inside a table is moved out before it).
 */
const BLOCK_START = new Set(
  "address article aside blockquote br dd div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section ul".split(
    " ",
  ),
);

/**
 * The elements whose content a browser does not show (or shows apart from the text around it), so the text on each
 * side of one is joined: the alias next to one of their tags is never blanked (site audit 66 r5).
 */
const HIDDEN_CONTENT = new Set(
  "iframe noembed noframes noscript object script style template textarea title xmp".split(" "),
);

/** The elements whose content HTML parses as foreign (SVG or MathML): from the first, no element is a boundary. */
const FOREIGN_ELEMENTS = new Set(["svg", "math"]);

/**
 * A tag, comment or CDATA section: where it starts, where it ends (the index after its `>`), whether it is a boundary
 * before the alias (`before`) and after it (`after`), and whether the alias beside it is never blanked (`joins`: a
 * CDATA section, whose text SVG shows, or a tag of one of `HIDDEN_CONTENT`).
 */
interface TagSpan {
  start: number;
  end: number;
  before: boolean;
  after: boolean;
  joins: boolean;
}

/**
 * Every tag, comment and CDATA section in the markup, found by their end and by their start, read as `textAsParsed`
 * reads them (a CDATA section to its `]]>`). A tag is a boundary only in a page (`svg` false), before any `<svg>` or
 * `<math>` start tag, and only when bare (no attributes, so `hidden`, `style`, `class` and `id` fail closed): before
 * the alias, the start tag of one of `BLOCK_START`, or `</br>` (which HTML reads as `<br>`); after it, those or `</p>`
 * (which HTML reads as an empty paragraph when stray).
 */
function tagSpans(markup: string, svg: boolean): { byEnd: Map<number, TagSpan>; byStart: Map<number, TagSpan> } {
  const byEnd = new Map<number, TagSpan>();
  const byStart = new Map<number, TagSpan>();
  const add = (start: number, end: number, before: boolean, after: boolean, joins = false) => {
    const span = { start, end, before, after, joins };
    byEnd.set(end, span);
    byStart.set(start, span);
  };
  let foreign = false;
  const ends = { "-->": 0, "--!>": 0 };
  const after = (key: keyof typeof ends, at: number): number => {
    if (ends[key] !== -1 && ends[key] < at) ends[key] = markup.indexOf(key, at);
    return ends[key];
  };
  const nextQuote = { '"': 0, "'": 0 };
  let nextGt = 0;
  let from = 0;
  for (;;) {
    const open = markup.indexOf("<", from);
    if (open === -1) break;
    from = open + 1;
    if (!TAG_START.test(markup.charAt(open + 1))) continue;
    if (markup.startsWith("<!--", open)) {
      const end = commentEnd(markup, open, after);
      if (end === -1) break;
      add(open, end, false, false);
      from = end;
      continue;
    }
    if (markup.startsWith("<![CDATA[", open)) {
      const end = markup.indexOf("]]>", open + 9);
      if (end === -1) break;
      add(open, end + 3, false, false, true);
      from = end + 3;
      continue;
    }
    if (nextGt !== -1 && nextGt <= open) nextGt = markup.indexOf(">", open + 1);
    if (nextGt === -1) break;
    const second = markup.charAt(open + 1);
    const bogus = second === "?" || second === "!" || (second === "/" && !/[A-Za-z]/.test(markup.charAt(open + 2)));
    const close = bogus ? nextGt : tagClose(markup, open, nextQuote);
    if (close === -1) break;
    const name = bogus
      ? ""
      : (/^\/?([A-Za-z][^\t\n\f\r />]*)/.exec(markup.slice(open + 1, close))?.[1] ?? "").toLowerCase();
    // Where foreign content ends is not worked out (a `/>` or `</svg>` can mislead a scan this simple): from the first
    // `<svg` or `<math` start tag on, no element is a boundary.
    if (second !== "/" && FOREIGN_ELEMENTS.has(name)) foreign = true;
    const tagBody = markup.slice(open + 1, close);
    const bare = /^\/?[A-Za-z][A-Za-z0-9]*\s*\/?$/.test(tagBody);
    const counted = !svg && !foreign && bare;
    const before = counted && (second === "/" ? name === "br" : BLOCK_START.has(name));
    add(open, close + 1, before, before || (counted && second === "/" && name === "p"), HIDDEN_CONTENT.has(name));
    from = close + 1;
  }
  return { byEnd, byStart };
}

/**
 * Whether nothing a browser joins to the alias comes before `at`: walking back over the tags and comments just before
 * it, the start of the file or a boundary comes first, or the character before is not one a local part may hold and
 * does not end a character reference (`&…;`, which may stand for any character).
 */
function standsAloneBefore(markup: string, at: number, tags: ReturnType<typeof tagSpans>): boolean {
  let i = at;
  for (let tag = tags.byEnd.get(i); tag !== undefined; tag = tags.byEnd.get(i)) {
    if (tag.joins) return false;
    if (tag.before) return true;
    i = tag.start;
  }
  if (i === 0) return true;
  const before = markup.charAt(i - 1);
  if (before === ";") {
    let j = i - 2;
    while (j >= 0 && /[A-Za-z0-9#]/.test(markup.charAt(j))) j--;
    if (j < i - 2 && markup.charAt(j) === "&") return false;
  }
  return !LOCAL_PART_CHAR.test(before);
}

/**
 * Whether the domain does not go on after the alias ends at `end`, as a browser shows it: walking on over tags and
 * comments, a boundary or the end of the file comes first, or the next character is not `DOMAIN_CHAR` (a letter,
 * digit, `-` or any non-ASCII character), not the start of a character reference, not `@` (a second domain), not a
 * `"` followed by `@` (a quoted local part), and not a `.` followed by `LABEL_START`, each again past tags and comments.
 */
function standsAloneAfter(markup: string, end: number, tags: ReturnType<typeof tagSpans>): boolean {
  const first = nextShown(markup, end, tags);
  if (first === undefined) return true;
  if (first.any || DOMAIN_CHAR.test(first.char) || first.char === "@") return false;
  if (first.char !== '"' && first.char !== ".") return true;
  const second = nextShown(markup, first.after, tags);
  if (second === undefined) return true;
  if (second.any) return false;
  return first.char === '"' ? second.char !== "@" : !LABEL_START.test(second.char);
}

/**
 * The next thing a browser shows from `from`, past tags and comments: a character, or `any` when it may be any
 * character (a CDATA section, a hidden element, or a character reference, with its `;` or without, as `&eacute` or
 * `&#64`); undefined at a boundary after the alias or the end of the file.
 */
function nextShown(
  markup: string,
  from: number,
  tags: ReturnType<typeof tagSpans>,
): { char: string; after: number; any: boolean } | undefined {
  let i = from;
  for (let tag = tags.byStart.get(i); tag !== undefined; tag = tags.byStart.get(i)) {
    if (tag.joins) return { char: "", after: i, any: true };
    if (tag.after) return undefined;
    i = tag.end;
  }
  if (i >= markup.length) return undefined;
  if (REFERENCE_START.test(markup.slice(i, i + 2))) return { char: "", after: i + 1, any: true };
  return { char: markup.charAt(i), after: i + 1, any: false };
}

/** Whether the address `EMAIL` matched at `index` is the alias standing alone in `text`, the complete mailbox. */
function isStandaloneAlias(text: string, match: string, index: number, plainText: boolean): boolean {
  if (match !== PUBLIC_CONTACT_ALIAS) return false;
  STANDALONE_ALIAS.lastIndex = index;
  if (!STANDALONE_ALIAS.test(text)) return false;
  const shown: Shown = (i) => (i >= 0 && i < text.length ? text.charAt(i) : undefined);
  return !inQuotedLocalPart(shown, index, index + match.length, plainText);
}

function hasEmail(text: string, plainText: boolean): boolean {
  if (!text.includes("@")) return false;
  for (const match of text.matchAll(EMAIL)) {
    if (isStandaloneAlias(text, match[0], match.index, plainText)) continue;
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
function hits(forms: readonly string[], plainText = false): Rule[] {
  const found: Rule[] = [];
  const canary = CANARY_MARKER.toLowerCase();
  if (forms.some((f) => f.toLowerCase().includes(canary) || CANARY_BASE64.some((b) => f.includes(b)))) {
    found.push("canary");
  }
  if (forms.some((f) => hasEmail(f, plainText))) found.push("email");
  if (forms.some((f) => LOCAL_PATH.test(f))) found.push("local-path");
  return found;
}
