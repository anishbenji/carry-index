import { describe, expect, it } from "vitest";
import { omitEndTags } from "../build/end-tags.ts";

/**
 * What the standard's parser builds from this markup, kept here for the tags `omitEndTags` leaves out: an end tag missing
 * where it is optional is put back from the parser's own rules ("in body", "in table body"), not from this module's.
 */
function restore(html: string): string {
  const open: string[] = [];
  let out = "";
  const pop = () => {
    out += `</${open.pop()}>`;
  };
  /** Closes the innermost `names` element, unless one of `walls` is nearer. */
  const end = (names: readonly string[], walls: readonly string[]) => {
    const at = open.findLastIndex((tag) => names.includes(tag) || walls.includes(tag));
    if (at >= 0 && names.includes(open[at] ?? "")) while (open.length > at) pop();
  };
  const special = ["ul", "ol", "dl", "table", "tbody", "thead", "td", "th", "section", "template"];
  for (const [token, slash, name = ""] of html.matchAll(/<(\/?)([a-z0-9]+)[^>]*>|[^<]+/g)) {
    if (slash) {
      while (open.length > 0 && open.at(-1) !== name) pop();
      pop();
    } else if (name) {
      if (/^(?:p|div|ul|ol|dl|table|section|h[1-6]|li|dt|dd)$/.test(name)) {
        if (name === "li") end(["li"], special);
        if (name === "dt" || name === "dd") end(["dt", "dd"], special);
        end(["p"], ["table", "td", "th", "template"]);
      }
      if (name === "tr") end(["tr"], ["table"]);
      out += token;
      if (!/^(?:br|img|input)$/.test(name)) open.push(name);
    } else out += token;
  }
  while (open.length > 0) pop();
  return out;
}

describe("omitEndTags", () => {
  it.each([
    ["list items", "<ul><li>a</li><li>b</li></ul>", "<ul><li>a<li>b</ul>"],
    ["nested lists", "<ol><li><ul><li>a</li></ul></li></ol>", "<ol><li><ul><li>a</ul></ol>"],
    ["terms", "<dl><div><dt>a</dt><dd>b</dd></div></dl>", "<dl><div><dt>a<dd>b</div></dl>"],
    ["several terms", "<dl><dt>a</dt><dt>b</dt><dd>c</dd><dd>d</dd></dl>", "<dl><dt>a<dt>b<dd>c<dd>d</dl>"],
    ["paragraphs", "<div><p>a</p><p>b</p><h2>c</h2></div>", "<div><p>a<p>b<h2>c</h2></div>"],
    ["a paragraph that ends an item", "<ul><li><p>a</p></li><li>b</li></ul>", "<ul><li><p>a<li>b</ul>"],
    [
      "rows, whose cells keep theirs",
      "<table><thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr><tr><td>c</td></tr></tbody></table>",
      "<table><thead><tr><th>a</th></thead><tbody><tr><td>b</td><tr><td>c</td></tbody></table>",
    ],
    ["inside a template", "<template><ul><li>a</li></ul></template>", "<template><ul><li>a</ul></template>"],
  ])("leaves out the end tags of %s, and a parser puts them back", (_, html, short) => {
    expect(omitEndTags(html)).toBe(short);
    expect(restore(short)).toBe(html);
  });

  it.each([
    ["text follows", "<ul><li>a</li> <li>b</li></ul>", "<ul><li>a</li> <li>b</ul>"],
    ["a comment follows", "<div><p>a</p><!-- b --><p>c</p></div>", "<div><p>a</p><!-- b --><p>c</div>"],
    [
      "a comment ending in --!> follows",
      "<div><p>a</p><!-- b --!><p>c</p></div>",
      "<div><p>a</p><!-- b --!><p>c</div>",
    ],
    ["an inline element follows a paragraph", "<div><p>a</p><a>b</a></div>", "<div><p>a</p><a>b</a></div>"],
    ["a list follows an item", "<ul><li>a</li></ul><ul><li>b</li></ul>", "<ul><li>a</ul><ul><li>b</ul>"],
    ["a term ends its group", "<dl><div><dt>a</dt></div></dl>", "<dl><div><dt>a</dt></div></dl>"],
    ["a paragraph ends a link", "<a><p>b</p></a>", "<a><p>b</p></a>"],
    ["a paragraph ends a label", "<label><p>b</p></label>", "<label><p>b</p></label>"],
    ["the markup ends", "<p>a</p>", "<p>a</p>"],
    ["a paragraph precedes a script", "<div><p>a</p><script>1</script></div>", "<div><p>a</p><script>1</script></div>"],
  ])("keeps the end tag when %s", (_, html, short) => {
    expect(omitEndTags(html)).toBe(short);
  });

  it("copies attributes, void and SVG elements, and text-only elements as they are", () => {
    const html =
      `<div title="a > b </li>" data-x='<p>"' hidden><img alt="" /><br><svg width="1"><path d="M0 0"/><g></g></svg>` +
      `<svg/><script>if (a<b) "</p><p>"</script><style>a>b{}</style><noscript><ul><li>a</li><li>b</li></ul></noscript></div>`;
    expect(omitEndTags(html)).toBe(html);
  });

  it.each(["iframe", "noembed", "noframes", "xmp"])("copies the text of <%s> as it is", (name) => {
    const html = `<div><${name}><div><p>A</p><p>B</p></div></${name}></div>`;
    expect(omitEndTags(html)).toBe(html);
  });

  it.each([
    ["an element left open", "<div><p>a</p>", "<div> is not closed"],
    ["a stray end tag", "<div>a</div></p>", "</p> closes <nothing>"],
    ["elements that cross", "<b><i>a</b></i>", "</b> closes <i>"],
    ["an HTML element that closes itself", "<div/>", "<div/> does not close itself"],
    ["an open script", "<script>1", "<script> is not closed"],
    ["a bare <", "<div>a < b</div>", "unreadable markup"],
  ])("stops the build on %s", (_, html, message) => {
    expect(() => omitEndTags(html)).toThrow(message);
  });
});
