/**
 * `check <siteDir> --keep-sealed <dir>` keeps the sealed, scanned copy at `<dir>` (task 89, security-sol P1): CI
 * uploads and tests exactly the bytes the gate scanned, never the build folder it sealed them from. `<dir>` must not
 * exist (an empty folder, a file or a link there is refused), is made only after every check passed, and holds only
 * folders and regular files whose bytes are the manifest's.
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { main, parseCliArgs } from "../src/cli.ts";
import { keepSealed, seal } from "../src/seal.ts";
import { PUBLIC_SITE } from "../src/workers.ts";
import { fakeIo } from "./gate-io.ts";
import type { TempDir } from "./helpers.ts";
import { listFiles, minimalSite, tempDir } from "./helpers.ts";

const temps: TempDir[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) t.cleanup();
});
const track = (dir: TempDir): TempDir => {
  temps.push(dir);
  return dir;
};

const FIT = "data/fit/example-pack-30.json";
const FIT_VALUE = {
  slug: "example-pack-30",
  airlines: [{ name: "Example Air", regions: ["Europe"], checked: "2026-11-15" }],
  variants: [{ id: "example", name: "Example", marks: "y" }],
};

/** Every entry under `root`, relative, with what `lstat` says it is. */
function kinds(root: string, rel = ""): { path: string; kind: string }[] {
  return readdirSync(join(root, rel)).flatMap((name) => {
    const path = rel === "" ? name : `${rel}/${name}`;
    const stat = lstatSync(join(root, path));
    const kind = stat.isSymbolicLink() ? "symlink" : stat.isDirectory() ? "dir" : stat.isFile() ? "file" : "other";
    return [{ path, kind }, ...(kind === "dir" ? kinds(root, path) : [])];
  });
}

const sha = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");

describe("parseCliArgs: --keep-sealed", () => {
  test("check takes --keep-sealed <dir> after the site folder", () => {
    expect(parseCliArgs(["check", "dist/client", "--keep-sealed", "dist/checked-site"])).toEqual({
      ok: true,
      command: "check",
      siteDir: "dist/client",
      keepSealed: "dist/checked-site",
    });
    expect(parseCliArgs(["check", "dist/client"])).toEqual({ ok: true, command: "check", siteDir: "dist/client" });
  });

  test.each([
    ["deploy", ["deploy", "dist/client", "--keep-sealed", "out"]],
    ["triggers", ["triggers", "dist/client", "--keep-sealed", "out"]],
    ["no folder after it", ["check", "dist/client", "--keep-sealed"]],
    ["an empty folder", ["check", "dist/client", "--keep-sealed", ""]],
    ["a flag as the folder", ["check", "dist/client", "--keep-sealed", "--other"]],
    ["another flag", ["check", "dist/client", "--keep", "out"]],
    ["the option before the site folder", ["check", "--keep-sealed", "out", "dist/client"]],
    ["the option twice", ["check", "dist/client", "--keep-sealed", "a", "--keep-sealed", "b"]],
    ["an extra positional", ["check", "dist/client", "--keep-sealed", "out", "more"]],
  ])("refuses %s", (_, argv) => {
    expect(parseCliArgs(argv).ok).toBe(false);
  });
});

describe("check --keep-sealed keeps exactly the sealed, scanned copy", () => {
  test("a passing check keeps the sealed copy: the manifest's regular files, nothing else", async () => {
    const site = track(minimalSite({ "bags/example.html": "<!doctype html><title>Example</title><p>22 L.</p>" }));
    const out = track(tempDir("cj-keep-"));
    const keep = join(out.root, "checked-site");
    const fake = fakeIo();
    expect(await main(["check", site.root, "--keep-sealed", keep], fake.io)).toBe(0);
    expect(listFiles(keep)).toEqual(listFiles(site.root));
    for (const path of listFiles(site.root)) {
      expect(sha(readFileSync(join(keep, path))), path).toBe(sha(readFileSync(join(site.root, path))));
    }
    expect(kinds(keep).filter((e) => e.kind !== "file" && e.kind !== "dir")).toEqual([]);
    expect(fake.lines).toContain(`gate: kept the sealed copy of ${listFiles(site.root).length} file(s)`);
  });

  test("the kept copy holds the sealed bytes, not the build's: fit data in its canonical form", async () => {
    const spaced = JSON.stringify(FIT_VALUE, null, 2);
    const site = track(minimalSite({ [FIT]: spaced }));
    const out = track(tempDir("cj-keep-"));
    const keep = join(out.root, "checked-site");
    expect(await main(["check", site.root, "--keep-sealed", keep], fakeIo().io)).toBe(0);
    expect(readFileSync(join(site.root, FIT), "utf8")).toBe(spaced);
    expect(readFileSync(join(keep, FIT), "utf8")).toBe(JSON.stringify(FIT_VALUE));
  });

  test("a failed check keeps nothing", async () => {
    const site = track(minimalSite({ "bags/example.html": "<!doctype html><title>x</title><p>1343 cubic inches</p>" }));
    const out = track(tempDir("cj-keep-"));
    const keep = join(out.root, "checked-site");
    expect(await main(["check", site.root, "--keep-sealed", keep], fakeIo().io)).toBe(1);
    expect(existsSync(keep)).toBe(false);
  });

  test.each([
    ["an empty folder", (path: string) => mkdirSync(path)],
    [
      "a folder with a file in it",
      (path: string) => {
        mkdirSync(path);
        writeFileSync(join(path, "index.html"), "stale");
      },
    ],
    ["a file", (path: string) => writeFileSync(path, "x")],
    ["a dangling link", (path: string) => symlinkSync(join(path, "..", "nowhere"), path)],
  ])("refuses a keep folder that already exists as %s, before sealing, and leaves it as it was", async (_, make) => {
    const site = track(minimalSite());
    const out = track(tempDir("cj-keep-"));
    const keep = join(out.root, "checked-site");
    make(keep);
    const before = kinds(out.root);
    const fake = fakeIo();
    expect(await main(["check", site.root, "--keep-sealed", keep], fake.io)).toBe(1);
    expect(fake.lines).toContain("gate: the keep folder already exists; nothing was sealed");
    expect(kinds(out.root)).toEqual(before);
  });

  test("refuses a keep folder inside the site folder", async () => {
    const site = track(minimalSite());
    const fake = fakeIo();
    expect(await main(["check", site.root, "--keep-sealed", join(site.root, "kept")], fake.io)).toBe(1);
    expect(fake.lines).toContain("gate: the keep folder must be outside the site folder; nothing was sealed");
    expect(existsSync(join(site.root, "kept"))).toBe(false);
  });
});

describe("keepSealed", () => {
  test("refuses, and removes what it moved, when the sealed copy no longer matches its manifest", async () => {
    const site = track(minimalSite());
    const out = track(tempDir("cj-keep-"));
    const sealed = await seal(site.root, PUBLIC_SITE, { parent: out.root });
    expect(sealed.ok).toBe(true);
    if (!sealed.ok) return;
    writeFileSync(join(sealed.bundle.siteDir, "404.html"), "changed after the scan");
    const keep = join(out.root, "checked-site");
    expect(keepSealed(sealed.bundle, keep)).toEqual({ ok: false, reason: "the kept copy differs from the manifest" });
    expect(existsSync(keep)).toBe(false);
  });

  test("refuses a sealed copy holding a link, and keeps nothing", async () => {
    const site = track(minimalSite());
    const out = track(tempDir("cj-keep-"));
    const sealed = await seal(site.root, PUBLIC_SITE, { parent: out.root });
    expect(sealed.ok).toBe(true);
    if (!sealed.ok) return;
    symlinkSync("404.html", join(sealed.bundle.siteDir, "extra.html"));
    const keep = join(out.root, "checked-site");
    expect(keepSealed(sealed.bundle, keep)).toEqual({ ok: false, reason: "the kept copy differs from the manifest" });
    expect(existsSync(keep)).toBe(false);
  });

  test("refuses a keep folder that appeared after the first check", async () => {
    const site = track(minimalSite());
    const out = track(tempDir("cj-keep-"));
    const sealed = await seal(site.root, PUBLIC_SITE, { parent: out.root });
    expect(sealed.ok).toBe(true);
    if (!sealed.ok) return;
    const keep = join(out.root, "checked-site");
    mkdirSync(keep);
    writeFileSync(join(keep, "planted.html"), "x");
    expect(keepSealed(sealed.bundle, keep)).toEqual({ ok: false, reason: "the keep folder already exists" });
    expect(listFiles(keep)).toEqual(["planted.html"]);
  });
});
