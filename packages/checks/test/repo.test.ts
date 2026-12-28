import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import type { RouteBudgets } from "../../deploy/src/route-budgets.ts";
import { listFiles } from "../src/files.ts";
import { scanImports } from "../src/imports.ts";
import { publicDirs, TYPE_ONLY_MODULES, TYPE_ONLY_PATHS } from "../src/policy.ts";
import { adr0017Problems, loadRouteBudgets, matchRouteTypes } from "../src/route-budgets.ts";
import { evaluateWall, repoFiles } from "../src/wall.ts";
import { builtPageFiles, contentPages, makeTree, sourcePages } from "./helpers.ts";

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
  // Reading the build's page list runs the catalogue export, slower than one test's default timeout.
  beforeAll(() => {
    builtPageFiles(ROOT);
  }, 60_000);

  interface PageBudget {
    path: string;
    type: string;
    budget: number;
  }

  /** Each page's HTML budget, from the one route type it matches in the owner-approved budgets (ADR-0017). */
  function pageBudgets(budgets: RouteBudgets, files: readonly string[]): { pages: PageBudget[]; problems: string[] } {
    const { types, problems } = matchRouteTypes(files, budgets);
    const pages = files.flatMap((path): PageBudget[] => {
      const type = types.get(path);
      const row = type === undefined ? undefined : budgets.routeTypes[type];
      return type === undefined || row === undefined ? [] : [{ path, type, budget: row.html }];
    });
    return { pages, problems };
  }

  const LISTING_CEILING = 40_000;
  const BAG_CEILING = 16_000;
  const NYLON_MAKERS_CEILING = 18_000;
  const CONTENT_CEILING = 14_000;

  /**
   * The pages whose matched route type allows more than the ceiling held here by path. Kept apart from the budgets
   * file on purpose: moving a page's pattern to a larger route type changes no figure, so only this catches it.
   */
  function ceilingGaps(budgets: RouteBudgets, files: readonly string[]): string[] {
    const { pages, problems } = pageBudgets(budgets, files);
    return [
      ...problems,
      ...pages.flatMap(({ path, type, budget }) => {
        const ceiling =
          path === "backpacks/uhmwpe.html"
            ? LISTING_CEILING
            : path === "fabrics/nylon-makers.html"
              ? NYLON_MAKERS_CEILING
              : path.startsWith("bags/")
                ? BAG_CEILING
                : CONTENT_CEILING;
        return budget > ceiling ? [`${path}: ${type} allows ${budget} B`] : [];
      }),
    ];
  }

  const loaded = loadRouteBudgets(ROOT);
  if (!loaded.ok) throw new Error(loaded.problems.join("\n"));
  const { budgets } = loaded;
  const htmlOf = (type: string): number | undefined => budgets.routeTypes[type]?.html;

  it("hold every built page to the HTML budget of exactly one route type", () => {
    const files = builtPageFiles(ROOT);
    const { pages, problems } = pageBudgets(budgets, files);
    expect(problems).toEqual([]);
    expect(pages.map((p) => p.path)).toEqual(files);
    expect(pages.filter((p) => p.path.startsWith("bags/")).length).toBeGreaterThan(0);
    const content = contentPages(ROOT);
    expect(content.length).toBeGreaterThan(4);
    expect(content).toEqual(expect.arrayContaining(["fabrics.html", "glossary.html", "about.html", "sources.html"]));
    expect(pages).toEqual(
      expect.arrayContaining([
        { path: "index.html", type: "home", budget: htmlOf("home") },
        { path: "bags.html", type: "directory", budget: htmlOf("directory") },
        { path: "backpacks.html", type: "backpacks", budget: htmlOf("backpacks") },
        { path: "backpacks/compare.html", type: "backpack-comparison", budget: htmlOf("backpack-comparison") },
      ]),
    );
  });

  it("hold the listing, bag, content and 404 pages under ceilings kept apart from the budgets file", () => {
    expect(ceilingGaps(budgets, sourcePages(ROOT))).toEqual([]);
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
      expect(sourcePages(root)).toEqual(["backpacks/uhmwpe.html", "bags/example-pack-30l.html", "404.html"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("finds a page with no route type or several, gives a page its route type's budget, and refuses a route type over ADR-0017 (the check above is not vacuous)", () => {
    expect(pageBudgets(budgets, ["bags/x.html"])).toEqual({
      pages: [{ path: "bags/x.html", type: "bag", budget: htmlOf("bag") }],
      problems: [],
    });
    expect(pageBudgets(budgets, ["gear/x.html"])).toEqual({
      pages: [{ path: "gear/x.html", type: "item", budget: htmlOf("item") }],
      problems: [],
    });
    expect(ceilingGaps(budgets, ["bags/x.html", "gear/x.html"])).toEqual([]);
    expect(pageBudgets(budgets, ["press/x.html"])).toEqual({
      pages: [],
      problems: ["route size: press/x.html: a built page that matches no route type"],
    });
    const bag = budgets.routeTypes.bag;
    if (bag === undefined) throw new Error("no bag route type");
    const twice = { ...budgets, routeTypes: { ...budgets.routeTypes, "bag-copy": bag } };
    expect(pageBudgets(twice, ["bags/x.html"]).problems).toEqual([
      "route size: bags/x.html: a built page that matches several route types (bag, bag-copy)",
    ]);
    expect(adr0017Problems(budgets)).toEqual([]);
    const looseBag = { ...budgets, routeTypes: { ...budgets.routeTypes, bag: { ...bag, html: 16_001 } } };
    expect(adr0017Problems(looseBag)).toEqual(["bag: html is 16001, ADR-0017 sets 16000"]);
    expect(ceilingGaps(looseBag, ["bags/x.html"])).toEqual(["bags/x.html: bag allows 16001 B"]);
    const nylonMakers = budgets.routeTypes["nylon-makers"];
    if (nylonMakers === undefined) throw new Error("no nylon-makers route type");
    const looseNylonMakers = {
      ...budgets,
      routeTypes: { ...budgets.routeTypes, "nylon-makers": { ...nylonMakers, html: 18_001 } },
    };
    expect(adr0017Problems(looseNylonMakers)).toEqual(["nylon-makers: html is 18001, ADR-0017 sets 18000"]);
    expect(ceilingGaps(looseNylonMakers, ["fabrics/nylon-makers.html"])).toEqual([
      "fabrics/nylon-makers.html: nylon-makers allows 18001 B",
    ]);
    const item = budgets.routeTypes.item;
    if (item === undefined) throw new Error("no item route type");
    const looseItem = { ...budgets, routeTypes: { ...budgets.routeTypes, item: { ...item, html: 15_000 } } };
    expect(adr0017Problems(looseItem)).toEqual(["item: html is 15000, ADR-0017 allows 14000"]);
    expect(ceilingGaps(looseItem, ["gear/x.html"])).toEqual(["gear/x.html: item allows 15000 B"]);
  });

  it("refuses a page moved to a route type with a larger budget", () => {
    const { site, listing } = budgets.routeTypes;
    if (site === undefined || listing === undefined) throw new Error("no site or listing route type");
    const moved: RouteBudgets = {
      ...budgets,
      routeTypes: {
        ...budgets.routeTypes,
        site: { ...site, pages: site.pages.filter((page) => page !== "404.html") },
        listing: { ...listing, pages: [...listing.pages, "404.html"] },
      },
    };
    expect(pageBudgets(moved, ["404.html"]).problems).toEqual([]);
    expect(adr0017Problems(moved)).toEqual([]);
    expect(ceilingGaps(moved, ["404.html"])).toEqual(["404.html: listing allows 39999 B"]);
    const { learn, "nylon-makers": nylonMakers } = budgets.routeTypes;
    if (learn === undefined || nylonMakers === undefined) throw new Error("no learn or nylon-makers route type");
    const neighbour = {
      ...budgets,
      routeTypes: {
        ...budgets.routeTypes,
        learn: { ...learn, pages: learn.pages.filter((page) => page !== "fabrics.html") },
        "nylon-makers": { ...nylonMakers, pages: [...nylonMakers.pages, "fabrics.html"] },
      },
    };
    expect(adr0017Problems(neighbour)).toEqual([
      "nylon-makers: pages is fabrics/nylon-makers.html,fabrics.html, ADR-0017 sets fabrics/nylon-makers.html",
    ]);
    expect(ceilingGaps(neighbour, ["fabrics.html"])).toEqual(["fabrics.html: nylon-makers allows 18000 B"]);
  });
});

describe("the build's page list", () => {
  const SCRIPT = "apps/web/build/page-files.ts";

  function failure(script: string | undefined, timeout?: number): string {
    const { root, cleanup } = makeTree(script === undefined ? {} : { [SCRIPT]: script });
    if (script === undefined) cleanup();
    try {
      builtPageFiles(root, timeout);
      return "no error";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    } finally {
      cleanup();
    }
  }

  it("reports the exit status and stderr of a script that fails", () => {
    const message = failure('console.error("no catalogue"); process.exit(3);\n');
    expect(message).toContain("status 3");
    expect(message).toContain("no catalogue");
  });

  it("stops a script that stalls, and names the timeout and the signal", () => {
    const message = failure("setInterval(() => {}, 1_000);\nsetTimeout(() => process.exit(0), 4_000);\n", 500);
    expect(message).toContain("ETIMEDOUT");
    expect(message).toContain("signal SIGKILL");
  });

  it("reports the error of a script that could not start", () => {
    expect(failure(undefined)).toContain("ENOENT");
  });
});

describe("Vite dev file access", () => {
  it("denies Wrangler local secret files while keeping Vite's default deny list", async () => {
    for (const app of ["web", "kit"]) {
      const module = (await import(`../../../apps/${app}/vite.config.ts`)) as {
        default: { server?: { fs?: { deny?: unknown } } };
      };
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
