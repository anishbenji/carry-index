// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { inputReader, RepoInputError } from "../../../packages/deploy/src/repo-read.ts";
import { checkLinks, contentPages, loadContent, makerSections, SHEETS, withBags } from "../build/notes.ts";
import { bagFabricPath, FAMILY_NOTES, fabricNotePath } from "../src/listing-view.ts";
import { inlineText } from "../src/markdown.ts";
import { FAMILIES } from "../src/pages.tsx";
import { catalogue } from "./real-catalogue.ts";

const repo = fileURLToPath(new URL("../../../", import.meta.url));

// Assert booleans/counts with fixed messages so failures never print note prose or URLs to public CI logs.

const articles = () => loadContent(`${repo}content/materials`, repo).articles;
const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;

/** How many of the addresses name no fabric note the build makes, or a section their note does not have. */
function brokenNotes(hrefs: readonly string[], notes = articles()): number {
  const sections = new Map(
    notes.map((a) => [a.sheet.path, new Set(a.blocks.flatMap((b) => (b.kind === "heading" && b.id ? [b.id] : [])))]),
  );
  return hrefs.filter((href) => {
    const [path = "", anchor] = href.split("#");
    return !sections.has(path) || (anchor !== undefined && !sections.get(path)?.has(anchor));
  }).length;
}

describe("the listing's fabric family cards", () => {
  it("each link to a fabric note the build makes, at a section it has", () => {
    expect(brokenNotes(FAMILIES.map((f) => f.href)), "family cards linking to a missing note or section").toBe(0);
  });
});

describe("a bag page's fabric names", () => {
  it("only ever link to a fabric note the build makes, at a section it has", () => {
    const grades = ["ULTRA 200X", "ALUULA Graflyte", "DCF"].map((style) => fabricNotePath(style) ?? "");
    const { models } = catalogue();
    const notes = withBags(articles(), models, true);
    const sections = makerSections(notes, models);
    const named = models.flatMap(({ slug, builds }) =>
      builds.flatMap((b) =>
        [...b.shellFabrics, ...(b.secondaryFabrics ?? []), ...(b.baseFabric ? [b.baseFabric] : [])].flatMap(
          ({ style }) => bagFabricPath(style, b, sections(slug)) ?? [],
        ),
      ),
    );
    for (const page of ["/fabrics/nylon-makers", "/fabrics/polyester-makers"]) {
      const own = named.filter((href) => href.startsWith(page) && href.includes("#"));
      expect(own.length, `makers' own fabrics link to their sections on ${page}`).toBeGreaterThan(0);
    }
    expect(
      brokenNotes([...FAMILY_NOTES.values(), ...grades, ...named], notes),
      "fabric names linking to a missing note",
    ).toBe(0);
    expect(brokenNotes(["/fabrics/nowhere", "/fabrics/uhmwpe#nowhere"]), "the check finds a missing note").toBe(2);
  });
});

describe("the Learn page", () => {
  it("links every committed fabric note by its title, canvas included", () => {
    const content = loadContent(`${repo}content/materials`, repo);
    const loaded = content.articles;
    const learn = contentPages(content, { models: [], listing: [] }).find((p) => p.file === "learn.html")?.page;
    const fabrics = learn?.kind === "learn" ? learn.fabrics : [];
    const own = loaded.filter((a) => /^\/fabrics\/(?!compare$)[a-z0-9-]+$/.test(a.sheet.path));
    const notes = own.filter((a) => a.sheet.parent === undefined);
    const same =
      fabrics.length === notes.length &&
      notes.every((a, i) => fabrics[i]?.path === a.sheet.path && fabrics[i]?.title === a.title);
    expect(same, "Learn lists each fabric note page, in order, by its title").toBe(true);
    expect(
      fabrics.some((f) => f.path === "/fabrics/canvas"),
      "Learn links the canvas note",
    ).toBe(true);
  });
});

describe("the committed fabric notes (35 r12, P1)", () => {
  it("load through the guarded reader, every link following the public URL rule, with no broken same-site link", () => {
    const loaded = articles();
    const order = loaded.map((a) => a.sheet.path).join(" ") === SHEETS.map((s) => s.path).join(" ");
    expect(order, "the notes load in sheet order").toBe(true);
    const bags = loaded
      .flatMap((a) => JSON.stringify([a.lede, a.blocks, a.sources, a.credit]).match(/"\/bags\/[a-z0-9-]+"/g) ?? [])
      .map((quoted) => JSON.parse(quoted) as string);
    let broken = false;
    try {
      checkLinks(loaded, ["/backpacks/uhmwpe", ...bags]);
    } catch {
      broken = true;
    }
    expect(
      broken,
      "a fabric note link breaks the public URL rule or points at nothing; run bun run build locally",
    ).toBe(false);
  });

  it("carry a series credit with three links on every note, except a page that belongs to one", () => {
    const loaded = articles().filter((a) => a.sheet.parent === undefined);
    expect(loaded.length === SHEETS.length - 2, "two pages belong to a note").toBe(true);
    const emptyCredit = loaded.filter((a) => inlineText(a.credit ?? []).trim().length === 0).length;
    expect(emptyCredit, "fabric notes missing credit text").toBe(0);
    const wrongLinks = loaded.filter((a) => a.credit?.filter((node) => node.kind === "link").length !== 3).length;
    expect(wrongLinks, "fabric notes whose credit does not carry three links").toBe(0);
  });
});

describe("this file's own log safety (73@security-sol r1 P1)", () => {
  const marker = "SYNTHETIC PRIVATE NOTE TEXT";

  it("refuses a note reached through a link, without the target's text in the error", () => {
    const root = mkdtempSync(join(tmpdir(), "fabric-links-"));
    try {
      mkdirSync(join(root, "content", "materials", "articles"), { recursive: true });
      writeFileSync(join(root, "outside.md"), `${marker}\n`);
      symlinkSync(join(root, "outside.md"), join(root, "content", "materials", "articles", "linked.md"));
      let code: string | undefined;
      let leaked = true;
      try {
        inputReader(root, "content/materials/articles").read("linked.md");
      } catch (error) {
        code = error instanceof RepoInputError ? error.code : undefined;
        leaked = String(error).includes(marker);
      }
      expect(code === "link", "the guarded reader refuses a linked note").toBe(true);
      expect(leaked, "the refusal carries the target's text").toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails a house-style assertion without the note's text in the failure", () => {
    const note = `An ordinary catalogue line.\n${marker}\nAnother line.`;
    let failure: unknown;
    try {
      expect(note.includes("A required phrase"), "a required phrase").toBe(true);
    } catch (error) {
      failure = error;
    }
    const shown = failure as { message?: unknown; actual?: unknown; expected?: unknown } | undefined;
    expect(failure !== undefined, "the house-style assertion fails").toBe(true);
    expect(
      [shown?.message, shown?.actual, shown?.expected].some((part) => String(part).includes(marker)),
      "the failure carries the note's text",
    ).toBe(false);
  });

  it("asserts only booleans and counts, and reads no file except through the guarded reader", () => {
    const source = inputReader(repo, "apps/web/test").read("fabric-links.test.ts");
    const stringMatchers = count(
      source,
      /\.(?:not\.)?to(?:Contain|Match|Equal|StrictEqual|HaveLength|MatchObject|MatchSnapshot|MatchInlineSnapshot)\(/g,
    );
    expect(stringMatchers, "string or structure matchers in fabric-links.test.ts").toBe(0);
    const values = [...source.matchAll(/\.toBe\(\s*([^()]*?)\s*,?\s*\)/g)].map((m) => m[1] ?? "");
    expect(values.filter((v) => !/^(?:true|false|\d+)$/.test(v)).length, "toBe values other than a literal").toBe(0);
    expect(values.length > 0, "the toBe scan found the file's assertions").toBe(true);
    expect(/\bread[F]ileSync\b|\bread[F]ile\(|Bun\.[f]ile\(/.test(source), "a raw file read").toBe(false);
  });
});
