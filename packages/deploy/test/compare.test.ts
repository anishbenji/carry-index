/**
 * The gate's `compare` command (task 118, the ADR-0049 amendment): whether the live site already is this build. It only
 * reads, and its one effect is the step output `same=true`, the only value that skips the deploy step. Every doubt (a
 * difference, a failed, slow or malformed read, a deployment that moves during the check) leaves the output unset and
 * exits 0, so the deploy step runs as before. Wrangler and the API are the shared fake in `fake-cloudflare.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { Fetch } from "../src/check3.ts";
import { withTimeout } from "../src/check3.ts";
import { main } from "../src/cli.ts";
import { deployTag, siteFingerprintFromManifest } from "../src/seal.ts";
import type { AssetsOnlyWorker } from "../src/workers.ts";
import { emitConfig, PUBLIC_SITE } from "../src/workers.ts";
import type { FakeCloudflareOptions, FakeState, Reply } from "./fake-cloudflare.ts";
import { D1, ENV, fakeCloudflare, PREVIOUS, SCRIPT, TOKEN, UPLOADED } from "./fake-cloudflare.ts";
import { captureConsole, fakeIo } from "./gate-io.ts";
import type { TempDir } from "./helpers.ts";
import { builtSite, MINIMAL_HEADERS, MINIMAL_PAGE, sealedTag, tempDir, writeGraphReport } from "./helpers.ts";

const temps: TempDir[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) t.cleanup();
});

const OTHER = "77777777-8888-4999-8aaa-bbbbbbbbbbbb";
const PAGE = MINIMAL_PAGE;

interface CompareOptions extends FakeCloudflareOptions {
  /** The site this run built; by default the one that is live. */
  files?: Record<string, string>;
  /** The Wrangler version that uploaded the live version; the gate's own by default. */
  liveWrangler?: string;
  env?: Record<string, string | undefined>;
  /** Wraps the fake's fetch (a reply that never comes). */
  wrapFetch?: (fetch: Fetch) => Fetch;
  /** Changes the built folder after its report was written. */
  tamper?: (siteDir: string) => void;
}

/** Runs `compare` on a build while the version live is `builtSite({ "about.html": … })`, tagged as the gate tags it. */
async function compare(options: CompareOptions = {}) {
  const liveSite = builtSite({ "about.html": PAGE });
  const site = builtSite(options.files ?? { "about.html": PAGE });
  const out = tempDir("cj-compare-out-");
  temps.push(liveSite, site, out);
  options.tamper?.(site.root);
  const output = join(out.root, "output");
  // GitHub makes the file before the step; a line from elsewhere must survive.
  writeFileSync(output, "earlier=1\n");
  const tag = await sealedTag(liveSite.root, options.liveWrangler);
  const cf = fakeCloudflare({ previous: { bindings: [], tag }, ...options });
  const fake = fakeIo({
    env: options.env ?? { ...ENV, GITHUB_OUTPUT: output },
    spawn: cf.spawn,
    fetch: options.wrapFetch?.(cf.fetch) ?? cf.fetch,
  });
  fake.io.sleep = async () => {};
  const { value: code, output: printed } = await captureConsole(() => main(["compare", site.root], fake.io));
  const raw = readFileSync(output, "utf8");
  expect(raw.startsWith("earlier=1\n")).toBe(true);
  const written = raw.slice("earlier=1\n".length);
  const log = `${fake.lines.join("\n")}\n${printed}`;
  // Whatever happened: nothing ran, and neither the token nor the account reached the log.
  expect(fake.spawned).toEqual([]);
  expect(log).not.toContain(TOKEN);
  expect(log).not.toContain(ENV.CLOUDFLARE_ACCOUNT_ID);
  return { code, written, fake, log, tag };
}

/** A doubt: the step passes and says nothing, so the deploy step runs. */
function expectDeploys(result: { code: number; written: string; log: string }, rule: string): void {
  expect(result.code).toBe(0);
  expect(result.written).toBe("");
  expect(result.log).toContain(rule);
}

const ok = (result: unknown): Reply => ({ status: 200, body: JSON.stringify({ success: true, errors: [], result }) });

describe("the live site is this build", () => {
  test("says same=true after seven reads, the active deployment first and last", async () => {
    const { code, written, fake } = await compare();
    expect(code).toBe(0);
    expect(written).toBe("same=true\n");
    expect(fake.fetched).toHaveLength(7); // T10 sums the job's limit from this number.
    expect(fake.fetched[0]).toBe(`${SCRIPT}/deployments`);
    expect(fake.fetched[6]).toBe(`${SCRIPT}/deployments`);
  });

  test("only reads: every request is a GET", async () => {
    const methods: string[] = [];
    const { written } = await compare({
      wrapFetch: (fetch) => (url, init) => {
        methods.push(init.method);
        return fetch(url, init);
      },
    });
    expect(written).toBe("same=true\n");
    expect(new Set(methods)).toEqual(new Set(["GET"]));
  });

  test("workers.dev is not part of the comparison", async () => {
    const { written } = await compare({ subdomain: { enabled: false, previews_enabled: false } });
    expect(written).toBe("same=true\n");
  });

  test("what deploy uploads is what compare then recognises", async () => {
    const site = builtSite();
    const out = tempDir("cj-compare-out-");
    temps.push(site, out);
    const deployOutput = join(out.root, "deploy-output");
    const compareOutput = join(out.root, "compare-output");
    const cf = fakeCloudflare({ previous: { bindings: [] } });
    const fake = fakeIo({ env: { ...ENV, GITHUB_OUTPUT: deployOutput }, spawn: cf.spawn, fetch: cf.fetch });
    fake.io.sleep = async () => {};
    expect(await main(["deploy", site.root], fake.io)).toBe(0);
    expect(cf.state.deployments[0]?.versions[0]?.version_id).toBe(UPLOADED);
    // GitHub gives each step a separate output file.
    expect(await main(["compare", site.root], { ...fake.io, env: { ...ENV, GITHUB_OUTPUT: compareOutput } })).toBe(0);
    expect(readFileSync(compareOutput, "utf8")).toBe("same=true\n");
  });

  test("without GITHUB_OUTPUT, or when it cannot be written, the step still passes and skips nothing", async () => {
    expect(await compare({ env: ENV })).toMatchObject({ code: 0, written: "" });
    const missing = { ...ENV, GITHUB_OUTPUT: "/nonexistent-cj/output" };
    expect(await compare({ env: missing })).toMatchObject({ code: 0, written: "" });
  });
});

describe("a change that counts deploys", () => {
  test.each([
    ["a page's content", { "about.html": PAGE.replace("</html>", "<!-- --></html>") }],
    ["an added page", { "about.html": PAGE, "new.html": PAGE }],
    ["a removed page", {}],
    ["_headers", { "about.html": PAGE, _headers: `${MINIMAL_HEADERS}\n/about\n  X-Robots-Tag: noindex\n` }],
    ["_redirects", { "about.html": PAGE, _redirects: "/old /about 301\n" }],
  ] as [string, Record<string, string>][])("%s", async (_name, files) => {
    expectDeploys(await compare({ files }), "live-version-not-sealed");
  });

  test("the version of Wrangler", async () => {
    expectDeploys(await compare({ liveWrangler: "4.167.0" }), "live-version-not-sealed");
  });

  test("the settings the site is served with", () => {
    const manifest = [{ path: "a.html", size: 1, sha256: "a".repeat(64) }];
    const tag = (worker: AssetsOnlyWorker): string =>
      deployTag(siteFingerprintFromManifest(emitConfig(worker), manifest), "4.168.0");
    expect(tag(PUBLIC_SITE)).toBe(tag({ ...PUBLIC_SITE }));
    expect(tag({ ...PUBLIC_SITE, compatibility_date: "2026-12-01" })).not.toBe(tag(PUBLIC_SITE));
  });

  test.each(["", "latest", "^4.168.0", "4.168", "4.168.0\n"])("a Wrangler version of %j makes no tag", (version) => {
    expect(() => deployTag("a".repeat(64), version)).toThrow(/Wrangler version/);
  });
});

test("a change that doesn't count: another build-graph report for the same site is still the same", async () => {
  const { written } = await compare({
    tamper: (siteDir) => {
      writeGraphReport(siteDir);
      const report = `${siteDir}.module-graph.json`;
      const parsed = JSON.parse(readFileSync(report, "utf8")) as { modules: string[] };
      writeFileSync(report, JSON.stringify({ ...parsed, modules: [...parsed.modules, "apps/web/src/other.tsx"] }));
    },
  });
  expect(written).toBe("same=true\n");
});

describe("a live version that is not this build's, alone and clean, deploys", () => {
  const split = (state: FakeState): void => {
    state.deployments.unshift({
      id: "d-split",
      versions: [
        { version_id: PREVIOUS, percentage: 50 },
        { version_id: OTHER, percentage: 50 },
      ],
    });
  };

  test("rolled back to an older build", async () => {
    const result = await compare({ previous: { bindings: [], tag: "0123456789ab" } });
    expectDeploys(result, "live-version-not-sealed");
    expect(result.log).not.toContain("0123456789ab");
  });

  test("replaced by hand, with no tag or with someone's own, which is never printed", async () => {
    expectDeploys(await compare({ previous: { bindings: [] } }), "live-version-untagged");
    const result = await compare({ previous: { bindings: [], tag: "SYN-ORDER-0001" } });
    expectDeploys(result, "live-version-not-sealed");
    expect(result.log).not.toContain("SYN-ORDER-0001");
  });

  test("split between two versions, this build's among them", async () => {
    const state: FakeState = { deployments: [], versions: new Map(), live: undefined, subdomain: {} };
    split(state);
    const intercept = (url: string) => (url === `${SCRIPT}/deployments` ? ok(state) : undefined);
    expectDeploys(await compare({ intercept }), "live-version-not-sole");
  });

  test("this build's version alone, at less than 100%", async () => {
    const deployments = [{ id: "d-part", versions: [{ version_id: PREVIOUS, percentage: 99 }] }];
    const intercept = (url: string) => (url === `${SCRIPT}/deployments` ? ok({ deployments }) : undefined);
    expectDeploys(await compare({ intercept }), "live-version-not-sole");
  });

  test("deployments without a usable id, which cannot show that nothing changed", async () => {
    const reply = (id: string) => (url: string) =>
      url === `${SCRIPT}/deployments`
        ? ok({ deployments: [{ id, versions: [{ version_id: PREVIOUS, percentage: 100 }] }] })
        : undefined;
    expect(await compare({ intercept: reply("d-same") })).toMatchObject({ code: 0, written: "same=true\n" });
    expectDeploys(await compare({ intercept: reply("") }), "deployment-changed");
  });

  test("no deployment, or no Worker", async () => {
    expectDeploys(await compare({ previous: undefined }), "live-version-not-sole");
    expectDeploys(await compare({ missing: true }), "worker-missing");
  });

  test.each([
    ["preview URLs on", { subdomain: { enabled: true, previews_enabled: true } }, "live-subdomain"],
    ["a tail consumer", { tailConsumers: [{ service: "synthetic-tail" }] }, "live-tail-consumers"],
    ["logpush", { intercept: settings({ bindings: [], logpush: true }) }, "live-logpush"],
    [
      "an observability export",
      { intercept: settings({ bindings: [], observability: { logs: { destinations: ["synthetic"] } } }) },
      "live-observability-export",
    ],
    ["a binding only the script settings show", { intercept: settings({ bindings: [D1] }) }, "live-bindings"],
    ["a binding only the version shows", { intercept: versionBindings([D1]) }, "live-bindings"],
  ] as [string, FakeCloudflareOptions, string][])("its settings are out of order: %s", async (_name, options, rule) => {
    expectDeploys(await compare(options), rule);
  });

  function settings(result: unknown): (url: string) => Reply | undefined {
    return (url) => (url === `${SCRIPT}/settings` ? ok(result) : undefined);
  }

  /** The version's own bindings changed, its tag kept: the first read of it (the tag) is the fake's. */
  function versionBindings(bindings: readonly unknown[]): (url: string) => Reply | undefined {
    let reads = 0;
    return (url) =>
      url === `${SCRIPT}/versions/${PREVIOUS}` && ++reads === 2
        ? ok({ id: PREVIOUS, resources: { bindings } })
        : undefined;
  }
});

describe("a change during the check deploys", () => {
  test.each([
    ["a rollback", { id: "d-rollback", versions: [{ version_id: OTHER, percentage: 100 }] }],
    ["the same version deployed again", { id: "d-again", versions: [{ version_id: PREVIOUS, percentage: 100 }] }],
  ])("%s before the last read", async (_name, deployment) => {
    const result = await compare({ beforePromoteCheck: (state) => state.deployments.unshift(deployment) });
    expectDeploys(result, "deployment-changed");
  });
});

describe("a read that fails, at any of the seven, deploys", () => {
  const SECRET_BODY = "synthetic-private-reply";
  const nth = (n: number, reply: Reply) => (_url: string, call: number) => (call === n ? reply : undefined);

  test.each([1, 2, 3, 4, 5, 6, 7])("read %i: refused, failing, malformed or cut off", async (n) => {
    const replies: Reply[] = [
      { status: 401, body: SECRET_BODY },
      { status: 403, body: JSON.stringify({ success: false, errors: [{ code: 10000, message: SECRET_BODY }] }) },
      { status: 500, body: "" },
      { status: 200, body: SECRET_BODY },
      { status: 200, body: JSON.stringify({ success: true, result: [SECRET_BODY] }) },
      { status: 200, body: JSON.stringify({ success: false, result: {} }) },
      new Error(SECRET_BODY),
    ];
    for (const reply of replies) {
      const result = await compare({ intercept: nth(n, reply) });
      expectDeploys(result, "live-api-error");
      expect(result.log).not.toContain(SECRET_BODY);
      // One try each, so the step's worst case is the seven reads T10 counts.
      expect(result.fake.fetched.length).toBeLessThanOrEqual(7);
    }
  });

  test.each([1, 7])("read %i never answers: the request's own limit ends it", async (n) => {
    let call = 0;
    const result = await compare({
      wrapFetch: (fetch) =>
        withTimeout(
          (url, init) => (++call === n ? new Promise(() => {}) : fetch(url, init)),
          30_000,
          // Fires at once for the request that hangs, never for the others.
          (fire) => {
            if (call === n) queueMicrotask(fire);
            return () => {};
          },
        ),
    });
    expectDeploys(result, "live-api-error");
  });
});

describe("compare runs the wall's checks first", () => {
  test.each([
    ["the seal refuses a file", { files: { ".env": "SYNTHETIC=1\n" } }, "seal failed"],
    ["the scan finds a missing header", { files: { _headers: "/*\n  X-Frame-Options: DENY\n" } }, "bundle scan failed"],
    [
      "the build-graph report is for another build",
      { tamper: (dir: string) => writeFileSync(join(dir, "about.html"), `${PAGE}\n`) },
      "build-graph check failed",
    ],
  ] as [string, CompareOptions, string][])(
    "%s: the step fails, with nothing read or said",
    async (_n, options, line) => {
      const { code, written, fake, log } = await compare(options);
      expect(code).toBe(1);
      expect(written).toBe("");
      expect(fake.fetched).toEqual([]);
      expect(log).toContain(line);
    },
  );

  test("needs the token and the account id", async () => {
    const { code, written, fake } = await compare({ env: { PATH: "/usr/bin:/bin" } });
    expect({ code, written, fetched: fake.fetched }).toEqual({ code: 1, written: "", fetched: [] });
  });
});
