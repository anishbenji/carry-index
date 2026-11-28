/**
 * The Markdown subset the fabric notes in `content/materials/` use, parsed at build time into a plain tree that the
 * Solid components in `Markdown.tsx` render (Solid escapes every text value, so the tree holds text, never markup).
 *
 * Blocks: ATX headings (`#` to `######`), paragraphs (lines joined with a space), `-` lists and `1.` lists (one line
 * per item, lazy continuation lines joined). Inline: links, code spans, `*em*`/`_em_` and `**strong**`. Links may be
 * `https:` or relative only. Anything else (tables, block quotes, fenced or indented code, raw HTML, images, thematic
 * breaks, `*` and `+` lists) throws, so the build stops instead of shipping a construct shown wrongly.
 */

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "em"; content: Inline[] }
  | { kind: "strong"; content: Inline[] }
  | { kind: "link"; href: string; content: Inline[] };

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; content: Inline[] }
  | { kind: "paragraph"; content: Inline[] }
  | { kind: "list"; ordered: boolean; start: number; items: Inline[][] };

const HEADING = /^(#{1,6}) +(.+?)\s*$/;
const BULLET = /^- +(.*)$/;
const NUMBERED = /^(\d{1,9})\. +(.*)$/;
/** Line starts of block constructs this parser does not render. */
const UNSUPPORTED = /^(?:#|\||>|```|~~~|\s{4}|\t|<|\*\s|\+\s|\*\*\*|---|___|!\[)/;

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; start: number; items: string[] } | undefined;

  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", content: parseInline(paragraph.join(" ")) });
    if (list) blocks.push({ ...list, kind: "list", items: list.items.map(parseInline) });
    paragraph = [];
    list = undefined;
  };

  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.replace(/\s+$/, "");
    const where = `line ${index + 1}`;
    if (line === "") {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading?.[1] && heading[2] !== undefined) {
      flush();
      const level = heading[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ kind: "heading", level, content: parseInline(heading[2]) });
      continue;
    }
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

/** `https:` absolute, or relative with no scheme and no protocol-relative `//`. Checked on the raw target. */
function allowedHref(href: string): boolean {
  if (href.startsWith("https://")) return true;
  return /^[A-Za-z0-9/.#_~%-]/.test(href) && !href.startsWith("//") && !/^[^/?#]*:/.test(href);
}

/** The index just past the `)` that closes the link target opened at `open` (which holds `(`), or -1. */
function closingParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === " " || c === "\t") return -1;
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i + 1;
  }
  return -1;
}

const isWordChar = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}]/u.test(c);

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
    if (c === "!" && text[i + 1] === "[")
      throw new Error(`markdown: unsupported construct: image at "${text.slice(i, i + 30)}"`);
    if (c === "[") {
      const close = text.indexOf("](", i);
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
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        pushText();
        out.push({ kind: "code", text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (c === "*" && text[i + 1] === "*") {
      const end = text.indexOf("**", i + 2);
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
      let end = text.indexOf(c, i + 1);
      while (end !== -1 && c === "_" && isWordChar(text[end + 1])) end = text.indexOf(c, end + 1);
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
  return content.map((inline) => ("text" in inline ? inline.text : inlineText(inline.content))).join("");
}
