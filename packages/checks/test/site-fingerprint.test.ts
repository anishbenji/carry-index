import { spawnSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { bundleFingerprint, seal } from "../../deploy/src/seal.ts";
import type { AssetsOnlyWorker } from "../../deploy/src/workers.ts";
import { emitConfig, PUBLIC_SITE } from "../../deploy/src/workers.ts";
import {
  MAX_BASE_SITE_BYTES,
  normalizeHeaders,
  parseSiteSnapshot,
  serializeSiteSnapshot,
  siteFingerprintFromManifest,
  siteSnapshot,
} from "../src/site-fingerprint.ts";

const folders: string[] = [];

function makeDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  folders.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});

function makeSite(overrides: Readonly<Record<string, string | null>> = {}): string {
  const dir = makeDir("cj-fp-site-");
  const files: Record<string, string | null> = {
    "index.html": "<!doctype html><title>Home</title>",
    "fabrics/ultra.html": "<!doctype html><title>ULTRA</title>",
    _headers: "/*\n  X-Content-Type-Options: nosniff\n",
    _redirects: "/ /backpacks/uhmwpe 302\n",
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

async function siteFingerprint(siteDir: string, worker: AssetsOnlyWorker = PUBLIC_SITE) {
  const sealed = await seal(siteDir, worker);
  if (!sealed.ok) return { ok: false as const, problems: sealed.problems };
  folders.push(sealed.bundle.dir);
  return {
    ok: true as const,
    fingerprint: bundleFingerprint(sealed.bundle),
    fileCount: sealed.bundle.manifest.length,
  };
}

describe("the sealed site's fingerprint", () => {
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
      { label: "_redirects", dir: makeSite({ _redirects: "/ /backpacks/uhmwpe 301\n" }) },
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

describe("siteSnapshot, serialization, parsing and header normalization", () => {
  const CSP_HEADERS = [
    "/*",
    "  Content-Security-Policy: default-src 'none'; script-src 'self' 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='; style-src 'sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
    "  Strict-Transport-Security: max-age=31536000; includeSubDomains",
    "  X-Content-Type-Options: nosniff",
    "/drawings/*",
    "  Cache-Control: public, max-age=86400",
    "",
  ].join("\n");

  it("records every served file with its SHA-256 (excluding _headers and _redirects), plus _headers, _redirects and config", async () => {
    const dir = makeSite({ _headers: CSP_HEADERS });
    const result = await siteSnapshot(dir);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.config).toBe(emitConfig(PUBLIC_SITE));
    expect(result.snapshot.headers).toBe(CSP_HEADERS);
    expect(result.snapshot.redirects).toBe("/ /backpacks/uhmwpe 302\n");
    expect([...result.snapshot.files.keys()]).toEqual(["fabrics/ultra.html", "index.html", "robots.txt"]);
    for (const hash of result.snapshot.files.values()) expect(hash).toMatch(/^[0-9a-f]{64}$/);

    const serialized = serializeSiteSnapshot(result.snapshot);
    expect(serialized).not.toContain("\n");
    expect(serialized).not.toContain("\r");
    const parsed = parseSiteSnapshot(serialized);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.snapshot.config).toBe(result.snapshot.config);
    expect(parsed.snapshot.headers).toBe(result.snapshot.headers);
    expect(parsed.snapshot.redirects).toBe(result.snapshot.redirects);
    expect([...parsed.snapshot.files.entries()]).toEqual([...result.snapshot.files.entries()]);
  });

  it("refuses unallowed files, symlinks and hard links through seal", async () => {
    const bad = makeSite({ "notes.txt": "not allowed" });
    const unallowed = await siteSnapshot(bad);
    expect(unallowed.ok).toBe(false);
    if (!unallowed.ok) expect(unallowed.problems.map((p) => p.rule)).toContain("no-matching-row");

    const sym = makeSite();
    symlinkSync(join(sym, "index.html"), join(sym, "about.html"));
    expect((await siteSnapshot(sym)).ok).toBe(false);
  });

  const snap = (patch: Record<string, unknown> = {}) =>
    JSON.stringify({ v: 2, config: "{}", headers: "", redirects: "", files: [["a.html", "a".repeat(64)]], ...patch });

  it.each([
    ["empty string", "", /empty/i],
    ["whitespace only", "   \n", /empty/i],
    ["old 64-hex whole-site fingerprint", `${"a".repeat(64)}\n`, /old whole-site fingerprint/i],
    ["multiline input", '{"v":2}\n{"v":2}', /malformed/i],
    ["oversized input", "x".repeat(MAX_BASE_SITE_BYTES + 1), /size limit/i],
    ["not valid JSON", "{not json}", /JSON/i],
    ["wrong version", snap({ v: 1 }), /version/i],
    [
      "missing field",
      JSON.stringify({ v: 2, config: "{}", headers: "", files: [["a.html", "a".repeat(64)]] }),
      /fields/i,
    ],
    ["extra field", snap({ extra: 1 }), /fields/i],
    ["empty config", snap({ config: "" }), /config/i],
    ["empty files list", snap({ files: [] }), /files/i],
    [
      "file listed twice",
      snap({
        files: [
          ["a.html", "a".repeat(64)],
          ["a.html", "b".repeat(64)],
        ],
      }),
      /more than once/i,
    ],
    ["a field given twice", snap({}).replace('"files":', '"files":[],"files":'), /form the producer writes/i],
    ["bad hash", snap({ files: [["a.html", "A".repeat(64)]] }), /hash/i],
    ["bad path with ..", snap({ files: [["../a.html", "a".repeat(64)]] }), /path/i],
    ["bad path leading slash", snap({ files: [["/a.html", "a".repeat(64)]] }), /path/i],
    ["control file _headers in files", snap({ files: [["_headers", "a".repeat(64)]] }), /path/i],
  ])("parseSiteSnapshot rejects %s", (_label, raw, pattern) => {
    const parsed = parseSiteSnapshot(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.reason).toMatch(pattern);
  });

  it("normalizeHeaders finds the shared policy below other headers of the /* rule", () => {
    const lower = CSP_HEADERS.replace("/*\n", "/*\n  X-Content-Type-Options: nosniff\n");
    const changed = lower.replace("sha256-BBBB", "sha256-CCCC");
    expect(changed).not.toBe(lower);
    expect(normalizeHeaders(changed)).toBe(normalizeHeaders(lower));
  });

  it("normalizeHeaders does not slow down on many blank lines before a line that almost is the policy", () => {
    const text = `/*\n${"\t\t\n".repeat(26)}\tcontent-security-policy; x`;
    const started = performance.now();
    expect(normalizeHeaders(text)).toBe(text);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it("normalizeHeaders ignores hash changes in the bag pages' own policy too", () => {
    const withBags = (hash: string) =>
      `${CSP_HEADERS}/bags/*\n  ! Content-Security-Policy\n  Content-Security-Policy: style-src 'sha256-${hash}='\n`;
    expect(normalizeHeaders(withBags("A"))).toBe(normalizeHeaders(withBags("B")));
    expect(normalizeHeaders(withBags("A"))).not.toBe(normalizeHeaders(CSP_HEADERS));
  });

  it("normalizeHeaders keeps the hashes of a policy on any other rule, and spacing", () => {
    const withRule = (hash: string) =>
      `${CSP_HEADERS}/fabrics/*\n  Content-Security-Policy: style-src 'sha256-${hash}='\n`;
    expect(normalizeHeaders(withRule("A"))).not.toBe(normalizeHeaders(withRule("B")));
    expect(normalizeHeaders(CSP_HEADERS.replace("script-src 'self'", "script-src  'self'"))).not.toBe(
      normalizeHeaders(CSP_HEADERS),
    );
  });

  it("normalizeHeaders ignores only sha256 hash changes in script-src and style-src", () => {
    const otherHashes = CSP_HEADERS.replace(
      "'sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='",
      "'sha256-CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC=' 'sha256-DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD='",
    ).replace(
      "'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='",
      "'sha256-EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE='",
    );
    expect(normalizeHeaders(otherHashes)).toBe(normalizeHeaders(CSP_HEADERS));

    const mustDiffer: [string, string][] = [
      ["all style hashes dropped", CSP_HEADERS.replace(" 'sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='", "")],
      [
        "style hash replaced with 'none'",
        CSP_HEADERS.replace("'sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='", "'none'"),
      ],
      ["'self' dropped from script-src", CSP_HEADERS.replace("script-src 'self' ", "script-src ")],
      ["'unsafe-inline' added", CSP_HEADERS.replace("style-src ", "style-src 'unsafe-inline' ")],
      ["sha256 added to img-src", CSP_HEADERS.replace("img-src 'self'", "img-src 'self' 'sha256-AAAA='")],
      ["comma CSP list added", CSP_HEADERS.replace("trusted-types 'none'", "trusted-types 'none', default-src *")],
      ["! Cache-Control removal added", `${CSP_HEADERS}/fabrics/figures/ultra-1.svg\n  ! Cache-Control\n`],
      ["encoded-path header rule added", `${CSP_HEADERS}/fabrics/figures/ultra%2D1.svg\n  Cache-Control: no-store\n`],
      ["Refresh header added", `${CSP_HEADERS}/fabrics/ultra\n  Refresh: 0; url=/about\n`],
      ["workers.dev rule added", `${CSP_HEADERS}https://:subdomain.workers.dev/*\n  X-Robots-Tag: noindex\n`],
      ["NBSP in CSP directive", CSP_HEADERS.replace("style-src 'sha256-", "style-src\u00a0'sha256-")],
    ];
    const baseline = normalizeHeaders(CSP_HEADERS);
    for (const [label, text] of mustDiffer) {
      expect(normalizeHeaders(text), label).not.toBe(baseline);
    }
  });
});

describe("site-fingerprint CLI", () => {
  const cli = fileURLToPath(new URL("../src/cli/site-fingerprint.ts", import.meta.url));

  it("prints a single-line v2 JSON base build snapshot under node for a valid built site", () => {
    const dir = makeSite();
    const res = spawnSync("node", [cli, dir], { encoding: "utf8" });
    expect(res.status).toBe(0);
    expect(res.stderr).toBe("");
    expect(res.stdout.endsWith("\n")).toBe(true);
    const parsed = parseSiteSnapshot(res.stdout);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect([...parsed.snapshot.files.keys()]).toEqual(["fabrics/ultra.html", "index.html", "robots.txt"]);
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
