import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { Problem } from "../src/problems.ts";
import type { SealResult } from "../src/seal.ts";
import { MAX_FILE_BYTES, seal } from "../src/seal.ts";
import { PUBLIC_SITE } from "../src/workers.ts";
import type { TempDir } from "./helpers.ts";
import { listFiles, MINIMAL_PAGE, minimalSite, PR8_EXTERNAL, PR8_INLINE, sha256, tempDir } from "./helpers.ts";

const REVIEWED_FONT = new Uint8Array(
  readFileSync(join(import.meta.dirname, "../../../apps/web/src/fonts/archivo-latin.woff2")),
);
const temps: TempDir[] = [];
const sealedDirs: string[] = [];
afterEach(() => {
  for (const dir of sealedDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  for (const t of temps.splice(0)) t.cleanup();
});

function track(dir: TempDir): TempDir {
  temps.push(dir);
  return dir;
}

async function sealSite(siteDir: string): Promise<SealResult> {
  const result = await seal(siteDir, PUBLIC_SITE);
  if (result.ok) sealedDirs.push(result.bundle.dir);
  return result;
}

async function problemsFor(files: Record<string, string | Uint8Array>): Promise<readonly Problem[]> {
  const site = track(minimalSite(files));
  const result = await sealSite(site.root);
  return result.ok ? [] : result.problems;
}

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WOFF2_SIGNATURE = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0, 1, 0, 0, 0, 0, 0, 0]);
const HTML = `${MINIMAL_PAGE}`;

describe("T3 only allow-listed files upload", () => {
  test.each([
    ["inline", PR8_INLINE, 78],
    ["external", PR8_EXTERNAL, 79],
  ])(
    "T3 PR 8's real static output (%s variant) seals unchanged: every file copied, none dropped",
    async (_name, dir, count) => {
      const result = await sealSite(dir);
      if (!result.ok) throw new Error(`expected PR 8's output to seal, got ${JSON.stringify(result.problems)}`);
      const source = listFiles(dir);
      expect(source.length).toBe(count);
      expect(result.bundle.manifest.map((m) => m.path)).toEqual(source);
      expect(result.bundle.manifest.map((m) => m.sha256)).toEqual(source.map((p) => sha256(join(dir, p))));
    },
  );

  test("T3 the minimal site the rejection cases start from seals (positive control)", async () => {
    expect(await problemsFor({})).toEqual([]);
  });

  const index = { build: "0123abcd", rows: [["pack", "fuhmwpe", [["pack-20l", "", "20"]]]] };
  const card = (...inside: unknown[]) => ["li", { class: "card", id: "bag-pack" }, ...inside];
  const cards = [card(["a", { href: "/bags/pack" }, "Pack"], ["img", { src: "/drawings/a/sketch/a.svg", alt: "" }])];
  const data = { build: "0123abcd", cards };
  test("T3 a large list's two data files are accepted", async () => {
    expect(
      await problemsFor({
        "assets/later-index-0123abcd.json": JSON.stringify(index),
        "assets/later-data-0123abcd.json": JSON.stringify(data),
      }),
    ).toEqual([]);
  });
  test.each([
    ["assets/later-index-0123abcd.json", "another file's shape", JSON.stringify(data)],
    ["assets/later-index-0123abcd.json", "a field of its own", JSON.stringify({ ...index, note: "x" })],
    ["assets/later-index-0123abcd.json", "a key twice", `{"build":"x",${JSON.stringify(index).slice(1)}`],
    ["assets/later-index-0123abcd.json", "no JSON", "<!doctype html>"],
    ["assets/later-data-0123abcd.json", "another file's shape", JSON.stringify(index)],
    ["assets/later-data-0123abcd.json", "a field of its own", JSON.stringify({ ...data, x: 1 })],
  ])("T3 %s holding %s is refused", async (path, _what, content) => {
    expect(await problemsFor({ [path]: content })).toEqual([{ path, rule: "bad-content" }]);
  });
  test.each([
    ["an element off the list", ["button", { title: "x" }, "x"]],
    ["an attribute off the list", ["p", { onclick: "x()" }]],
    ["a script address", ["a", { href: "javascript:x()" }]],
    ["another host's address", ["a", { href: "//example.com" }]],
    ["an address a browser reads as another host's", ["a", { href: "/\\example.com" }]],
    ["an address with a line break in it", ["a", { href: "/\n/example.com" }]],
    ["another host's picture", ["img", { src: "https://example.com/a.svg" }]],
    ["a button as an input", ["input", { type: "submit" }]],
    ["something inside a picture", ["img", { src: "/a.svg" }, "x"]],
    ["a value that is no text", ["p", { id: 1 }]],
    ["an element with no attributes", ["p"]],
    ["a number for text", 1],
    ["the fault one level down", ["p", {}, ["p", {}, ["style", {}, "x"]]]],
  ])("T3 card data holding %s is refused", async (_what, inside) => {
    const path = "assets/later-data-0123abcd.json";
    const content = JSON.stringify({ ...data, cards: [...cards, card(inside)] });
    expect(await problemsFor({ [path]: content })).toEqual([{ path, rule: "bad-content" }]);
  });
  test("T3 card data holding something other than a card is refused", async () => {
    const path = "assets/later-data-0123abcd.json";
    const content = JSON.stringify({ ...data, cards: [["p", { id: "bag-pack" }, "x"]] });
    expect(await problemsFor({ [path]: content })).toEqual([{ path, rule: "bad-content" }]);
  });
  test("T3 other JSON under assets/ has no row", async () => {
    const path = "assets/later-cards-0123abcd.json";
    expect(await problemsFor({ [path]: JSON.stringify(index) })).toMatchObject([{ path }]);
  });

  test("T3 the planned fixed files and a lower-case page in a section folder are accepted", async () => {
    expect(
      await problemsFor({
        "robots.txt": "User-agent: *\n",
        "sitemap.xml": '<?xml version="1.0"?><urlset/>',
        _redirects: "/old /new 301\n",
        ".well-known/security.txt": "Contact: https://example.com/security\n",
        "bags/example-pack-30.html": HTML,
        "fabrics/example-fabric.html": HTML,
        "journal/example-post.html": HTML,
        "data/fit/example-pack-30.json": '{"slug":"example-pack-30"}',
        "drawings/example/sketch/example-front.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
        "fabrics/figures/example-1.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
        "assets/example-AbCd_9-z.js": "export{};",
      }),
    ).toEqual([]);
  });

  test("T3 the UHMWPE filter page is accepted, and backpacks/other is refused", async () => {
    expect(await problemsFor({ "backpacks/uhmwpe.html": HTML, "backpacks/other.html": HTML })).toEqual([
      { path: "backpacks/other.html", rule: "no-matching-row" },
    ]);
  });

  test("T3 the makers page is accepted, and sources/other is refused", async () => {
    expect(await problemsFor({ "sources/makers.html": HTML, "sources/other.html": HTML })).toEqual([
      { path: "sources/other.html", rule: "no-matching-row" },
    ]);
  });

  test("T3 only the approved numbered pages and comparison tables can follow a backpack list", async () => {
    for (const base of ["backpacks", "backpacks/uhmwpe"]) {
      expect(
        await problemsFor({
          [`${base}/page/2.html`]: HTML,
          [`${base}/compare.html`]: HTML,
          [`${base}/page/3.html`]: HTML,
          [`${base}/page/10.html`]: HTML,
          [`${base}/page/1.html`]: HTML,
          [`${base}/page/03.html`]: HTML,
        }),
      ).toEqual([
        { path: `${base}/page/03.html`, rule: "no-matching-row" },
        { path: `${base}/page/1.html`, rule: "no-matching-row" },
      ]);
    }
  });

  test("T3 /bags takes numbered pages from 2 up, and nothing else below it or below another list", async () => {
    expect(
      await problemsFor({ "bags/page/2.html": HTML, "bags/page/9.html": HTML, "bags/page/10.html": HTML }),
    ).toEqual([]);
    const refused = [
      "backpacks/leather/page/2.html",
      "bags/compare/2.html",
      "bags/page/-2.html",
      "bags/page/0.html",
      "bags/page/02.html",
      "bags/page/1.html",
      "bags/page/2/index.html",
      "bags/page/2/x.html",
      "bags/page/2x.html",
      "bags/page/two.html",
      "bags/totes/page/2.html",
      "fabrics/page/2.html",
      "journal/page/2.html",
      "x/bags/page/2.html",
    ];
    expect(await problemsFor(Object.fromEntries(refused.map((path) => [path, HTML])))).toEqual(
      refused.map((path) => ({ path, rule: "no-matching-row" })),
    );
  });

  test("T3 a fabric's makers' page takes numbered pages from 2 up, and no other fabric page does", async () => {
    const accepted = ["2", "9", "10", "123"].map((n) => `fabrics/example-makers/page/${n}.html`);
    expect(await problemsFor(Object.fromEntries(accepted.map((path) => [path, HTML])))).toEqual([]);
    const refused = [
      "fabrics/-example-makers/page/2.html",
      "fabrics/-makers.html/page/2.html",
      "fabrics/-makers/page/2.html",
      "fabrics/example--makers/page/2.html",
      "fabrics/example--one-makers/page/2.html",
      "fabrics/example-makers/compare.html",
      "fabrics/example-makers/page/-2.html",
      "fabrics/example-makers/page/0.html",
      "fabrics/example-makers/page/02.html",
      "fabrics/example-makers/page/1.html",
      "fabrics/example-makers/page/2/index.html",
      "fabrics/example-makers/page/2x.html",
      "fabrics/example-makers/page/two.html",
      "fabrics/example/page/2.html",
      "fabrics/example/x-makers/page/2.html",
      "fabrics/makers/page/2.html",
      "journal/example-makers/page/2.html",
      "x/fabrics/example-makers/page/2.html",
    ];
    expect(await problemsFor(Object.fromEntries(refused.map((path) => [path, HTML])))).toEqual(
      refused.map((path) => ({ path, rule: "no-matching-row" })),
    );
  });

  test("T3 the reviewed WOFF2 font in assets/ is accepted (ADR-0050: one self-hosted font file)", async () => {
    expect(await problemsFor({ "assets/example-latin-AbCd_9-z.woff2": REVIEWED_FONT })).toEqual([]);
  });

  test("T3 a hashed .woff2 with the WOFF2 signature but other bytes fails its row's content check", async () => {
    const path = "assets/example-latin-AbCd_9-z.woff2";
    const tampered = Uint8Array.from(REVIEWED_FONT);
    tampered.set([(tampered.at(-1) ?? 0) ^ 0xff], tampered.length - 1);
    expect(await problemsFor({ [path]: WOFF2_SIGNATURE })).toEqual([{ path, rule: "bad-content" }]);
    expect(await problemsFor({ [path]: tampered })).toEqual([{ path, rule: "bad-content" }]);
  });

  test.each([
    ["fonts/example.woff2", "no-matching-row"],
    ["assets/example.woff2", "no-matching-row"],
    ["assets/example-AbCd_9-z.woff", "no-matching-row"],
    ["assets/example-AbCd_9-z.ttf", "no-matching-row"],
  ] as const)("T3 a font outside the hashed WOFF2 row (%s) fails with rule %s", async (path, rule) => {
    expect(await problemsFor({ [path]: WOFF2_SIGNATURE })).toEqual([{ path, rule }]);
  });

  test.each([
    ["text", "@font-face { }\n"],
    ["a PNG", PNG_SIGNATURE],
    ["an empty file", new Uint8Array()],
  ])("T3 a hashed .woff2 that holds %s fails its row's content check", async (_name, content) => {
    const path = "assets/example-AbCd_9-z.woff2";
    expect(await problemsFor({ [path]: content })).toEqual([{ path, rule: "bad-content" }]);
  });

  test.each([
    [".dev.vars", "SECRET=synthetic\n"],
    [".env", "CLOUDFLARE_API_TOKEN=synthetic\n"],
    [".git/config", "[core]\n"],
    ["node_modules/x.js", "module.exports = 1;\n"],
    [".assetsignore", "wrangler.json\n"],
    ["wrangler.json", '{"name":"carry-journal","d1_databases":[]}'],
    ["notes.md", "synthetic working notes\n"],
    ["app.js.map", '{"version":3}'],
    ["assets/sort-0Ir4Ifay.js.map", '{"version":3}'],
    ["Bags/x.html", HTML],
    [".well-known/other.txt", "synthetic\n"],
    ["_static/abc123/getBags-0123abcd.0123456789abcdef0123456789abcdef.txt", "solid-prerender-artifact/1\n"],
    ["assets/no-hash.js", "export{};"],
    ["data/private/owned.json", "{}"],
    ["page.HTML", HTML],
    ["og/example-pack-30.png", PNG_SIGNATURE],
    ["photos/example-maker/pack-front-a1b2c3d4.avif", "synthetic"],
    ["photos/example-maker/pack-front-a1b2c3d4.webp", "synthetic"],
    ["fabrics/figures/Example.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>'],
    ["fabrics/figures/sub/example.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>'],
    ["fabrics/figures/example.png", PNG_SIGNATURE],
    ["fabrics/example.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>'],
  ])(
    "T3 %s fails the gate with rule no-matching-row (no skip list, nothing dropped quietly)",
    async (path, content) => {
      expect(await problemsFor({ [path]: content })).toEqual([{ path, rule: "no-matching-row" }]);
    },
  );

  test.each([
    ["x.html", "not a page"],
    ["bags/x.html", "<html><body>no doctype</body></html>"],
    ["data/fit/x.json", "{ not json"],
    ["drawings/x/sketch/x-front.svg", "<html>not a drawing</html>"],
    ["fabrics/figures/x.svg", "<html>not a figure</html>"],
  ])("T3 %s fails its row's content check with rule bad-content", async (path, content) => {
    expect(await problemsFor({ [path]: content })).toEqual([{ path, rule: "bad-content" }]);
  });

  describe.each(["drawings/x/sketch/x-front.svg", "fabrics/figures/x-1.svg", "favicon.svg"])(
    "T3 the SVG %s",
    (path) => {
      test.each([
        ["a DOCTYPE with an internal subset", '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "x">]><svg>&a;</svg>'],
        ["a lower-case doctype", '<svg xmlns="http://www.w3.org/2000/svg"><!doctype svg><text>x</text></svg>'],
        ["an entity declaration alone", '<svg xmlns="http://www.w3.org/2000/svg"><!ENTITY a "x"></svg>'],
        ["an unknown named reference", '<svg xmlns="http://www.w3.org/2000/svg"><text>a&custom;b</text></svg>'],
      ])("holding %s fails its row's content check with rule bad-content", async (_name, content) => {
        expect(await problemsFor({ [path]: content })).toEqual([{ path, rule: "bad-content" }]);
      });

      test("holding only known references is accepted", async () => {
        expect(
          await problemsFor({ [path]: '<svg xmlns="http://www.w3.org/2000/svg"><text>a &amp; b &#215;</text></svg>' }),
        ).toEqual([]);
      });
    },
  );

  test("T3 a favicon.svg that is not an SVG fails its row's content check", async () => {
    expect(await problemsFor({ "favicon.svg": "<html>not an icon</html>" })).toEqual([
      { path: "favicon.svg", rule: "bad-content" },
    ]);
  });

  test("T3 a symlink pointing out of the site fails with rule symlink", async () => {
    const outside = track(tempDir("cj-outside-"));
    writeFileSync(join(outside.root, "secret.html"), HTML);
    const site = track(minimalSite());
    symlinkSync(join(outside.root, "secret.html"), join(site.root, "leak.html"));
    const result = await sealSite(site.root);
    expect(result.ok ? [] : result.problems).toEqual([{ path: "leak.html", rule: "symlink" }]);
  });

  test("T3 a symlink pointing inside the site fails with rule symlink", async () => {
    const site = track(minimalSite());
    symlinkSync("404.html", join(site.root, "alias.html"));
    const result = await sealSite(site.root);
    expect(result.ok ? [] : result.problems).toEqual([{ path: "alias.html", rule: "symlink" }]);
  });

  test("T3 a symlinked folder fails with rule symlink and is not followed", async () => {
    const outside = track(tempDir("cj-outside-"));
    writeFileSync(join(outside.root, "x.html"), HTML);
    const site = track(minimalSite());
    symlinkSync(outside.root, join(site.root, "bags"));
    const result = await sealSite(site.root);
    expect(result.ok ? [] : result.problems).toEqual([{ path: "bags", rule: "symlink" }]);
  });

  test("T3 a FIFO fails with rule special-file without being opened", { timeout: 10_000 }, async () => {
    const site = track(minimalSite());
    execFileSync("mkfifo", [join(site.root, "pipe.html")], { encoding: "utf8" });
    const result = await sealSite(site.root);
    expect(result.ok ? [] : result.problems).toEqual([{ path: "pipe.html", rule: "special-file" }]);
  });

  test("T3 a file over the size cap fails with rule too-large; a file at the cap is accepted", async () => {
    expect(MAX_FILE_BYTES).toBeGreaterThan(173 * 1024);
    expect(MAX_FILE_BYTES).toBeLessThanOrEqual(25 * 1024 * 1024);
    const padded = (bytes: number): string => MINIMAL_PAGE + " ".repeat(bytes - MINIMAL_PAGE.length);
    expect(await problemsFor({ "big.html": padded(MAX_FILE_BYTES + 1) })).toEqual([
      { path: "big.html", rule: "too-large" },
    ]);
    expect(await problemsFor({ "edge.html": padded(MAX_FILE_BYTES) })).toEqual([]);
  });

  test("T3 every bad entry is reported, not only the first, sorted by path", async () => {
    const site = track(minimalSite({ ".env": "X=1\n", "notes.md": "x\n", "x.html": "no doctype" }));
    mkdirSync(join(site.root, "empty-dir"));
    const result = await sealSite(site.root);
    expect(result.ok ? [] : result.problems).toEqual([
      { path: ".env", rule: "no-matching-row" },
      { path: "notes.md", rule: "no-matching-row" },
      { path: "x.html", rule: "bad-content" },
    ]);
  });
});
