/**
 * The Markdown subset the fabric notes in `content/materials/` use, parsed at build time into a plain tree that the
 * Solid components in `Markdown.tsx` render (Solid escapes every text value, so the tree holds text, never markup).
 *
 * Blocks: ATX headings (`#` to `######`, with an optional `{#id}` anchor), paragraphs (lines joined with a space),
 * `-` lists and `1.` lists (one line per item, lazy continuation lines joined), pipe tables (a header row, an
 * alignment row, then rows with as many cells; a row whose first cell is all bold and whose other cells are empty, such
 * as `| **X-Pac** | | |`, heads the rows under it, up to the next such row; a header cell ending ` {quoted}` marks its
 * column as another publisher's words, such as a maker's own spelling of its style names) and block quotes (`> `
 * lines, one paragraph). Inline: links, code spans, `*em*`/`_em_`, `**strong**`, source references (`[^3]`, adjacent
 * ones grouped) and backslash escapes of ASCII punctuation. Straight quotes and apostrophes in text become curly
 * (`curlyQuote`). Links follow the public URL rule (`allowedHref`). Anything else (fenced or indented code, raw
 * HTML, images, thematic breaks, nested quotes, `*` and `+` lists) throws, so the build stops instead of shipping a
 * construct shown wrongly. A message names the line and the kind of problem, and a rejected token only by its length,
 * never the text itself (35 r12, P1): the build log is public. Parsing a line is linear in its length (35 r12, P2).
 *
 * One more block, the figure: `!figure <name> | <alternative text> | <caption>`, with an optional `| <note>` (such
 * as "Not to scale"), one per line. `<name>` is a file's base name in `content/materials/figures/` (`dcf-1` for
 * `dcf-1.svg`), never a path or URL; the build checks the file exists (`build/notes.ts`). Consecutive figure lines
 * form one row. The text fields are plain text, shown as written. There is no general image syntax.
 */

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "em"; content: Inline[] }
  | { kind: "strong"; content: Inline[] }
  /**
   * An outbound or same-site link. `cite` marks a quoted citation title parsed from a source list; `label` is its
   * accessible name when its text alone does not say what it opens, and contains that text.
   */
  | { kind: "link"; href: string; content: Inline[]; cite?: true; label?: string }
  /** Source references; `base` is the page their numbered list is on, when not this one. */
  | { kind: "refs"; numbers: number[]; base?: string; ids?: number[] };

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; id?: string; content: Inline[] }
  | { kind: "paragraph"; content: Inline[] }
  | { kind: "list"; ordered: boolean; start: number; items: Inline[][] }
  | {
      kind: "table";
      align: ("left" | "right")[];
      head: Inline[][];
      rows: Inline[][][];
      /** The group rows, if any: each heads the rows from `rows[before]` up to the next group's. */
      groups?: TableGroup[];
      /**
       * Present only when a header cell ends ` {quoted}`: marks each column whose body cells hold another publisher's
       * words as written (the renderer marks them `data-quoted`, so `copy-check`'s AI idiom and claim-tag
       * groups skip them; process voice still reads them).
       */
      quoted?: boolean[];
    }
  | { kind: "quote"; content: Inline[] }
  | { kind: "figures"; items: Figure[] };

/** A table's group row: its heading, and the index in `rows` of the first row under it. */
export interface TableGroup {
  before: number;
  content: Inline[];
}

/** One figure from a `!figure` line. */
export interface Figure {
  /** The line it is on, for the build's errors. */
  line: number;
  /** The file's base name in `content/materials/figures/`, without `.svg`. */
  name: string;
  alt: string;
  caption: string;
  note?: string;
  /** Where the site serves the file and its size, set by the build once it has read the file. */
  image?: FigureImage;
}

export interface FigureImage {
  src: string;
  width: number;
  height: number;
  /** Whether it may be on the first screen, so loads at once rather than lazily. */
  eager: boolean;
}

const HEADING = /^(#{1,6}) +(.+?)\s*$/;
const BULLET = /^- +(.*)$/;
const NUMBERED = /^(\d{1,9})\. +(.*)$/;
/** Line starts of block constructs this parser does not render. */
const UNSUPPORTED = /^(?:#|\||>>|```|~~~|\s{4}|\t|<|\*\s|\+\s|\*\*\*|---|___|!\[)/;
const HEADING_ID = /^(.*?)\s+\{#([^}]*)\}$/;
/** A table header cell's closing mark, after white space, that its column quotes another publisher's words. */
const QUOTED_MARK = "{quoted}";

/** A header cell without its `{quoted}` mark, or `null` when it has none. A suffix test, linear in the cell. */
function quotedColumn(cell: string): string | null {
  if (!cell.endsWith(QUOTED_MARK)) return null;
  const rest = cell.slice(0, -QUOTED_MARK.length);
  return /\s$/.test(rest) ? rest.trimEnd() : null;
}
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const QUOTE = /^> ?(.*)$/;
const ALIGN_CELL = /^:?-{3,}(:?)$/;
/** A line that means to be a figure; it must then match `FIGURE` exactly. */
const FIGURE_LIKE = /^!figure/i;
const FIGURE = /^!figure(?: (.*))?$/;
const FIGURE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A rejected token's length, the one thing a message says about it. */
const characters = (text: string): string => (text.length === 1 ? "1 character" : `${text.length} characters`);

function figure(rest: string, line: number): Figure {
  const where = `line ${line}`;
  const fields = rest.split("|").map((field) => field.trim());
  const [name = "", alt = "", caption, note] = fields;
  if (fields.length < 3 || fields.length > 4 || caption === undefined) {
    throw new Error(
      `markdown ${where}: a figure is "!figure name | alternative text | caption", with an optional "| note"`,
    );
  }
  if (!FIGURE_NAME.test(name)) {
    throw new Error(
      `markdown ${where}: a figure name of ${characters(name)} is not a base name in content/materials/figures/ (no path, URL or extension)`,
    );
  }
  if (alt === "") throw new Error(`markdown ${where}: figure ${name} has no alternative text`);
  if (caption === "") throw new Error(`markdown ${where}: figure ${name} has no caption`);
  if (note === "") throw new Error(`markdown ${where}: figure ${name} has an empty note`);
  return note === undefined ? { line, name, alt, caption } : { line, name, alt, caption, note };
}

/** The cells of a `| a | b |` row, split on unescaped pipes; the escapes stay for `parseInline`. */
function cells(line: string, where: string): string[] {
  if (!line.startsWith("|") || !line.endsWith("|") || line.endsWith("\\|")) {
    throw new Error(`markdown ${where}: a table row must start and end with |`);
  }
  const out: string[] = [];
  let cell = "";
  for (let i = 1; i < line.length - 1; i++) {
    const c = line[i];
    if (c === "\\" && i + 1 < line.length - 1) {
      cell += c + line[i + 1];
      i++;
    } else if (c === "|") {
      out.push(cell.trim());
      cell = "";
    } else cell += c;
  }
  out.push(cell.trim());
  return out;
}

/** `parseInline`, with a problem reported at `line` of the Markdown source. */
function inlineAt(text: string, line: number): Inline[] {
  try {
    return parseInline(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(message.replace(/^markdown: /, `markdown line ${line}: `));
  }
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  /** A block's text, by the line it starts on (a list item's, a table row's, a paragraph's or a quote's first). */
  type Text = { text: string; line: number };
  /** A table's group row: its heading, the line it is on, and the index of the first row under it. */
  type Group = TableGroup & { line: number };
  const noRowsUnder = (group: Group) => new Error(`markdown line ${group.line}: a group row has no rows under it`);
  let paragraph: Text[] = [];
  let list: { ordered: boolean; start: number; items: Text[] } | undefined;
  let table:
    | {
        align: ("left" | "right")[];
        head: string[];
        quoted: boolean[];
        headLine: number;
        rows: Text[][];
        groups: Group[];
      }
    | undefined;
  let quote: Text[] = [];
  let figures: Figure[] = [];
  const joined = (parts: Text[]): Inline[] => inlineAt(parts.map((part) => part.text).join(" "), parts[0]?.line ?? 0);

  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", content: joined(paragraph) });
    if (list) {
      const { ordered, start, items } = list;
      blocks.push({ kind: "list", ordered, start, items: items.map((item) => inlineAt(item.text, item.line)) });
    }
    if (table) {
      const { align, head, quoted, headLine, rows, groups } = table;
      const last = groups[groups.length - 1];
      if (last && last.before === rows.length) throw noRowsUnder(last);
      blocks.push({
        kind: "table",
        align,
        head: head.map((cell) => inlineAt(cell, headLine)),
        rows: rows.map((row) => row.map((cell) => inlineAt(cell.text, cell.line))),
        ...(groups.length > 0 ? { groups: groups.map(({ before, content }) => ({ before, content })) } : {}),
        ...(quoted.includes(true) ? { quoted } : {}),
      });
    }
    if (quote.length > 0) blocks.push({ kind: "quote", content: joined(quote) });
    if (figures.length > 0) blocks.push({ kind: "figures", items: figures });
    paragraph = [];
    figures = [];
    list = undefined;
    table = undefined;
    quote = [];
  };

  const lines = source.split(/\r\n?|\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = (lines[index] ?? "").replace(/\s+$/, "");
    const at = index + 1;
    const where = `line ${at}`;
    if (line === "") {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading?.[1] && heading[2] !== undefined) {
      flush();
      const level = heading[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      const anchored = HEADING_ID.exec(heading[2]);
      if (anchored) {
        const id = anchored[2] ?? "";
        if (!ID.test(id)) throw new Error(`markdown ${where}: a heading id of ${characters(id)} is not kebab-case`);
        blocks.push({ kind: "heading", level, id, content: inlineAt(anchored[1] ?? "", at) });
      } else {
        blocks.push({ kind: "heading", level, content: inlineAt(heading[2], at) });
      }
      continue;
    }
    if (table) {
      if (!line.startsWith("|")) throw new Error(`markdown ${where}: a table ends at a blank line`);
      const row = cells(line, where);
      if (row.length !== table.head.length) {
        throw new Error(`markdown ${where}: table row has ${row.length} cells, expected ${table.head.length}`);
      }
      const first = row[0] === undefined ? [] : inlineAt(row[0], at);
      const restEmpty = row.length > 1 && row.slice(1).every((cell) => cell === "");
      if (restEmpty && first.length === 1 && first[0]?.kind === "strong") {
        const previous = table.groups[table.groups.length - 1];
        if (previous && previous.before === table.rows.length) throw noRowsUnder(previous);
        table.groups.push({ before: table.rows.length, content: first[0].content, line: at });
        continue;
      }
      table.rows.push(row.map((text) => ({ text, line: at })));
      continue;
    }
    if (FIGURE_LIKE.test(line)) {
      const match = FIGURE.exec(line);
      if (!match) throw new Error(`markdown ${where}: unsupported construct`);
      if (figures.length === 0) flush();
      figures.push(figure(match[1] ?? "", index + 1));
      continue;
    }
    // Any other line ends a row of figures.
    if (figures.length > 0) flush();
    if (line.startsWith("|") && paragraph.length === 0 && !list && quote.length === 0) {
      const written = cells(line, where);
      const marked = written.map(quotedColumn);
      const head = written.map((cell, i) => marked[i] ?? cell);
      const next = (lines[index + 1] ?? "").trim();
      if (!next.startsWith("|"))
        throw new Error(`markdown ${where}: unsupported construct: a table needs an alignment row`);
      const delimiter = cells(next, `line ${index + 2}`);
      const align = delimiter.map((cell) => ALIGN_CELL.exec(cell));
      if (align.length !== head.length || align.some((a) => a === null)) {
        throw new Error(`markdown ${where}: a table needs an alignment row with one cell per column`);
      }
      table = {
        align: align.map((a) => (a?.[1] === ":" ? "right" : "left")),
        head,
        quoted: marked.map((m) => m !== null),
        headLine: at,
        rows: [],
        groups: [],
      };
      index++;
      continue;
    }
    const quoted = line.startsWith(">>") ? null : QUOTE.exec(line);
    if (quoted) {
      if (paragraph.length > 0 || list) flush();
      quote.push({ text: (quoted[1] ?? "").trim(), line: at });
      continue;
    }
    if (quote.length > 0) throw new Error(`markdown ${where}: a block quote ends at a blank line`);
    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    if (bullet || numbered) {
      const ordered = numbered !== null;
      const text = (bullet?.[1] ?? numbered?.[2] ?? "").trim();
      const number = numbered ? Number(numbered[1]) : 0;
      if (paragraph.length > 0) flush();
      if (list && list.ordered !== ordered) {
        throw new Error(`markdown ${where}: a new list kind starts without a blank line before it`);
      }
      if (!list) {
        list = { ordered, start: ordered ? number : 1, items: [] };
      } else if (ordered && number !== list.start + list.items.length) {
        throw new Error(`markdown ${where}: list number ${number}, expected ${list.start + list.items.length}`);
      }
      list.items.push({ text, line: at });
      continue;
    }
    if (UNSUPPORTED.test(line)) throw new Error(`markdown ${where}: unsupported construct`);
    const item = list?.items[list.items.length - 1];
    if (item) {
      // A lazy continuation: the line belongs to the list item above it.
      item.text = `${item.text} ${line.trim()}`;
    } else {
      paragraph.push({ text: line.trim(), line: at });
    }
  }
  flush();
  return blocks;
}

/**
 * Whether a character could change how a browser reads a URL: whitespace and ASCII controls (stripped before
 * parsing) and the backslash (read as `/` in `https:` URLs, so `/\\host` is protocol-relative). Security review P2.
 */
function unsafeInUrl(c: string): boolean {
  const code = c.charCodeAt(0);
  return code <= 0x20 || code === 0x7f || c === "\\" || /\s/.test(c);
}

const RELATIVE_BASE = "https://relative.invalid";

/**
 * The query parameters an external link in the notes may keep, per host, with the form each value must have (a
 * regular-expression source): only what the committed research notes cite (29 Nov 2026). The site's own copy of the
 * rule in `packages/schema/src/public-url.ts`, which `apps/web` may not import (it imports types only).
 */
export const NOTE_QUERY_PARAMS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "www.youtube.com": { v: "[A-Za-z0-9_-]{11}" },
  "cdn.shopify.com": { v: "[0-9]{1,12}" },
  "www.hyosungtextile.com": { type: "nylon" },
  "www.gearpatrol.com": { p: "[0-9]{1,12}" },
  "www.carryology.com": { p: "[0-9]{1,12}" },
  "www.heddels.com": { p: "[0-9]{1,12}" },
  "www.testextextile.com": { p: "[0-9]{1,12}" },
  "www.pointseast.com": { p: "[0-9]{1,12}" },
};

/** Other names for a listed host, in lower case: YouTube's bare and mobile hosts share its entry. */
const NOTE_HOST_ALIASES: Readonly<Record<string, string>> = {
  "youtube.com": "www.youtube.com",
  "m.youtube.com": "www.youtube.com",
};

const DOMAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** Names that never reach the public internet. */
const PRIVATE_SUFFIXES = ["localhost", "invalid", "local", "internal", "home.arpa"];
/**
 * Preview hosts, with every subdomain (35 r15, P1): a Shopify visitor-preview link carries its preview token in the
 * host name. The site's own copy of `PREVIEW_HOST_SUFFIXES` in `packages/schema/src/public-url.ts`.
 */
const PREVIEW_SUFFIXES = ["shopifypreview.com"];

/**
 * A public domain name in lower case: two or more ASCII labels, the last not numeric (so no IPv4 literal), and not
 * a local or reserved-private name or a preview host.
 */
function publicHost(host: string): boolean {
  const labels = host.split(".");
  const top = labels[labels.length - 1] ?? "";
  return (
    labels.length >= 2 &&
    labels.every((label) => DOMAIN_LABEL.test(label)) &&
    !/^[0-9]+$/.test(top) &&
    ![...PRIVATE_SUFFIXES, ...PREVIEW_SUFFIXES].some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
  );
}

/** Whether `query` (after the `?`) is exactly the host's one listed parameter, in its exact case and form. */
function listedQuery(host: string, query: string): boolean {
  const params = NOTE_QUERY_PARAMS[NOTE_HOST_ALIASES[host] ?? host] ?? {};
  const eq = query.indexOf("=");
  const name = query.slice(0, eq);
  if (eq <= 0 || !Object.hasOwn(params, name)) return false;
  return new RegExp(`^(?:${params[name]})$`).test(query.slice(eq + 1));
}

/**
 * The public URL rule for a link (35 r12, P1). External: `https://`, a public domain name written in ASCII (any
 * case), no credentials, no port, no fragment, and no query unless it is the host's one `NOTE_QUERY_PARAMS` entry.
 * Same-site: relative, resolving on the page's own origin, a path with an optional `#anchor` and no query. A target
 * holding a character `unsafeInUrl` names is refused before either check.
 */
function allowedHref(href: string): boolean {
  if (href === "" || [...href].some(unsafeInUrl)) return false;
  try {
    if (href.startsWith("https://")) {
      const rest = href.slice("https://".length);
      const authority = rest.split(/[/?#]/, 1)[0] ?? "";
      if (authority === "" || /[@:[\]%]/.test(authority) || href.includes("#")) return false;
      const url = new URL(href);
      const host = url.hostname;
      if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return false;
      if (url.hash !== "" || authority.toLowerCase() !== host || !publicHost(host)) return false;
      const mark = href.indexOf("?");
      return mark === -1 ? url.search === "" : listedQuery(host, href.slice(mark + 1));
    }
    if (href.startsWith("//") || /^[^/?#]*:/.test(href) || href.includes("?")) return false;
    const url = new URL(href, RELATIVE_BASE);
    return url.origin === RELATIVE_BASE && url.search === "";
  } catch {
    return false;
  }
}

/** The index just past the `)` that closes the link target opened at `open` (which holds `(`), or -1. */
function closingParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === undefined || unsafeInUrl(c)) return -1;
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i + 1;
  }
  return -1;
}

const isWordChar = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/**
 * The curly form of a straight quote or apostrophe (S-5 in `docs/writing.md`: the build sets them, not the author).
 * A mark opens only after the start, a space, an opening bracket, a dash or an opening quote, with text straight
 * after it; anything else closes, so an apostrophe (`it's`, `EVERGOODS'`, `*X-Pac*'s`) always comes out as `’`.
 * A backslash-escaped mark (`\"`) and code spans stay straight.
 */
function curlyQuote(mark: "'" | '"', prev: string | undefined, next: string | undefined): string {
  const opens = (prev === undefined || /[\s([{\u2013\u2014/“‘-]/u.test(prev)) && next !== undefined && !/\s/.test(next);
  if (mark === "'") return opens ? "‘" : "’";
  return opens ? "“" : "”";
}

/**
 * `text` with every straight quote and apostrophe set curly by `curlyQuote`, for plain text that is not Markdown, such
 * as a bag card's claims (S-5): it has no escapes or code spans to keep straight.
 */
export function curlyQuotes(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    out += c === "'" || c === '"' ? curlyQuote(c, text[i - 1], text[i + 1]) : c;
  }
  return out;
}

/** The next `token` at or after `from` that no backslash escapes, or -1. */
function unescaped(text: string, token: string, from: number): number {
  for (let at = text.indexOf(token, from); at !== -1; at = text.indexOf(token, at + 1)) {
    let slashes = 0;
    for (let k = at - 1; k >= 0 && text[k] === "\\"; k--) slashes++;
    if (slashes % 2 === 0) return at;
  }
  return -1;
}

/**
 * `find` (the first match at or after a position, or -1) with its last answer remembered: asked for a position at or
 * past the last one asked and not past the match found then, the answer is the same. `parseInline` asks in
 * increasing order, so each search scans the text once in all, however many openers never close (35 r12, P2).
 */
function remembered(find: (from: number) => number): (from: number) => number {
  let asked = Number.POSITIVE_INFINITY;
  let found = -1;
  return (from) => {
    if (from >= asked && (found === -1 || from <= found)) return found;
    asked = from;
    found = find(from);
    return found;
  };
}

/** A run of adjacent source references starts with one of these, read in place (`lastIndex`), never on a copy. */
const SOURCE_REF = /\[\^([1-9]\d{0,3})\]/y;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let plain = "";
  const pushText = () => {
    if (plain !== "") out.push({ kind: "text", text: plain });
    plain = "";
  };
  const linkClose = remembered((from) => unescaped(text, "](", from));
  const nextBracket = remembered((from) => {
    for (let k = from; k < text.length; k++) if (text[k] === "[" || text[k] === "]") return k;
    return -1;
  });
  const codeClose = remembered((from) => unescaped(text, "`", from));
  const strongClose = remembered((from) => unescaped(text, "**", from));
  const starClose = remembered((from) => unescaped(text, "*", from));
  // `_` closes only at a word end, so snake_case stays text.
  const underscoreClose = remembered((from) => {
    let end = unescaped(text, "_", from);
    while (end !== -1 && isWordChar(text[end + 1])) end = unescaped(text, "_", end + 1);
    return end;
  });
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "\\" && /[!-/:-@[-`{-~]/.test(text[i + 1] ?? "")) {
      plain += text[i + 1];
      i += 2;
      continue;
    }
    if (c === "[" && text[i + 1] === "^") {
      const numbers: number[] = [];
      let at = i;
      while (text[at] === "[" && text[at + 1] === "^") {
        SOURCE_REF.lastIndex = at;
        const ref = SOURCE_REF.exec(text);
        if (!ref) throw new Error("markdown: a source reference is not a positive number");
        numbers.push(Number(ref[1]));
        at += ref[0].length;
      }
      pushText();
      out.push({ kind: "refs", numbers });
      i = at;
      continue;
    }
    if (c === "!" && text[i + 1] === "[") throw new Error("markdown: unsupported construct: an image");
    if (c === "[") {
      const close = linkClose(i);
      const bracket = nextBracket(i + 1);
      if (close !== -1 && (bracket === -1 || bracket >= close)) {
        const end = closingParen(text, close + 1);
        if (end === -1) {
          throw new Error(
            "markdown: a link target is not closed, or holds whitespace, a backslash or a control character",
          );
        }
        const href = text.slice(close + 2, end - 1);
        if (!allowedHref(href)) {
          throw new Error(`markdown: a link target of ${characters(href)} does not follow the public URL rule`);
        }
        pushText();
        out.push({ kind: "link", href, content: parseInline(text.slice(i + 1, close)) });
        i = end;
        continue;
      }
    }
    if (c === "`") {
      const end = codeClose(i + 1);
      if (end > i + 1) {
        pushText();
        out.push({ kind: "code", text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (c === "*" && text[i + 1] === "*") {
      const end = strongClose(i + 2);
      if (end > i + 2 && text[i + 2] !== " " && text[end - 1] !== " ") {
        pushText();
        out.push({ kind: "strong", content: parseInline(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if ((c === "*" || c === "_") && text[i + 1] !== c && text[i + 1] !== " " && text[i + 1] !== undefined) {
      // `_` opens only at a word start.
      const opens = c === "*" || !isWordChar(text[i - 1]);
      const end = !opens ? -1 : c === "*" ? starClose(i + 1) : underscoreClose(i + 1);
      if (end > i + 1 && text[end - 1] !== " ") {
        pushText();
        out.push({ kind: "em", content: parseInline(text.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    plain += c === "'" || c === '"' ? curlyQuote(c, text[i - 1], text[i + 1]) : c;
    i++;
  }
  pushText();
  return out;
}

/** The text of inline content with its markup removed. */
export function inlineText(content: readonly Inline[]): string {
  return content
    .map((inline) => ("text" in inline ? inline.text : "content" in inline ? inlineText(inline.content) : ""))
    .join("");
}
