// @vitest-environment node
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { checkHeaders } from "../../../packages/deploy/src/headers.ts";
import { cspPolicy, hasExternalScripts } from "../build/csp.ts";
import { assembleSite, documentHtml, sitePages } from "../build/site.ts";
import { staticSite } from "../build/static-site.ts";
import type { StaticPage } from "../src/render.tsx";
import { BOOT_SCRIPT } from "../src/scripts/boot.ts";
import { CATALOGUE } from "./fixtures.ts";

const hash = (text: string) => `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;
const fakeRender = (page: StaticPage) => `<main>${page.kind}</main>`;
const HEADERS = [
  "/*",
  "  Content-Security-Policy: default-src 'none'",
  "  Strict-Transport-Security: max-age=31536000; includeSubDomains",
  "  X-Content-Type-Options: nosniff",
  "  Referrer-Policy: strict-origin-when-cross-origin",
  "  Permissions-Policy: camera=()",
  "  Cross-Origin-Opener-Policy: same-origin",
  "  Cross-Origin-Resource-Policy: same-origin",
  "",
].join("\n");

const app = fileURLToPath(new URL("../", import.meta.url));
const repo = fileURLToPath(new URL("../../../", import.meta.url));
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("CSP and documentHtml script support", () => {
  it("adds 'self' to script-src only when selfScripts is set", () => {
    expect(cspPolicy({ scripts: ["'sha256-a='"], styles: ["'sha256-b='"], selfScripts: true })).toContain(
      "script-src 'self' 'sha256-a='",
    );
    expect(hasExternalScripts('<script type="module" src="/assets/controls-AbCdEf12.js"></script>')).toBe(true);
    expect(hasExternalScripts('<script data-src="x">go()</script>')).toBe(false);
  });

  it("embeds the inline boot snippet and hashed module script in <head> and rejects unsafe inputs", () => {
    const html = documentHtml({
      title: "Test",
      description: "Desc",
      body: "<main>ok</main>",
      css: "p{}",
      inlineScript: BOOT_SCRIPT,
      scriptSrc: "/assets/controls-AbCdEf12.js",
    });
    expect(html).toContain(`<script>${BOOT_SCRIPT}</script><style>p{}</style>`);
    expect(html).toContain('<script type="module" src="/assets/controls-AbCdEf12.js"></script>');

    expect(() =>
      documentHtml({ title: "t", description: "d", body: "", css: "", inlineScript: "x()</script>" }),
    ).toThrow(/script/);
    expect(() =>
      documentHtml({ title: "t", description: "d", body: "", css: "", inlineScript: "a".repeat(1000) }),
    ).toThrow(/1 KB/);
    expect(() =>
      documentHtml({ title: "t", description: "d", body: "", css: "", scriptSrc: "https://example.com/a.js" }),
    ).toThrow(/hashed/);
  });

  it("assembles a site with inline boot snippet and 'self' module script whose _headers passes deploy checkHeaders", () => {
    const site = assembleSite({
      pages: sitePages(CATALOGUE),
      renderBody: fakeRender,
      css: "p{}",
      headers: HEADERS,
      inlineScript: BOOT_SCRIPT,
      scriptSrc: "/assets/controls-AbCdEf12.js",
    });
    expect(site.policy).toContain(`script-src 'self' ${hash(BOOT_SCRIPT)}`);
    expect(site.policy).toContain(`style-src ${hash("p{}")}`);
    const tmp = mkdtempSync(join(tmpdir(), "cj-scripts-csp-"));
    dirs.push(tmp);
    const headersText = site.files.get("_headers") ?? "";
    writeFileSync(join(tmp, "_headers"), headersText, "utf8");
    expect(checkHeaders(tmp, { requireFile: true })).toEqual([]);
  });
});

describe("staticSite allow-listed script chunks", () => {
  type Hook = (this: unknown, ...args: unknown[]) => unknown;
  type Bundle = Record<string, { type: "asset"; fileName: string; source: string } | { type: "chunk"; code: string }>;

  it("keeps allow-listed hashed script chunks and refuses unexpected chunks", async () => {
    const out = mkdtempSync(join(tmpdir(), "cj-static-scripts-"));
    dirs.push(out);
    const plugin = staticSite({
      root: app,
      exporter: `${repo}packages/pipeline/src/cli/export.ts`,
      headers: `${app}public/_headers`,
      allowedScripts: ["controls", "listing"],
    });
    const emitted: string[] = [];
    const context = {
      addWatchFile() {},
      emitFile(file: { fileName: string }) {
        emitted.push(file.fileName);
      },
      error(message: string): never {
        throw new Error(message);
      },
    };
    (plugin.configResolved as Hook).call(context, { root: app, build: { outDir: join(out, "client") } });
    await (plugin.buildStart as Hook).call(context);
    const generate = (bundle: Bundle) => (plugin.generateBundle as Hook).call(context, {}, bundle);

    const sheet = { type: "asset" as const, fileName: "assets/styles-AbCdEf12.css", source: "p{margin:0}" };
    const goodBundle: Bundle = {
      [sheet.fileName]: sheet,
      "assets/styles-AbCdEf12.js": { type: "chunk", code: "" },
      "assets/controls-AbCdEf12.js": { type: "chunk", code: "console.log(1);" },
      "assets/listing-12345678.js": { type: "chunk", code: "console.log(2);" },
    };
    generate(goodBundle);
    expect(Object.keys(goodBundle).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual([
      "assets/controls-AbCdEf12.js",
      "assets/listing-12345678.js",
    ]);

    const badBundle: Bundle = {
      [sheet.fileName]: sheet,
      "assets/unknown-AbCdEf12.js": { type: "chunk", code: "bad();" },
    };
    expect(() => generate(badBundle)).toThrow(/ships no script/);
  }, 30_000);
});
