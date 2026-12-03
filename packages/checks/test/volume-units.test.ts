import { readdirSync, readFileSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MAX_FILE_BYTES } from "../../deploy/src/seal.ts";
import {
  checkBuiltPagesForCubicInches,
  findCubicInches,
  hasCubicInches,
  VOLUME_UNITS_CI_HINT,
  VOLUME_UNITS_EXCERPTS_PER_BUILD,
  VOLUME_UNITS_EXCERPTS_PER_PAGE,
} from "../src/volume-units.ts";
import { makeTree } from "./helpers.ts";

const page = (body: string) =>
  `<!doctype html><html lang="en"><head><title>A bag</title></head><body>\n${body}\n</body></html>`;

/** `findCubicInches`, checking that the early-stop form used by CI and the deploy gate agrees on every page. */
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
    // settle-r1 F5: the other spaces a page may write, and the looser spellings in its text.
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

  // Codex r1 F3: an attribute that holds text a reader sees or hears is read for the looser spellings too.
  it.each([
    ['<span data-unit="l" data-v="22" data-i="1343 in3">22 L</span>', "in3"],
    ['<span data-m="1343 in3">22 L</span>', "in3"],
    ['<button aria-label="1343 cu-in">22 L</button>', "cu-in"],
    ["<abbr title='1343 cu ins'>22 L</abbr>", "cu ins"],
    ['<img alt="A 1343 inches³ pack" src="/a.png">', "inches³"],
    ['<meta name="description" content="Packs of 1343 in3 and up">', "in3"],
    ["<input placeholder=1343in3>", "in3"],
    // Words before a colon are not a URL scheme, and a value with a space is not a URL.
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

  // Codex r1 F4: a block, cell, line break or link starts a separate run of text.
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

  // Codex r2 F2: a new line inside a tag is not text, so a tag that wraps across lines still joins what it wraps.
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

  // Sol gate r3 F2: unpunctuated "cubic in" is a volume only after a number; "cubic in." is one anywhere.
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

  // Sol gate r3 F3: a ">" inside a quoted attribute value does not end the tag.
  it("reads past a > inside a quoted attribute, so the superscript still joins", () => {
    for (const markup of [
      '1343 in<sup title="3 > 2">3</sup>',
      "1343 in<sup title='3 > 2'>3</sup>",
      "1343 in<sup data-x = '\"a>b\"'>3</sup>",
      // An apostrophe outside a quoted value, or in a comment, opens no quote.
      "1343 in<sup class=it's>3</sup>",
      "1343 in<!-- don't -->3",
    ]) {
      expect(scan(page(`<p>${markup}</p>`)).map((f) => f.phrase)).toEqual(["in3"]);
    }
  });

  // Security-sol r1 F3: a browser shows any run of white space as one space, so a wider gap hides nothing.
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
  /** A local run with its private diagnostics in a fresh folder apart from the build. */
  function local(root: string): { ok: boolean; lines: string[]; temp: string } {
    const temp = tree({});
    return { ...checkBuiltPagesForCubicInches(root, { ci: false, tempDir: temp }), temp };
  }
  /** The private diagnostics file a local run wrote under `temp`, checked owner-only. */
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

  // settle-r1 F2: `bun run size` runs before the deploy gate has checked the pages' words, and a CI log is public.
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

    // A local run quotes the page and its text in the private file, with control and format characters escaped.
    const run = local(root);
    expect(run.ok).toBe(false);
    const line = diagnostics(run.temp)
      .split("\n")
      .find((l) => l.includes("secret-page"));
    // The excerpt is the 40 characters each side of the phrase: the marker's end.
    expect(line).toContain("must not reach a log");
    expect(line).toContain("\\u001b[2J\\u202e");
    // No raw control character (C0, DEL, C1) or bidirectional override reaches the file.
    expect(line).not.toMatch(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u);
  });

  // Security-sol r2 F1: a local run prints opaque references only; the page text stays in an owner-only file.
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

  // Security-sol r1 F1: a page is read only through the gate's no-follow, bounded reader.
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

  // Security-sol r2 F2: a page within the size caps can hold hundreds of thousands of mentions.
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
    // Every failing page is listed in the file, with a note where mentions were left out.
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

// Codex r1 F3 and F4: the attribute pass and the run separators keep the scan linear in the page, findings included.
describe("findCubicInches: time grows in step with the page", () => {
  const chunk =
    '<li data-i="1343 in3" aria-label="12 cu-in" title="5 cu in">Depth: 13 in</li><li>3 pockets 1343 in<sup>3</sup> ' +
    '<a href="/cu-in">x</a> 58 in<sup><a href="#n">3</a></sup></li>\n';
  /** Thread CPU time, in microseconds, to scan `copies` of the chunk; the least of three runs. */
  const cpu = (copies: number, html: string) => {
    let best = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run++) {
      const before = process.cpuUsage();
      const findings = findCubicInches(html);
      const used = process.cpuUsage(before);
      expect(findings.length).toBe(copies * 4);
      best = Math.min(best, used.user + used.system);
    }
    return best;
  };

  it("takes about four times as long for four times the page, not sixteen", () => {
    const small = 1_000;
    const large = 4 * small;
    const pages = { small: chunk.repeat(small), large: chunk.repeat(large) };
    cpu(small, pages.small);
    const times = { small: Number.POSITIVE_INFINITY, large: Number.POSITIVE_INFINITY };
    // Alternate the sizes, so a busy moment on the machine lands on both.
    for (let round = 0; round < 3; round++) {
      times.small = Math.min(times.small, cpu(small, pages.small));
      times.large = Math.min(times.large, cpu(large, pages.large));
    }
    expect(times.large / times.small).toBeLessThan(8);
  });

  // Security-sol r2 F2: CI and the deploy gate need only whether a page fails, so they stop at its first mention.
  it("answers whether a page fails without reading every mention on it", () => {
    const html = page(`<p>${"1 cu in ".repeat(200_000)}</p>`);
    const cpuOf = (run: () => void) => {
      const before = process.cpuUsage();
      run();
      const used = process.cpuUsage(before);
      return used.user + used.system;
    };
    let has = Number.POSITIVE_INFINITY;
    let find = Number.POSITIVE_INFINITY;
    // Alternate the two, so a busy moment on the machine lands on both.
    for (let round = 0; round < 3; round++) {
      has = Math.min(
        has,
        cpuOf(() => expect(hasCubicInches(html)).toBe(true)),
      );
      find = Math.min(
        find,
        cpuOf(() => expect(findCubicInches(html)).toHaveLength(200_000)),
      );
    }
    expect(has / find).toBeLessThan(0.25);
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
