// @vitest-environment node
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { assembleSite, sitePages } from "../build/site.ts";
import { loadRenderer } from "../build/static-site.ts";
import { CATALOGUE } from "./fixtures.ts";

const app = fileURLToPath(new URL("../", import.meta.url));
const HEADERS = "/*\n  Content-Security-Policy: default-src 'none'\n";

describe("loadRenderer", () => {
  it("renders with Solid's production builds, never a development build (N6)", async () => {
    const { render, files } = await loadRenderer(app);
    expect(files.filter((file) => /\/dist\/dev\/|\.dev\.m?js$/.test(file))).toEqual([]);
    expect(render({ kind: "notFound" })).toContain("<h1>Page not found</h1>");
  }, 30_000);
});

describe("an empty section", () => {
  it("still builds every bag page, and the listing shows its empty state", async () => {
    const { render } = await loadRenderer(app);
    const catalogue = { models: CATALOGUE.models, listing: [] };
    const site = assembleSite({ pages: sitePages(catalogue), renderBody: render, css: "p{}", headers: HEADERS });
    expect(site.files.get("uhmwpe-backpacks.html")).toContain("No backpacks are listed in this section yet.");
    for (const model of CATALOGUE.models) expect(site.files.has(`bags/${model.slug}.html`), model.slug).toBe(true);
  }, 30_000);
});
