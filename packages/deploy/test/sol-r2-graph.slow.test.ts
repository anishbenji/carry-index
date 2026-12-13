/**
 * [slow] Security-sol round 2, S2-4, with the real pinned Vite: a public entry that reaches Kit code through a shared
 * helper outside the three public folders passes the source import ban but fails the build-graph check.
 */
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { graphReportPath } from "../src/graph-plugin.ts";
import { findPrivateImports } from "../src/imports.ts";
import type { TempDir } from "./helpers.ts";
import { REPO_ROOT, tempDir, writeTree } from "./helpers.ts";

const WEB = join(REPO_ROOT, "apps", "web");
const VITE = join(WEB, "node_modules", ".bin", "vite");
const PLUGIN = pathToFileURL(join(REPO_ROOT, "packages", "deploy", "src", "graph-plugin.ts")).href;
const SLOW = { timeout: 120_000 };
const STATIC_SITE = pathToFileURL(join(REPO_ROOT, "apps", "web", "build", "static-site.ts")).href;

/**
 * A temp repository whose public site is built by the real `staticSite` plugin (apps/web) with `moduleGraph`, as
 * apps/web's own config does, from the given page code. Its catalogue export is a stub that writes no bags.
 */
function staticSiteRepo(files: Record<string, string>): TempDir {
  const repo = tempDir("cj-graph-static-");
  temps.push(repo);
  writeTree(repo.root, {
    "export.mjs": [
      'import { mkdirSync, writeFileSync } from "node:fs";',
      'import { dirname } from "node:path";',
      "mkdirSync(dirname(process.argv[2]), { recursive: true });",
      "writeFileSync(process.argv[2], '{\"models\":[]}');",
      // The exporter's second output: the data files it read (35 r9); this fake reads none.
      "writeFileSync(process.argv[3], '[]');",
      "",
    ].join("\n"),
    "apps/web/headers.txt": "/*\n  Content-Security-Policy: default-src 'none'\n",
    "apps/web/src/styles.css": "p{margin:0}\n",
    "apps/web/vite.config.mjs": [
      `import { moduleGraph } from ${JSON.stringify(PLUGIN)};`,
      `import { staticSite } from ${JSON.stringify(STATIC_SITE)};`,
      `const root = \`\${import.meta.dirname}/\`;`,
      `export default { root, logLevel: "silent", plugins: [moduleGraph({ repoRoot: ${JSON.stringify(repo.root)} }),`,
      `  staticSite({ root, exporter: ${JSON.stringify(join(repo.root, "export.mjs"))}, headers: \`\${root}headers.txt\` })],`,
      '  build: { outDir: "dist/client", emptyOutDir: true, rollupOptions: { input: "src/styles.css" } } };',
    ].join("\n"),
    ...files,
  });
  return repo;
}

function buildStaticSite(repo: TempDir) {
  extra.push(graphReportPath(join(repo.root, "apps/web/dist/client")));
  return spawnSync(VITE, ["build", "--config", join(repo.root, "apps/web/vite.config.mjs")], {
    cwd: join(repo.root, "apps/web"),
    encoding: "utf8",
  });
}

const temps: TempDir[] = [];
const extra: string[] = [];
afterEach(() => {
  for (const path of extra.splice(0)) rmSync(path, { recursive: true, force: true });
  for (const t of temps.splice(0)) t.cleanup();
});

describe("[slow] the build-graph check with the real Vite (S2-4)", () => {
  test(
    "[slow] a Kit module reached through a shared helper fails the build, though the source ban misses it",
    SLOW,
    () => {
      const repo = tempDir("cj-graph-repo-");
      temps.push(repo);
      writeTree(repo.root, {
        "apps/web/src/main.js":
          'import { label } from "../../../packages/shared/src/helper.js";\nconsole.log(label);\n',
        "packages/shared/src/helper.js": 'export { label } from "../../../apps/kit/src/owned.js";\n',
        "apps/kit/src/owned.js": 'export const label = "synthetic private label";\n',
        "apps/web/vite.config.mjs": [
          `import { moduleGraph } from ${JSON.stringify(PLUGIN)};`,
          `export default { root: import.meta.dirname, logLevel: "silent", plugins: [moduleGraph({ repoRoot: ${JSON.stringify(repo.root)} })],`,
          `  build: { outDir: "dist", emptyOutDir: true, rollupOptions: { input: "src/main.js" } } };`,
        ].join("\n"),
      });
      // The gap S2-4 closes: the source scan reads apps/web, sees only a public relative import, and passes.
      // The only finding is the fixture config's import of the plugin from outside the temp repository (N16); the
      // shared-helper route itself is not seen by the source scan.
      expect(findPrivateImports(repo.root)).toEqual([{ file: "apps/web/vite.config.mjs", line: 1, specifier: PLUGIN }]);
      const result = spawnSync(VITE, ["build", "--config", join(repo.root, "apps/web/vite.config.mjs")], {
        cwd: join(repo.root, "apps/web"),
        encoding: "utf8",
      });
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toContain("apps/kit/src/owned.js");
    },
  );
});

describe("[slow] page code the static site renders is held to the build-graph check (N3)", () => {
  test(
    "[slow] page code reaching a private workspace package by bare specifier through a shared helper fails the build",
    SLOW,
    () => {
      const repo = staticSiteRepo({
        "apps/web/src/render.tsx": `import { label } from "../../../packages/shared/src/helper.js";\nexport function renderBody() {\n  return \`<main>\${label}</main>\`;\n}\n`,
        "packages/shared/src/helper.js": 'export { label } from "@cj/kit";\n',
        "node_modules/@cj/kit/package.json": '{ "name": "@cj/kit", "type": "module", "exports": "./index.js" }\n',
        "node_modules/@cj/kit/index.js": 'export const label = "synthetic private label";\n',
      });
      const result = buildStaticSite(repo);
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toContain("node_modules/@cj/kit/index.js");
    },
  );

  test("[slow] render code dynamically importing a private file fails the build", SLOW, () => {
    const repo = staticSiteRepo({
      "apps/web/src/render.tsx": `const { label } = await import("../../kit/src/owned.js");\nexport function renderBody() {\n  return \`<main>\${label}</main>\`;\n}\n`,
      "apps/kit/src/owned.js": 'export const label = "synthetic private label";\n',
    });
    const result = buildStaticSite(repo);
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toContain("apps/kit/src/owned.js");
  });

  // N9: a specifier built at run time cannot be rewritten by Vite, so the runner hands it to Node as an external.
  test.each([
    ["joined from strings", 'const name = "@cj/" + "kit";\nexport const { label } = await import(name);\n'],
    ["a template literal", `const pkg = "kit";\nexport const { label } = await import(\`@cj/\${pkg}\`);\n`],
  ])(
    "[slow] a shared helper dynamically importing a private package by a specifier %s fails the build",
    SLOW,
    (_form, helper) => {
      const repo = staticSiteRepo({
        "apps/web/src/render.tsx": `import { label } from "../../../packages/shared/src/helper.js";\nexport function renderBody() {\n  return \`<main>\${label}</main>\`;\n}\n`,
        "packages/shared/src/helper.js": helper,
        "node_modules/@cj/kit/package.json": '{ "name": "@cj/kit", "type": "module", "exports": "./index.js" }\n',
        "node_modules/@cj/kit/index.js": 'export const label = "synthetic private label";\n',
      });
      const result = buildStaticSite(repo);
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toContain("node_modules/@cj/kit/index.js");
    },
  );

  // N16: a data: URL module is code no file holds, so the graph check could never vouch for it.
  test.each([
    ["statically", 'import { label } from "data:text/javascript,export const label = 1;";\n'],
    ["dynamically", 'const { label } = await import("data:text/javascript,export const label = 1;");\n'],
  ])("[slow] page code importing a data: URL module %s fails the build", SLOW, (_how, head) => {
    const repo = staticSiteRepo({
      "apps/web/src/render.tsx": `${head}export function renderBody() {\n  return \`<main>\${label}</main>\`;\n}\n`,
    });
    const result = buildStaticSite(repo);
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toContain("data:text/javascript");
  });

  test("[slow] public page code builds (positive control)", SLOW, () => {
    const repo = staticSiteRepo({
      "apps/web/src/render.tsx": 'export function renderBody() {\n  return "<main>public</main>";\n}\n',
    });
    const result = buildStaticSite(repo);
    expect(`${result.stdout}\n${result.stderr}`).toBe("\n");
    expect(result.status).toBe(0);
  });
});
