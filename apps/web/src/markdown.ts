/**
 * The Markdown subset the fabric notes in `content/materials/` use, parsed at build time into a plain tree that the
 * Solid components in `Markdown.tsx` render (Solid escapes every text value, so the tree holds text, never markup).
 *
 * Blocks: ATX headings (`#` to `######`, with an optional `{#id}` anchor), paragraphs (lines joined with a space),
 * `-` lists and `1.` lists (one line per item, lazy continuation lines joined), pipe tables (a header row, an
 * alignment row, then rows with as many cells) and block quotes (`> ` lines, one paragraph). Inline: links, code
 * spans, `*em*`/`_em_`, `**strong**`, source references (`[^3]`, adjacent ones grouped) and backslash escapes of
 * ASCII punctuation. Links may be `https:` or relative only. Anything else (fenced or indented code, raw HTML,
 * images, thematic breaks, nested quotes, `*` and `+` lists) throws, so the build stops instead of shipping a
 * construct shown wrongly.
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
  | { kind: "link"; href: string; content: Inline[] }
  /** Source references; `base` is the page their numbered list is on, when not this one. */
  | { kind: "refs"; numbers: number[]; base?: string };

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; id?: string; content: Inline[] }
  | { kind: "paragraph"; content: Inline[] }
  | { kind: "list"; ordered: boolean; start: number; items: Inline[][] }
  | { kind: "table"; align: ("left" | "right")[]; head: Inline[][]; rows: Inline[][][] }
  | { kind: "quote"; content: Inline[] }
  | { kind: "figures"; items: Figure[] };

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
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const QUOTE = /^> ?(.*)$/;
const ALIGN_CELL = /^:?-{3,}(:?)$/;
/** A line that means to be a figure; it must then match `FIGURE` exactly. */
const FIGURE_LIKE = /^!figure/i;
const FIGURE = /^!figure(?: (.*))?$/;
const FIGURE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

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
      `markdown ${where}: figure ${JSON.stringify(name)} is not a base name in content/materials/figures/ (no path, URL or extension)`,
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

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; start: number; items: string[] } | undefined;
  let table: { align: ("left" | "right")[]; head: string[]; rows: string[][] } | undefined;
  let quote: string[] = [];
  let figures: Figure[] = [];

  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", content: parseInline(paragraph.join(" ")) });
    if (list) blocks.push({ ...list, kind: "list", items: list.items.map(parseInline) });
    if (table) {
      const { align, head, rows } = table;
      blocks.push({ kind: "table", align, head: head.map(parseInline), rows: rows.map((r) => r.map(parseInline)) });
    }
    if (quote.length > 0) blocks.push({ kind: "quote", content: parseInline(quote.join(" ")) });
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
    const where = `line ${index + 1}`;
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
        if (!ID.test(id)) throw new Error(`markdown ${where}: heading id ${JSON.stringify(id)} is not kebab-case`);
        blocks.push({ kind: "heading", level, id, content: parseInline(anchored[1] ?? "") });
      } else {
        blocks.push({ kind: "heading", level, content: parseInline(heading[2]) });
      }
      continue;
    }
    if (table) {
      if (!line.startsWith("|")) throw new Error(`markdown ${where}: a table ends at a blank line`);
      const row = cells(line, where);
      if (row.length !== table.head.length) {
        throw new Error(`markdown ${where}: table row has ${row.length} cells, expected ${table.head.length}`);
      }
      table.rows.push(row);
      continue;
    }
    if (FIGURE_LIKE.test(line)) {
      const match = FIGURE.exec(line);
      if (!match) throw new Error(`markdown ${where}: unsupported construct: ${line.slice(0, 40)}`);
      if (figures.length === 0) flush();
      figures.push(figure(match[1] ?? "", index + 1));
      continue;
    }
    // Any other line ends a row of figures.
    if (figures.length > 0) flush();
    if (line.startsWith("|") && paragraph.length === 0 && !list && quote.length === 0) {
      const head = cells(line, where);
      const next = (lines[index + 1] ?? "").trim();
      if (!next.startsWith("|"))
        throw new Error(`markdown ${where}: unsupported construct: a table needs an alignment row`);
      const delimiter = cells(next, `line ${index + 2}`);
      const align = delimiter.map((cell) => ALIGN_CELL.exec(cell));
      if (align.length !== head.length || align.some((a) => a === null)) {
        throw new Error(`markdown ${where}: a table needs an alignment row with one cell per column`);
      }
      table = { align: align.map((a) => (a?.[1] === ":" ? "right" : "left")), head, rows: [] };
      index++;
      continue;
    }
    const quoted = line.startsWith(">>") ? null : QUOTE.exec(line);
    if (quoted) {
      if (paragraph.length > 0 || list) flush();
      quote.push((quoted[1] ?? "").trim());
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
      list.items.push(text);
      continue;
    }
    if (UNSUPPORTED.test(line)) throw new Error(`markdown ${where}: unsupported construct: ${line.slice(0, 40)}`);
    if (list) {
      // A lazy continuation: the line belongs to the list item above it.
      const last = list.items.length - 1;
      list.items[last] = `${list.items[last]} ${line.trim()}`;
    } else {
      paragraph.push(line.trim());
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
 * `https:` with a host, or relative and resolving on the page's own origin. A target holding a character
 * `unsafeInUrl` names is refused before either check.
 */
function allowedHref(href: string): boolean {
  if (href === "" || [...href].some(unsafeInUrl)) return false;
  try {
    if (href.startsWith("https://")) {
      const url = new URL(href);
      return /^https:\/\/[^/?#]/.test(href) && url.protocol === "https:" && url.hostname !== "";
    }
    if (href.startsWith("//") || /^[^/?#]*:/.test(href)) return false;
    return new URL(href, RELATIVE_BASE).origin === RELATIVE_BASE;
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

/** The next `token` at or after `from` that no backslash escapes, or -1. */
function unescaped(text: string, token: string, from: number): number {
  for (let at = text.indexOf(token, from); at !== -1; at = text.indexOf(token, at + 1)) {
    let slashes = 0;
    for (let k = at - 1; k >= 0 && text[k] === "\\"; k--) slashes++;
    if (slashes % 2 === 0) return at;
  }
  return -1;
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let plain = "";
  const pushText = () => {
    if (plain !== "") out.push({ kind: "text", text: plain });
    plain = "";
  };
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
        const ref = /^\[\^([1-9]\d{0,3})\]/.exec(text.slice(at));
        if (!ref) throw new Error(`markdown: source reference is not a positive number: "${text.slice(at, at + 12)}"`);
        numbers.push(Number(ref[1]));
        at += ref[0].length;
      }
      pushText();
      out.push({ kind: "refs", numbers });
      i = at;
      continue;
    }
    if (c === "!" && text[i + 1] === "[")
      throw new Error(`markdown: unsupported construct: image at "${text.slice(i, i + 30)}"`);
    if (c === "[") {
      const close = unescaped(text, "](", i);
      const label = close === -1 ? "" : text.slice(i + 1, close);
      if (close !== -1 && !label.includes("[") && !label.includes("]")) {
        const end = closingParen(text, close + 1);
        const href = end === -1 ? "" : text.slice(close + 2, end - 1);
        if (end === -1 || !allowedHref(href)) {
          throw new Error(`markdown: link target not allowed or not closed: "${text.slice(i, i + 60)}"`);
        }
        pushText();
        out.push({ kind: "link", href, content: parseInline(label) });
        i = end;
        continue;
      }
    }
    if (c === "`") {
      const end = unescaped(text, "`", i + 1);
      if (end > i + 1) {
        pushText();
        out.push({ kind: "code", text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (c === "*" && text[i + 1] === "*") {
      const end = unescaped(text, "**", i + 2);
      if (end > i + 2 && text[i + 2] !== " " && text[end - 1] !== " ") {
        pushText();
        out.push({ kind: "strong", content: parseInline(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if ((c === "*" || c === "_") && text[i + 1] !== c && text[i + 1] !== " " && text[i + 1] !== undefined) {
      // `_` opens only at a word start and closes only at a word end, so snake_case stays text.
      const opens = c === "*" || !isWordChar(text[i - 1]);
      let end = unescaped(text, c, i + 1);
      while (end !== -1 && c === "_" && isWordChar(text[end + 1])) end = unescaped(text, c, end + 1);
      if (opens && end > i + 1 && text[end - 1] !== " ") {
        pushText();
        out.push({ kind: "em", content: parseInline(text.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    plain += c;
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
