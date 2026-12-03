/**
 * The deploy gate runs `copy-check` on the site's pages with check 2 (site audit 0.16 and F-6): a page that narrates the
 * research or the selection, uses an AI idiom or carries a claim tag the hub does not define fails `check`, reported
 * like any other file problem, by an opaque reference. `bun run copy-check` prints the phrase and sentence on a local
 * run. The rules themselves are tested in packages/checks.
 */
import { afterEach, describe, expect, test } from "vitest";
import { main } from "../src/cli.ts";
import { expectReportedPrivately, fakeIo } from "./gate-io.ts";
import type { TempDir } from "./helpers.ts";
import { minimalSite } from "./helpers.ts";

const temps: TempDir[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) t.cleanup();
});

const site = (files: Record<string, string> = {}): TempDir => {
  const dir = minimalSite(files);
  temps.push(dir);
  return dir;
};

describe("copy-check in the deploy gate", () => {
  test("a page that narrates the research fails check", async () => {
    const build = site({
      "fabrics/example.html": "<!doctype html><title>Example</title><p>I couldn’t find a care page.</p>",
    });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).toBe(1);
    expectReportedPrivately(fake, fake.lines.join("\n"), "fabrics/example.html", "copy-check", build.root);
    expect(
      fake.lines.some((l) => l.includes("care page")),
      "the page's words stay out of the public log",
    ).toBe(false);
    expect(fake.lines).toContain("gate: bundle scan failed with 1 problem(s); nothing was uploaded");
  });

  test("the same words as an ordinary outbound link's label fail check", async () => {
    const build = site({
      "fabrics/example.html":
        '<!doctype html><title>Example</title><p>Light.<a href="https://maker.example.com/a">I couldn’t find a care page</a></p>',
    });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).toBe(1);
    expectReportedPrivately(fake, fake.lines.join("\n"), "fabrics/example.html", "copy-check", build.root);
  });

  test("the same words in a quoted citation title pass (positive control)", async () => {
    const build = site({
      "fabrics/example.html":
        '<!doctype html><title>Example</title><p>Light.<a data-cite="" href="https://reviews.example.com/a">I couldn’t find a lighter bag</a></p>',
    });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).toBe(0);
    expect(fake.lines.some((l) => l.startsWith("copy-check"))).toBe(false);
  });

  test.each([
    ["an AI idiom", "<p>The coating does the heavy lifting here.</p>"],
    ["an ULTRA style name run together in prose", "<p>The pack uses Ultra200X throughout.</p>"],
    ["an em dash in prose", "<p>The pack is light \u2014 about 900 g.</p>"],
    ["a claim tag the hub does not define", "<p>It stays dry <em>(forum)</em> <sup>3</sup>.</p>"],
  ])("a page with %s fails check, reported by reference only", async (_, body) => {
    const build = site({ "fabrics/example.html": `<!doctype html><title>Example</title>${body}` });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).toBe(1);
    expectReportedPrivately(fake, fake.lines.join("\n"), "fabrics/example.html", "copy-check", build.root);
    expect(
      fake.lines.some((l) => /heavy lifting|Ultra200X|forum|900 g/.test(l)),
      "the page's words stay out of the public log",
    ).toBe(false);
  });

  test("the same Challenge spelling in a quoted column and an allowed claim tag pass (positive control)", async () => {
    const build = site({
      "fabrics/example.html":
        '<!doctype html><title>Example</title><table><tr><td data-quoted="">Ultra200X</td><td>155</td></tr></table>' +
        "<p>It stays dry <em>(owner report)</em> <sup>3</sup>.</p>",
    });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).toBe(0);
  });
});
