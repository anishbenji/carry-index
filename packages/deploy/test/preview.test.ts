import { existsSync, readFileSync } from "node:fs";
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
    const paths = [
      "/",
      "/bags",
      "/backpacks",
      "/backpacks/uhmwpe",
      "/backpacks/nylon",
      "/backpacks/polyester",
      "/backpacks/x-pac",
      "/backpacks/canvas",
      "/backpacks/ecopak",
      "/bags/aer-city-pack-2",
      "/fabrics/ultra",
    ];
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
          if (url.pathname === "/bags/page/2") return new Response("", { status: 404 });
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
          "/bags/page/2",
          "/backpacks/page/2",
        ]);
      } else await expect(run).rejects.toThrow();
    } finally {
      site.cleanup();
    }
  },
);

test.each([
  ["to another numbered page of /bags", "/totes /bags/page/2#totes 302\n", true],
  ["back to the first page of /bags", "/totes /bags#totes 302\n", true],
  ["to another type", "/totes /bags/page/2#duffels 302\n", false],
  ["to a page 1", "/totes /bags/page/1#totes 302\n", false],
  ["to a page 0", "/totes /bags/page/0#totes 302\n", false],
  ["to a page 02", "/totes /bags/page/02#totes 302\n", false],
  ["below a numbered page", "/totes /bags/page/2/x#totes 302\n", false],
  ["to another list", "/totes /slings/page/2#totes 302\n", false],
])("main's address of a type may move %s: %s", async (_, rule, passes) => {
  const site = minimalSite({ _redirects: rule });
  try {
    const body = '<main id="backpacks"></main>';
    for (const path of ["index", "bags", "bags/page/2", "backpacks", "bags/aer-city-pack-2", "fabrics/ultra"])
      writeTree(site.root, { [`${path}.html`]: body });
    for (const id of ["uhmwpe", "nylon", "polyester", "x-pac", "canvas", "ecopak"])
      writeTree(site.root, { [`backpacks/${id}.html`]: body });
    const run = smoke(
      site.root,
      "https://example.com",
      async (url) => {
        const [path = "", target = ""] = rule.split(" ");
        if (url.pathname.startsWith(path))
          return new Response(null, { status: 302, headers: { location: target.replace("#", `${url.search}#`) } });
        if (!existsSync(join(site.root, `${url.pathname === "/" ? "index" : url.pathname}.html`)))
          return new Response(null, { status: 404 });
        const headers = new Headers({ "x-robots-tag": "noindex" });
        for (const line of MINIMAL_HEADERS.split("\n").filter((line) => line.startsWith("  ")))
          headers.set(line.slice(2, line.indexOf(":")), line.slice(line.indexOf(":") + 2));
        return new Response(body, { headers });
      },
      rule.includes("/page/") ? "/totes /bags#totes 302\n" : "/totes /bags/page/3#totes 302\n",
    );
    if (passes) expect(await run).toBe(1);
    else await expect(run).rejects.toThrow("missing short-address redirect from main");
  } finally {
    site.cleanup();
  }
});

const PASSES = ["pass", "numbered", "shrunk", "totes", "duffels", "messengers"];
test.each([
  ...PASSES,
  "missing",
  "totes-missing",
  "duffels-missing",
  "messengers-missing",
  "alias",
  "hip-alias",
  "duffels-alias",
  "messengers-alias",
  "query",
  "unrelated",
  "slash",
  "slash-status",
  "status",
  "target",
  "stale",
  "past-end",
  "page-stale",
  "page-header",
  "compare-404",
  "shrunk-past-end",
])("combined listing transition %s", async (fault) => {
  const aliases = new Map([
    ["/crossbodies", "/slings#type=crossbody"],
    ["/crossbodies/", "/slings#type=crossbody"],
    ["/hip-packs", "/slings#type=hip-pack"],
    ["/hip-packs/", "/slings#type=hip-pack"],
  ]);
  // Main still sends /totes, /duffels and /messengers to their sections; a build with the page has no such rule.
  const own = /^(totes|duffels|messengers)/.exec(fault)?.slice(1) ?? [];
  const shared = { duffels: { weekenders: "weekender" }, messengers: { briefcases: "briefcase" } }[own[0] ?? ""] ?? {};
  for (const [id, type] of Object.entries(shared))
    for (const slash of ["", "/"]) aliases.set(`/${id}${slash}`, `/${own[0]}#type=${type}`);
  const baseline = ["slings", "crossbodies", "hip-packs", ...Object.keys(shared), ...own]
    .flatMap((name) => ["", "/"].map((slash) => `/${name}${slash} /bags#${name} 302\n`))
    .join("");
  const shrunk = fault.startsWith("shrunk");
  const numbered = ["numbered", "past-end", "compare-404"].includes(fault) || fault.startsWith("page");
  // What a build writes for a list that has shrunk to one page.
  const retired = (list: string) =>
    ["", "/"]
      .map((slash) => `${list}/page/2${slash} ${list} 302\n${list}/compare${slash} ${list}#table 302\n`)
      .join("");
  const site = minimalSite({
    _redirects:
      [...aliases]
        .filter(
          ([path]) =>
            path !==
            {
              alias: "/crossbodies/",
              "hip-alias": "/hip-packs/",
              "duffels-alias": "/weekenders/",
              "messengers-alias": "/briefcases/",
            }[fault],
        )
        .map(([path, target]) => `${path} ${target} 302\n`)
        .join("") + (shrunk ? retired("/slings") : ""),
  });
  try {
    const body = '<main id="backpacks"></main>';
    for (const path of [
      "index",
      "bags",
      "backpacks",
      "backpacks/uhmwpe",
      "backpacks/nylon",
      "backpacks/polyester",
      "backpacks/x-pac",
      "backpacks/canvas",
      "backpacks/ecopak",
      "bags/aer-city-pack-2",
      "fabrics/ultra",
      ...(fault === "missing" ? [] : ["slings"]),
      ...(fault.endsWith("-missing") ? [] : own),
      ...(numbered ? ["slings/page/2", "slings/compare"] : []),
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
        const [list, type] = aliases.get(url.pathname)?.split("#type=") ?? [];
        if (list)
          return new Response(null, {
            status: fault === "status" ? 301 : 302,
            headers: {
              location: `${list}${fault === "query" ? "" : url.search}#type=${fault === "target" ? "sling" : type}`,
            },
          });
        const [, paged = "", page] = /^(\/slings)\/(page\/2|compare)\/?$/.exec(url.pathname) ?? [];
        if (shrunk && paged)
          return new Response(null, {
            status: 302,
            headers: { location: `${paged}${url.search}${page === "compare" ? "#table" : ""}` },
          });
        if (fault === "compare-404" && page === "compare") return new Response(body, { status: 404 });
        if (fault.endsWith("past-end") && url.pathname === "/slings/page/3") return new Response(null);
        if (!existsSync(join(site.root, `${url.pathname === "/" ? "index" : url.pathname}.html`)))
          return new Response(null, { status: 404 });
        const headers = new Headers({ "x-robots-tag": "noindex" });
        for (const line of MINIMAL_HEADERS.split("\n").filter((line) => line.startsWith("  ")))
          headers.set(line.slice(2, line.indexOf(":")), line.slice(line.indexOf(":") + 2));
        if (fault === "page-header" && page) headers.delete("x-robots-tag");
        const stale = { stale: "/slings", "page-stale": "/slings/page/2" }[fault] === url.pathname;
        return new Response(stale ? "old" : body, { headers });
      },
      baseline + (fault === "unrelated" ? "/other /bags#other 302\n" : ""),
    );
    if (PASSES.includes(fault)) expect(await run).toBe(aliases.size + (shrunk ? 4 : 0));
    else await expect(run).rejects.toThrow();
  } finally {
    site.cleanup();
  }
});

const both = (rule: (slash: string) => string) => rule("") + rule("/");
const OLD_PAGE = both((slash) => `/messengers${slash} /bags/page/2#messengers 302\n`);
const OLD_SHARED = both((slash) => `/briefcases${slash} /bags/page/2#briefcases 302\n`);
const NEW_SHARED = both((slash) => `/briefcases${slash} /messengers#type=briefcase 302\n`);
test.each([
  ["no page and the old redirects", false, OLD_PAGE + OLD_SHARED, undefined],
  ["the page and its redirects", true, NEW_SHARED, undefined],
  ["no page and no redirects", false, "", "missing short-address redirect from main"],
  ["no page and one old redirect missing", false, OLD_PAGE, "missing short-address redirect from main"],
  ["no page and the new redirects", false, OLD_PAGE + NEW_SHARED, "missing combined listing"],
  ["the page and the old redirects", true, OLD_PAGE + OLD_SHARED, "invalid combined listing redirects"],
  ["the page hidden by its old redirect", true, OLD_PAGE + NEW_SHARED, "invalid combined listing redirects"],
  ["the page and the shared type's old redirect", true, OLD_SHARED, "invalid combined listing redirects"],
  ["the page and no redirects", true, "", "invalid combined listing redirects"],
  [
    "the page and one slash without a redirect",
    true,
    "/briefcases /messengers#type=briefcase 302\n",
    "invalid combined listing redirects",
  ],
  [
    "the page and a wrong target",
    true,
    NEW_SHARED.replaceAll("type=briefcase", "type=messenger"),
    "invalid combined listing redirects",
  ],
] as const)("a site with %s, while main still has the old redirects", async (_, page, rules, problem) => {
  const site = minimalSite({ _redirects: rules });
  try {
    const body = '<main id="backpacks"></main>';
    const fabrics = ["uhmwpe", "nylon", "polyester", "x-pac", "canvas", "ecopak"].map((id) => `backpacks/${id}`);
    const pages = ["index", "bags", "bags/page/2", "backpacks", ...fabrics, "bags/aer-city-pack-2", "fabrics/ultra"];
    for (const path of [...pages, ...(page ? ["messengers"] : [])]) writeTree(site.root, { [`${path}.html`]: body });
    const targets = new Map(rules.split("\n").map((rule) => rule.split(" ") as [string, string]));
    const run = smoke(
      site.root,
      "https://example.com",
      async (url) => {
        const target = targets.get(url.pathname);
        if (target)
          return new Response(null, { status: 302, headers: { location: target.replace("#", `${url.search}#`) } });
        if (!existsSync(join(site.root, `${url.pathname === "/" ? "index" : url.pathname}.html`)))
          return new Response(null, { status: 404 });
        const headers = new Headers({ "x-robots-tag": "noindex" });
        for (const line of MINIMAL_HEADERS.split("\n").filter((line) => line.startsWith("  ")))
          headers.set(line.slice(2, line.indexOf(":")), line.slice(line.indexOf(":") + 2));
        return new Response(body, { headers });
      },
      OLD_PAGE + OLD_SHARED,
    );
    if (problem) await expect(run).rejects.toThrow(problem);
    else expect(await run).toBe(page ? 2 : 4);
  } finally {
    site.cleanup();
  }
});

test.each([
  ["passes with two pages", 2, true, {}],
  ["passes with one page", 1, true, {}],
  ["passes once a page is gone and its address forwards", 1, true, { forwards: true }],
  ["refuses an answer past the last page", 2, false, { answers: 3 }],
  ["refuses an answer past a forwarded page", 1, false, { forwards: true, answers: 3 }],
  ["refuses a numbered page that is not this build's", 2, false, { stale: true }],
] as const)("a fabric's makers' page %s", async (_, count, passes, fault) => {
  const {
    forwards = false,
    answers = 0,
    stale = false,
  } = fault as {
    forwards?: boolean;
    answers?: number;
    stale?: boolean;
  };
  const makers = "/fabrics/example-makers";
  const gone = ["", "/"].map((slash) => `${makers}/page/2${slash} ${makers} 302\n`).join("");
  const site = minimalSite({ _redirects: forwards ? gone : "" });
  try {
    const body = '<main id="backpacks"></main>';
    const fabrics = ["uhmwpe", "nylon", "polyester", "x-pac", "canvas", "ecopak"].map((id) => `backpacks/${id}`);
    const numbered = Array.from({ length: count - 1 }, (_, i) => `${makers.slice(1)}/page/${i + 2}`);
    for (const path of ["index", "bags", "backpacks", ...fabrics, "bags/aer-city-pack-2", "fabrics/ultra"])
      writeTree(site.root, { [`${path}.html`]: body });
    for (const path of [makers.slice(1), ...numbered]) writeTree(site.root, { [`${path}.html`]: body });
    const seen: string[] = [];
    const run = smoke(
      site.root,
      "https://example.com",
      async (url) => {
        seen.push(url.pathname);
        if (url.pathname === `${makers}/page/${answers}`) return new Response(null);
        if (forwards && url.pathname.startsWith(`${makers}/page/2`))
          return new Response(null, { status: 302, headers: { location: `${makers}${url.search}` } });
        if (!existsSync(join(site.root, `${url.pathname === "/" ? "index" : url.pathname}.html`)))
          return new Response(null, { status: 404 });
        const headers = new Headers({ "x-robots-tag": "noindex" });
        for (const line of MINIMAL_HEADERS.split("\n").filter((line) => line.startsWith("  ")))
          headers.set(line.slice(2, line.indexOf(":")), line.slice(line.indexOf(":") + 2));
        return new Response(stale && url.pathname.includes("/page/") ? "old" : body, { headers });
      },
      "",
    );
    if (!passes) return await expect(run).rejects.toThrow();
    expect(await run).toBe(forwards ? 2 : 0);
    expect(seen.at(-1)).toBe(`${makers}/page/${forwards ? 3 : count + 1}`);
  } finally {
    site.cleanup();
  }
});

test.each([
  ["/fabrics/example-makers/page/2", "/fabrics/example-makers"],
  ["/bags/page/2", "/bags"],
  ["/backpacks/page/2", "/backpacks"],
  ["/backpacks/compare", "/backpacks"],
])("main's redirect from %s may go only once this build has that page", async (from, to) => {
  const body = '<main id="backpacks"></main>';
  const fabrics = ["uhmwpe", "nylon", "polyester", "x-pac", "canvas", "ecopak"].map((id) => `backpacks/${id}`);
  const pages = ["index", "bags", "backpacks", ...fabrics, "bags/aer-city-pack-2", "fabrics/ultra", to.slice(1)];
  const slashed = (url: URL) => ({ status: 307, headers: { location: `${url.pathname.slice(0, -1)}${url.search}` } });
  const run = async (more: string[], slash: (url: URL) => ResponseInit = slashed) => {
    const site = minimalSite({ _redirects: "" });
    try {
      for (const path of [...pages, ...more]) writeTree(site.root, { [`${path}.html`]: body });
      return await smoke(
        site.root,
        "https://example.com",
        async (url) => {
          if (url.pathname === `${from}/`) return new Response(null, slash(url));
          if (!existsSync(join(site.root, `${url.pathname === "/" ? "index" : url.pathname}.html`)))
            return new Response(null, { status: 404 });
          const headers = new Headers({ "x-robots-tag": "noindex" });
          for (const line of MINIMAL_HEADERS.split("\n").filter((line) => line.startsWith("  ")))
            headers.set(line.slice(2, line.indexOf(":")), line.slice(line.indexOf(":") + 2));
          return new Response(body, { headers });
        },
        both((slash) => `${from}${slash} ${to} 302\n`),
      );
    } finally {
      site.cleanup();
    }
  };
  // The old address with a slash must still lead to the page, query and all.
  expect(await run([from.slice(1)])).toBe(1);
  for (const slash of [
    () => ({ status: 404 }),
    () => ({ status: 200 }),
    () => ({ status: 307, headers: { location: from } }),
    ({ search }: URL) => ({ status: 307, headers: { location: `${to}${search}` } }),
  ])
    await expect(run([from.slice(1)], slash)).rejects.toThrow("redirect 1 failed");
  await expect(run([])).rejects.toThrow("missing short-address redirect from main");
  // Another page of the same list does not stand in for it.
  await expect(run([`${to.slice(1)}/page/3`])).rejects.toThrow("missing short-address redirect from main");
});
