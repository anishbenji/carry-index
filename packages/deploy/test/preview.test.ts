import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { main } from "../src/cli.ts";
import { smoke } from "../src/preview-smoke.ts";
import { PUBLIC_SITE } from "../src/workers.ts";
import { ENV, fakeCloudflare, SCRIPT, UPLOADED } from "./fake-cloudflare.ts";
import { fakeIo } from "./gate-io.ts";
import { builtSite, MINIMAL_HEADERS, minimalSite, writeTree } from "./helpers.ts";

test.each([true, false])("preview gate uses only its own Worker, workers.dev enabled=%s", async (enabled) => {
  const site = builtSite();
  const cf = fakeCloudflare({ subdomain: { enabled, previews_enabled: false } });
  const configs: unknown[] = [];
  const fake = fakeIo({
    env: ENV,
    fetch: (url, init) => cf.fetch(url.replace(`${SCRIPT}-preview/`, `${SCRIPT}/`), init),
    spawn: (req) => {
      configs.push(JSON.parse(readFileSync(join(req.cwd, "wrangler.jsonc"), "utf8")));
      return cf.spawn(req);
    },
  });
  try {
    expect(await main(["preview", site.root], fake.io)).toBe(enabled ? 0 : 1);
    expect(cf.commands).toEqual(enabled ? ["dry-run", "upload", `promote ${UPLOADED}@100%`] : ["dry-run"]);
    expect(fake.fetched.length).toBeGreaterThan(0);
    for (const url of fake.fetched) expect(url.startsWith(`${SCRIPT}-preview/`)).toBe(true);
    for (const request of fake.spawned) expect(request.argv).toContain(join(request.cwd, "wrangler.jsonc"));
    for (const config of configs)
      expect(config).toEqual({ ...PUBLIC_SITE, name: "carry-journal-preview", preview_urls: false });
  } finally {
    site.cleanup();
  }
});

test("a modified PR page fails the graph check before any Wrangler or API call", async () => {
  const site = builtSite();
  try {
    writeTree(site.root, { "index.html": readFileSync(join(site.root, "404.html")) });
    const fake = fakeIo({ env: ENV });
    expect(await main(["preview", site.root], fake.io)).toBe(1);
    expect(fake.lines.join(" ")).toContain("build-graph check failed");
    expect(fake.spawned).toEqual([]);
    expect(fake.fetched).toEqual([]);
  } finally {
    site.cleanup();
  }
});

test.each(["pass", "header", "noindex", "stale", "fragment", "query", "location", "404"])(
  "preview smoke %s",
  async (fault) => {
    const body = fault === "fragment" ? "<main></main>" : '<main id="backpacks"></main>';
    const site = minimalSite({ _redirects: "/packs /bags#backpacks 302\n/packs/ /bags#backpacks 302\n" });
    const paths = ["/", "/bags", "/backpacks", "/backpacks/uhmwpe", "/bags/aer-city-pack-2", "/fabrics/ultra"];
    const seen: string[] = [];
    for (const path of paths) writeTree(site.root, { [path === "/" ? "index.html" : `${path.slice(1)}.html`]: body });
    try {
      const run = smoke(site.root, "https://example.com", async (url) => {
        seen.push(url.pathname);
        if (url.pathname.startsWith("/packs")) {
          const query = fault === "query" ? "" : url.search;
          const hash = fault === "location" && url.pathname === "/packs/" ? "" : "#backpacks";
          return new Response(null, { status: 302, headers: { location: `/bags${query}${hash}` } });
        }
        if (url.pathname === "/backpacks/page/2") return new Response("", { status: fault === "404" ? 200 : 404 });
        const headers = new Headers();
        for (const line of MINIMAL_HEADERS.split("\n").filter((line) => line.startsWith("  "))) {
          headers.set(line.slice(2, line.indexOf(":")), line.slice(line.indexOf(":") + 2));
        }
        if (fault === "header") headers.append("referrer-policy", "no-referrer");
        if (fault !== "noindex") headers.set("x-robots-tag", "noindex");
        return new Response(fault === "stale" ? "old" : body, { headers });
      });
      if (fault === "pass") {
        expect(await run).toBe(2);
        expect(seen).toEqual([...paths, "/packs", "/packs/", "/backpacks/page/2"]);
      } else await expect(run).rejects.toThrow();
    } finally {
      site.cleanup();
    }
  },
);
