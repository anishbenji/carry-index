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

describe("volume units in the deploy gate", () => {
  test("a page naming cubic inches stops check before upload, reported by reference only", async () => {
    const build = site({
      "bags/example.html": "<!doctype html><title>Example</title><p>A roomy pack, 1343 cubic inches.</p>",
    });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).toBe(1);
    expectReportedPrivately(fake, fake.lines.join("\n"), "bags/example.html", "volume-units", build.root);
    expect(
      fake.lines.some((l) => l.includes("roomy pack") || l.includes("cubic")),
      "the page's words stay out of the public log",
    ).toBe(false);
    expect(fake.lines).toContain("gate: bundle scan failed with 1 problem(s); nothing was uploaded");
  });

  test("a sharing image alt in cubic inches stops check", async () => {
    const build = site({
      "bags/example.html": '<!doctype html><meta property="og:image:alt" content="Example pack, 1343 cubic inches">',
    });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).toBe(1);
    expectReportedPrivately(fake, fake.lines.join("\n"), "bags/example.html", "volume-units", build.root);
  });

  test("a page full of mentions, spelt only in its visible text, is one problem", async () => {
    const build = site({
      "bags/example.html": `<!doctype html><title>Example</title><p>${"1 in<sup>3</sup> ".repeat(100_000)}</p>`,
    });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).toBe(1);
    expectReportedPrivately(fake, fake.lines.join("\n"), "bags/example.html", "volume-units", build.root);
    expect(fake.lines).toContain("gate: bundle scan failed with 1 problem(s); nothing was uploaded");
  });

  test("the same page in litres passes check (positive control)", async () => {
    const build = site({
      "bags/example.html": "<!doctype html><title>Example</title><p>A roomy pack, 22 L.</p>",
    });
    const fake = fakeIo();
    expect(await main(["check", build.root], fake.io)).toBe(0);
    expect(fake.lines.some((l) => l.startsWith("volume-units"))).toBe(false);
  });
});
