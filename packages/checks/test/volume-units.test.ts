import { afterEach, describe, expect, it } from "vitest";
import { checkBuiltPagesForCubicInches, findCubicInches, VOLUME_UNITS_CI_HINT } from "../src/volume-units.ts";
import { makeTree } from "./helpers.ts";

const page = (body: string) =>
  `<!doctype html><html lang="en"><head><title>A bag</title></head><body>\n${body}\n</body></html>`;

describe("findCubicInches (units rule 5: volume reads in litres in both unit systems)", () => {
  it("passes a page whose volumes are all in litres, inches for lengths and laptops included", () => {
    const html = page(
      '<p>Twelve backpacks, <span class="litres">15 L</span> to <span class="litres">28 L</span>.</p>' +
        '<p>Laptop 16" · 18.9 in tall · 1.15 lb · 19.2 L/lb · cubicle in town · focus in on it · a cucumber in brine</p>',
    );
    expect(findCubicInches(html)).toEqual([]);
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
    const findings = findCubicInches(page(`<p>${text}</p>`));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.phrase).toBe(phrase);
    expect(findings[0]?.line).toBe(2);
  });

  it("reads the whole page, scripts and attributes included, and reports every occurrence with its line", () => {
    const html = page(
      '<span title="1831 cu in">30 L</span>\n<script>x==="l"?n*61.02+" cu in":y</script>\n<p>1251 cubic inches</p>',
    );
    expect(findCubicInches(html).map((f) => [f.line, f.phrase])).toEqual([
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
    expect(findCubicInches(html)).toEqual([]);
  });

  it("reports a mention seen by both passes once, on its own line", () => {
    const html = page("<p>\n1343 cu in</p>\n<p>1343 in<sup>3</sup> and\n12 cu <abbr>in</abbr></p>");
    expect(findCubicInches(html).map((f) => [f.line, f.phrase])).toEqual([
      [3, "cu in"],
      [4, "in3"],
      [5, "cu in"],
    ]);
  });

  it("quotes the text around each finding so the fix is obvious", () => {
    const [finding] = findCubicInches(page("<p>Twelve backpacks from seven brands, 1343 cu in to 2075 cu in.</p>"));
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

  it("passes when no built page names cubic inches, and says how many it read", () => {
    const root = tree({
      "apps/web/dist/client/uhmwpe-backpacks.html": page("<p>15 L to 28 L</p>"),
      "apps/web/dist/client/bags/a.html": page('<p>18.9 in tall · <span title="30 L">30 L</span></p>'),
    });
    const result = checkBuiltPagesForCubicInches(root, { ci: false });
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual(["volume units: 2 built page(s) checked, none names cubic inches (units rule 5)"]);
  });

  it("fails a planted cu in on any built page, naming the page, line and phrase", () => {
    const root = tree({
      "apps/web/dist/client/uhmwpe-backpacks.html": page("<p>15 L</p>"),
      "apps/web/dist/client/about.html": page('<p>ok</p>\n<span data-i="1831 cu in">30 L</span>'),
    });
    const result = checkBuiltPagesForCubicInches(root, { ci: false });
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe(
      "volume units: 1 of 2 built page(s) name cubic inches (units rule 5: volume reads in litres)",
    );
    expect(result.lines).toContainEqual(
      expect.stringMatching(/^ {2}FAIL apps\/web\/dist\/client\/about\.html:3 "cu in": /),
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

    // A local run names the page and quotes the text, with the control and format characters escaped.
    const local = checkBuiltPagesForCubicInches(root, { ci: false });
    expect(local.ok).toBe(false);
    const line = local.lines.find((l) => l.includes("secret-page")) ?? "";
    // The excerpt is the 40 characters each side of the phrase: the marker's end.
    expect(line).toContain("must not reach a log");
    expect(line).toContain("\\u001b[2J\\u202e");
    // No raw control character (C0, DEL, C1) or bidirectional override reaches the terminal.
    expect(line).not.toMatch(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u);
  });

  it("passes with nothing to read before the first build", () => {
    expect(checkBuiltPagesForCubicInches(tree({ "package.json": "{}" }), { ci: false })).toEqual({
      ok: true,
      lines: ["volume units: 0 built page(s) checked, none names cubic inches (units rule 5)"],
    });
  });
});
