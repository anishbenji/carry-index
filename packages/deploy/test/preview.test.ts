import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { main } from "../src/cli.ts";
import { smoke } from "../src/preview-smoke.ts";
import { ENV, fakeCloudflare, SCRIPT, UPLOADED } from "./fake-cloudflare.ts";
import { fakeIo } from "./gate-io.ts";
import { builtSite, MINIMAL_HEADERS, minimalSite, writeTree } from "./helpers.ts";

const previewHeaders = `${MINIMAL_HEADERS}https://:version.:subdomain.workers.dev/*\n  X-Robots-Tag: noindex\n`;
const previewEnv = { ...ENV, PREVIEW_SUBDOMAIN: "example" };

test.each([
  MINIMAL_HEADERS,
  previewHeaders.replace("noindex", "no-index"),
  previewHeaders.replace("workers.dev", "workers.com"),
  `${previewHeaders}/fabrics/ultra\n  X-Robots-Tag: index\n`,
  `${previewHeaders}https://carry-journal-preview.example.workers.dev/bags\n  ! X-Robots-Tag\n`,
])("preview refuses absent or inexact noindex before Wrangler (%#)", async (_headers) => {
  const site = builtSite({ _headers });
  try {
    const fake = fakeIo({ env: previewEnv });
    expect(await main(["preview", site.root], fake.io)).toBe(1);
    expect(fake.spawned).toEqual([]);
    expect(fake.fetched).toEqual([]);
    expect(fake.lines.join(" ")).toContain("noindex");
  } finally {
    site.cleanup();
  }
});

test.each([true, false])("preview gate uses only its own Worker, workers.dev enabled=%s", async (enabled) => {
  const site = builtSite({ _headers: previewHeaders });
  const cf = fakeCloudflare({ subdomain: { enabled, previews_enabled: false } });
  const configs: unknown[] = [];
  const fake = fakeIo({
    env: previewEnv,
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
      expect(config).toEqual({
        name: "carry-journal-preview",
        compatibility_date: "2026-11-01",
        assets: { directory: "./site", html_handling: "drop-trailing-slash", not_found_handling: "404-page" },
        workers_dev: true,
        preview_urls: false,
      });
  } finally {
    site.cleanup();
  }
});

test("a modified PR page fails the graph check before any Wrangler or API call", async () => {
  const site = builtSite({ _headers: previewHeaders });
  try {
    writeTree(site.root, { "index.html": readFileSync(join(site.root, "404.html")) });
    const fake = fakeIo({ env: previewEnv });
    expect(await main(["preview", site.root], fake.io)).toBe(1);
    expect(fake.lines.join(" ")).toContain("build-graph check failed");
    expect(fake.spawned).toEqual([]);
    expect(fake.fetched).toEqual([]);
  } finally {
    site.cleanup();
  }
});

test.each(["pass", "header", "noindex", "stale", "fragment", "query", "location", "404", "missing rule"])(
  "preview smoke %s",
  async (fault) => {
    const body = fault === "fragment" ? "<main></main>" : '<main id="backpacks"></main>';
    const site = minimalSite({
      _redirects:
        "/packs /bags#backpacks 302\n/packs/ /bags#backpacks 302\n/uhmwpe-backpacks /backpacks/uhmwpe 301\n/uhmwpe-backpacks/ /backpacks/uhmwpe 301\n",
    });
    const paths = ["/", "/bags", "/backpacks", "/backpacks/uhmwpe", "/bags/aer-city-pack-2", "/fabrics/ultra"];
    const seen: string[] = [];
    for (const path of paths) writeTree(site.root, { [path === "/" ? "index.html" : `${path.slice(1)}.html`]: body });
    try {
      const run = smoke(
        site.root,
        "https://example.com",
        async (url) => {
          seen.push(url.pathname);
          if (url.pathname.startsWith("/uhmwpe-backpacks")) {
            expect(url.search).toBe("?preview=1&check=2");
            return new Response(null, { status: 301, headers: { location: `/backpacks/uhmwpe${url.search}` } });
          }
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
        },
        fault === "missing rule" ? "/packs /bags#backpacks 302\n/another /bags 302\n" : "/packs /bags#backpacks 302\n",
      );
      if (fault === "pass") {
        expect(await run).toBe(4);
        expect(seen).toEqual([
          ...paths,
          "/packs",
          "/packs/",
          "/uhmwpe-backpacks",
          "/uhmwpe-backpacks/",
          "/backpacks/page/2",
        ]);
      } else await expect(run).rejects.toThrow();
    } finally {
      site.cleanup();
    }
  },
);

test.each([
  "pass",
  "missing",
  "alias",
  "query",
  "unrelated",
  "slash",
  "slash-status",
  "status",
  "target",
  "stale",
  "numbered",
  "past-end",
])("combined listing transition %s", async (fault) => {
  const aliases = ["/crossbodies", "/crossbodies/"];
  const baseline = ["slings", "crossbodies"]
    .flatMap((name) => ["", "/"].map((slash) => `/${name}${slash} /bags#${name} 302\n`))
    .join("");
  const site = minimalSite({
    _redirects: aliases
      .slice(0, fault === "alias" ? 1 : 2)
      .map((path) => `${path} /slings#type=crossbody 302\n`)
      .join(""),
  });
  try {
    const body = '<main id="backpacks"></main>';
    for (const path of [
      "index",
      "bags",
      "backpacks",
      "backpacks/uhmwpe",
      "bags/aer-city-pack-2",
      "fabrics/ultra",
      ...(fault === "missing" ? [] : ["slings"]),
      ...(["numbered", "past-end"].includes(fault) ? ["slings/page/2", "slings/compare"] : []),
    ])
      writeTree(site.root, { [`${path}.html`]: body });
    const run = smoke(
      site.root,
      "https://example.com",
      async (url) => {
        if (url.pathname === "/slings/")
          return new Response(null, {
            status: fault === "slash-status" ? 308 : 307,
            headers: { location: `/slings${fault === "slash" ? "" : url.search}` },
          });
        if (aliases.includes(url.pathname))
          return new Response(null, {
            status: fault === "status" ? 301 : 302,
            headers: {
              location: `/slings${fault === "query" ? "" : url.search}#type=${fault === "target" ? "sling" : "crossbody"}`,
            },
          });
        if (url.pathname === "/backpacks/page/2") return new Response(null, { status: 404 });
        if (url.pathname === "/slings/page/3") return new Response(null, { status: fault === "past-end" ? 200 : 404 });
        const headers = new Headers({ "x-robots-tag": "noindex" });
        for (const line of MINIMAL_HEADERS.split("\n").filter((line) => line.startsWith("  ")))
          headers.set(line.slice(2, line.indexOf(":")), line.slice(line.indexOf(":") + 2));
        return new Response(fault === "stale" && url.pathname === "/slings" ? "old" : body, { headers });
      },
      baseline + (fault === "unrelated" ? "/other /bags#other 302\n" : ""),
    );
    if (["pass", "numbered"].includes(fault)) expect(await run).toBe(2);
    else await expect(run).rejects.toThrow();
  } finally {
    site.cleanup();
  }
});
