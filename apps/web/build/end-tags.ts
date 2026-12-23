/**
 * Leaves out the end tags the HTML standard makes optional, so a page is smaller and the browser still builds the same
 * document from it ("Optional tags", https://html.spec.whatwg.org/multipage/syntax.html#optional-tags).
 *
 * It reads the renderer's markup token by token and keeps the open elements, so each decision is made from the element's
 * real parent and from what really comes next. Markup it does not know how to read, or that is not balanced, stops the
 * build. Nothing but end tags is ever left out.
 *
 * Table cells keep their end tags: the copy check needs them to recognise placeholder values.
 */

/** A `</p>` is optional before these (the standard's list). */
const AFTER_P = new Set(
  (
    "address article aside blockquote details dialog div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 " +
    "header hgroup hr main menu nav ol p pre section table ul"
  ).split(" "),
);
/** The parents a `</p>` may be left out at the end of. The standard rules out others, such as `a`, and a browser `span`. */
const P_PARENTS = new Set(
  "article aside blockquote body dd details div dialog fieldset figcaption figure footer form header li main nav section td th".split(
    " ",
  ),
);

/** For each element: what may follow it, and the parents it may end, when its end tag is left out. */
const OPTIONAL: Readonly<Record<string, { before: ReadonlySet<string>; ends: ReadonlySet<string> }>> = {
  li: { before: new Set(["li"]), ends: new Set(["ul", "ol", "menu"]) },
  // The standard has no rule for a `dt` that ends its list.
  dt: { before: new Set(["dt", "dd"]), ends: new Set() },
  dd: { before: new Set(["dt", "dd"]), ends: new Set(["dl", "div"]) },
  p: { before: AFTER_P, ends: P_PARENTS },
  tr: { before: new Set(["tr"]), ends: new Set(["thead", "tbody", "tfoot"]) },
};

const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));
/**
 * Elements read as text up to their end tag. With scripts on, a browser reads `noscript` that way, so a tag left out
 * inside one would change the text it holds.
 */
const TEXT_ONLY = new Set(["script", "style", "textarea", "title", "noscript", "iframe", "noembed", "noframes", "xmp"]);

/** A comment, an end tag, a start tag with its attributes, or text. */
const TOKEN =
  /(<!--[\s\S]*?--!?>)|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)(?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*(\/?)>|([^<]+)/gy;

export function omitEndTags(html: string): string {
  const open: string[] = [];
  let out = "";
  /** An end tag that may be left out, held until the next token decides; every other token is written at once. */
  let held: string | undefined;
  const settle = (starts?: string, ends?: string): void => {
    if (held === undefined) return;
    const rule = OPTIONAL[held];
    const optional =
      (starts !== undefined && rule?.before.has(starts)) || (ends !== undefined && rule?.ends.has(ends)) || false;
    if (!optional) out += `</${held}>`;
    held = undefined;
  };
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < html.length) {
    const from = TOKEN.lastIndex;
    const match = TOKEN.exec(html);
    if (!match) throw new Error(`end tags: unreadable markup at ${JSON.stringify(html.slice(from, from + 40))}`);
    const [token, , closes, opens, slash] = match;
    if (closes !== undefined) {
      const name = closes.toLowerCase();
      if (open.at(-1) !== name) throw new Error(`end tags: </${name}> closes <${open.at(-1) ?? "nothing"}>`);
      open.pop();
      settle(undefined, name);
      if (Object.hasOwn(OPTIONAL, name)) held = name;
      else out += token;
    } else if (opens !== undefined) {
      const name = opens.toLowerCase();
      settle(name);
      out += token;
      if (VOID.has(name)) continue;
      // Only SVG and MathML elements close themselves; HTML ignores the slash.
      if (slash && open.includes("svg")) continue;
      if (slash && name !== "svg") throw new Error(`end tags: <${name}/> does not close itself`);
      if (slash) continue;
      if (TEXT_ONLY.has(name) && !open.includes("svg")) {
        const closing = new RegExp(`</${name}(?=[\\s>])`, "gi");
        closing.lastIndex = TOKEN.lastIndex;
        const end = closing.exec(html)?.index;
        if (end === undefined) throw new Error(`end tags: <${name}> is not closed`);
        out += html.slice(TOKEN.lastIndex, end);
        TOKEN.lastIndex = end;
      }
      open.push(name);
    } else {
      settle();
      out += token;
    }
  }
  if (open.length > 0) throw new Error(`end tags: <${open.at(-1)}> is not closed`);
  settle();
  return out;
}
