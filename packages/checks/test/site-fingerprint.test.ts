import { spawnSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import type { AssetsOnlyWorker } from "../../deploy/src/workers.ts";
import { emitConfig, PUBLIC_SITE } from "../../deploy/src/workers.ts";
import { siteFingerprint, siteFingerprintFromManifest } from "../src/site-fingerprint.ts";

const folders: string[] = [];

function makeDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  folders.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});

/** A minimal valid built site with a page, headers, redirects and robots.txt. */
function makeSite(overrides: Readonly<Record<string, string | null>> = {}): string {
  const dir = makeDir("cj-fp-site-");
  const files: Record<string, string | null> = {
    "index.html": "<!doctype html><title>Home</title>",
    "fabrics/ultra.html": "<!doctype html><title>ULTRA</title>",
    _headers: "/*\n  X-Content-Type-Options: nosniff\n",
    _redirects: "/ /uhmwpe-backpacks 302\n",
    "robots.txt": "User-agent: *\nAllow: /\n",
    ...overrides,
  };
  for (const [rel, content] of Object.entries(files)) {
    if (content === null) continue;
    const full = join(dir, ...rel.split("/"));
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

describe("siteFingerprintFromManifest", () => {
  const config = emitConfig(PUBLIC_SITE);
  const a = { path: "a.html", size: 10, sha256: "a".repeat(64) };
  const b = { path: "b.html", size: 20, sha256: "b".repeat(64) };

  it("returns a 64-char lowercase hex SHA-256 independent of input entry order", () => {
    const first = siteFingerprintFromManifest(config, [a, b]);
    const reversed = siteFingerprintFromManifest(config, [b, a]);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(reversed).toBe(first);
  });

  it("changes when any file path, size, hash, file count or serving config changes", () => {
    const base = siteFingerprintFromManifest(config, [a, b]);
    expect(siteFingerprintFromManifest(config, [{ ...a, path: "c.html" }, b])).not.toBe(base);
    expect(siteFingerprintFromManifest(config, [{ ...a, size: 11 }, b])).not.toBe(base);
    expect(siteFingerprintFromManifest(config, [{ ...a, sha256: "c".repeat(64) }, b])).not.toBe(base);
    expect(siteFingerprintFromManifest(config, [a])).not.toBe(base);
    const otherConfig = emitConfig({ ...PUBLIC_SITE, compatibility_date: "2026-12-01" });
    expect(siteFingerprintFromManifest(otherConfig, [a, b])).not.toBe(base);
  });
});

describe("siteFingerprint", () => {
  it("produces the same 64-char hex digest across repeated seals of identical sites", async () => {
    const first = await siteFingerprint(makeSite());
    const second = await siteFingerprint(makeSite());
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(first.fingerprint).toBe(second.fingerprint);
    expect(first.fileCount).toBe(5);
  });

  it("changes when a page, _headers, _redirects, robots.txt or the serving config changes", async () => {
    const baseline = await siteFingerprint(makeSite());
    expect(baseline.ok).toBe(true);
    if (!baseline.ok) return;

    const variants: { label: string; dir: string; worker?: AssetsOnlyWorker }[] = [
      { label: "page content", dir: makeSite({ "index.html": "<!doctype html><title>Changed</title>" }) },
      { label: "added page", dir: makeSite({ "about.html": "<!doctype html><title>About</title>" }) },
      { label: "removed page", dir: makeSite({ "fabrics/ultra.html": null }) },
      { label: "_headers", dir: makeSite({ _headers: "/*\n  X-Frame-Options: DENY\n" }) },
      { label: "_redirects", dir: makeSite({ _redirects: "/ /uhmwpe-backpacks 301\n" }) },
      { label: "robots.txt", dir: makeSite({ "robots.txt": "User-agent: *\nDisallow: /\n" }) },
      { label: "serving config", dir: makeSite(), worker: { ...PUBLIC_SITE, compatibility_date: "2026-12-01" } },
      { label: "workers_dev", dir: makeSite(), worker: { ...PUBLIC_SITE, workers_dev: false } },
    ];
    for (const variant of variants) {
      const result = await siteFingerprint(variant.dir, variant.worker);
      expect(result.ok, variant.label).toBe(true);
      if (result.ok) expect(result.fingerprint, variant.label).not.toBe(baseline.fingerprint);
    }
  });

  it("refuses unallowed files, symlinks and hard links through seal", async () => {
    const bad = makeSite({ "notes.txt": "not allowed" });
    const unallowed = await siteFingerprint(bad);
    expect(unallowed.ok).toBe(false);
    if (!unallowed.ok) expect(unallowed.problems.map((p) => p.rule)).toContain("no-matching-row");

    const sym = makeSite();
    symlinkSync(join(sym, "index.html"), join(sym, "about.html"));
    const symResult = await siteFingerprint(sym);
    expect(symResult.ok).toBe(false);
    if (!symResult.ok) expect(symResult.problems.map((p) => p.rule)).toContain("symlink");

    const hard = makeSite();
    linkSync(join(hard, "index.html"), join(hard, "about.html"));
    const hardResult = await siteFingerprint(hard);
    expect(hardResult.ok).toBe(false);
    if (!hardResult.ok) expect(hardResult.problems.map((p) => p.rule)).toContain("hard-link");
  });
});

describe("site-fingerprint CLI", () => {
  const cli = fileURLToPath(new URL("../src/cli/site-fingerprint.ts", import.meta.url));

  it("prints a 64-char hex digest under node for a valid built site", () => {
    const dir = makeSite();
    const res = spawnSync("node", [cli, dir], { encoding: "utf8" });
    expect(res.status).toBe(0);
    expect(res.stderr).toBe("");
    expect(res.stdout).toMatch(/^[0-9a-f]{64}\n$/);
  });

  it("exits 2 on bad arguments and 1 on an invalid site without leaking file names", () => {
    const badArgs = spawnSync("node", [cli, "--flag"], { encoding: "utf8" });
    expect(badArgs.status).toBe(2);
    expect(badArgs.stdout).toBe("");

    const extra = spawnSync("node", [cli, makeSite(), "extra"], { encoding: "utf8" });
    expect(extra.status).toBe(2);

    const invalid = makeSite({ "private-secret-name.txt": "nope" });
    const failed = spawnSync("node", [cli, invalid], { encoding: "utf8" });
    expect(failed.status).toBe(1);
    expect(failed.stdout).toBe("");
    expect(failed.stderr).toContain("no-matching-row");
    expect(failed.stderr).not.toContain("private-secret-name");

    const missing = spawnSync("node", [cli, join(makeSite(), "private-secret-name")], { encoding: "utf8" });
    expect(missing.status).toBe(1);
    expect(missing.stdout).toBe("");
    expect(missing.stderr).toContain("ENOENT");
    expect(missing.stderr).not.toContain("private-secret-name");
  });
});
