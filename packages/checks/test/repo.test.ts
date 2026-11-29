import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, matchesGlob, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readCatalogue } from "../../pipeline/src/catalogue.ts";
import { listFiles } from "../src/files.ts";
import { scanImports } from "../src/imports.ts";
import { publicDirs, TYPE_ONLY_MODULES, TYPE_ONLY_PATHS } from "../src/policy.ts";
import { evaluateWall, repoFiles } from "../src/wall.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url).href);

describe("this repository", () => {
  it("apps/web imports Zod and @cj/schema by `import type` only", () => {
    for (const dir of publicDirs(ROOT)) expect(scanImports(ROOT, dir, TYPE_ONLY_MODULES, TYPE_ONLY_PATHS)).toEqual([]);
  });

  it("apps/web uses at least one schema type, so the check above guards a real import", () => {
    const sources = listFiles(ROOT, "apps/web/src", (name) => /\.tsx?$/.test(name));
    const typeImports = sources.filter((file) =>
      /import type [^;]+ from "@cj\/schema"/.test(readFileSync(join(ROOT, file), "utf8")),
    );
    expect(typeImports.length).toBeGreaterThan(0);
  });

  it("passes the privacy-wall check", () => {
    expect(evaluateWall(repoFiles(ROOT)).ok).toBe(true);
  });
});

describe("Vite dev servers", () => {
  it("bind to loopback only, so the dev WebSocket is not reachable from the network", async () => {
    for (const app of ["web", "kit"]) {
      const module = (await import(`../../../apps/${app}/vite.config.ts`)) as {
        default: { server?: { host?: unknown } };
      };
      expect(module.default.server?.host, app).toBe("localhost");
    }
  });
});

describe("size budgets", () => {
  // Owner decision #23 (2026-11-28), option (a): the budgets are held per page. Every built page needs a gzip and a Brotli size-limit row at or under its N2 HTML budget (Cloudflare
  // recompresses at gzip 8 or Brotli 4, size-limit measures gzip 9 and Brotli 11, so both are reported and both must
  // pass). The scripts have rows of their own (the controls script, the listing island and both together), and the
  // build checks the content and listing JavaScript budgets with the boot snippet counted (apps/web/build/static-site.ts).
  const DIST = "apps/web/dist/client";
  const LISTING_BUDGET = 40_000;
  const CONTENT_BUDGET = 14_000;

  /**
   * The content pages the build writes (apps/web/src/content-routes.ts): one per fabric-notes sheet in
   * `content/materials/articles/<id>.md` (the hub at `fabrics.html`, the glossary at `glossary.html`, the others under
   * `fabrics/`), and the about and sources pages (35 r18, P2).
   */
  function contentPages(root: string): string[] {
    const articles = join(root, "content/materials/articles");
    if (!existsSync(articles)) return [];
    const sheets = readdirSync(articles)
      .filter((name) => name.endsWith(".md"))
      .map((name) => name.slice(0, -".md".length))
      .sort();
    const file = (id: string) =>
      id === "index" ? "fabrics.html" : id === "glossary" ? "glossary.html" : `fabrics/${id}.html`;
    return [...sheets.map(file), "about.html", "sources.html"];
  }

  /**
   * The pages the build writes, each with its N2 budget: the listing, one per catalogue model, the content pages and
   * 404.html.
   */
  function builtPages(root: string = ROOT): { path: string; budget: number }[] {
    // The build's own reader (packages/pipeline), so the routes are the ones the build writes, from validated data.
    const models = readCatalogue(root).map((model) => model.slug);
    return [
      { path: `${DIST}/uhmwpe-backpacks.html`, budget: LISTING_BUDGET },
      ...models.map((id) => ({ path: `${DIST}/bags/${id}.html`, budget: CONTENT_BUDGET })),
      ...contentPages(root).map((file) => ({ path: `${DIST}/${file}`, budget: CONTENT_BUDGET })),
      { path: `${DIST}/404.html`, budget: CONTENT_BUDGET },
    ];
  }

  /** "<page> <gzip|brotli>" for every page with no row of that compression covering it within its budget. */
  function budgetGaps(rows: unknown, pages: { path: string; budget: number }[]): string[] {
    const list = (Array.isArray(rows) ? rows : []) as { path?: unknown; limit?: unknown; [key: string]: unknown }[];
    return pages.flatMap((page) =>
      (["gzip", "brotli"] as const)
        .filter(
          (compression) =>
            !list.some(
              (row) =>
                // @size-limit/file takes gzip over brotli: a row with both flags measures gzip only.
                (compression === "gzip" ? row.gzip === true : row.brotli === true && row.gzip !== true) &&
                (Array.isArray(row.path) ? row.path : [row.path]).some(
                  (glob) => typeof glob === "string" && (glob === page.path || matchesGlob(page.path, glob)),
                ) &&
                typeof row.limit === "string" &&
                kiloBytes(row.limit) <= page.budget,
            ),
        )
        .map((compression) => `${page.path} ${compression}`),
    );
  }

  /** size-limit's reading of a limit: kB is 1,000 bytes. Anything else counts as over every budget. */
  function kiloBytes(limit: string): number {
    const match = /^(\d+(?:\.\d+)?)\s*kB$/.exec(limit.trim());
    return match ? Number(match[1]) * 1000 : Number.POSITIVE_INFINITY;
  }

  it("hold every built page to its N2 HTML budget in both gzip and Brotli, so the larger one gates", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { "size-limit"?: unknown };
    const pages = builtPages();
    expect(pages.filter((p) => p.path.includes("/bags/")).length).toBeGreaterThan(0);
    // The hub, eight fabric notes, the comparison, the glossary, about and sources.
    expect(contentPages(ROOT)).toHaveLength(13);
    expect(budgetGaps(pkg["size-limit"], pages)).toEqual([]);
  });

  it("finds the bag routes as the build does, whatever the YAML spelling of a model id (G3)", () => {
    const root = mkdtempSync(join(tmpdir(), "cj-budget-routes-"));
    try {
      const files: Record<string, string> = {
        "data/brands.yaml": "example-maker:\n  name: Example Maker\n",
        "data/materials.yaml": "test-uhmwpe:\n  name: Test UHMWPE\n  fibre: UHMWPE\n",
        "data/bags/example/quoted.yaml": [
          "model:",
          '  id: "example-pack-30l"',
          "  brand: example-maker",
          "  label: Example Pack 30L",
          "variants:",
          "- id: example-pack-30l",
          "  name: Example Pack 30L",
          "  fabric:",
          "    shell: [test-uhmwpe]",
          "  volume_l: 30",
          "  weight_g: 812",
          "",
        ].join("\n"),
      };
      for (const [file, text] of Object.entries(files)) {
        mkdirSync(join(root, file, ".."), { recursive: true });
        writeFileSync(join(root, file), text);
      }
      expect(builtPages(root).map((p) => p.path)).toEqual([
        `${DIST}/uhmwpe-backpacks.html`,
        `${DIST}/bags/example-pack-30l.html`,
        `${DIST}/404.html`,
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("finds a page with no row, a row over budget, and a missing compression (the check above is not vacuous)", () => {
    const page = { path: `${DIST}/bags/x.html`, budget: CONTENT_BUDGET };
    const row = (extra: object) => ({ path: page.path, limit: "14 kB", ...extra });
    expect(budgetGaps([row({ gzip: true }), row({ brotli: true })], [page])).toEqual([]);
    expect(budgetGaps([], [page])).toEqual([`${page.path} gzip`, `${page.path} brotli`]);
    expect(budgetGaps([row({ gzip: true }), { ...row({ brotli: true }), limit: "15 kB" }], [page])).toEqual([
      `${page.path} brotli`,
    ]);
    expect(budgetGaps([row({ brotli: true })], [page])).toEqual([`${page.path} gzip`]);
    const glob = { path: `${DIST}/bags/*.html`, limit: "14 kB" };
    expect(
      budgetGaps(
        [
          { ...glob, gzip: true },
          { ...glob, brotli: true },
        ],
        [page],
      ),
    ).toEqual([]);
    // @size-limit/file measures gzip whenever gzip is true, ignoring brotli: a combined row is a gzip row only (N17).
    expect(budgetGaps([{ ...glob, gzip: true, brotli: true }], [page])).toEqual([`${page.path} brotli`]);
  });
});

describe("Vite dev file access", () => {
  it("denies Wrangler local secret files while keeping Vite's default deny list", async () => {
    for (const app of ["web", "kit"]) {
      const module = (await import(`../../../apps/${app}/vite.config.ts`)) as {
        default: { server?: { fs?: { deny?: unknown } } };
      };
      // Vite 8.3.8's own defaults (configDefaults.server.fs.deny), which a configured list replaces, then ours.
      expect(module.default.server?.fs?.deny, app).toEqual([
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
        ".dev.vars",
        ".dev.vars.*",
      ]);
    }
  });
});

describe("Vite dev server reach", () => {
  it("serves only the app folder, the workspace packages it imports and node_modules, with CORS off", async () => {
    for (const app of ["web", "kit"]) {
      const module = (await import(`../../../apps/${app}/vite.config.ts`)) as {
        default: { server?: { cors?: unknown; fs?: { allow?: unknown } } };
      };
      const allow = module.default.server?.fs?.allow;
      expect(Array.isArray(allow), app).toBe(true);
      const relativeAllow = (allow as string[]).map((p) => relative(ROOT, p).split(sep).join("/").replace(/\/$/, ""));
      expect(relativeAllow, app).toEqual([`apps/${app}`, "packages/schema", "node_modules"]);
      expect(module.default.server?.cors, app).toBe(false);
    }
  });
});

describe("Vite public folders", () => {
  it("apps/kit copies no public folder; apps/web keeps public/ for PR 7's _headers", async () => {
    const load = async (app: string) =>
      ((await import(`../../../apps/${app}/vite.config.ts`)) as { default: { publicDir?: unknown } }).default;
    expect((await load("kit")).publicDir).toBe(false);
    expect((await load("web")).publicDir ?? "public").toBe("public");
  });
});

describe("Node version", () => {
  it("is declared in .node-version and in engines, which agree", () => {
    const pinned = readFileSync(join(ROOT, ".node-version"), "utf8").trim();
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { engines?: { node?: string } };
    expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.engines?.node).toBe(`>=${pinned}`);
  });
});

describe("TypeScript projects for the apps", () => {
  it("type-check browser source on its own, without Node globals, and the tooling configs in a separate project", () => {
    const rootRefs = (
      JSON.parse(readFileSync(join(ROOT, "tsconfig.json"), "utf8")) as { references: { path: string }[] }
    ).references.map((r) => r.path);
    for (const app of ["web", "kit"]) {
      const browser = JSON.parse(readFileSync(join(ROOT, `apps/${app}/tsconfig.json`), "utf8")) as {
        include: string[];
        compilerOptions: { types?: string[]; lib?: string[] };
      };
      expect(browser.include, app).toEqual(["src"]);
      expect(browser.compilerOptions.types, app).toEqual([]);
      expect(browser.compilerOptions.lib, app).toContain("dom");
      const tooling = JSON.parse(readFileSync(join(ROOT, `apps/${app}/tsconfig.node.json`), "utf8")) as {
        include: string[];
      };
      expect(tooling.include, app).toContain("vite.config.ts");
      expect(rootRefs, app).toContain(`apps/${app}/tsconfig.node.json`);
    }
  });
});

describe("the built public app", () => {
  it("contains no Zod in apps/web/dist", async () => {
    const { zodInBuild } = await import("../src/bundle.ts");
    expect(zodInBuild(ROOT)).toEqual([]);
  });
});

describe("end-to-end sources", () => {
  it("are linted by Biome and type-checked by a project the root references", () => {
    const biome = JSON.parse(readFileSync(join(ROOT, "biome.json"), "utf8")) as { files: { includes: string[] } };
    expect(biome.files.includes).toEqual(expect.arrayContaining(["playwright.config.ts", "e2e/**"]));
    const root = JSON.parse(readFileSync(join(ROOT, "tsconfig.json"), "utf8")) as { references: { path: string }[] };
    expect(root.references.map((r) => r.path)).toContain("tsconfig.e2e.json");
    const e2e = JSON.parse(readFileSync(join(ROOT, "tsconfig.e2e.json"), "utf8")) as { include: string[] };
    expect(e2e.include).toEqual(expect.arrayContaining(["playwright.config.ts", "e2e"]));
  });
});
