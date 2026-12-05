import { afterEach, describe, expect, it } from "vitest";
import { E2E_MAX_SHARDS, evaluateE2eGate, evaluateSizeGate, findBuiltPages } from "../src/gates.ts";
import { makeTree } from "./helpers.ts";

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

const ROOT_PKG = JSON.stringify({ name: "carry-index", private: true });

/** A route-budgets.json whose route types claim these page patterns (relative to apps/web/dist/client). */
const budgets = (...patterns: string[][]) =>
  JSON.stringify({
    routeTypes: Object.fromEntries(
      patterns.map((pages, i) => [
        `type-${"abcdefgh"[i]}`,
        {
          description: "test",
          pages,
          html: "14 kB",
          failAt: 1,
          javascript: { limit: "8 kB", counts: "widget-code-included" },
        },
      ]),
    ),
    files: [],
  });
const BUDGETS = "packages/deploy/route-budgets.json";

describe("findBuiltPages", () => {
  it("lists HTML files under apps/web/dist only", () => {
    const root = tree({
      "package.json": ROOT_PKG,
      "apps/web/dist/client/index.html": "<!doctype html>",
      "apps/web/dist/client/bags/a/index.html": "<!doctype html>",
      "apps/web/dist/server/entry.js": "",
      "apps/web/src/index.html": "<!doctype html>",
    });
    expect(findBuiltPages(root)).toEqual(["apps/web/dist/client/bags/a/index.html", "apps/web/dist/client/index.html"]);
  });

  it("returns nothing when apps/web has not been built", () => {
    expect(findBuiltPages(tree({ "package.json": ROOT_PKG }))).toEqual([]);
  });
});

describe("evaluateSizeGate", () => {
  it("passes with a 'no pages yet' line while apps/web has no build output and no targets", () => {
    const result = evaluateSizeGate(tree({ "package.json": ROOT_PKG }));
    expect(result.kind).toBe("pass");
    expect(result.lines.join("\n")).toMatch(/no pages yet/);
  });

  it("fails once apps/web emits JavaScript, even without HTML, and no size-limit targets are configured", () => {
    const result = evaluateSizeGate(tree({ "package.json": ROOT_PKG, "apps/web/dist/client/assets/main.js": "x" }));
    expect(result.kind).toBe("fail");
    expect(result.lines.join("\n")).toMatch(/size-limit/);
  });

  it("runs size-limit whenever targets exist, even before a build", () => {
    const pkg = JSON.stringify({
      name: "carry-index",
      "size-limit": [{ path: "apps/web/dist/client/assets/*.js", limit: "15 kB" }],
    });
    expect(evaluateSizeGate(tree({ "package.json": pkg }))).toMatchObject({ kind: "run", command: ["size-limit"] });
  });

  it("fails once apps/web emits a page and no size-limit targets are configured", () => {
    const result = evaluateSizeGate(tree({ "package.json": ROOT_PKG, "apps/web/dist/client/index.html": "x" }));
    expect(result.kind).toBe("fail");
    expect(result.lines.join("\n")).toMatch(/size-limit/);
  });

  it("treats an empty size-limit list as not configured", () => {
    const pkg = JSON.stringify({ name: "carry-index", "size-limit": [] });
    expect(evaluateSizeGate(tree({ "package.json": pkg, "apps/web/dist/client/index.html": "x" })).kind).toBe("fail");
  });

  it("runs size-limit once pages, targets and route budgets all exist", () => {
    const pkg = JSON.stringify({
      name: "carry-index",
      "size-limit": [{ path: "apps/web/dist/client/**/*.js", limit: "8 KB" }],
    });
    const result = evaluateSizeGate(
      tree({ "package.json": pkg, [BUDGETS]: budgets(["index.html"]), "apps/web/dist/client/index.html": "x" }),
    );
    expect(result).toMatchObject({ kind: "run", command: ["size-limit"] });
  });
});

describe("evaluateSizeGate: HTML coverage", () => {
  const js = { path: "apps/web/dist/client/assets/*.js", limit: "15 kB" };
  const pkg = JSON.stringify({ name: "carry-index", "size-limit": [js] });

  it("fails once pages exist and there is no route-budgets.json, even with a JavaScript target", () => {
    const result = evaluateSizeGate(tree({ "package.json": pkg, "apps/web/dist/client/index.html": "x" }));
    expect(result.kind).toBe("fail");
    expect(result.lines.join("\n")).toMatch(/HTML/);
    expect(result.lines.join("\n")).toContain(`${BUDGETS}: missing`);
  });

  it("fails once pages exist and route-budgets.json is malformed", () => {
    const result = evaluateSizeGate(
      tree({ "package.json": pkg, [BUDGETS]: "{", "apps/web/dist/client/index.html": "x" }),
    );
    expect(result.kind).toBe("fail");
    expect(result.lines.join("\n")).toContain(`${BUDGETS}: not valid JSON`);
  });

  it("runs once pages exist and a route type covers them", () => {
    const result = evaluateSizeGate(
      tree({ "package.json": pkg, [BUDGETS]: budgets(["*.html"]), "apps/web/dist/client/index.html": "x" }),
    );
    expect(result).toMatchObject({ kind: "run", command: ["size-limit"] });
  });

  it("fails when some built page matches no route type, naming the page", () => {
    const result = evaluateSizeGate(
      tree({
        "package.json": pkg,
        [BUDGETS]: budgets(["index.html"]),
        "apps/web/dist/client/index.html": "x",
        "apps/web/dist/client/bags/a/index.html": "x",
      }),
    );
    expect(result.kind).toBe("fail");
    expect(result.lines.join("\n")).toMatch(/bags\/a\/index\.html: a built page that matches no route type/);
  });

  it("fails a page that two route types claim, and a page outside the built site", () => {
    const twice = evaluateSizeGate(
      tree({
        "package.json": pkg,
        [BUDGETS]: budgets(["*.html"], ["index.html"]),
        "apps/web/dist/client/index.html": "x",
      }),
    );
    expect(twice.kind).toBe("fail");
    expect(twice.lines.join("\n")).toMatch(/several route types/);
    const outside = evaluateSizeGate(
      tree({ "package.json": pkg, [BUDGETS]: budgets(["**/*.html"]), "apps/web/dist/server/page.html": "x" }),
    );
    expect(outside.kind).toBe("fail");
    expect(outside.lines.join("\n")).toContain("apps/web/dist/server/page.html: outside the built site");
  });

  it("runs when the route types together cover every built page", () => {
    const result = evaluateSizeGate(
      tree({
        "package.json": pkg,
        [BUDGETS]: budgets(["index.html"], ["bags/**/*.html"]),
        "apps/web/dist/client/index.html": "x",
        "apps/web/dist/client/bags/a/index.html": "x",
      }),
    );
    expect(result).toMatchObject({ kind: "run", command: ["size-limit"] });
  });

  it("keeps the JavaScript-only scaffold green while there are no pages", () => {
    const result = evaluateSizeGate(tree({ "package.json": pkg, "apps/web/dist/client/assets/main.js": "x" }));
    expect(result).toMatchObject({ kind: "run", command: ["size-limit"] });
  });
});

describe("evaluateE2eGate", () => {
  it("passes with a 'no pages yet' line while apps/web emits no HTML", () => {
    const result = evaluateE2eGate(tree({ "package.json": ROOT_PKG }));
    expect(result.kind).toBe("pass");
    expect(result.lines.join("\n")).toMatch(/no pages yet/);
  });

  it("fails when Playwright is configured but apps/web has not been built, instead of skipping the runs", () => {
    const result = evaluateE2eGate(tree({ "package.json": ROOT_PKG, "playwright.config.ts": "export default {};" }));
    expect(result.kind).toBe("fail");
    expect(result.lines.join("\n")).toMatch(/build/);
  });

  it("fails once apps/web emits a page and no Playwright config exists", () => {
    const result = evaluateE2eGate(tree({ "package.json": ROOT_PKG, "apps/web/dist/client/index.html": "x" }));
    expect(result.kind).toBe("fail");
    expect(result.lines.join("\n")).toMatch(/playwright\.config\.ts/);
  });

  it("runs Playwright once pages and playwright.config.ts both exist", () => {
    const result = evaluateE2eGate(
      tree({
        "package.json": ROOT_PKG,
        "playwright.config.ts": "export default {};",
        "apps/web/dist/client/index.html": "x",
      }),
    );
    expect(result).toMatchObject({ kind: "run", command: ["playwright", "test"] });
  });

  const built = (): string =>
    tree({
      "package.json": ROOT_PKG,
      "playwright.config.ts": "export default {};",
      "apps/web/dist/client/index.html": "x",
    });

  it.each(["--shard=1/1", "--shard=1/3", "--shard=3/3", "--shard=12/12", "--shard=1/16", "--shard=16/16"])(
    "passes %s on to Playwright, so CI can run the suite as shards",
    (shard) => {
      const result = evaluateE2eGate(built(), [shard]);
      expect(result).toMatchObject({ kind: "run", command: ["playwright", "test", shard] });
      expect(result.lines.join("\n")).toContain(shard.slice("--shard=".length));
    },
  );

  it.each([
    ["a shard past the total", ["--shard=4/3"]],
    ["shard zero", ["--shard=0/3"]],
    ["a total of zero", ["--shard=0/0"]],
    ["a leading zero", ["--shard=01/3"]],
    ["a separate value", ["--shard", "1/3"]],
    ["two shards", ["--shard=1/3", "--shard=2/3"]],
    ["another Playwright option", ["--grep=site"]],
    ["a test file", ["e2e/site.spec.ts"]],
    ["an empty argument", [""]],
    ["a total above the maximum of 16", ["--shard=1/17"]],
    ["a shard and total above the maximum", ["--shard=17/17"]],
    ["a total Playwright cannot make an array of", ["--shard=1/4294967296"]],
    ["numbers past the safe integers", ["--shard=9007199254740993/9007199254740993"]],
  ])("fails on %s instead of running a different set of tests", (_, args) => {
    const result = evaluateE2eGate(built(), args);
    expect(result.kind).toBe("fail");
    expect(result.lines.join("\n")).toMatch(/--shard=<i>\/<n>/);
    expect(result.lines.join("\n")).toContain(`n <= ${E2E_MAX_SHARDS}`);
  });

  it.each([
    ["no pages and no config", { "package.json": ROOT_PKG }],
    ["a config but no pages", { "package.json": ROOT_PKG, "playwright.config.ts": "export default {};" }],
  ])("refuses an invalid shard before anything else, even with %s", (_, files) => {
    const result = evaluateE2eGate(tree(files), ["--shard=3/2"]);
    expect(result.kind).toBe("fail");
    expect(result.lines.join("\n")).toMatch(/--shard=<i>\/<n>/);
  });

  it("still passes a bare run with no pages yet", () => {
    expect(evaluateE2eGate(tree({ "package.json": ROOT_PKG })).kind).toBe("pass");
    expect(evaluateE2eGate(tree({ "package.json": ROOT_PKG }), ["--shard=1/3"]).kind).toBe("pass");
  });

  it("documents 16 as the most shards", () => {
    expect(E2E_MAX_SHARDS).toBe(16);
  });

  it("checks for pages before it reads the arguments, so a shard of an unbuilt site still says to build", () => {
    const result = evaluateE2eGate(tree({ "package.json": ROOT_PKG, "playwright.config.ts": "export default {};" }), [
      "--shard=1/3",
    ]);
    expect(result.kind).toBe("fail");
    expect(result.lines.join("\n")).toMatch(/build/);
  });
});
