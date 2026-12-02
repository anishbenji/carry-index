import { afterEach, describe, expect, it } from "vitest";
import { checkBuiltPagesForCubicInches, findCubicInches } from "../src/volume-units.ts";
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
    const result = checkBuiltPagesForCubicInches(root);
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual(["volume units: 2 built page(s) checked, none names cubic inches (units rule 5)"]);
  });

  it("fails a planted cu in on any built page, naming the page, line and phrase", () => {
    const root = tree({
      "apps/web/dist/client/uhmwpe-backpacks.html": page("<p>15 L</p>"),
      "apps/web/dist/client/about.html": page('<p>ok</p>\n<span data-i="1831 cu in">30 L</span>'),
    });
    const result = checkBuiltPagesForCubicInches(root);
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe(
      "volume units: 1 of 2 built page(s) name cubic inches (units rule 5: volume reads in litres)",
    );
    expect(result.lines).toContainEqual(
      expect.stringMatching(/^ {2}FAIL apps\/web\/dist\/client\/about\.html:3 "cu in": /),
    );
  });

  it("passes with nothing to read before the first build", () => {
    expect(checkBuiltPagesForCubicInches(tree({ "package.json": "{}" }))).toEqual({
      ok: true,
      lines: ["volume units: 0 built page(s) checked, none names cubic inches (units rule 5)"],
    });
  });
});
