/**
 * Sol security-sol round 3 on 35 (r14), P2: an address or a canary split across adjacent SVG labels
 * (`<text>someone@</text>\n<text>example.org</text>`) was never seen whole, as only `.html` files were also scanned with
 * their tags removed, and the white space between two labels stayed in that form. An `.svg` is now scanned with its
 * tags removed and, as a page is too, with the white space between tags dropped as well, so adjacent text runs join.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { CANARY_MARKER, scanBundle } from "../src/canary.ts";
import type { TempDir } from "./helpers.ts";
import { tempDir, writeTree } from "./helpers.ts";

const temps: TempDir[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) t.cleanup();
});

function scan(files: Record<string, string>) {
  const dir = tempDir("cj-r14-svg-");
  temps.push(dir);
  writeTree(dir.root, files);
  return scanBundle(dir.root);
}

/** The CPU time, in milliseconds, this test's own thread spends scanning `files` (the scan reads them synchronously). */
async function scanCpuMs(files: Record<string, string>): Promise<number> {
  const started = process.threadCpuUsage();
  await scan(files);
  const used = process.threadCpuUsage(started);
  return (used.user + used.system) / 1000;
}

/**
 * The fastest of three scans of each of `reference` and `malformed`, taken in turn. Thread CPU time leaves out the time
 * other processes take on a busy machine, which wall-clock time counted (a busy machine once put a closed style sheet
 * scan at 204 ms against a bound of 100 ms), and alternating the two keeps a slow spell from landing on one side only.
 */
async function fastestAlternating(reference: Record<string, string>, malformed: Record<string, string>) {
  const best = { reference: Number.POSITIVE_INFINITY, malformed: Number.POSITIVE_INFINITY };
  for (let round = 0; round < 3; round++) {
    best.reference = Math.min(best.reference, await scanCpuMs(reference));
    best.malformed = Math.min(best.malformed, await scanCpuMs(malformed));
  }
  return best;
}

const svg = (labels: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40">${labels}</svg>\n`;
const head = CANARY_MARKER.slice(0, 6);
const tail = CANARY_MARKER.slice(6);

describe("addresses and canaries split across adjacent SVG labels (35 r14, P2)", () => {
  test.each([
    ["two adjacent labels", "<text>person@</text><text>example.org</text>", "email"],
    ["two labels on separate lines", "<text>person@</text>\n<text>example.org</text>", "email"],
    ["two indented labels", '<text x="1">person@</text>\n  <text x="2">example.org</text>', "email"],
    ["a label and a tspan", "<text>person@<tspan>example.org</tspan></text>", "email"],
    ["a title and a description", "<title>person@</title>\n<desc>example.org</desc>", "email"],
    [
      "a label with a quoted > in an attribute",
      '<text>person@</text><text aria-label="x > y">example.org</text>',
      "email",
    ],
    ["the canary across two labels", `<text>${head}</text><text>${tail}42</text>`, "canary"],
    ["the canary across two lines", `<text>${head}</text>\n  <text>${tail}42</text>`, "canary"],
  ])("%s is found in a drawing", async (_name, labels, rule) => {
    expect(await scan({ "drawings/x/sketch/x-front.svg": svg(labels) })).toEqual([
      { path: "drawings/x/sketch/x-front.svg", rule },
    ]);
  });

  test("the same split is found in an SVG drawn inline in a page", async () => {
    const page = `<!doctype html><figure><svg><text>person@</text>\n  <text>example.org</text></svg></figure>`;
    expect(await scan({ "bags/x.html": page })).toEqual([{ path: "bags/x.html", rule: "email" }]);
  });

  test("labels that only sit side by side, with no address or marker across them, are not a hit", async () => {
    const labels = "<text>Front</text>\n<text>45 cm</text><text>@ 2x</text>\n<text>example</text><text>CJ-</text>";
    expect(await scan({ "drawings/x/sketch/x-front.svg": svg(labels) })).toEqual([]);
  });
});

describe("markup with a < that never closes is read in one pass, and what follows it is still read (35 r15, P2)", () => {
  test.each([
    ["an unclosed tag before an address split across labels", "<text person@</text><text>example.org</text>", "email"],
    ["a bare < before the canary split by a tspan", `<text>5 < 6 ${head}<tspan>${tail}42</tspan></text>`, "canary"],
    [
      "many bare < before the canary split across labels",
      `${"<".repeat(1000)}<text>${head}</text><text>${tail}42</text>`,
      "canary",
    ],
    [
      "unclosed tags before an address split by a tspan",
      `${"<a ".repeat(1000)}<text>person@<tspan>example.org</tspan></text>`,
      "email",
    ],
  ])("%s is found", async (_name, labels, rule) => {
    expect(await scan({ "drawings/x/sketch/x-front.svg": svg(labels) })).toEqual([
      { path: "drawings/x/sketch/x-front.svg", rule },
    ]);
  });

  // Before this fix the tag pattern rescanned the rest of the file at every unclosed <: 100,000 of them took seconds
  // where plain text takes milliseconds.
  test.each([
    ["100,000 bare <", "<".repeat(100_000)],
    ["40,000 unclosed <a", "<a ".repeat(40_000)],
    ['20,000 <a x=" with unclosed quotes', '<a x="'.repeat(20_000)],
    ['20,000 <a x=">" whose every > is quoted', '<a x=">"'.repeat(20_000)],
    ["20,000 tags with an unclosed quote and a closed one holding >", "<a x='>' y=\"".repeat(20_000)],
  ])("%s scan within a small multiple of plain text of the same length", async (_name, markup) => {
    const path = "drawings/x/sketch/x-front.svg";
    const { reference, malformed } = await fastestAlternating(
      { [path]: "a".repeat(markup.length) },
      { [path]: markup },
    );
    expect(malformed).toBeLessThan(10 * reference + 50);
    expect(
      await scan({ "drawings/x/sketch/x-front.svg": `${markup}<text>${head}</text><text>${tail}42</text>` }),
    ).toEqual([{ path: "drawings/x/sketch/x-front.svg", rule: "canary" }]);
  });
});

describe("the repository's own drawings and fabric figures give no hit (positive control)", () => {
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  const svgsIn = (dir: string): string[] =>
    readdirSync(join(repo, dir))
      .filter((name) => name.endsWith(".svg"))
      .map((name) => `${dir}/${name}`);
  const drawings = readdirSync(join(repo, "drawings"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(repo, "drawings", entry.name, "sketch")))
    .flatMap((entry) => svgsIn(`drawings/${entry.name}/sketch`));
  const figures = svgsIn("content/materials/figures");

  test("every drawing and figure on file is scanned and none is a hit", async () => {
    expect(drawings.length).toBeGreaterThanOrEqual(48);
    expect(figures).toHaveLength(16);
    const dir = tempDir("cj-r14-real-svg-");
    temps.push(dir);
    for (const path of [...drawings, ...figures]) {
      mkdirSync(join(dir.root, path, ".."), { recursive: true });
      copyFileSync(join(repo, path), join(dir.root, path));
    }
    expect(await scanBundle(dir.root)).toEqual([]);
  });
});

describe("markers split across tags holding < or a bare quote are found in a page (35 r15 Claude, P2)", () => {
  const page = (body: string) => `<!doctype html><html><body>${body}</body></html>\n`;

  test.each([
    ["the canary across a tag with < in a quoted value", `<p>${head}<span title="a<b">${tail}x</span></p>`, "canary"],
    ["an address across a tag with < in a quoted value", '<p>person@<span title="a<b">example.org</span></p>', "email"],
    [
      "an address across a tag with a bare ' in an unquoted value",
      "<p>person@<span title=it's>example.org</span></p>",
      "email",
    ],
    [
      "an address across a tag with a quoted value after = and white space",
      '<p>person@<span title = "a<b>c">example.org</span></p>',
      "email",
    ],
    ["the canary across a tag with a stray < among its attributes", `<p>${head}<wbr x <b>${tail}x</p>`, "canary"],
    ["the canary across a tag with a < in its name", `<p>${head}<x<y>${tail}1</p>`, "canary"],
    ["the canary after a bare < in text, split by a tspan", `<p>5 < 6 ${head}<tspan>${tail}1</p>`, "canary"],
    ["an address across a tag with a quoted >", '<p>person@<span aria-label="a > b">example.org</span></p>', "email"],
    ["the canary across a tag with an unclosed quote", `<p>${head}<span title="x>${tail}1</p>`, "canary"],
    [
      "the canary across a tag with = where an attribute name starts",
      `<p>${head}<b ="x>${tail}1 <i title="y">z</i></p>`,
      "canary",
    ],
    [
      "an address across a tag with = where an attribute name starts",
      '<p>someone@exa<b ="x>mple.com <i title="y">z</i></p>',
      "email",
    ],
    [
      "the canary across a bogus end tag holding a quote",
      `<p>${head}</ a="x>${tail}1 <i title="y">z</i></p>`,
      "canary",
    ],
    ["the canary across a comment holding a quote", `<p>${head}<!-- a="x -->${tail}1 <i title="y">z</i></p>`, "canary"],
    ["an address across an unquoted value holding =", '<p>person@<a x=y="z>example.org<b title=">"></b></p>', "email"],
    ["an address across = in a tag name", '<p>person@<a="z>example.org<b title=">"></b></p>', "email"],
    ["the canary across a comment holding >", `<p>${head}<!-- a > b -->${tail}1</p>`, "canary"],
    ["the canary across a CDATA section holding >", `<p>${head}<![CDATA[a > b]]>${tail}1</p>`, "canary"],
    [
      "the canary across both a quoted > tag and an unquoted = quote tag",
      `<p>${head}<span aria-label="a > b"></span><a x=y="z>${tail}1<b title=">"></b></p>`,
      "canary",
    ],
    [
      "an address across both a quoted > tag and an unquoted = quote tag",
      '<p>person@<span aria-label="a > b"></span><a x=y="z>example.org<b title=">"></b></p>',
      "email",
    ],
    [
      "the canary across a quoted > tag and an unquoted value starting with /",
      `<p>${head}<span aria-label="a > b"></span><a x=/"z>${tail}1<b title=">"></b></p>`,
      "canary",
    ],
    [
      "the canary across a quoted > tag and an end tag holding = in its name",
      `<p>${head}<span aria-label="a > b"></span></a="z>${tail}1<b title=">"></b></p>`,
      "canary",
    ],
  ])("%s is found", async (_name, body, rule) => {
    expect(await scan({ "bags/x.html": page(body) })).toEqual([{ path: "bags/x.html", rule }]);
  });
});

describe("comments, CDATA and raw text read as a browser reads them (35 r18, P1/P2)", () => {
  const page = (body: string) => `<!doctype html><html><body>${body}</body></html>\n`;
  // A marker in four pieces around two tags that throw off the quote-free and stray-< readings: a quoted > and an
  // unclosed quote. Only the reading as a browser parses it joins the pieces, so each case below tests that reading.
  const [c1, c2, c3, c4] = [0, 5, 6, 7].map((at, i, ends) => CANARY_MARKER.slice(at, ends[i + 1]));
  const canary = (gap: string, end = "") =>
    `<p>${c1}<span aria-label="a > b"></span>${c2}<span title='x>${c3}${gap}${c4}1${end}</p>`;
  const email = (gap: string, end = "") =>
    `<p>person@exa<span aria-label="a > b"></span>m<span title='x>ple${gap}.org${end}</p>`;

  test.each([
    ["the canary across <!-->", canary("<!-->"), "canary"],
    ["an address across <!-->", email("<!-->"), "email"],
    ["the canary across <!--->", canary("<!--->"), "canary"],
    ["an address across <!--->", email("<!--->"), "email"],
    [
      "the canary across a comment holding > closed by --!>",
      `<p>${CANARY_MARKER.slice(0, 6)}<!-- a > b --!>${CANARY_MARKER.slice(6)}1</p>`,
      "canary",
    ],
    [
      "the canary inside a paragraph between a --!> comment and a later -->",
      `<!-- a --!>${canary("")}<!-- b -->`,
      "canary",
    ],
    [
      "an address inside a paragraph between a --!> comment and a later -->",
      `<!-- a --!>${email("")}<!-- b -->`,
      "email",
    ],
    ["the canary across a CDATA section, a bogus comment in HTML", canary("<![CDATA[x>", "]]>"), "canary"],
    ["an address across a CDATA section, a bogus comment in HTML", email("<![CDATA[x>", "]]>"), "email"],
    [
      "the canary after a style sheet holding <!--",
      `<style>/* <!-- */</style><p>${CANARY_MARKER.slice(0, 6)}<span title="a<b > c">${CANARY_MARKER.slice(6)}123</span></p>`,
      "canary",
    ],
    [
      "an address after a script holding <",
      `<script>if (a <b) x()</script><p>person@<span title="a<b > c">example.org</span></p>`,
      "email",
    ],
    [
      "the canary after an upper-case style sheet holding <!--",
      `<STYLE media="all">/* <!-- */</Style ><p>${CANARY_MARKER.slice(0, 6)}<span title="a<b > c">${CANARY_MARKER.slice(6)}123</span></p>`,
      "canary",
    ],
  ])("%s is found in a page", async (_name, body, rule) => {
    expect(await scan({ "bags/x.html": `<!doctype html>${body}\n` })).toEqual([{ path: "bags/x.html", rule }]);
  });

  test.each([
    ["an address", '<svg xmlns="http://www.w3.org/2000/svg"><text>alice<![CDATA[@]]>example.com</text></svg>', "email"],
    [
      "the canary",
      `<svg><text>${CANARY_MARKER.slice(0, 6)}<![CDATA[${CANARY_MARKER.slice(6)}]]>123</text></svg>`,
      "canary",
    ],
  ])("%s split by a CDATA section in SVG is found, in a drawing and inline in a page", async (_name, markup, rule) => {
    expect(await scan({ "drawings/x/sketch/x-front.svg": `${markup}\n` })).toEqual([
      { path: "drawings/x/sketch/x-front.svg", rule },
    ]);
    expect(await scan({ "bags/x.html": page(`<figure>${markup}</figure>`) })).toEqual([{ path: "bags/x.html", rule }]);
  });

  test("a style sheet or script with no end tag leaves the rest of the page read as markup", async () => {
    const body = `<style>p{}<p>${CANARY_MARKER.slice(0, 6)}<span aria-label="a > b">${CANARY_MARKER.slice(6)}1</span></p>`;
    expect(await scan({ "bags/x.html": page(body) })).toEqual([{ path: "bags/x.html", rule: "canary" }]);
  });

  test("self-closed <style/> in SVG and <style> inside <title> do not swallow markers before a later </style> (35 r18 Claude, P2)", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><style/><text>${CANARY_MARKER.slice(0, 6)}<!-- > -->${CANARY_MARKER.slice(6)}1</text><style>.a{}</style></svg>\n`;
    expect(await scan({ "drawings/x/sketch/x-front.svg": svg })).toEqual([
      { path: "drawings/x/sketch/x-front.svg", rule: "canary" },
    ]);
    const html = `<!doctype html><head><title><style></title></head><body><p>${CANARY_MARKER.slice(0, 6)}<!-- > -->${CANARY_MARKER.slice(6)}1</p><style>p{}</style></body>\n`;
    expect(await scan({ "bags/x.html": html })).toEqual([{ path: "bags/x.html", rule: "canary" }]);
  });

  test("a stylesheet, script, comments and CDATA with nothing hidden around them are not a hit", async () => {
    const body =
      "<style>a::after{content:'@'}</style><script>if (a <b) x()</script><!-- note --!><p>Front<!--->45 cm</p>" +
      "<svg><text>Side<![CDATA[ @ ]]>2x</text></svg>";
    expect(await scan({ "bags/x.html": page(body) })).toEqual([]);
  });

  test.each([
    ["20,000 unclosed <!--", "<!--".repeat(20_000)],
    ["20,000 comments closed only by --!>", "<!-- a --!>".repeat(20_000)],
    ["20,000 comments closed only by -->", "<!-- a -->".repeat(20_000)],
    ["20,000 unclosed <style>", "<style>".repeat(20_000)],
    ["20,000 unclosed <script x>", "<script x>".repeat(20_000)],
    ["20,000 style sheets each closed", "<style>a</style>".repeat(20_000)],
    ["20,000 unclosed <![CDATA[", "<![CDATA[".repeat(20_000)],
    ["20,000 CDATA sections each closed", "<![CDATA[a>b]]>".repeat(20_000)],
  ])("%s scan within a small multiple of plain text of the same length", async (_name, markup) => {
    for (const path of ["bags/x.html", "drawings/x/sketch/x-front.svg"]) {
      const { reference, malformed } = await fastestAlternating(
        { [path]: "a".repeat(markup.length) },
        { [path]: markup },
      );
      expect(malformed).toBeLessThan(10 * reference + 50);
    }
  });
});
