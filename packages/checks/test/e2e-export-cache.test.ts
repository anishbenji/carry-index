import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const CATALOGUE_MOD = join(ROOT, "e2e/drawing-catalogue.ts");
const SETUP_MOD = join(ROOT, "e2e/global-setup.ts");
const SCALE_SPEC = join(ROOT, "e2e/drawings-scale.spec.ts");
const PW_CONFIG = join(ROOT, "playwright.config.ts");

const BUN_BIN = spawnSync("sh", ["-c", "command -v bun"], { encoding: "utf8" }).stdout.trim();

function runBun(code: string, env: Record<string, string | undefined> = {}) {
  return spawnSync(BUN_BIN, ["-e", code], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
}

describe("Playwright catalogue export cache", () => {
  it("reads CJ_E2E_CATALOGUE without spawning export.ts and fails closed on empty, missing or malformed files", () => {
    const dir = mkdtempSync(join(tmpdir(), "cj-e2e-cache-test-"));
    try {
      const valid = join(dir, "valid.json");
      writeFileSync(valid, JSON.stringify({ models: [{ slug: "sample-bag" }] }));

      const ok = runBun(
        `import { exportedModels } from ${JSON.stringify(CATALOGUE_MOD)};
         const a = exportedModels();
         const b = exportedModels();
         if (a !== b) throw new Error("not memoized");
         console.log(JSON.stringify(a));`,
        { CJ_E2E_CATALOGUE: valid, PATH: "/nonexistent" },
      );
      expect(ok.status, ok.stderr).toBe(0);
      expect(JSON.parse(ok.stdout.trim())).toEqual([{ slug: "sample-bag" }]);

      const badJson = join(dir, "bad.json");
      writeFileSync(badJson, "{not-json");
      const noModels = join(dir, "nomodels.json");
      writeFileSync(noModels, JSON.stringify({ other: [] }));

      for (const bad of ["", join(dir, "missing.json"), badJson, noModels]) {
        const res = runBun(`import { exportedModels } from ${JSON.stringify(CATALOGUE_MOD)}; exportedModels();`, {
          CJ_E2E_CATALOGUE: bad,
        });
        expect(res.status, bad || "(empty)").not.toBe(0);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("globalSetup exports once into a temp file, sets CJ_E2E_CATALOGUE, and removes it on teardown", () => {
    const res = runBun(
      `import { existsSync, readFileSync } from "node:fs";
       import globalSetup from ${JSON.stringify(SETUP_MOD)};
       import { CATALOGUE_ENV, exportedModels } from ${JSON.stringify(CATALOGUE_MOD)};
       const teardown = globalSetup();
       const file = process.env[CATALOGUE_ENV];
       if (!file || !existsSync(file)) throw new Error("missing exported file");
       const raw = JSON.parse(readFileSync(file, "utf8"));
       const models = exportedModels();
       if (models.length === 0 || models.length !== raw.models.length) throw new Error("model count mismatch");
       teardown();
       console.log(JSON.stringify({ file, existsAfter: existsSync(file), envAfter: process.env[CATALOGUE_ENV] ?? null, count: models.length }));`,
    );
    expect(res.status, res.stderr).toBe(0);
    const out = JSON.parse(res.stdout.trim()) as {
      file: string;
      existsAfter: boolean;
      envAfter: string | null;
      count: number;
    };
    expect(out.count).toBeGreaterThan(0);
    expect(out.existsAfter).toBe(false);
    expect(out.envAfter).toBeNull();
    expect(existsSync(out.file)).toBe(false);
  });

  it("playwright.config.ts wires globalSetup and drawings-scale.spec.ts reuses drawing-catalogue.ts", () => {
    const config = readFileSync(PW_CONFIG, "utf8");
    expect(config).toContain("globalSetup");
    expect(config).toContain("e2e/global-setup.ts");
    const scale = readFileSync(SCALE_SPEC, "utf8");
    expect(scale).toContain("./drawing-catalogue.ts");
    expect(scale).not.toContain("export.ts");
    expect(existsSync(SETUP_MOD)).toBe(true);
  });
});
