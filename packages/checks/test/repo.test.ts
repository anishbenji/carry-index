import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { RouteBudgets } from "../../deploy/src/route-budgets.ts";
import { parseRouteBudgets, ROUTE_BUDGETS_FILE } from "../../deploy/src/route-budgets.ts";
import { listFiles } from "../src/files.ts";
import { scanImports } from "../src/imports.ts";
import { publicDirs, TYPE_ONLY_MODULES, TYPE_ONLY_PATHS } from "../src/policy.ts";
import { matchRouteTypes } from "../src/route-budgets.ts";
import { evaluateWall, repoFiles } from "../src/wall.ts";
import { contentPages, sourcePages } from "./helpers.ts";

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
  // Owner decision #23 (2026-11-28), option (a): the budgets are held per page, now by route type (ADR-0017 amendment
  // of 4 Dec 2026). Every built page must match exactly one route type in packages/deploy/route-budgets.json whose HTML
  // budget is at or under its N2 budget; `bun run size` measures it there in both gzip and Brotli, at the larger of
  // size-limit's levels and the edge's (packages/checks/src/route-budgets.ts). The scripts keep size-limit rows of
  // their own, and the build checks the content and listing JavaScript budgets with the boot snippet counted
  // (apps/web/build/static-site.ts).
  const LISTING_BUDGET = 40_000;
  const CONTENT_BUDGET = 14_000;

  /** The pages the build writes, each with its N2 budget. */
  function builtPages(root: string = ROOT): { path: string; budget: number }[] {
    return sourcePages(root).map((path) => ({
      path,
      budget: path === "uhmwpe-backpacks.html" ? LISTING_BUDGET : CONTENT_BUDGET,
    }));
  }

  /** Each page with no single route type, or whose route type's HTML budget is over its N2 budget. */
  function budgetGaps(budgets: RouteBudgets, pages: { path: string; budget: number }[]): string[] {
    const { types, problems } = matchRouteTypes(
      pages.map((page) => page.path),
      budgets,
    );
    return [
      ...problems,
      ...pages.flatMap((page) => {
        const type = types.get(page.path);
        const html = type === undefined ? undefined : budgets.routeTypes[type]?.html;
        return html !== undefined && html > page.budget ? [`${page.path}: ${type} allows ${html} B`] : [];
      }),
    ];
  }

  const parsed = parseRouteBudgets(readFileSync(join(ROOT, ROUTE_BUDGETS_FILE), "utf8"));
  if (!parsed.ok) throw new Error(parsed.problems.join("\n"));
  const { budgets } = parsed;

  it("hold every built page to its N2 HTML budget through exactly one route type", () => {
    const pages = builtPages();
    expect(pages.filter((p) => p.path.startsWith("bags/")).length).toBeGreaterThan(0);
    // The hub, eight fabric notes, the comparison, the glossary, about and sources.
    expect(contentPages(ROOT)).toHaveLength(13);
    expect(budgetGaps(budgets, pages)).toEqual([]);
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
          "  category: backpack",
          "  carry_modes: [backpack_straps, hand]",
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
        "uhmwpe-backpacks.html",
        "bags/example-pack-30l.html",
        "404.html",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("finds a page with no route type and a route type over its N2 budget (the check above is not vacuous)", () => {
    const page = { path: "bags/x.html", budget: CONTENT_BUDGET };
    expect(budgetGaps(budgets, [page])).toEqual([]);
    expect(budgetGaps(budgets, [{ path: "press/x.html", budget: CONTENT_BUDGET }])).toEqual([
      "route size: press/x.html: a built page that matches no route type",
    ]);
    const item = budgets.routeTypes.item;
    if (item === undefined) throw new Error("no item route type");
    const loose = { ...budgets, routeTypes: { ...budgets.routeTypes, item: { ...item, html: 15_000 } } };
    expect(budgetGaps(loose, [page])).toEqual(["bags/x.html: item allows 15000 B"]);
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
