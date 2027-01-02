import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseRouteBudgets, ROUTE_BUDGETS_FILE } from "../../deploy/src/route-budgets.ts";
import { BROTLI_EDGE_MARGIN_BYTES } from "../src/edge.ts";
import { makeTree } from "./helpers.ts";

const zlibCalls = vi.hoisted(() => ({ count: 0 }));
vi.mock("node:zlib", async (original) => {
  const zlib = await original<typeof import("node:zlib")>();
  return {
    ...zlib,
    gzipSync: (buf: Parameters<typeof zlib.gzipSync>[0], options?: Parameters<typeof zlib.gzipSync>[1]) => {
      zlibCalls.count += 1;
      return zlib.gzipSync(buf, options);
    },
    brotliCompressSync: (
      buf: Parameters<typeof zlib.brotliCompressSync>[0],
      options?: Parameters<typeof zlib.brotliCompressSync>[1],
    ) => {
      zlibCalls.count += 1;
      return zlib.brotliCompressSync(buf, options);
    },
    gzip: (bytes: Uint8Array, options: object, done: (error: Error | null, result: Buffer) => void) => {
      zlibCalls.count += 1;
      return zlib.gzip(bytes, options, done);
    },
    brotliCompress: (bytes: Uint8Array, options: object, done: (error: Error | null, result: Buffer) => void) => {
      zlibCalls.count += 1;
      return zlib.brotliCompress(bytes, options, done);
    },
  };
});

const { measuredTogether } = await import("../src/compressed-sizes.ts");
const {
  adr0017Problems,
  compressed,
  evaluateChartData,
  evaluateRouteBudgets,
  forecastLine,
  largestPassingSize,
  matchRouteTypes,
  pageScripts,
} = await import("../src/route-budgets.ts");

const ROOT = fileURLToPath(new URL("../../../", import.meta.url).href);
const REAL = readFileSync(join(ROOT, ROUTE_BUDGETS_FILE), "utf8");
const SITE = "apps/web/dist/client";

let cleanups: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanups) c();
  cleanups = [];
});

function site(files: Record<string, string | Uint8Array>, budgets: string = REAL): string {
  const entries = Object.entries(files).map(([path, content]) => [`${SITE}/${path}`, content] as const);
  const t = makeTree({ [ROUTE_BUDGETS_FILE]: budgets, ...Object.fromEntries(entries) });
  cleanups.push(t.cleanup);
  return t.root;
}

const page = (body: string, head = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const CAPPED = {
  "drawings/x/sketch/x-sketch-front.svg": "<svg></svg>",
  "fabrics/figures/x-1.svg": "<svg></svg>",
};

function budgetsWith(row: Record<string, unknown>, files: unknown[] = []): string {
  return JSON.stringify({
    routeTypes: {
      only: {
        description: "test",
        pages: ["**/*.html"],
        html: "14 kB",
        failAt: 1,
        javascript: { limit: "8 kB", counts: "widget-code-included" },
        ...row,
      },
    },
    files,
  });
}

describe("evaluateRouteBudgets", () => {
  it("passes a small site whose every page matches one route type", () => {
    const result = evaluateRouteBudgets(site({ "about.html": page("<p>About</p>"), ...CAPPED }));
    expect(result.lines.join("\n")).toMatch(/about\.html \(site\): HTML .*: pass/);
    expect(result.ok).toBe(true);
  });

  it("fails a built page that matches no route type, naming it", () => {
    const result = evaluateRouteBudgets(site({ "about.html": page("x"), "press.html": page("x"), ...CAPPED }));
    expect(result.ok).toBe(false);
    expect(result.lines).toContain("route size: press.html: a built page that matches no route type");
  });

  it("fails a page over its route's budget in Brotli only", () => {
    let seed = 7;
    const text = Array.from({ length: 3000 }, () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return "abcdefghijklmnop"[seed % 16];
    }).join("");
    const html = page(`<p>${text}</p>`);
    const size = compressed(html);
    expect(size.brotli).toBeGreaterThan(size.gzip);
    const atGzip = evaluateRouteBudgets(site({ "a.html": html }, budgetsWith({ html: `${size.gzip} B` })));
    expect(atGzip.ok).toBe(false);
    expect(atGzip.lines.join("\n")).toContain(
      `HTML gzip ${size.gzip} B, brotli ${size.brotli} B, limit ${size.gzip} B: FAIL`,
    );
    expect(evaluateRouteBudgets(site({ "a.html": html }, budgetsWith({ html: `${size.brotli} B` }))).ok).toBe(true);
  });

  it("fails a fabric figure over 2.4 kB on its own, under the committed cap", () => {
    let seed = 3;
    const noise = Array.from({ length: 4000 }, () => {
      seed = (seed * 48271) % 2147483647;
      return seed.toString(36);
    }).join("");
    const big = `<svg><desc>${noise}</desc></svg>`;
    expect(Math.max(compressed(big).gzip, compressed(big).brotli)).toBeGreaterThan(2400);
    const result = evaluateRouteBudgets(site({ "about.html": page("x"), ...CAPPED, "fabrics/figures/x-2.svg": big }));
    expect(result.ok).toBe(false);
    expect(result.lines.join("\n")).toMatch(/file size: fabrics\/figures\/x-2\.svg: \d+ B, limit 2400 B: FAIL/);
  });

  it("fails on a malformed route-budgets.json without measuring anything", () => {
    const files = { "about.html": page("x"), ...CAPPED };
    for (const bad of [
      "{ not json",
      JSON.stringify({ routeTypes: {}, files: [] }),
      budgetsWith({ html: "14 KB" }),
      budgetsWith({ html: "-1 kB" }),
      budgetsWith({ failAt: 1.2 }),
      budgetsWith({ pages: ["!about.html"] }),
      budgetsWith({ pages: ["../secret.html"] }),
      budgetsWith({ javascript: { limit: "8 kB", counts: "sometimes" } }),
      budgetsWith({ extra: true }),
    ]) {
      const result = evaluateRouteBudgets(site(files, bad));
      expect(result.ok, bad).toBe(false);
      expect(
        result.lines.every((line) => line.startsWith(ROUTE_BUDGETS_FILE)),
        bad,
      ).toBe(true);
    }
  });

  it("fails when the budget file is missing", () => {
    const t = makeTree({ [`${SITE}/about.html`]: page("x") });
    cleanups.push(t.cleanup);
    expect(evaluateRouteBudgets(t.root)).toEqual({ ok: false, lines: [`${ROUTE_BUDGETS_FILE}: missing`] });
  });

  it("fails when there is no built page", () => {
    expect(evaluateRouteBudgets(site({ ...CAPPED })).ok).toBe(false);
  });

  it("fails a listing at 90% of its HTML budget and passes it just under", () => {
    const filler = (n: number) => {
      let seed = 11;
      return Array.from({ length: n }, () => {
        seed = (seed * 48271) % 2147483647;
        return seed.toString(36);
      }).join(" ");
    };
    const listing = (words: number) => page(`<header>top</header><section id="map">${filler(words)}</section>`);
    const html = listing(400);
    const size = compressed(html);
    const larger = Math.max(size.gzip, size.brotli);
    const budget = Math.ceil(larger / 0.95);
    const row = {
      html: `${budget} B`,
      failAt: 0.9,
      fold: { before: '<section id="map"', html: "14 kB" },
      javascript: { limit: "15 kB", counts: "before-widget-opens" },
    };
    const over = evaluateRouteBudgets(site({ "a.html": html }, budgetsWith(row)));
    expect(over.ok).toBe(false);
    expect(over.lines.join("\n")).toContain(`, failing at 90% of ${budget} B: FAIL`);
    expect(evaluateRouteBudgets(site({ "a.html": html }, budgetsWith({ ...row, failAt: 1 }))).ok).toBe(true);
  });

  it("fails a listing whose fold marker is missing, or whose part above the fold is over its limit", () => {
    const row = (foldHtml: string) => ({
      html: "40 kB",
      failAt: 0.9,
      fold: { before: '<section id="map"', html: foldHtml },
    });
    const missing = evaluateRouteBudgets(site({ "a.html": page("<p>no map</p>") }, budgetsWith(row("14 kB"))));
    expect(missing.ok).toBe(false);
    expect(missing.lines.join("\n")).toMatch(/fold marker .* is not in the page: FAIL/);
    const html = page(`<header>${"Top of the page. ".repeat(40)}</header><section id="map">rest</section>`);
    const top = compressed(html.slice(0, html.indexOf('<section id="map"')));
    const at = Math.max(top.gzip, top.brotli);
    expect(evaluateRouteBudgets(site({ "a.html": html }, budgetsWith(row(`${at} B`)))).ok).toBe(true);
    const over = evaluateRouteBudgets(site({ "a.html": html }, budgetsWith(row(`${at - 1} B`))));
    expect(over.ok).toBe(false);
    expect(over.lines.join("\n")).toMatch(/above the fold .*: FAIL/);
  });

  it("holds a page's JavaScript to its route's cap and fails a script the page names that is missing", () => {
    const code = Array.from({ length: 300 }, (_, i) => `export const v${i}=${i * 7919}%${i + 3};`).join("");
    const html = page("x", `<script>import("/assets/main-AbCd.js")</script>`);
    const files = { "a.html": html, "assets/main-AbCd.js": code };
    const js = pageScripts(join(site(files), SITE), "a.html", html, "widget-code-included");
    expect(js.problems).toEqual([]);
    const at = Math.max(js.size.gzip, js.size.brotli);
    const row = (limit: number) => ({ javascript: { limit: `${limit} B`, counts: "widget-code-included" } });
    expect(evaluateRouteBudgets(site(files, budgetsWith(row(at)))).ok).toBe(true);
    const over = evaluateRouteBudgets(site(files, budgetsWith(row(at - 1))));
    expect(over.ok).toBe(false);
    expect(over.lines.join("\n")).toMatch(/JavaScript widget-code-included .*: FAIL/);
    const gone = evaluateRouteBudgets(site({ "a.html": html }, budgetsWith(row(at))));
    expect(gone.ok).toBe(false);
    expect(gone.lines.join("\n")).toContain("/assets/main-AbCd.js, is not in the built site: FAIL");
  });

  it("holds a makers' page and its numbered pages to one limit, and knows no numbered page of another fabric page", () => {
    const makers = ["fabrics/example-makers.html", "fabrics/example-makers/page/2.html"];
    const parsed = parseRouteBudgets(REAL);
    if (!parsed.ok) throw new Error(parsed.problems.join("\n"));
    const { budgets } = parsed;
    const { types, problems } = matchRouteTypes(makers, budgets);
    expect(problems).toEqual([]);
    expect(makers.map((file) => types.get(file))).toEqual(["learn", "learn"]);
    expect(budgets.routeTypes.learn?.html).toBe(18_000);
    expect(matchRouteTypes(["fabrics/example/page/2.html"], budgets).problems).toHaveLength(1);
  });

  it("fails a per-file cap that matches no file", () => {
    const result = evaluateRouteBudgets(site({ "about.html": page("x") }));
    expect(result.ok).toBe(false);
    expect(result.lines.join("\n")).toMatch(/file size: drawings\/\*\*\/\*\.svg: matches no file; failing/);
  });
});

describe("evaluateRouteBudgets: the scripts a page loads (review r2)", () => {
  const code = Array.from({ length: 300 }, (_, i) => `export const v${i}=${i * 7919}%${i + 3};`).join("");
  const counted = compressed(code);
  const largest = Math.max(counted.gzip, counted.brotli);
  const tight = budgetsWith({ javascript: { limit: `${largest - 1} B`, counts: "widget-code-included" } });

  it("counts a script whose src is relative to the page's folder", () => {
    for (const src of ["../assets/x.js", "./../assets/x.js"]) {
      const html = page("x", `<script type="module" src="${src}"></script>`);
      const result = evaluateRouteBudgets(site({ "notes/a.html": html, "assets/x.js": code }, tight));
      expect(result.ok, src).toBe(false);
      expect(result.lines.join("\n"), src).toMatch(/notes\/a\.html \(only\): JavaScript .*: FAIL/);
    }
    const sibling = page("x", `<script type="module" src="assets/x.js"></script>`);
    expect(evaluateRouteBudgets(site({ "a.html": sibling, "assets/x.js": code }, tight)).ok).toBe(false);
  });

  it("counts a module an inline script imports with a page-relative specifier", () => {
    for (const body of [`import "./x.js";`, `import { v1 } from "./x.js";`, `import("./x.js")`]) {
      const html = page("x", `<script type="module">${body}</script>`);
      const result = evaluateRouteBudgets(site({ "notes/a.html": html, "notes/x.js": code }, tight));
      expect(result.ok, body).toBe(false);
      expect(result.lines.join("\n"), body).toMatch(/JavaScript .*: FAIL/);
    }
  });

  it("follows the static imports of a page-relative script from its own folder", () => {
    const html = page("x", `<script type="module" src="assets/entry.js"></script>`);
    const files = { "a.html": html, "assets/entry.js": `import "./chunk.js";`, "assets/chunk.js": code };
    expect(evaluateRouteBudgets(site(files, tight)).ok).toBe(false);
  });

  it("reports a script from outside the site, or a relative one that leaves it, as a problem, never as 0 B", () => {
    for (const src of [
      "https://cdn.example.com/x.js",
      "//cdn.example.com/x.js",
      "data:text/javascript,1",
      "../../x.js",
    ]) {
      const html = page("x", `<script src="${src}"></script>`);
      const result = evaluateRouteBudgets(site({ "notes/a.html": html }, budgetsWith({})));
      expect(result.ok, src).toBe(false);
      expect(result.lines.join("\n"), src).toContain(`loads a script from outside the built site, ${src}: FAIL`);
    }
  });

  it("reads src and type only as whole attributes, not inside data-src or data-type", () => {
    const inline = page("x", `<script data-type="application/ld+json">${code}</script>`);
    expect(evaluateRouteBudgets(site({ "a.html": inline }, tight)).ok).toBe(false);
    const named = page("x", `<script data-src="later">${code}</script>`);
    const result = evaluateRouteBudgets(site({ "a.html": named }, tight));
    expect(result.ok).toBe(false);
    expect(result.lines.join("\n")).toMatch(/JavaScript .*: FAIL/);
    expect(result.lines.join("\n")).not.toContain("outside the built site");
  });

  it("ends a script at an end tag that carries whitespace and other text, as the HTML tokenizer does (CodeQL)", () => {
    for (const end of ["</script\t\n bar>", "</script foo>", "</SCRIPT >", "</script/>"]) {
      const html = page("x", `<script>${code}${end}`);
      const result = evaluateRouteBudgets(site({ "a.html": html }, tight));
      expect(result.ok, end).toBe(false);
      expect(result.lines.join("\n"), end).toMatch(/JavaScript .*: FAIL/);
    }
  });
});

describe("evaluateRouteBudgets: script types, root paths and import statements (review r3)", () => {
  const code = Array.from({ length: 300 }, (_, i) => `export const v${i}=${i * 7919}%${i + 3};`).join("");
  const counted = compressed(code);
  const largest = Math.max(counted.gzip, counted.brotli);
  const tight = budgetsWith({ javascript: { limit: `${largest - 1} B`, counts: "widget-code-included" } });
  const roomy = budgetsWith({ javascript: { limit: "100 kB", counts: "widget-code-included" } });

  it("counts a script whose type is empty, padded, upper case or a JavaScript MIME type the HTML spec lists", () => {
    for (const type of [
      "",
      " module ",
      "MODULE",
      "text/ecmascript",
      "application/x-javascript",
      "text/jscript",
      "text/livescript",
      "text/javascript1.5",
    ]) {
      const html = page("x", `<script type="${type}">${code}</script>`);
      const result = evaluateRouteBudgets(site({ "a.html": html }, tight));
      expect(result.ok, JSON.stringify(type)).toBe(false);
      expect(result.lines.join("\n"), JSON.stringify(type)).toMatch(/JavaScript widget-code-included .*: FAIL/);
    }
  });

  it("skips only the listed types that never run, and reports any other type as a problem", () => {
    for (const type of ["application/json", "application/ld+json", " IMPORTMAP ", "speculationrules"]) {
      const html = page("x", `<script type="${type}">${code}</script>`);
      expect(evaluateRouteBudgets(site({ "a.html": html }, tight)).ok, type).toBe(true);
    }
    for (const type of ["module;", "text/javascript; charset=utf-8", "text/x-unknown"]) {
      const html = page("x", `<script type="${type}">1</script>`);
      const result = evaluateRouteBudgets(site({ "a.html": html }, roomy));
      expect(result.ok, type).toBe(false);
      expect(result.lines.join("\n"), type).toContain(
        `a script of type ${JSON.stringify(type.trim().toLowerCase())}, which the check cannot classify: FAIL`,
      );
    }
  });

  it("clamps a root-relative path at the site root, as a browser does", () => {
    for (const src of ["/../assets/x.js", "/../../assets/./x.js"]) {
      const html = page("x", `<script type="module" src="${src}"></script>`);
      const result = evaluateRouteBudgets(site({ "a.html": html, "assets/x.js": code }, tight));
      expect(result.lines.join("\n"), src).not.toContain("outside the built site");
      expect(result.lines.join("\n"), src).toMatch(/JavaScript .*: FAIL/);
    }
  });

  it("reads no import out of a string that only mentions from 'x'", () => {
    const html = page("x", `<script>const note = "woven from 'Dyneema' fibre";</script>`);
    const result = evaluateRouteBudgets(site({ "a.html": html }, roomy));
    expect(result.lines.join("\n")).not.toMatch(/Dyneema|outside the built site|not in the built site/);
    expect(result.ok).toBe(true);
  });

  it("fails closed on a string shaped like an import statement", () => {
    const html = page("x", `<script>const b = "a;import 'nope.js'";</script>`);
    const result = evaluateRouteBudgets(site({ "a.html": html }, roomy));
    expect(result.ok).toBe(false);
    expect(result.lines.join("\n")).toContain("/nope.js, is not in the built site: FAIL");
  });

  it("still counts every form of a real import or re-export statement", () => {
    for (const statement of [
      `import "./x.js";`,
      `import{a as b}from"./x.js";`,
      `import * as ns from './x.js';`,
      `import d, { e } from "./x.js";`,
      `import {\n  v1,\n  v2,\n} from "./x.js";`,
      `export{v1}from"./x.js";`,
      `export * from "./x.js";`,
      `const k = 1;import"./x.js";`,
    ]) {
      const html = page("x", `<script type="module">${statement}</script>`);
      const result = evaluateRouteBudgets(site({ "a.html": html, "x.js": code }, tight));
      expect(result.ok, statement).toBe(false);
      expect(result.lines.join("\n"), statement).toMatch(/JavaScript .*: FAIL/);
    }
  });
});

describe("evaluateRouteBudgets: imports the scan must not miss, and attributes (review r4)", () => {
  const code = Array.from({ length: 300 }, (_, i) => `export const v${i}=${i * 7919}%${i + 3};`).join("");
  const counted = compressed(code);
  const largest = Math.max(counted.gzip, counted.brotli);
  const tight = budgetsWith({ javascript: { limit: `${largest - 1} B`, counts: "widget-code-included" } });
  const roomy = budgetsWith({ javascript: { limit: "100 kB", counts: "widget-code-included" } });

  const cases: [string, string][] = [
    ["a block comment in the import list", `import { v1 /* keep */ } from "./x.js";`],
    ["a line comment in a multi-line import list", `import {\n  v1, // keep\n  v2,\n} from "./x.js";`],
    ["a quoted import name", `import { "a-b" as c } from "./x.js";`],
    ["a quoted import name holding a semicolon", `import { "a;b" as c } from "./x.js";`],
    ["a non-ASCII identifier", `import { café } from "./x.js";`],
    ["a \\u-escaped identifier", `import { \\u0061 } from "./x.js";`],
    ["an import after a bare carriage return", `const k = 1\rimport "./x.js";`],
    ["an import after a U+2028 line break", `const k = 1\u2028import "./x.js";`],
  ];
  for (const [name, statement] of cases) {
    it(`counts the file of an import with ${name}`, () => {
      const html = page("x", `<script type="module">${statement}</script>`);
      const result = evaluateRouteBudgets(site({ "a.html": html, "x.js": code }, tight));
      expect(result.ok).toBe(false);
      expect(result.lines.join("\n")).toMatch(/JavaScript .*: FAIL/);
    });
  }

  it("counts the same imports inside a module file, resolved from its folder", () => {
    for (const [name, statement] of cases) {
      const html = page("x", `<script type="module" src="/assets/entry.js"></script>`);
      const files = { "a.html": html, "assets/entry.js": statement, "assets/x.js": code };
      expect(evaluateRouteBudgets(site(files, tight)).ok, name).toBe(false);
    }
  });

  it("reports a dynamic import it cannot follow, rather than counting 0 B", () => {
    const html = page("x", `<script type="module">const name = "./x.js"; import(name);</script>`);
    const result = evaluateRouteBudgets(site({ "a.html": html, "x.js": code }, roomy));
    expect(result.ok).toBe(false);
    expect(result.lines.join("\n")).toContain("a dynamic import the check cannot follow: FAIL");
  });

  it("reads attributes in order, so a value that quotes type= or src= is not taken for the attribute", () => {
    for (const attributes of [
      `data-note='see type="importmap"'`,
      `data-note="src=/x.js"`,
      `title='type=application/json'`,
    ]) {
      const html = page("x", `<script ${attributes}>${code}</script>`);
      const result = evaluateRouteBudgets(site({ "a.html": html }, tight));
      expect(result.ok, attributes).toBe(false);
      expect(result.lines.join("\n"), attributes).toMatch(/JavaScript .*: FAIL/);
      expect(result.lines.join("\n"), attributes).not.toMatch(/outside the built site|not in the built site/);
    }
  });

  it("still reads a real type and src after another attribute whose value is quoted", () => {
    const skipped = page("x", `<script data-note="a b" type='application/ld+json'>${code}</script>`);
    expect(evaluateRouteBudgets(site({ "a.html": skipped }, tight)).ok).toBe(true);
    const external = page("x", `<script data-note="x" src="/assets/x.js"></script>`);
    expect(evaluateRouteBudgets(site({ "a.html": external, "assets/x.js": code }, tight)).ok).toBe(false);
  });
});

describe("evaluateRouteBudgets: the 90% cutoff (review r2)", () => {
  function listingAtMultipleOfNine(): { html: string; size: number } {
    for (let n = 0; n < 400; n++) {
      const html = page(`<header>top</header><section id="map">${"Item row, ".repeat(50)}${"x".repeat(n)}</section>`);
      const size = compressed(html);
      const larger = Math.max(size.gzip, size.brotli);
      if (larger % 9 === 0) return { html, size: larger };
    }
    throw new Error("no fixture size was a multiple of 9");
  }
  const listingRow = (budget: number) => ({
    html: `${budget} B`,
    failAt: 0.9,
    fold: { before: '<section id="map"', html: "14 kB" },
    javascript: { limit: "15 kB", counts: "before-widget-opens" },
  });

  it("fails a listing at exactly 90% of its HTML budget and passes it one byte under", () => {
    const { html, size } = listingAtMultipleOfNine();
    const exactly = evaluateRouteBudgets(site({ "a.html": html }, budgetsWith(listingRow((size * 10) / 9))));
    expect(exactly.ok).toBe(false);
    expect(exactly.lines.join("\n")).toMatch(/HTML .*: FAIL/);
    expect(evaluateRouteBudgets(site({ "a.html": html }, budgetsWith(listingRow(((size + 1) * 10) / 9)))).ok).toBe(
      true,
    );
  });

  it("holds the committed list pages, /bags included, to 39,999 B and every other page to 18,000 B", () => {
    const parsed = parseRouteBudgets(REAL);
    if (!parsed.ok) throw new Error("the committed budgets do not parse");
    for (const name of ["backpacks", "backpack-comparison", "directory"] as const) {
      const row = parsed.budgets.routeTypes[name];
      if (row === undefined) throw new Error(`no ${name} route type`);
      expect(largestPassingSize(row), name).toBe(39_999);
    }
    for (const name of ["home", "bag", "item", "learn", "journal", "site"] as const) {
      const row = parsed.budgets.routeTypes[name];
      if (row === undefined) throw new Error(`no ${name} route type`);
      expect(largestPassingSize(row), name).toBe(18_000);
    }
  });

  const words = (count: number) => {
    let seed = 19;
    const chunks: string[] = [];
    for (let i = 0; i < count; i++) {
      seed = (seed * 48271) % 2147483647;
      chunks.push(seed.toString(36));
    }
    return chunks.join(" ");
  };
  const htmlOver = (limit: number, wrap = (body: string) => page(`<p>${body}</p>`)) => {
    // The compressed size grows almost in step with the word count, so scaling lands within 1% in a few tries; a
    // bisection compressed some forty pages and ran close to the test's time limit on a busy machine.
    let count = Math.ceil(limit / 4);
    for (let tries = 0; tries < 10; tries++) {
      const html = wrap(words(count));
      const c = compressed(html);
      const size = Math.max(c.gzip, c.brotli);
      if (size > limit && size <= limit * 1.01) return { html, size };
      count = Math.ceil((count * limit * 1.005) / size);
    }
    throw new Error(`no page just over ${limit} B found`);
  };

  it("passes the fabric pages, the nylon makers page among them, at 16,000 B and fails them just over 18,000 B under the committed budgets", () => {
    const files = [
      "fabrics.html",
      "fabrics/nylon.html",
      "fabrics/nylon-makers.html",
      "fabrics/ultra.html",
      "fabrics/x-pac-makers.html",
    ];
    const all = (html: string) =>
      evaluateRouteBudgets(site({ ...Object.fromEntries(files.map((f) => [f, html])), ...CAPPED }));
    expect(all(htmlOver(16_000).html).ok).toBe(true);
    const over = all(htmlOver(18_000).html);
    expect(over.ok).toBe(false);
    const failing = (file: string) => over.lines.find((line) => line.includes(`${file} (`) && line.includes("HTML"));
    for (const file of files) expect(failing(file), file).toMatch(/\(learn\): HTML .*limit 18000 B: FAIL/);
  });

  it("fails a list page just over 39,999 B and any other page just over 18,000 B under the committed budgets", () => {
    const others = {
      "index.html": "home",
      "bags/sample.html": "bag",
      "gear/sample.html": "item",
      "about.html": "site",
    };
    const under = htmlOver(16_000);
    expect(under.size).toBeLessThanOrEqual(18_000);
    const over = htmlOver(18_000);
    expect(over.size).toBeGreaterThan(18_000);
    for (const [file, type] of Object.entries(others)) {
      expect(evaluateRouteBudgets(site({ [file]: under.html, ...CAPPED })).ok, file).toBe(true);
      const fail = evaluateRouteBudgets(site({ [file]: over.html, ...CAPPED }));
      expect(fail.ok, file).toBe(false);
      expect(fail.lines.join("\n")).toContain(`${file} (${type}): HTML`);
      expect(fail.lines.join("\n")).toContain("limit 18000 B: FAIL");
    }

    const listWrap = (body: string) => page(`<header>top</header><ol class="cards"><li>${body}</li></ol>`);
    const between36kAnd40k = htmlOver(36_000, listWrap);
    expect(between36kAnd40k.size).toBeGreaterThan(36_000);
    expect(between36kAnd40k.size).toBeLessThanOrEqual(39_999);
    expect(evaluateRouteBudgets(site({ "backpacks.html": between36kAnd40k.html, ...CAPPED })).ok).toBe(true);
    const over39999 = htmlOver(39_999, listWrap);
    expect(over39999.size).toBeGreaterThan(39_999);
    const listFail = evaluateRouteBudgets(site({ "backpacks.html": over39999.html, ...CAPPED }));
    expect(listFail.ok).toBe(false);
    expect(listFail.lines.join("\n")).toContain("backpacks.html (backpacks): HTML");
    expect(listFail.lines.join("\n")).toContain("limit 39999 B: FAIL");
  });
});

describe("matchRouteTypes", () => {
  const parsed = parseRouteBudgets(REAL);
  if (!parsed.ok) throw new Error(parsed.problems.join("\n"));
  const { budgets } = parsed;

  it("gives today's and the restructure's pages their route types", () => {
    const pages = [
      "index.html",
      "bags.html",
      "bags/page/2.html",
      "bags/page/10.html",
      "backpacks/page/2.html",
      "backpacks/page/3.html",
      "backpacks/uhmwpe/page/10.html",
      "backpacks/compare.html",
      "backpacks/uhmwpe/page/2.html",
      "backpacks/uhmwpe/compare.html",
      "slings/page/2.html",
      "slings/compare.html",
      "pouches/page/2.html",
      "pouches/compare.html",
      "totes.html",
      "duffels.html",
      "messengers.html",
      "totes/page/2.html",
      "duffels/page/2.html",
      "messengers/page/2.html",
      "totes/compare.html",
      "duffels/compare.html",
      "messengers/compare.html",
      "slings.html",
      "backpacks.html",
      "backpacks/uhmwpe.html",
      "gear/ula-cicada-22l.html",
      "bags/ula-cicada-22l.html",
      "fabrics.html",
      "fabrics/ultra.html",
      "fabrics/nylon.html",
      "fabrics/nylon-makers.html",
      "fabrics/x-pac-makers.html",
      "fabrics/new-fabric.html",
      "glossary.html",
      "journal.html",
      "journal/example-post.html",
      "about.html",
      "sources.html",
      "sources/makers.html",
      "404.html",
    ];
    const { types, problems } = matchRouteTypes(pages, budgets);
    expect(problems).toEqual([]);
    expect(Object.fromEntries(types)).toEqual({
      "index.html": "home",
      "bags.html": "directory",
      "bags/page/2.html": "directory",
      "bags/page/10.html": "directory",
      "backpacks/page/2.html": "backpacks",
      "backpacks/page/3.html": "backpacks",
      "backpacks/uhmwpe/page/10.html": "backpacks",
      "slings/page/2.html": "backpacks",
      "slings/compare.html": "backpack-comparison",
      "pouches/page/2.html": "backpacks",
      "pouches/compare.html": "backpack-comparison",
      "totes.html": "backpacks",
      "duffels.html": "backpacks",
      "messengers.html": "backpacks",
      "totes/page/2.html": "backpacks",
      "duffels/page/2.html": "backpacks",
      "messengers/page/2.html": "backpacks",
      "totes/compare.html": "backpack-comparison",
      "duffels/compare.html": "backpack-comparison",
      "messengers/compare.html": "backpack-comparison",
      "backpacks/compare.html": "backpack-comparison",
      "backpacks/uhmwpe/page/2.html": "backpacks",
      "backpacks/uhmwpe/compare.html": "backpack-comparison",
      "slings.html": "backpacks",
      "backpacks.html": "backpacks",
      "backpacks/uhmwpe.html": "backpacks",
      "gear/ula-cicada-22l.html": "item",
      "bags/ula-cicada-22l.html": "bag",
      "fabrics.html": "learn",
      "fabrics/ultra.html": "learn",
      "fabrics/nylon.html": "learn",
      "fabrics/nylon-makers.html": "learn",
      "fabrics/x-pac-makers.html": "learn",
      "fabrics/new-fabric.html": "learn",
      "glossary.html": "learn",
      "journal.html": "journal",
      "journal/example-post.html": "journal",
      "about.html": "site",
      "sources.html": "site",
      "sources/makers.html": "site",
      "404.html": "site",
    });
  });

  it("refuses a page two route types claim", () => {
    const twice = parseRouteBudgets(
      JSON.stringify({
        routeTypes: {
          one: {
            description: "a",
            pages: ["*.html"],
            html: "14 kB",
            failAt: 1,
            javascript: { limit: "8 kB", counts: "widget-code-included" },
          },
          two: {
            description: "b",
            pages: ["a.html"],
            html: "14 kB",
            failAt: 1,
            javascript: { limit: "8 kB", counts: "widget-code-included" },
          },
        },
        files: [],
      }),
    );
    if (!twice.ok) throw new Error(twice.problems.join("\n"));
    expect(matchRouteTypes(["a.html"], twice.budgets).problems).toEqual([
      "route size: a.html: a built page that matches several route types (one, two)",
    ]);
  });
});

describe("forecastLine", () => {
  it("prints the item count, page size, limit, bytes left and the first-view drawing bytes", () => {
    const card = (id: string) =>
      `<li class="card" data-model="${id}"><h3>${id}</h3><img src="/drawings/${id}/sketch/${id}-sketch-front.svg">` +
      `<img src="/drawings/${id}/sketch/${id}-sketch-back.svg"><p>${`Notes on ${id}. `.repeat(8)}</p></li>`;
    const row = (id: string) => `<tr data-build="${id}-v1"><td><a href="/bags/${id}">${id}</a></td><td>520 g</td></tr>`;
    const ids = ["alpha-pack", "beta-pack", "gamma-pack"];
    const html = page(
      `<svg>${ids.map((id) => `<circle data-m="${id}"></circle>`).join("")}</svg>` +
        `<ol>${ids.map(card).join("")}</ol><table>${ids.map(row).join("")}</table>`,
    );
    const drawings = Object.fromEntries(
      ids.flatMap((id) => [
        [`drawings/${id}/sketch/${id}-sketch-front.svg`, `<svg><path d="M0 0L${id.length} 9"/></svg>`],
        [`drawings/${id}/sketch/${id}-sketch-back.svg`, "<svg></svg>"],
      ]),
    );
    const root = site({ "a.html": html, ...drawings });
    const parsed = parseRouteBudgets(REAL);
    if (!parsed.ok) throw new Error("the committed budgets do not parse");
    const listing = parsed.budgets.routeTypes.backpacks;
    if (listing?.forecast === undefined) throw new Error("the backpacks row has no forecast");
    const { line, problems } = forecastLine(
      join(root, SITE),
      "a.html",
      html,
      listing,
      listing.forecast.firstViewDrawings,
    );
    expect(problems).toEqual([]);
    const full = compressed(html);
    const left = 39_999 - Math.max(full.gzip, full.brotli);
    const front = ids
      .map((id) => compressed(drawings[`drawings/${id}/sketch/${id}-sketch-front.svg`] ?? ""))
      .reduce((sum, size) => ({ gzip: sum.gzip + size.gzip, brotli: sum.brotli + size.brotli }));
    expect(line).toBe(
      `forecast: a.html: 3 item(s); page gzip ${full.gzip} B, brotli ${full.brotli} B of the 39999 B the page may be (${left} B left); ` +
        `first-view drawings (3): gzip ${front.gzip} B, brotli ${front.brotli} B`,
    );
  });

  it("passes a made-up listing at and just under its limit, fails it just over, and reports bytes left or over", () => {
    const html = page(
      `<header>top</header><ol class="cards"><li class="card" data-model="alpha-pack"><p>${"Notes on alpha. ".repeat(20)}</p></li></ol>`,
    );
    const full = compressed(html);
    const largest = Math.max(full.gzip, full.brotli);
    const check = (limit: number) =>
      evaluateRouteBudgets(
        site(
          { "backpacks.html": html, ...CAPPED },
          budgetsWith({
            html: `${limit} B`,
            fold: { before: '<ol class="cards"', html: "14 kB" },
            javascript: { limit: "15 kB", counts: "before-widget-opens" },
            forecast: { firstViewDrawings: ["drawings/**/*-front.svg"] },
          }),
        ),
      );
    const under = check(largest + 1);
    expect(under.ok).toBe(true);
    expect(under.lines.join("\n")).toContain(`of the ${largest + 1} B the page may be (1 B left)`);
    const at = check(largest);
    expect(at.ok).toBe(true);
    expect(at.lines.join("\n")).toContain(`of the ${largest} B the page may be (0 B left)`);
    const over = check(largest - 1);
    expect(over.ok).toBe(false);
    expect(over.lines.join("\n")).toContain(`limit ${largest - 1} B: FAIL`);
    expect(over.lines.join("\n")).toContain(`of the ${largest - 1} B the page may be (1 B over)`);
  });

  it("does not grow the number of compressions with the number of bags on a page", async () => {
    const parsed = parseRouteBudgets(REAL);
    if (!parsed.ok) throw new Error("the committed budgets do not parse");
    const listing = parsed.budgets.routeTypes.backpacks;
    if (listing?.forecast === undefined) throw new Error("the backpacks row has no forecast");
    const listingWith = (count: number, tag: string) => {
      const ids = Array.from({ length: count }, (_, i) => `${tag}-bag-${i + 1}`);
      const cards = ids.map((id) => `<li class="card" data-model="${id}"><h3>${id}</h3><p>Spec for ${id}.</p></li>`);
      const marks = ids.map((id) => `<circle data-m="${id}"></circle>`);
      const rows = ids.map((id) => `<tr><td><a href="/bags/${id}">${id}</a></td><td>500 g</td></tr>`);
      return page(
        `<header>${tag}</header><svg>${marks.join("")}</svg><ol class="cards">${cards.join("")}</ol><table>${rows.join("")}</table>`,
      );
    };
    const countForecastCalls = (count: number, tag: string) => {
      const html = listingWith(count, tag);
      zlibCalls.count = 0;
      const result = forecastLine(".", "backpacks.html", html, listing, []);
      expect(result.problems).toEqual([]);
      return zlibCalls.count;
    };
    const few = countForecastCalls(2, "constant-work-few");
    const many = countForecastCalls(20, "constant-work-many");
    expect(few).toBe(4);
    expect(many).toBe(few);

    const countSiteCalls = async (count: number, tag: string) => {
      const root = site({ "backpacks.html": listingWith(count, tag), ...CAPPED });
      zlibCalls.count = 0;
      const result = await measuredTogether(() => evaluateRouteBudgets(root));
      expect(result.ok).toBe(true);
      return zlibCalls.count;
    };
    // Warm CAPPED once, then check that 2 items and 20 items perform the exact same 8 compressions (HTML + fold).
    await countSiteCalls(1, "constant-site-warm");
    expect(await countSiteCalls(2, "constant-site-few")).toBe(8);
    expect(await countSiteCalls(20, "constant-site-many")).toBe(8);
  });

  it("fails the run when a listing shows a first-view drawing that is not in the built site", () => {
    const html = page(
      `<ol class="cards"><li data-model="alpha-pack"><img src="/drawings/alpha/sketch/alpha-sketch-front.svg"></li></ol>` +
        `<section id="map">chart</section>`,
    );
    const result = evaluateRouteBudgets(site({ "backpacks.html": html, ...CAPPED }));
    expect(result.ok).toBe(false);
    expect(result.lines).toContain(
      "forecast: backpacks.html: a drawing the page shows, /drawings/alpha/sketch/alpha-sketch-front.svg, is not in the built site: FAIL",
    );
  });
});

describe("the committed route budgets", () => {
  const parsed = parseRouteBudgets(REAL);

  it("parse", () => {
    expect(parsed.ok ? [] : parsed.problems).toEqual([]);
  });

  it("stay within ADR-0017 and its route-type, list-page-limit and two-page-limits amendments", () => {
    if (!parsed.ok) throw new Error("the committed budgets do not parse");
    expect(adr0017Problems(parsed.budgets)).toEqual([]);
  });
});

describe("Brotli edge safety margin in route budgets", () => {
  it("fails a page whose raw local Brotli is under budget when the edge margin pushes it over", () => {
    let seed = 13;
    const text = Array.from({ length: 3000 }, () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return "abcdefghijklmnop"[seed % 16];
    }).join("");
    const html = page(`<p>${text}</p>`);
    const rawBrotli = Math.max(
      brotliCompressSync(html, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length,
      brotliCompressSync(html, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
    );
    const size = compressed(html);
    expect(BROTLI_EDGE_MARGIN_BYTES).toBeGreaterThanOrEqual(92);
    expect(size.brotli).toBe(rawBrotli + BROTLI_EDGE_MARGIN_BYTES);
    expect(size.brotli).toBeGreaterThan(size.gzip);

    const limitAboveRaw = rawBrotli + BROTLI_EDGE_MARGIN_BYTES - 1;
    expect(evaluateRouteBudgets(site({ "a.html": html }, budgetsWith({ html: `${limitAboveRaw} B` }))).ok).toBe(false);
    expect(evaluateRouteBudgets(site({ "a.html": html }, budgetsWith({ html: `${size.brotli} B` }))).ok).toBe(true);
  });
});

it("separates only the lazy weight chart pair on /backpacks, a fabric's page and /slings, and still counts lookalikes and direct scripts", () => {
  const js = "assets/weight-chart-12345678.js",
    data = "assets/weight-chart-12345678.json";
  const extra = ["assets/weight-chart-extra-12345678.js", "assets/weight-chart-extra-12345678.json"];
  const dir = join(site(Object.fromEntries([js, data, ...extra].map((f) => [f, "{}"]))), SITE);
  const frame = `<div id="vplot" data-src="/${js}" data-json="/${data}"></div>`;
  const measure = (markup: string, route = "backpacks.html") => pageScripts(dir, route, markup, "before-widget-opens");
  expect(
    measure(
      frame +
        `<template data-plot><script type="module" src="/${js}"></script><script type="module" src="/${js}#retry"></script></template>`,
    ).files,
  ).toEqual([]);
  expect(measure(frame).files).toEqual([]);
  expect(measure(frame + extra.map((f) => `<div data-src="/${f}"></div>`).join("")).files).toEqual(extra);
  expect(measure(`${frame}<script src="/${js}"></script>`).files).toContain(js);
  expect(measure(frame, "slings.html").files).toEqual([]);
  expect(measure(frame, "pouches.html").files).toEqual([]);
  expect(measure(frame, "totes.html").files).toEqual([]);
  expect(measure(frame, "duffels.html").files).toEqual([]);
  expect(measure(frame, "backpacks/uhmwpe.html").files).toEqual([]);
  for (const route of ["bags.html", "backpacks/dcf.html"])
    expect(measure(frame, route).files, route).toEqual([js, data]);
});
it.each(["js", "json"])("caps chart %s on its own", (ext) => {
  const large = Array.from({ length: 20000 }, (_, i) => Math.sin(i)).join();
  const js = "assets/weight-chart-12345678.js",
    data = "assets/weight-chart-12345678.json";
  const dir = join(site({ [js]: ext === "js" ? large : "", [data]: ext === "json" ? large : "[]" }), SITE);
  expect(
    pageScripts(
      dir,
      "backpacks.html",
      `<div id="vplot" data-src="/${js}" data-json="/${data}"></div>`,
      "before-widget-opens",
    ).problems,
  ).toEqual([expect.stringContaining(`${ext} exceeds`)]);
});

/** A chart's details file as the build names it, and the attributes the chart's frame gives it. */
function detailsFile(text = "[]") {
  const digest = createHash("sha256").update(text).digest();
  const file = `assets/chart-details-${digest.toString("hex").slice(0, 8)}.json`;
  const seal = ` data-seal="sha256-${digest.toString("base64")}"`;
  return { file, text, attributes: ` data-details="/${file}"${seal}` };
}

describe("one chart data file a page", () => {
  const facts = detailsFile();
  const own = "assets/weight-chart-aaaaaaaa.json",
    other = "assets/weight-chart-bbbbbbbb.json";
  const chart = (data = own, rest = "") =>
    `<div id="vplot" data-src="/assets/weight-chart-12345678.js" data-json="/${data}" data-integrity="x"${facts.attributes}${rest}></div>`;
  const evaluate = (files: Record<string, string>) => evaluateChartData(join(site(files), SITE));
  const sound = {
    "backpacks.html": chart(),
    "slings.html": chart(other),
    [own]: "[]",
    [other]: "[1]",
    [facts.file]: facts.text,
  };
  const belongs = (file: string) => `chart data: /${file} belongs to no chart: FAIL`;

  it("passes pages that each name their own, and two pages with the same one", () => {
    expect(evaluate(sound).ok).toBe(true);
    expect(
      evaluate({
        "backpacks/nylon.html": chart(),
        "backpacks/x-pac.html": chart(),
        [own]: "[]",
        [facts.file]: facts.text,
      }).ok,
    ).toBe(true);
    expect(evaluate({ "about.html": "<p>No chart</p>" })).toEqual({ ok: true, lines: [] });
  });

  it("reports the largest file and all of them together", () => {
    const sizes = ["[]", "[1]"].map((text) => Math.max(...Object.values(compressed(text))));
    expect(evaluate(sound).lines).toEqual([
      `chart data: 2 file(s), largest ${Math.max(...sizes)} B, limit 14000 B a page, together ${sizes.reduce((sum, size) => sum + size, 0)} B`,
      `chart details: 1 file(s), largest ${sizes[0]} B, limit 10000 B a page, together ${sizes[0]} B`,
    ]);
  });

  it.each([
    ["in another attribute", chart(own, ` data-more="/${other}"`)],
    ["in a second chart", chart() + chart(other)],
    ["in a preload", `<link rel="preload" as="fetch" href="/${other}">${chart()}`],
    ["in an inline script", `${chart()}<script>fetch("https://example.com/${other}")</script>`],
  ])("fails a page naming a second file %s, even one another page owns", (_, html) => {
    const { ok, lines } = evaluate({ ...sound, "backpacks.html": html });
    expect(ok).toBe(false);
    expect(lines[0]).toMatch(/^chart data: backpacks\.html: \d chart\(s\) naming 2 data file\(s\)/);
  });

  it("fails an early load of the page's own file", () => {
    expect(evaluate({ ...sound, "slings.html": `<link rel="prefetch" href="/${other}">${chart(other)}` }).ok).toBe(
      false,
    );
  });

  it("fails a chart with no data file in its frame", () => {
    for (const html of ['<div id="vplot"></div>', `<div id="vplot"></div><p data-json="/${own}">`])
      expect(evaluate({ ...sound, "backpacks.html": html }).ok, html).toBe(false);
  });

  it("fails a chart on any other page", () => {
    for (const page of ["bags.html", "backpacks/page/2.html", "backpacks/dcf.html"])
      expect(evaluate({ ...sound, [page]: chart() }).lines, page).toContainEqual(
        expect.stringMatching(/may have a chart: FAIL$/),
      );
  });

  it("fails a file only a script could know", () => {
    const extra = "assets/weight-chart-cccccccc.json";
    expect(evaluate({ ...sound, [extra]: "[]" }).lines).toContain(belongs(extra));
  });

  it("fails the size gate on two 8 kB files for one page, named or not", () => {
    const large = JSON.stringify(Array.from({ length: 1000 }, (_, i) => Math.sin(i)));
    const bytes = Math.max(...Object.values(compressed(large)));
    expect(bytes).toBeGreaterThan(8000);
    expect(bytes).toBeLessThan(14_000);
    const gate = (html: string, files: Record<string, string>) =>
      evaluateRouteBudgets(
        site(
          {
            "backpacks.html": html,
            "assets/weight-chart-12345678.js": "",
            [own]: large,
            [facts.file]: facts.text,
            ...files,
          },
          budgetsWith({ html: "40 kB", javascript: { limit: "15 kB", counts: "before-widget-opens" } }),
        ),
      );
    expect(gate(chart(), {}).ok).toBe(true);
    const hidden = gate(chart(), { [other]: large });
    expect(hidden.ok).toBe(false);
    expect(hidden.lines.filter((line) => line.endsWith("FAIL"))).toEqual([belongs(other)]);
    expect(gate(chart(own, ` data-more="/${other}"`), { [other]: large }).lines).toContainEqual(
      expect.stringContaining("naming 2 data file(s)"),
    );
  });
});

describe("the chart's popup and its details file", () => {
  const script = "assets/weight-chart-12345678.js",
    data = "assets/weight-chart-aaaaaaaa.json",
    popup = "assets/popup-12345678.js",
    { file: details, attributes } = detailsFile();
  const chart = (rest = attributes) =>
    `<div id="vplot" data-src="/${script}" data-json="/${data}" data-integrity="x"${rest}></div>`;
  const onDemand = 'import("./popup-12345678.js")';
  const sound = { [script]: onDemand, [data]: "[]", [popup]: "go()", [details]: "[]" };
  const measure = (html: string, files: Record<string, string> = {}, route = "backpacks.html") =>
    pageScripts(join(site({ ...sound, ...files }), SITE), route, html, "before-widget-opens");
  const large = Array.from({ length: 1200 }, (_, i) => Math.sin(i)).join();

  it("are not counted when the chart loads them on demand", () => {
    expect(measure(chart())).toEqual({ size: { gzip: 0, brotli: 0 }, files: [], problems: [] });
  });

  it.each([
    ["a script tag", `${chart()}<script src="/${popup}"></script>`, {}],
    ["a module preload", `<link rel="modulepreload" href="/${popup}">${chart()}`, {}],
    ["a script preload", `<link rel="preload" as="script" href="/${popup}">${chart()}`, {}],
    ["an import in the page", `${chart()}<script>import("/${popup}")</script>`, {}],
    ["another attribute", `${chart()}<p data-x="/${popup}"></p>`, {}],
    ["a static import in the chart's script", chart(), { [script]: 'import "./popup-12345678.js"' }],
    ["both kinds of import", chart(), { [script]: `import { a } from "./popup-12345678.js";${onDemand}` }],
    ["both kinds, by two addresses", chart(), { [script]: `import "/${popup}";${onDemand}` }],
  ])("the popup is counted in %s", (_, html, files) => {
    const { files: counted, size } = measure(html, files);
    expect(counted).toEqual([popup]);
    expect(size.brotli).toBeGreaterThan(0);
  });

  it("holds the code that places names to a limit of its own, unless the page or the script's first load names it", () => {
    const names = "assets/names-12345678.js",
      later = `${onDemand};import("./names-12345678.js")`;
    const files = { [script]: later, [names]: "go()" };
    expect(measure(chart(), files)).toEqual({ size: { gzip: 0, brotli: 0 }, files: [], problems: [] });
    expect(measure(chart(), { ...files, [names]: `go([${large}])` }).problems).toEqual([`${names} exceeds 3000 B`]);
    expect(measure(`${chart()}<script src="/${names}"></script>`, files).files).toEqual([names]);
    expect(measure(chart(), { ...files, [script]: `import "./names-12345678.js";${later}` }).files).toEqual([names]);
    expect(measure(chart(), { [script]: later }).problems).toEqual([`missing weight chart asset ${names}`]);
  });

  it("counts every other script the chart or the popup loads", () => {
    const second = "assets/popup-87654321.js",
      other = "assets/helper-12345678.js";
    expect(measure(chart(), { [script]: `${onDemand};import("./helper-12345678.js")`, [other]: "" }).files).toEqual([
      other,
    ]);
    expect(measure(chart(), { [script]: `${onDemand};import("./popup-87654321.js")`, [second]: "" }).files).toEqual([
      second,
    ]);
    expect(measure(chart(), { [popup]: 'import("./helper-12345678.js")', [other]: "" }).files).toEqual([other]);
    expect(measure(chart(), { [popup]: 'import "./helper-12345678.js"', [other]: "" }).files).toEqual([other]);
    expect(
      measure(`<script src="/${other}"></script>`, { [other]: onDemand.replace("import(", "import ").replace(")", "") })
        .files,
    ).toEqual([other, popup]);
  });

  it.each([
    ["another element", `${chart("")}<p data-details="/${details}"></p>`],
    ["another attribute", chart(` data-more="/${details}"`)],
    ["a second place", `${chart()}<p data-x="/${details}"></p>`],
    ["a preload", `<link rel="preload" as="fetch" href="/${details}">${chart()}`],
    ["an import", `${chart()}<script>import("/${details}")</script>`],
  ])("the details file is counted in %s, and refused", (_, html) => {
    expect(measure(html).files).toEqual([details]);
    const { ok, lines } = evaluateChartData(join(site({ ...sound, "backpacks.html": html }), SITE));
    expect(ok).toBe(false);
    expect(lines[0]).toMatch(/^chart details: backpacks\.html: names \d details file\(s\)/);
  });

  it("are counted on a page that may have no chart", () => {
    expect(measure(chart(), {}, "bags.html").files).toEqual([details, script, data]);
  });

  it.each([
    [popup, 5000],
    [details, 10_000],
  ])("%s is held to a limit of its own", (file, limit) => {
    const text =
      limit === 5000 ? `go([${large}])` : `[${large},${large.replaceAll("0.", "1.").split("").reverse().join("")}]`;
    expect(measure(chart(), { [file]: text }).problems).toEqual([`${file} exceeds ${limit} B`]);
  });

  it("fails when either is missing", () => {
    const { [popup]: _popup, [details]: _details, ...rest } = sound;
    const { problems } = pageScripts(join(site(rest), SITE), "backpacks.html", chart(), "before-widget-opens");
    expect(problems).toEqual([`missing weight chart asset ${details}`, `missing weight chart asset ${popup}`]);
  });

  it.each([
    ["with no details address or file", "", {}, "names 0 details file(s)"],
    ["with no details address", "", { [details]: "[]" }, "names 0 details file(s)"],
    ["with no details file", attributes, {}, `/${details} is missing`],
    ["with no digest", ` data-details="/${details}"`, { [details]: "[]" }, "data-seal"],
    ["with an empty digest", ` data-details="/${details}" data-seal=""`, { [details]: "[]" }, "data-seal"],
    ["with a digest of other bytes", attributes, { [details]: "[1]" }, "data-seal"],
  ])("fails the size check on a chart %s", (_, rest, files, reason) => {
    const { [details]: _details, ...others } = sound;
    const { ok, lines } = evaluateRouteBudgets(
      site(
        { ...others, "backpacks.html": chart(rest), ...files },
        budgetsWith({ html: "40 kB", javascript: { limit: "15 kB", counts: "before-widget-opens" } }),
      ),
    );
    expect(ok).toBe(false);
    expect(lines).toContainEqual(expect.stringMatching(/^chart details: backpacks\.html: .*: FAIL$/));
    expect(lines.find((line) => line.startsWith("chart details: backpacks.html"))).toContain(reason);
  });

  it("refuses a details file no chart names, and reports the largest", () => {
    const evaluate = (files: Record<string, string>) =>
      evaluateChartData(join(site({ ...sound, "backpacks.html": chart(), ...files }), SITE));
    const size = Math.max(...Object.values(compressed("[]")));
    expect(evaluate({})).toEqual({
      ok: true,
      lines: [
        `chart data: 1 file(s), largest ${size} B, limit 14000 B a page, together ${size} B`,
        `chart details: 1 file(s), largest ${size} B, limit 10000 B a page, together ${size} B`,
      ],
    });
    const stray = "assets/chart-details-cccccccc.json";
    expect(evaluate({ [stray]: "[]" }).lines).toContain(`chart details: /${stray} belongs to no chart: FAIL`);
  });
});

describe("the airline summary's address on <main>", () => {
  const text = '{"css":"","rows":[]}';
  const digest = createHash("sha256").update(text).digest();
  const file = `assets/summary-${digest.toString("hex")}.json`;
  const sri = `sha256-${digest.toString("base64")}`;
  const main = (address = file, integrity = sri) =>
    `<main data-summary="/${address}" data-sri="${integrity}"><p>x</p></main>`;
  const measure = (
    html: string,
    files: Record<string, string> = { [file]: text },
    route = "bags/x.html",
    type = "bag",
  ) => pageScripts(join(site(files), SITE), route, html, "before-widget-opens", new Map(), type);

  it("is not counted as a script", () => {
    expect(measure(main())).toEqual({ size: { gzip: 0, brotli: 0 }, files: [], problems: [] });
  });

  it.each([
    ["a second <main>", main() + main()],
    ["another element", `${main()}<div data-summary="/${file}" data-sri="${sri}"></div>`],
    ["only another element", `<div data-summary="/${file}" data-sri="${sri}"></div>`],
    ["another attribute", main().replace("data-summary", "data-json")],
    ["no digest beside it", `<main data-summary="/${file}">x</main>`],
    ["a script tag", `${main()}<script src="/${file}"></script>`],
    ["a script preload", `<link rel="preload" as="script" href="/${file}">${main()}`],
    ["a module preload", `<link rel="modulepreload" href="/${file}">${main()}`],
    ["an import", `${main()}<script>import("/${file}")</script>`],
  ])("is counted in %s", (_, html) => {
    const { files, size } = measure(html);
    expect(files).toEqual([file]);
    expect(size.brotli).toBeGreaterThan(0);
  });

  it.each([
    "assets/rules-12345678.json",
    "assets/summary-12345678.json",
    `assets/summary-extra-${digest.toString("hex")}.json`,
    `data/summary-${digest.toString("hex")}.json`,
  ])("does not cover another file, %s", (other) => {
    expect(measure(main(other), { [other]: text }).files).toEqual([other]);
    expect(measure(`${main()}<p data-x="/${other}"></p>`, { [file]: text, [other]: text }).files).toEqual([other]);
  });

  it("is left out on bag pages and every kind of list only", () => {
    const parsed = parseRouteBudgets(REAL);
    if (!parsed.ok) throw new Error(parsed.problems.join("\n"));
    const reading = [
      "bags/x.html",
      "backpacks.html",
      "backpacks/page/2.html",
      "backpacks/uhmwpe.html",
      "backpacks/uhmwpe/page/2.html",
      "slings.html",
      "slings/page/2.html",
      "pouches.html",
      "totes.html",
      "duffels.html",
      "messengers.html",
    ];
    const others = ["index.html", "about.html", "404.html", "bags.html", "fabrics/x.html", "backpacks/compare.html"];
    const { types } = matchRouteTypes([...reading, ...others], parsed.budgets);
    const counted = (route: string) => measure(main(), undefined, route, types.get(route)).files;
    expect(reading.filter((route) => counted(route).length > 0)).toEqual([]);
    for (const route of others) expect(counted(route), route).toEqual([file]);
  });

  it("fails when the file is over its own limit, or the site has a second summary", () => {
    const large = Array.from({ length: 1000 }, (_, i) => Math.sin(i)).join();
    const sha = createHash("sha256").update(large).digest();
    const largeFile = `assets/summary-${sha.toString("hex")}.json`;
    expect(measure(main(largeFile, `sha256-${sha.toString("base64")}`), { [largeFile]: large }).problems).toEqual([
      `/${largeFile} exceeds 1200 B`,
    ]);
    expect(measure(main(), { [file]: text, "assets/summary-other.json": text }).problems).toEqual([
      "the built site has 2 airline summaries, not one",
    ]);
  });

  it("fails when the file is missing, or is not the one its name and digest say", () => {
    expect(measure(main(), {}).problems).toEqual([
      `the airline summary the page names, /${file}, is not in the built site`,
    ]);
    const wrong = [`/${file} does not match the digests in its name and data-sri`];
    expect(measure(main(), { [file]: `${text} ` }).problems).toEqual(wrong);
    expect(measure(main(file, `sha256-${"A".repeat(43)}=`)).problems).toEqual(wrong);
  });
});
