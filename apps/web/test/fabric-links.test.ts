// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { inputReader, RepoInputError } from "../../../packages/deploy/src/repo-read.ts";
import { checkLinks, loadContent, SHEETS } from "../build/notes.ts";
import { inlineText } from "../src/markdown.ts";
import { FAMILIES } from "../src/pages.tsx";

const repo = fileURLToPath(new URL("../../../", import.meta.url));

/*
 * Every assertion in this file is a boolean or a count with a fixed message. These tests run before the deploy
 * privacy scan, so a failure must not print note prose, credit text or source URLs into the public CI log: Vitest
 * prints a string matcher's whole subject in its diff (gate r2 P2, 73@security-sol r1 P1). The Markdown is read only
 * through the build's guarded reader, which refuses a link anywhere in the path (35 r9). The last block of this file
 * holds the rule to both.
 */

const articles = () => loadContent(`${repo}content/materials`, repo).articles;
const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;

describe("the listing's fabric family cards", () => {
  it("each link to a fabric note the build makes, at a section it has", () => {
    // Every heading with an anchor counts, ## and ### alike, as `checkLinks` resolves them.
    const sections = new Map(
      articles().map((a) => [
        a.sheet.path,
        new Set(a.blocks.flatMap((b) => (b.kind === "heading" && b.id ? [b.id] : []))),
      ]),
    );
    const broken = FAMILIES.filter((family) => {
      const [path = "", anchor] = family.href.split("#");
      return !sections.has(path) || (anchor !== undefined && !sections.get(path)?.has(anchor));
    }).length;
    expect(broken, "family cards linking to a missing note or section").toBe(0);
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
      checkLinks(loaded, ["/uhmwpe-backpacks", ...bags]);
    } catch {
      broken = true;
    }
    expect(
      broken,
      "a fabric note link breaks the public URL rule or points at nothing; run bun run build locally",
    ).toBe(false);
  });

  it("carry a linked series credit on every note", () => {
    const loaded = articles();
    const emptyCredit = loaded.filter((a) => inlineText(a.credit).trim().length === 0).length;
    expect(emptyCredit, "fabric notes missing credit text").toBe(0);
    const unlinked = loaded.filter((a) => a.credit.filter((node) => node.kind === "link").length === 0).length;
    expect(unlinked, "fabric notes whose credit has no links").toBe(0);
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
    // A string matcher prints its subject on failure; a raw read follows links the guarded reader refuses.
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
