/**
 * The deploy gate runs `copy-voice` on the site's pages with check 2 (site audit 0.16): a page that narrates the
 * research or the selection fails `check`, reported like any other file problem, by an opaque reference. CI runs the
 * rule only here; `bun run copy-voice` prints the phrase and sentence on a local run. The rules themselves are tested in
 * packages/checks.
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

describe("copy-voice in the deploy gate", () => {
  test("a page that narrates the research fails check", async () => {
    const build = site({
      "fabrics/example.html": "<!doctype html><title>Example</title><p>I couldn’t find a care page.</p>",
    });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).toBe(1);
    expectReportedPrivately(fake, fake.lines.join("\n"), "fabrics/example.html", "copy-voice", build.root);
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
    expectReportedPrivately(fake, fake.lines.join("\n"), "fabrics/example.html", "copy-voice", build.root);
  });

  test("the same words in a quoted citation title pass (positive control)", async () => {
    const build = site({
      "fabrics/example.html":
        '<!doctype html><title>Example</title><p>Light.<a data-cite="" href="https://reviews.example.com/a">I couldn’t find a lighter bag</a></p>',
    });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).toBe(0);
    expect(fake.lines.some((l) => l.startsWith("copy-voice"))).toBe(false);
  });
});
