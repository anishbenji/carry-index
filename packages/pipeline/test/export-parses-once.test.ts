import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { parseDocument } from "yaml";
import { publicExportFrom } from "../src/public.ts";

// In a file of its own: the spy slows every YAML parse, and public.test.ts parses the whole catalogue.
vi.mock("yaml", { spy: true });

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(REPO, path), "utf8");

it("parses each data file once in an export", () => {
  const path = "data/bags/ula-equipment/ula-dragonfly-36l.yaml";
  const files = {
    brands: read("data/brands.yaml"),
    materials: read("data/materials.yaml"),
    sources: read("data/sources.yaml"),
    section: read("data/sections/uhmwpe-backpacks.yaml"),
  };
  const model = read(path);
  expect(publicExportFrom({ ...files, models: [{ path, text: model }], drawings: new Set() }).models).toHaveLength(1);

  const parsed = vi.mocked(parseDocument).mock.calls.map(([text]) => text);
  for (const [name, text] of Object.entries({ ...files, model })) {
    expect(parsed.filter((t) => t === text).length, name).toBe(1);
  }
});
