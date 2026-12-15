import { readdirSync, readFileSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MAX_FILE_BYTES } from "../../deploy/src/seal.ts";
import type { VolumeUnitSteps } from "../../deploy/src/volume-units.ts";
import { findingSteps, gateSteps } from "../../deploy/src/volume-units.ts";
import {
  checkBuiltPagesForCubicInches,
  findCubicInches,
  hasCubicInches,
  VOLUME_UNITS_CI_HINT,
  VOLUME_UNITS_EXCERPTS_PER_BUILD,
  VOLUME_UNITS_EXCERPTS_PER_PAGE,
} from "../src/volume-units.ts";
import { findRegexes, makeTree, unboundedQuantifiers } from "./helpers.ts";

const page = (body: string) =>
  `<!doctype html><html lang="en"><head><title>A bag</title></head><body>\n${body}\n</body></html>`;

const scan = (html: string) => {
  const findings = findCubicInches(html);
  expect(hasCubicInches(html), "hasCubicInches disagrees with findCubicInches").toBe(findings.length > 0);
  return findings;
};

describe("findCubicInches (units rule 5: volume reads in litres in both unit systems)", () => {
  it("passes a page whose volumes are all in litres, inches for lengths and laptops included", () => {
    const html = page(
      '<p>Twelve backpacks, <span class="litres">15 L</span> to <span class="litres">28 L</span>.</p>' +
        '<p>Laptop 16" · 18.9 in tall · 1.15 lb · 19.2 L/lb · cubicle in town · focus in on it · a cucumber in brine</p>',
    );
    expect(scan(html)).toEqual([]);
  });

  it.each([
    ["1343 cu in", "cu in"],
    ["1343 CU IN", "CU IN"],
    ["1343 cu. in.", "cu. in."],
    ["1343 cu.in", "cu.in"],
    ["1343&nbsp;cu&nbsp;in", "cu in"],
    ["1343 cu&#160;in", "cu in"],
    ["1343 in³", "in³"],
    ["1343 in&sup3;", "in³"],
    ["1343 in&#179;", "in³"],
    ["1343 in&#xB3;", "in³"],
    ["1343in³", "in³"],
    ["1343 cubic inches", "cubic inches"],
    ["one cubic inch", "cubic inch"],
    ["Cubic Inches", "Cubic Inches"],
    ["1343&#8239;cu&#x202F;in", "cu in"],
    ["1343&thinsp;cu&#8201;in", "cu in"],
    ["1343 cu&#x2009;in", "cu in"],
    ["1343 cu&#0160;in", "cu in"],
    ["1343 cu&#32;in", "cu in"],
    ["1343\u202fcu\u202fin", "cu in"],
    ["1343 in<sup>3</sup>", "in3"],
    ["1343 in&#8239;³", "in ³"],
    ["1343 cu <abbr>in</abbr>", "cu in"],
    ["1,700-cubic-inch pack", "cubic-inch"],
    ["1343 cubic in.", "cubic in."],
    ["1343 in3", "in3"],
    ["1343 cu-in", "cu-in"],
    ["1343 cu ins", "cu ins"],
    ["1343 inches³", "inches³"],
    ["1343 in.^3", "in.^3"],
  ])("fails %j", (text, phrase) => {
    const findings = scan(page(`<p>${text}</p>`));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.phrase).toBe(phrase);
    expect(findings[0]?.line).toBe(2);
  });

  it("reads the whole page, scripts and attributes included, and reports every occurrence with its line", () => {
    const html = page(
      '<span title="1831 cu in">30 L</span>\n<script>x==="l"?n*61.02+" cu in":y</script>\n<p>1251 cubic inches</p>',
    );
    expect(scan(html).map((f) => [f.line, f.phrase])).toEqual([
      [2, "cu in"],
      [3, "cu in"],
      [4, "cubic inches"],
    ]);
  });

  it("passes what only looks like cubic inches: a URL slug, a hashed file name, other words", () => {
    const html = page(
      '<a href="/cu-in">Size guide</a> <a href="/gear/cu-inside">x</a>\n' +
        '<script type="module" src="/assets/app-9in3.js"></script><link rel="modulepreload" href="/assets/app-9in3.js">\n' +
        '<script>import("/assets/app-9in3.js");const s = "1343 in3";</script><style>.x::after{content:"2 in3"}</style>\n' +
        "<p>A cubicle, a cu inside, focus in, 1 in 3 owners, 18.9 in tall, a cubic interest, 3 in. 3 pockets</p>",
    );
    expect(scan(html)).toEqual([]);
  });

  it("reports a mention seen by both passes once, on its own line", () => {
    const html = page("<p>\n1343 cu in</p>\n<p>1343 in<sup>3</sup> and\n12 cu <abbr>in</abbr></p>");
    expect(scan(html).map((f) => [f.line, f.phrase])).toEqual([
      [3, "cu in"],
      [4, "in3"],
      [5, "cu in"],
    ]);
  });

  it.each([
    ['<span data-unit="l" data-v="22" data-i="1343 in3">22 L</span>', "in3"],
    ['<span data-m="1343 in3">22 L</span>', "in3"],
    ['<button aria-label="1343 cu-in">22 L</button>', "cu-in"],
    ["<abbr title='1343 cu ins'>22 L</abbr>", "cu ins"],
    ['<img alt="A 1343 inches³ pack" src="/a.png">', "inches³"],
    ['<meta name="description" content="Packs of 1343 in3 and up">', "in3"],
    ["<input placeholder=1343in3>", "in3"],
    ['<span title="Note: 1343 in3">22 L</span>', "in3"],
    ['<span title="/ 1343 cu-in">22 L</span>', "cu-in"],
  ])("fails a looser spelling in a text-bearing attribute: %s", (markup, phrase) => {
    const findings = scan(page(`<p>${markup}</p>`));
    expect(findings.map((f) => [f.line, f.phrase])).toEqual([[2, phrase]]);
    expect(findings[0]?.excerpt).toContain(phrase);
  });

  it("passes the looser spellings in URL and asset attributes, and a text attribute that holds a URL", () => {
    const html = page(
      '<a href="/cu-in" class="cu-in" id="x-9in3">Size guide</a>\n' +
        '<script type="module" src="/assets/app-9in3.js"></script><img src="/assets/app-9in3.png" alt="A pack">\n' +
        '<meta property="og:image" content="https://example.com/og-9in3.png"><span data-i="18.5 in" title="1 in 3">x</span>',
    );
    expect(scan(html)).toEqual([]);
  });

  it("keeps separate blocks and a footnote link apart, so a length and the number after it never read in3", () => {
    const html = page(
      "<ul><li>Depth: 13 in</li><li>3 pockets</li></ul>\n" +
        "<table><tr><td>13 in</td><td>3</td></tr></table><p>13 in</p><p>3 pockets</p><p>13 in<br>3 pockets</p>\n" +
        '<p>Height 58 in<sup><a href="#src-3">3</a></sup></p><p>Height 58 in<a href="#n">3</a></p>',
    );
    expect(scan(html)).toEqual([]);
  });

  it("still joins inline formatting, so in<sup>3</sup> and cu <abbr>in</abbr> fail", () => {
    for (const [markup, phrase] of [
      ["1343 in<sup>3</sup>", "in3"],
      ["1343 cu <abbr>in</abbr>", "cu in"],
      ["1343 <span>in</span><b>3</b>", "in3"],
      ["1343 <em>cu</em>-<strong>in</strong>", "cu-in"],
      ["<li>1343 in<sup>3</sup></li>", "in3"],
    ]) {
      expect(scan(page(`<p>${markup}</p>`)).map((f) => f.phrase)).toEqual([phrase]);
    }
  });

  it("joins inline formatting whose tags wrap across lines, reporting the line the phrase starts on", () => {
    for (const [markup, phrase, line] of [
      ['1343 in<sup\n class="unit">3</sup>', "in3", 2],
      ['\n1343 in<sup\n class="unit"\n>3</sup\n>', "in3", 3],
      ["1343 <span\n>in</span\n><b\n>3</b>", "in3", 3],
      ["1343 cu <abbr\n title='x'>in</abbr>", "cu in", 2],
      ["1343 in<!--\n-->3", "in3", 2],
    ] as const) {
      expect(scan(page(`<p>${markup}</p>`)).map((f) => [f.line, f.phrase])).toEqual([[line, phrase]]);
    }
  });

  it("fails cubic in after a number or with its period, and passes cubic in as an ordinary word", () => {
    for (const [text, phrase] of [
      ["1343 cubic in", "cubic in"],
      ["about 1,700 cubic in of room", "cubic in"],
      ["1343 cubic-in", "cubic-in"],
      ["a 1,700-cubic-in pack", "cubic-in"],
      ["Volume in cubic in.", "cubic in."],
    ] as const) {
      expect(scan(page(`<p>${text}</p>`)).map((f) => f.phrase)).toEqual([phrase]);
    }
    for (const text of ["The pack is nearly cubic in shape.", "Cubic in form, it stands up", "a cubic interior"]) {
      expect(scan(page(`<p>${text}</p>`))).toEqual([]);
    }
    expect(scan(page('<span title="Nearly cubic in shape">30 L</span>'))).toEqual([]);
  });

  it("reads past a > inside a quoted attribute, so the superscript still joins", () => {
    for (const markup of [
      '1343 in<sup title="3 > 2">3</sup>',
      "1343 in<sup title='3 > 2'>3</sup>",
      "1343 in<sup data-x = '\"a>b\"'>3</sup>",
      "1343 in<sup class=it's>3</sup>",
      "1343 in<!-- don't -->3",
    ]) {
      expect(scan(page(`<p>${markup}</p>`)).map((f) => f.phrase)).toEqual(["in3"]);
    }
  });

  it("folds runs of white space, so a wide or wrapped gap after the number still fails, on the number's line", () => {
    for (const [text, phrase, line] of [
      ["1343    cubic in", "cubic in", 2],
      ["1343 \t cubic-in", "cubic-in", 2],
      ["1343\n\n\n\ncubic in", "cubic in", 6],
      ["1343    in3", "in3", 2],
      ["1343\n \n in<sup>3</sup>", "in3", 4],
      ["1343 \t\n inches³", "inches³", 3],
    ] as const) {
      expect(scan(page(`<p>${text}</p>`)).map((f) => [f.line, f.phrase])).toEqual([[line, phrase]]);
    }
    for (const [markup, phrase, line] of [
      ['<span data-i="1343    in3">30 L</span>', "in3", 2],
      ['<span\n aria-label="1343\n\n cubic in">30 L</span>', "cubic in", 5],
    ] as const) {
      expect(scan(page(markup)).map((f) => [f.line, f.phrase])).toEqual([[line, phrase]]);
    }
    expect(scan(page("<p>1    in 3 pockets</p><p>Nearly cubic    in shape</p>"))).toEqual([]);
  });

  it("quotes the text around each finding so the fix is obvious", () => {
    const [finding] = scan(page("<p>Twelve backpacks from seven brands, 1343 cu in to 2075 cu in.</p>"));
    expect(finding?.excerpt).toContain("seven brands, 1343 cu in to 2075");
  });
});

describe("checkBuiltPagesForCubicInches (every built page, run by `bun run size` after the build)", () => {
  let cleanups: Array<() => void> = [];
  afterEach(() => {
    for (const c of cleanups) c();
    cleanups = [];
  });
  function tree(files: Record<string, string>): string {
    const t = makeTree(files);
    cleanups.push(t.cleanup);
    return t.root;
  }
  function local(root: string): { ok: boolean; lines: string[]; temp: string } {
    const temp = tree({});
    return { ...checkBuiltPagesForCubicInches(root, { ci: false, tempDir: temp }), temp };
  }
  function diagnostics(temp: string): string {
    const folders = readdirSync(temp);
    expect(folders).toHaveLength(1);
    const file = join(temp, folders[0] ?? "", "diagnostics.txt");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    return readFileSync(file, "utf8");
  }
  const REF = "#\\d+ [0-9a-f]{8}";

  it("passes when no built page names cubic inches, says how many it read, and writes no diagnostics file", () => {
    const root = tree({
      "apps/web/dist/client/uhmwpe-backpacks.html": page("<p>15 L to 28 L</p>"),
      "apps/web/dist/client/bags/a.html": page('<p>18.9 in tall · <span title="30 L">30 L</span></p>'),
    });
    const result = local(root);
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual(["volume units: 2 built page(s) checked, none names cubic inches (units rule 5)"]);
    expect(readdirSync(result.temp)).toEqual([]);
  });

  it("fails a planted cu in on any built page by an opaque reference; the page, line and phrase go to the private file", () => {
    const root = tree({
      "apps/web/dist/client/uhmwpe-backpacks.html": page("<p>15 L</p>"),
      "apps/web/dist/client/about.html": page('<p>ok</p>\n<span data-i="1831 cu in">30 L</span>'),
    });
    const result = local(root);
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe(
      "volume units: 1 of 2 built page(s) name cubic inches (units rule 5: volume reads in litres)",
    );
    expect(result.lines).toContainEqual(expect.stringMatching(new RegExp(`^ {2}FAIL ${REF}$`)));
    expect(result.lines.at(-1)).toMatch(
      /^volume units: page names, lines, phrases and the text around them for the #references above are in .+ \(private: never paste or upload it\)$/,
    );
    const printed = result.lines.join("\n");
    for (const leak of ["about", "cu in", "1831", root]) expect(printed).not.toContain(leak);
    expect(diagnostics(result.temp)).toMatch(
      new RegExp(
        `^${REF} volume-units file="apps/web/dist/client/about\\.html" line=3 phrase="cu in" excerpt=".*1831 cu in.*"$`,
        "m",
      ),
    );
  });

  it("prints in CI only the count and a fixed hint: no page name, page text or control character", () => {
    const marker = "A private sentence that must not reach a log";
    const root = tree({
      "apps/web/dist/client/uhmwpe-backpacks.html": page("<p>15 L</p>"),
      "apps/web/dist/client/secret-page.html": page(`<p>${marker} \u001b[2J\u202e 1831 cu in</p>`),
    });
    const ci = checkBuiltPagesForCubicInches(root, { ci: true });
    expect(ci.ok).toBe(false);
    expect(ci.lines).toEqual([
      "volume units: 1 of 2 built page(s) name cubic inches (units rule 5: volume reads in litres)",
      VOLUME_UNITS_CI_HINT,
    ]);
    const printed = ci.lines.join("\n");
    for (const leak of [marker, "must not reach a log", "secret-page", "cu in", "\u001b", "\u202e"]) {
      expect(printed).not.toContain(leak);
    }

    const run = local(root);
    expect(run.ok).toBe(false);
    const line = diagnostics(run.temp)
      .split("\n")
      .find((l) => l.includes("secret-page"));
    expect(line).toContain("must not reach a log");
    expect(line).toContain("\\u001b[2J\\u202e");
    expect(line).not.toMatch(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u);
  });

  it("keeps the text beside a cubic-inch mention off the terminal on a local run, and in the owner-only file", () => {
    const canary = "CANARY-ORDER-REF-0000";
    const root = tree({
      "apps/web/dist/client/uhmwpe-backpacks.html": page("<p>15 L</p>"),
      "apps/web/dist/client/bags/b.html": page(`<p>Order ${canary}: 1343 cubic in of room</p>`),
    });
    const run = local(root);
    expect(run.ok).toBe(false);
    const printed = run.lines.join("\n");
    for (const leak of [canary, "cubic in of", "1343", "bags/b"]) expect(printed).not.toContain(leak);
    const file = diagnostics(run.temp);
    expect(file).toMatch(/^key [0-9a-f]{64}\n/);
    expect(file).toContain(`Order ${canary}: 1343 cubic in of room`);
    expect(file).toContain('file="apps/web/dist/client/bags/b.html"');
  });

  it("refuses to write the diagnostics inside the checkout or the built site", () => {
    const root = tree({ "apps/web/dist/client/a.html": page("<p>1343 cu in</p>") });
    for (const tempDir of [root, join(root, "apps/web/dist")]) {
      expect(() => checkBuiltPagesForCubicInches(root, { ci: false, tempDir })).toThrow(/must not be inside/);
    }
  });

  it("refuses a built page that is a link, without reading or printing what it points to", () => {
    const outside = tree({ "elsewhere/notes.html": page("<p>A private note outside the build 1343 cu in</p>") });
    const root = tree({ "apps/web/dist/client/uhmwpe-backpacks.html": page("<p>15 L</p>") });
    symlinkSync(join(outside, "elsewhere/notes.html"), join(root, "apps/web/dist/client/linked.html"));
    for (const ci of [false, true]) {
      const result = ci ? { ...checkBuiltPagesForCubicInches(root, { ci }), temp: "" } : local(root);
      expect(result.ok).toBe(false);
      expect(result.lines[0]).toBe(
        "volume units: 1 of 2 built page(s) could not be read safely (a link, a special file or over the size cap)",
      );
      const printed = result.lines.join("\n");
      for (const leak of ["private note", "outside the build", "cu in", "linked"]) expect(printed).not.toContain(leak);
      if (!ci) {
        expect(result.lines).toContainEqual(expect.stringMatching(new RegExp(`^ {2}UNREAD ${REF}$`)));
        const file = diagnostics(result.temp);
        expect(file).toMatch(new RegExp(`^${REF} volume-units/unread file="apps/web/dist/client/linked\\.html"$`, "m"));
        for (const leak of ["private note", "outside the build"]) expect(file).not.toContain(leak);
      }
    }
  });

  it("refuses a built page over the per-file size cap, unread", () => {
    const root = tree({
      "apps/web/dist/client/uhmwpe-backpacks.html": page("<p>15 L</p>"),
      "apps/web/dist/client/huge.html": page(`<p>${"x".repeat(MAX_FILE_BYTES)}</p>`),
    });
    const result = local(root);
    expect(result.ok).toBe(false);
    expect(result.lines).toContainEqual(expect.stringMatching(new RegExp(`^ {2}UNREAD ${REF}$`)));
    expect(diagnostics(result.temp)).toContain('volume-units/unread file="apps/web/dist/client/huge.html"');
  });

  it("bounds what it keeps for a page full of mentions and for a build of many failing pages", () => {
    const mentions = 250_000;
    const big = page(`<p>${"1 cu in ".repeat(mentions)}</p>`);
    expect(big.length).toBeLessThan(MAX_FILE_BYTES);
    const files: Record<string, string> = { "apps/web/dist/client/big.html": big };
    const small = Math.ceil(VOLUME_UNITS_EXCERPTS_PER_BUILD / VOLUME_UNITS_EXCERPTS_PER_PAGE) + 2;
    for (let n = 0; n < small; n++) {
      files[`apps/web/dist/client/p${n}.html`] = page(
        `<p>${"2 cu in, ".repeat(VOLUME_UNITS_EXCERPTS_PER_PAGE + 3)}</p>`,
      );
    }
    const root = tree(files);
    const pages = small + 1;

    const ci = checkBuiltPagesForCubicInches(root, { ci: true });
    expect(ci).toEqual({
      ok: false,
      lines: [
        `volume units: ${pages} of ${pages} built page(s) name cubic inches (units rule 5: volume reads in litres)`,
        VOLUME_UNITS_CI_HINT,
      ],
    });

    const run = local(root);
    expect(run.ok).toBe(false);
    expect(run.lines.filter((l) => new RegExp(`^ {2}FAIL ${REF}$`).test(l))).toHaveLength(pages);
    expect(run.lines.length).toBeLessThan(pages + 6);
    const file = diagnostics(run.temp).trimEnd().split("\n");
    const excerpts = file.filter((l) => / line=\d+ phrase=/.test(l));
    expect(excerpts).toHaveLength(VOLUME_UNITS_EXCERPTS_PER_BUILD);
    const onBig = excerpts.filter((l) => l.includes('file="apps/web/dist/client/big.html"'));
    expect(onBig).toHaveLength(VOLUME_UNITS_EXCERPTS_PER_PAGE);
    for (const name of Object.keys(files)) expect(file.some((l) => l.includes(`file="${name}"`))).toBe(true);
    expect(file.filter((l) => l.endsWith(" more mentions not listed"))).toHaveLength(pages);
  });

  it("passes with nothing to read before the first build", () => {
    expect(checkBuiltPagesForCubicInches(tree({ "package.json": "{}" }), { ci: false })).toEqual({
      ok: true,
      lines: ["volume units: 0 built page(s) checked, none names cubic inches (units rule 5)"],
    });
  });
});

const REVIEWED_PATTERNS: ReadonlyArray<[RegExp, readonly string[]]> = [
  [
    /(?<![A-Za-z])cu(?:\.\s*|\s+)in(?:ch(?:es)?)?\b\.?|(?<![A-Za-z])in\s*(?:³|\^3)|\bcubic[\s-]+inch(?:es)?\b/gi,
    ["\\s*", "\\s+", "\\s*", "[\\s-]+"],
  ],
  [
    /(?<![A-Za-z])cu[\s.-]+in(?:s|ch(?:es)?)?\b\.?|\bcubic[\s-]+inch(?:es)?\b\.?|\bcubic[\s-]+in\.|(?<=\d[\s-]{0,3})cubic[\s-]+in\b|(?<=\d\s{0,3})in(?:ch(?:es)?)?\.?(?:\s*(?:³|\^3)|3\b)/gi,
    ["[\\s.-]+", "[\\s-]+", "[\\s-]+", "[\\s-]+", "\\s*"],
  ],
  [
    /&nbsp;|&#0*160;|&#x0*a0;|&#0*8239;|&#x0*202f;|&thinsp;|&#0*8201;|&#x0*2009;|&#0*32;|&#x0*20;/gi,
    ["0*", "0*", "0*", "0*", "0*", "0*", "0*", "0*"],
  ],
  [/&sup3;|&#0*179;|&#x0*b3;/gi, ["0*", "0*"]],
  [/\s+/g, ["\\s+"]],
  [/\s/, []],
  [/^<(script|style)\b/i, []],
  [/^<\/?([a-z][a-z0-9]*)/i, ["[a-z0-9]*"]],
  [
    /\s(?:data-[im]|aria-(?:label|description|valuetext|roledescription)|title|alt|content|placeholder|label)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi,
    ["\\s*", "\\s*", '[^"]*', "[^']*", "[^\\s\"'=<>`]+"],
  ],
  [/^(?:[a-z][a-z0-9+.-]*:\/\/|(?:data|mailto|tel):|\.{0,2}\/)\S*$/i, ["[a-z0-9+.-]*", "\\S*"]],
];

describe("volume-units patterns stay linear (no catastrophic backtracking)", () => {
  const source = readFileSync(new URL("../../deploy/src/volume-units.ts", import.meta.url), "utf8");

  it("holds only the reviewed patterns, each with only its listed unbounded quantifiers, and builds none at run time", () => {
    const { literals, built } = findRegexes(source);
    expect(literals).toEqual(REVIEWED_PATTERNS.map(([pattern]) => String(pattern)));
    for (const [pattern, allowed] of REVIEWED_PATTERNS) {
      expect(unboundedQuantifiers(pattern.source), String(pattern)).toEqual(allowed);
    }
    expect(built).toEqual([]);
  });

  it("finds a literal wherever an expression starts, and none in comments, strings, templates or a division", () => {
    const code = [
      "// a /comment/ here",
      "/* and /another/ */ const a = /a+/g;",
      'const b = "/string/"; const c = `</$' + "{a}/x/`;",
      "const d = (n) / 2 / 3;",
      "f(/[/]b*/, [/c\\/+/i]); x = y ? /d{2,}/ : !/e/;",
      "function g() { return /f.*/; }",
      "const h = (s) => /plain/i;",
      "const t = `$" + "{/a/}`;",
      "const u = a + /b/;",
      "switch (x) { case /c/: break; }",
    ].join("\n");
    expect(findRegexes(code)).toEqual({
      literals: ["/a+/g", "/[/]b*/", "/c\\/+/i", "/d{2,}/", "/e/", "/f.*/", "/plain/i", "/a/", "/b/", "/c/"],
      built: [],
    });
  });

  it("lists each pattern built at run time, and no call whose pattern the module spells out", () => {
    const code = [
      '// new RegExp("comment") and text.search("comment")',
      "const s = \"RegExp('string')\"; const SPELLED = /s/g;",
      'const a = RegExp /* comment */ ("d");',
      "const b = new RegExp(`e$" + '{x}`, "g");',
      'const c = globalThis.RegExp("f");',
      'const d = text.search("a.*b");',
      "const e = text.match(name);",
      'const f = text["matchAll"](`g`);',
      'const g = text.search(/ok/) + text.match(SPELLED) + text.replace("x", "y");',
      "function h(p: RegExp, q: string) { return text.search(p) + text.matchAll(q); }",
    ].join("\n");
    expect(findRegexes(code)).toEqual({
      literals: ["/s/g", "/ok/"],
      built: [
        'RegExp /* comment */ ("d")',
        "new RegExp(`e$" + '{x}`, "g")',
        'globalThis.RegExp("f")',
        'text.search("a.*b")',
        "text.match(name)",
        'text["matchAll"](`g`)',
        "text.matchAll(q)",
      ],
    });
  });
});

describe("findCubicInches: work grows in step with the page", () => {
  const chunk =
    '<li data-i="1343 in3" aria-label="12 cu-in" title="5 cu in">Depth: 13 in</li><li>3 pockets 1343 in<sup>3</sup> ' +
    '<a href="/cu-in">x</a> 58 in<sup><a href="#n">3</a></sup></li>\n';
  const cleanChunk =
    '<li data-i="13 in" aria-label="12 L" title="5 L">Depth: 13 in</li><li>3 pockets 15 L in<sup>2</sup> ' +
    '<a href="/cu-in">x</a> 58 in<sup><a href="#n">3</a></sup><script>n=1</script></li>\n';
  const crowded = (n: number) => page(chunk.repeat(n));
  const clean = (n: number) => page(cleanChunk.repeat(n));
  const repeated = (n: number) => page(`<p>${"1 cu in ".repeat(n)}</p>`);
  const firstBlock = (n: number) => page(`<p>1343 cu in</p>\n${"<p>Plain 15 L here.</p>\n".repeat(n)}`);

  const SMALL = 1_000;
  const LARGE = 4_000;
  const LINEAR = 4.5;

  const expectLinear = (small: VolumeUnitSteps, large: VolumeUnitSteps): void => {
    expect(small.reading).toBeGreaterThan(0);
    expect(small.matching).toBeGreaterThan(0);
    expect(large.reading / small.reading).toBeLessThan(LINEAR);
    expect(large.matching / small.matching).toBeLessThan(LINEAR);
  };

  it("keeps the large pages under the seal's file limit", () => {
    for (const html of [crowded(LARGE), clean(LARGE), repeated(LARGE), firstBlock(LARGE)]) {
      expect(html.length).toBeLessThan(MAX_FILE_BYTES);
    }
  });

  it("finds every mention of a large page with work linear in its size", () => {
    expect(findCubicInches(crowded(SMALL))).toHaveLength(SMALL * 4);
    expect(findCubicInches(crowded(LARGE))).toHaveLength(LARGE * 4);
    expectLinear(findingSteps(crowded(SMALL)), findingSteps(crowded(LARGE)));
  });

  it("reads a large clean page whole with work linear in its size, in both forms", () => {
    expect(findCubicInches(clean(LARGE))).toEqual([]);
    expect(hasCubicInches(clean(LARGE))).toBe(false);
    expectLinear(findingSteps(clean(SMALL)), findingSteps(clean(LARGE)));
    expectLinear(gateSteps(clean(SMALL)), gateSteps(clean(LARGE)));
  });

  it("checks a crowded page in the gate's form with work linear in its size", () => {
    expect(hasCubicInches(crowded(LARGE))).toBe(true);
    expectLinear(gateSteps(crowded(SMALL)), gateSteps(crowded(LARGE)));
  });

  it("answers whether a page fails without reading every mention on it: the mentions after the first add no matching work", () => {
    expect(hasCubicInches(repeated(LARGE))).toBe(true);
    expect(findCubicInches(repeated(LARGE))).toHaveLength(LARGE);
    const small = gateSteps(repeated(SMALL));
    const large = gateSteps(repeated(LARGE));
    expect(small.reading).toBeGreaterThan(0);
    expect(small.matching).toBeGreaterThan(0);
    expect(large.matching).toBe(small.matching);
    expect(large.reading / small.reading).toBeLessThan(LINEAR);
    expect(findingSteps(repeated(LARGE)).matching).toBeGreaterThan(4 * large.matching);
  });

  it("stops at the first block with a mention in the gate's form: the blocks after it add no matching work", () => {
    expect(hasCubicInches(firstBlock(LARGE))).toBe(true);
    expect(findCubicInches(firstBlock(LARGE))).toHaveLength(1);
    const small = gateSteps(firstBlock(SMALL));
    const large = gateSteps(firstBlock(LARGE));
    expect(small.reading).toBeGreaterThan(0);
    expect(small.matching).toBeGreaterThan(0);
    expect(large.matching).toBe(small.matching);
    expect(large.reading / small.reading).toBeLessThan(LINEAR);
  });

  it("stops at the first attribute with a mention in the gate's form: the attributes after it add no matching work", () => {
    const withOther = page(`<p title="1343 in3">Capacity</p>\n${'<p other="24 L">x</p>\n'.repeat(LARGE)}`);
    const withTitle = page(`<p title="1343 in3">Capacity</p>\n${'<p title="24 L">x</p>\n'.repeat(LARGE)}`);
    expect(withTitle.length).toBe(withOther.length);
    for (const html of [withOther, withTitle]) {
      expect(hasCubicInches(html)).toBe(true);
      expect(findCubicInches(html).map((f) => f.phrase)).toEqual(["in3"]);
    }
    const small = gateSteps(withOther);
    expect(small.matching).toBeGreaterThan(0);
    expect(gateSteps(withTitle).matching).toBe(small.matching);
  });

  const cpuMs = (scan: () => unknown): number => {
    const started = process.threadCpuUsage();
    scan();
    const used = process.threadCpuUsage(started);
    return (used.user + used.system) / 1000;
  };

  // Thread CPU ceiling: linear scan takes <=200 ms locally; quadratic resplitting takes 2-50 s.
  const CPU_CEILING_MS = 1_500;
  const CEILING_PAGES = { copies: 5_000, mentions: 100_000 };

  it.each([
    ["clean", () => clean(CEILING_PAGES.copies)],
    ["crowded", () => crowded(CEILING_PAGES.copies)],
    ["densely crowded", () => repeated(CEILING_PAGES.mentions)],
  ])("scans a large %s page in both forms well inside a generous CPU-time ceiling", (_name, build) => {
    const html = build();
    expect(html.length).toBeLessThan(MAX_FILE_BYTES);
    expect(cpuMs(() => findCubicInches(html))).toBeLessThan(CPU_CEILING_MS);
    expect(cpuMs(() => hasCubicInches(html))).toBeLessThan(CPU_CEILING_MS);
  });

  it("lists only the first mentions when asked for a few, in page order with their lines", () => {
    const html = page(`<p>1 cu in</p>\n<p>2 in<sup>3</sup></p>\n<p>${"3 cu in ".repeat(1_000)}</p>`);
    expect(findCubicInches(html, 2).map((f) => [f.line, f.phrase])).toEqual([
      [2, "cu in"],
      [3, "in3"],
    ]);
    expect(findCubicInches(html, 0)).toEqual([]);
  });
});
