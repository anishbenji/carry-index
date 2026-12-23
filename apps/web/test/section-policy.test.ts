import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { headerValues } from "../../../packages/deploy/src/headers.ts";
import { cspPolicy, sha256, withCsp } from "../build/csp.ts";
import { assembleSite, sitePages } from "../build/site.ts";
import { CATALOGUE } from "./fixtures.ts";

const PUBLIC_HEADERS = readFileSync(join(import.meta.dirname, "../public/_headers"), "utf8");
const policiesAt = (headers: string, path: string) =>
  headerValues(headers, `https://example.com${path}`, "content-security-policy");

describe("the policy of files that are not pages", () => {
  const FILES = [
    "/apple-touch-icon.png",
    "/assets/a-12345678.css",
    "/assets/a-12345678.js",
    "/assets/a-12345678.json",
    "/assets/a-12345678.woff2",
    "/drawings/a/sketch/a.svg",
    "/fabrics/a.svg",
    "/favicon.ico",
    "/favicon.svg",
    "/robots.txt",
    "/sitemap.xml",
    "/.well-known/security.txt",
  ];

  it("is one fixed policy that allows nothing, whatever the pages' hashes", () => {
    const built = (style: string) =>
      withCsp(PUBLIC_HEADERS, cspPolicy({ scripts: [], styles: [sha256(style)], selfFonts: true }), new Map());
    for (const path of FILES) {
      const policies = policiesAt(built("a{}"), path);
      expect(policies, path).toEqual([
        "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; " +
          "require-trusted-types-for 'script'; trusted-types 'none'",
      ]);
      expect(policiesAt(built("b{}"), path), path).toEqual(policies);
    }
  });
});

describe("withCsp with a section", () => {
  it("replaces the site's policy at the section's addresses only", () => {
    const text = withCsp(
      "/*\n  Content-Security-Policy: x\n",
      "default-src 'none'",
      new Map([["/bags/*", "img-src 'self'"]]),
    );
    expect(policiesAt(text, "/bags/a")).toEqual(["img-src 'self'"]);
    expect(policiesAt(text, "/bags")).toEqual(["default-src 'none'"]);
    expect(policiesAt(text, "/about")).toEqual(["default-src 'none'"]);
  });
});

describe("assembleSite's policies", () => {
  const pages = sitePages(CATALOGUE);
  const site = assembleSite({
    pages,
    renderBody: (page) => (page.kind === "bag" ? '<main class="card"><i data-i></i></main>' : "<main></main>"),
    css: "p{}",
    bagCss: "p{}.card{}",
    listingCss: "p{}.card{}.chart{}",
    inlineScript: "full()",
    themeScript: "theme()",
    headers: PUBLIC_HEADERS,
  });
  const headers = site.files.get("_headers") ?? "";
  const styleOf = (file: string) =>
    sha256(/<style>([\s\S]*?)<\/style>/.exec(site.files.get(file) ?? "")?.[1] ?? "missing");
  const bag = pages.find(({ page }) => page.kind === "bag")?.file ?? "missing";
  const [rootPolicy = "", ...rest] = policiesAt(headers, "/about");
  const [bagPolicy = "", ...bagRest] = policiesAt(headers, `/${bag.replace(".html", "")}`);

  it("gives every address one policy", () => {
    expect(rest).toEqual([]);
    expect(bagRest).toEqual([]);
  });

  it("allows bag stylesheets on bag pages only, and the listing's nowhere on them", () => {
    expect(bagPolicy).toContain(styleOf(bag));
    expect(rootPolicy).not.toContain(styleOf(bag));
    expect(rootPolicy).toContain(styleOf("backpacks.html"));
    expect(bagPolicy).not.toContain(styleOf("backpacks.html"));
  });

  it("allows the not-found page's own style and script at an unknown bag address", () => {
    expect(bagPolicy).toContain(styleOf("404.html"));
    expect(bagPolicy).toContain(sha256("theme()"));
  });
});
