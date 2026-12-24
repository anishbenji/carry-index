import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { headerValues } from "../../../packages/deploy/src/headers.ts";
import { checkServedPolicy, cspPolicy, sha256, withCsp } from "../build/csp.ts";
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
  const assembled = (headers: string) =>
    assembleSite({
      pages,
      renderBody: (page) => (page.kind === "bag" ? '<main class="card"><i data-i></i></main>' : "<main></main>"),
      css: "p{}",
      bagCss: "p{}.card{}",
      listingCss: "p{}.card{}.chart{}",
      inlineScript: "full()",
      themeScript: "theme()",
      headers,
    });
  const site = assembled(PUBLIC_HEADERS);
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

  // In lower case, which `withCsp` does not count as the site's own line but the host reads as the same header.
  const POLICY = "content-security-policy: default-src 'none'";
  it.each([
    ["joins a second policy to the site's", PUBLIC_HEADERS.replace("/*\n", `/*\n  ${POLICY}\n`), "/"],
    ["adds a policy at the home page", `${PUBLIC_HEADERS}\n/\n  ${POLICY}\n`, "/"],
    ["leaves the home page none", `${PUBLIC_HEADERS}\n/\n  ! content-security-policy\n`, "/"],
    ["adds a policy at an unknown address", `${PUBLIC_HEADERS}\n/no-such*\n  ${POLICY}\n`, "/no-such-page"],
  ])("fails the build when a rule %s", (_name, source, address) => {
    expect(source).not.toBe(PUBLIC_HEADERS);
    expect(() => assembled(source)).toThrow(`${address} would not be served exactly the one policy built for it`);
  });

  it("allows the not-found page's own style and script at an unknown bag address", () => {
    expect(bagPolicy).toContain(styleOf("404.html"));
    expect(bagPolicy).toContain(sha256("theme()"));
  });
});

describe("checkServedPolicy", () => {
  const html = "<script>a()</script><style>a{}</style>";
  const [script, style] = [sha256("a()"), sha256("a{}")];
  const good = cspPolicy({ scripts: [script], styles: [style] });
  const check = (served: string[], expected = good, page = html) => checkServedPolicy("/a", page, served, expected);

  it("passes one policy that allows each inline script and style where it applies", () => {
    expect(() => check([good])).not.toThrow();
  });

  it.each([
    ["a second policy", [good, good], html],
    ["a second policy joined with a comma", [`${good}, ${good}`], html],
    ["another section's policy", [cspPolicy({ scripts: [script], styles: [style, script] })], html],
    ["no policy", [], html],
    ["no policy on a page with no inline code", [], "<p>a</p>"],
  ])("throws on %s", (_name, served, page) => {
    expect(() => check(served, good, page)).toThrow("/a would not be served exactly the one policy built for it");
  });

  it("throws on a hash in the wrong directive", () => {
    const swapped = cspPolicy({ scripts: [style], styles: [script] });
    expect(() => check([swapped], swapped)).toThrow("/a: script-src does not allow inline code it holds");
    const noStyle = cspPolicy({ scripts: [script, style], styles: [] });
    expect(() => check([noStyle], noStyle)).toThrow("/a: style-src does not allow inline code it holds");
  });
});
