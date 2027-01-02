import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouteBudgets } from "../../deploy/src/route-budgets.ts";
import { parseRouteBudgets, ROUTE_BUDGETS_FILE } from "../../deploy/src/route-budgets.ts";
import { REPO_ROOT } from "../src/cli/root.ts";
import type { LiveClock, LiveEncoding, RawFetch, RawResponse } from "../src/live-size.ts";
import {
  evaluateLiveRouteSizes,
  evaluateLiveSizes,
  IncompleteResponseError,
  LateReplyError,
  LIVE_CONCURRENCY,
  LIVE_FRESH_WINDOW_MS,
  LIVE_REQUEST_TIMEOUT_MS,
  LIVE_RETRY_DELAY_MS,
  liveClock,
  liveTargets,
  NOT_FOUND_PROBE,
  rawFetch,
  routeBudgetRows,
} from "../src/live-size.ts";
import { builtPageFiles, sourcePages } from "./helpers.ts";

const ORIGIN = "https://www.example.com";

const ROWS = [
  { name: "page a, gzip", path: "apps/web/dist/client/a.html", gzip: true, limit: "14 kB" },
  { name: "page a, Brotli", path: "apps/web/dist/client/a.html", brotli: true, limit: "14 kB" },
  { name: "page b, gzip", path: "apps/web/dist/client/notes/b.html", gzip: true, limit: "40 kB" },
  { name: "page b, Brotli", path: "apps/web/dist/client/notes/b.html", brotli: true, limit: "40 kB" },
  { name: "a script", path: "apps/web/dist/client/assets/controls-*.js", brotli: true, limit: "7 kB" },
  { name: "the font", path: "apps/web/dist/client/assets/*.woff2", gzip: false, brotli: false, limit: "63 kB" },
];

const sha = (body: string): string => createHash("sha256").update(body).digest("hex");

const BUILT = "<!DOCTYPE html><p>the deployed build";

const folders: string[] = [];
// Reading the build's page list runs the catalogue export, slower than one test's default timeout.
beforeAll(() => {
  builtPageFiles(REPO_ROOT);
}, 60_000);
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

function site(...files: string[]): string {
  const folder = mkdtempSync(join(tmpdir(), "cj-live-size-"));
  folders.push(folder);
  for (const file of files) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), BUILT);
  }
  return folder;
}

function fakeClock(): LiveClock & { time: number; slept: number[] } {
  const clock = {
    time: 0,
    slept: [] as number[],
    now: () => clock.time,
    sleep: async (ms: number) => {
      clock.slept.push(ms);
      clock.time += ms;
    },
  };
  return clock;
}

function repoBudgets(): RouteBudgets {
  const parsed = parseRouteBudgets(readFileSync(join(REPO_ROOT, ROUTE_BUDGETS_FILE), "utf8"));
  if (!parsed.ok) throw new Error(parsed.problems.join("\n"));
  return parsed.budgets;
}

function repoPages(): { pkg: ReturnType<typeof routeBudgetRows>["pkg"]; files: string[]; rows: number } {
  const files = builtPageFiles(REPO_ROOT);
  const { pkg, problems } = routeBudgetRows(repoBudgets(), site(...files));
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return { pkg, files, rows: pkg["size-limit"].length };
}

function stub(answer: (url: string, encoding: LiveEncoding) => RawResponse | Error): {
  fetch: RawFetch;
  asked: string[];
} {
  const asked: string[] = [];
  return {
    asked,
    fetch: async (url, encoding) => {
      asked.push(`${url} ${encoding}`);
      const reply = answer(url, encoding);
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
}

const ok = (bytes: number, encoding: string | undefined, body: string = BUILT): RawResponse => ({
  status: 200,
  contentEncoding: encoding,
  bytes,
  sha256: sha(body),
});

describe("liveTargets", () => {
  const folder = site("a.html", "notes/b.html");
  const sha256 = sha(BUILT);

  it("takes one target per HTML page row, its encoding and its limit, and skips the other rows", () => {
    expect(liveTargets({ "size-limit": ROWS }, folder)).toEqual({
      targets: [
        { path: "/a", encoding: "gzip", limit: 14000, sha256 },
        { path: "/a", encoding: "br", limit: 14000, sha256 },
        { path: "/notes/b", encoding: "gzip", limit: 40000, sha256 },
        { path: "/notes/b", encoding: "br", limit: 40000, sha256 },
      ],
      problems: [],
    });
  });

  it("resolves a glob row against the built files, each page held to the row's limit", () => {
    const rows = [
      { path: "apps/web/dist/client/bags/*.html", gzip: true, limit: "14 kB" },
      { path: "apps/web/dist/client/bags/*.html", brotli: true, limit: "13 kB" },
    ];
    expect(liveTargets({ "size-limit": rows }, site("bags/one.html", "bags/two.html"))).toEqual({
      targets: [
        { path: "/bags/one", encoding: "gzip", limit: 14000, sha256 },
        { path: "/bags/two", encoding: "gzip", limit: 14000, sha256 },
        { path: "/bags/one", encoding: "br", limit: 13000, sha256 },
        { path: "/bags/two", encoding: "br", limit: 13000, sha256 },
      ],
      problems: [],
    });
  });

  it("resolves an array row, with globs in it, and holds a page named twice to the smaller limit once", () => {
    const paths = ["apps/web/dist/client/a.html", "apps/web/dist/client/{notes,bags}/*.html"];
    const rows = [
      { path: paths, gzip: true, limit: "40 kB" },
      { path: paths, brotli: true, limit: "40 kB" },
      { path: "apps/web/dist/client/a.html", brotli: true, limit: "14 kB" },
    ];
    const { targets, problems } = liveTargets({ "size-limit": rows }, site("a.html", "notes/b.html"));
    expect(problems).toEqual([]);
    expect(targets.map((t) => `${t.path} ${t.encoding} ${t.limit}`)).toEqual([
      "/a gzip 40000",
      "/notes/b gzip 40000",
      "/a br 14000",
      "/notes/b br 40000",
    ]);
  });

  it("asks for an index file at its folder's path", () => {
    const rows = [
      { path: "apps/web/dist/client/**/*.html", gzip: true, limit: "14 kB" },
      { path: "apps/web/dist/client/**/*.html", brotli: true, limit: "14 kB" },
    ];
    const { targets } = liveTargets({ "size-limit": rows }, site("index.html", "notes/index.html"));
    expect([...new Set(targets.map((t) => t.path))]).toEqual(["/", "/notes"]);
  });

  it("refuses a built page that lacks a live target for either encoding", () => {
    expect(liveTargets({ "size-limit": ROWS }, site("a.html", "notes/b.html", "new.html")).problems).toEqual([
      "live size: new.html: a built page with no gzip size row",
      "live size: new.html: a built page with no Brotli size row",
    ]);
    expect(liveTargets({ "size-limit": [ROWS[0]] }, site("a.html")).problems).toEqual([
      "live size: a.html: a built page with no Brotli size row",
    ]);
  });

  it("refuses a page row that matches no built page, and an exclusion pattern", () => {
    const only = site("a.html");
    expect(liveTargets({ "size-limit": ROWS.slice(0, 4) }, only).problems).toEqual([
      "live size: apps/web/dist/client/notes/b.html: matches no built page",
      "live size: apps/web/dist/client/notes/b.html: matches no built page",
    ]);
    const excluding = { path: ["apps/web/dist/client/*.html", "!apps/web/dist/client/a.html"], gzip: true };
    expect(liveTargets({ "size-limit": [...ROWS.slice(0, 2), excluding] }, only).problems).toEqual([
      "live size: !apps/web/dist/client/a.html: an exclusion pattern is not supported",
    ]);
  });

  it("reports a page row with no readable limit or no single encoding, and a site with no built page", () => {
    const rows = [
      { path: "apps/web/dist/client/a.html", gzip: true, limit: "lots" },
      { path: "apps/web/dist/client/b.html", limit: "14 kB" },
      { path: "apps/web/dist/client/c.html", gzip: true, brotli: true, limit: "14 kB" },
    ];
    const { targets, problems } = liveTargets({ "size-limit": rows }, site("a.html", "b.html", "c.html"));
    expect(targets).toEqual([]);
    expect(problems.slice(0, 3)).toEqual([
      "live size: apps/web/dist/client/a.html: has no readable limit",
      "live size: apps/web/dist/client/b.html: names neither gzip nor Brotli alone",
      "live size: apps/web/dist/client/c.html: names neither gzip nor Brotli alone",
    ]);
    const none = [`live size: the built site ${join(folder, "missing")} holds no HTML page`];
    expect(liveTargets({}, join(folder, "missing")).problems).toEqual(none);
  });

  it("reads this repository's route budgets: every built page, at Brotli and gzip, at its route type's failing size", () => {
    const { pkg, files, rows } = repoPages();
    const { targets, problems } = liveTargets(pkg, site(...files));
    expect(problems).toEqual([]);
    expect(rows).toBe(files.length * 2);
    expect(targets).toHaveLength(rows);
    expect(targets).toContainEqual({ path: "/backpacks/uhmwpe", encoding: "br", limit: 39999, sha256 });
    expect(targets).toContainEqual({ path: "/bags/ula-cicada-22l", encoding: "gzip", limit: 18000, sha256 });
    expect(targets).toContainEqual({ path: "/bags/ula-cicada-22l", encoding: "br", limit: 18000, sha256 });
    expect(targets).toContainEqual({ path: "/fabrics/ultra", encoding: "gzip", limit: 18000, sha256 });
    expect(targets).toContainEqual({ path: NOT_FOUND_PROBE, status: 404, encoding: "br", limit: 18000, sha256 });
    expect(targets.some((t) => t.path === "/404")).toBe(false);
    for (const path of new Set(targets.map((t) => t.path))) {
      expect(
        targets.filter((t) => t.path === path).map((t) => t.encoding),
        path,
      ).toEqual(["gzip", "br"]);
    }
  });
});

describe("routeBudgetRows", () => {
  it("refuses a built page that matches no route type, before anything is fetched", () => {
    const rows = routeBudgetRows(repoBudgets(), site("404.html", "about.html", "press.html"));
    expect(rows.problems).toEqual(["live size: press.html: a built page that matches no route type"]);
  });

  it("refuses a built site with pages but no 404.html, before anything is fetched", async () => {
    const folder = site("about.html", "fabrics/ultra.html");
    const rows = routeBudgetRows(repoBudgets(), folder);
    expect(rows.problems).toEqual([
      "live size: the built site has no 404.html, so the not-found probe (ADR-0046) cannot run",
    ]);
  });

  it("makes no request for a built site with no 404.html", async () => {
    const { fetch, asked } = stub((_url, encoding) => ok(1, encoding));
    const lines: string[] = [];
    const result = await evaluateLiveRouteSizes(
      { ok: true, budgets: repoBudgets() },
      site("about.html"),
      ORIGIN,
      fetch,
      (line) => lines.push(line),
      fakeClock(),
    );
    expect(result.ok).toBe(false);
    expect(asked).toEqual([]);
    expect(lines).toEqual(["live size: the built site has no 404.html, so the not-found probe (ADR-0046) cannot run"]);
  });

  it("makes no request when the budget file does not load", async () => {
    const { fetch, asked } = stub((_url, encoding) => ok(1, encoding));
    const problems = ["packages/deploy/route-budgets.json: not valid JSON"];
    const result = await evaluateLiveRouteSizes({ ok: false, problems }, site("404.html"), ORIGIN, fetch);
    expect(result).toEqual({ ok: false, lines: problems });
    expect(asked).toEqual([]);
  });

  it("fails the listing live at exactly 40,000 B and passes it at 39,999 B", async () => {
    const folder = site("backpacks/uhmwpe.html", "404.html");
    const { pkg, problems } = routeBudgetRows(repoBudgets(), folder);
    expect(problems).toEqual([]);
    const listingOnly = { "size-limit": pkg["size-limit"].filter((row) => row.path.endsWith("backpacks/uhmwpe.html")) };
    const at = async (bytes: number) => {
      const { fetch } = stub((_url, encoding) => ok(bytes, encoding));
      return evaluateLiveSizes(listingOnly, site("backpacks/uhmwpe.html"), ORIGIN, fetch, () => {}, fakeClock());
    };
    expect((await at(40_000)).ok).toBe(false);
    expect((await at(39_999)).ok).toBe(true);
  });

  it("gives a site with no page no rows, which the live check then refuses", () => {
    const folder = site();
    const rows = routeBudgetRows(repoBudgets(), folder);
    expect(rows).toEqual({ pkg: { "size-limit": [] }, problems: [] });
    expect(liveTargets(rows.pkg, folder).problems).toEqual([`live size: the built site ${folder} holds no HTML page`]);
  });
});

describe("evaluateLiveSizes", () => {
  const pkg = { "size-limit": ROWS.slice(0, 2) };
  const folder = site("a.html");
  const evaluate = (fetch: RawFetch, clock: LiveClock = fakeClock()) =>
    evaluateLiveSizes(pkg, folder, ORIGIN, fetch, () => {}, clock);

  it("fetches each page once per encoding from the origin and passes pages at or under their budget", async () => {
    const { fetch, asked } = stub((_url, encoding) => ok(encoding === "br" ? 14000 : 13000, encoding));
    const result = await evaluate(fetch);
    expect(asked).toEqual([`${ORIGIN}/a gzip`, `${ORIGIN}/a br`]);
    expect(result).toEqual({
      ok: true,
      lines: ["live size: /a gzip: 13000 B, limit 14000 B: pass", "live size: /a br: 14000 B, limit 14000 B: pass"],
    });
  });

  it("fails a page one byte over its budget, naming the page, encoding, bytes and budget", async () => {
    const { fetch } = stub((_url, encoding) => ok(encoding === "br" ? 14001 : 13000, encoding));
    const result = await evaluate(fetch);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain("live size: /a br: 14001 B, limit 14000 B: FAIL (over budget)");
  });

  it("fails a page served with no content-encoding: the edge's compression rule did not apply", async () => {
    const { fetch } = stub((_url, encoding) => ok(900, encoding === "gzip" ? undefined : encoding));
    const result = await evaluate(fetch);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain(
      "live size: /a gzip: 900 B, limit 14000 B: FAIL (served uncompressed, no content-encoding; the edge's compression rule did not apply)",
    );
  });

  it("fails a page served in an encoding it was not asked for", async () => {
    const { fetch } = stub(() => ok(900, "zstd"));
    const result = await evaluate(fetch);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain("live size: /a br: 900 B, limit 14000 B: FAIL (served as zstd, asked for br)");
  });

  it("fails a page that does not answer 200", async () => {
    const { fetch } = stub((_url, encoding) => ({
      status: 404,
      contentEncoding: encoding,
      bytes: 3000,
      sha256: undefined,
    }));
    const result = await evaluate(fetch);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain(
      "live size: /a gzip: FAIL (not the deployed build after 90 s: HTTP 404, expected 200), limit 14000 B",
    );
  });

  it("judges the not-found page by its 404 reply, and treats a 200 there as not yet the deployed build", async () => {
    const notFound = {
      "size-limit": [
        { name: "404, gzip", path: "apps/web/dist/client/404.html", gzip: true, limit: "14 kB" },
        { name: "404, Brotli", path: "apps/web/dist/client/404.html", brotli: true, limit: "14 kB" },
      ],
    };
    const built = site("404.html");
    const answering = (status: number) =>
      stub((_url, encoding) => ({ status, contentEncoding: encoding, bytes: 3000, sha256: sha(BUILT) }));
    const missing = answering(404);
    const passed = await evaluateLiveSizes(notFound, built, ORIGIN, missing.fetch, () => {}, fakeClock());
    expect(passed.ok).toBe(true);
    expect(missing.asked).toEqual([`${ORIGIN}${NOT_FOUND_PROBE} gzip`, `${ORIGIN}${NOT_FOUND_PROBE} br`]);
    const failed = await evaluateLiveSizes(notFound, built, ORIGIN, answering(200).fetch, () => {}, fakeClock());
    expect(failed.ok).toBe(false);
    expect(failed.lines.join("\n")).toContain("HTTP 200, expected 404");
  });

  it("asks again until the edge serves the deployed build, then judges that reply", async () => {
    const clock = fakeClock();
    let calls = 0;
    const { fetch, asked } = stub((_url, encoding) => {
      calls += 1;
      if (calls <= 2) return ok(10, encoding, "the previous build");
      return ok(encoding === "br" ? 14001 : 13000, encoding);
    });
    const result = await evaluate(fetch, clock);
    expect(asked).toHaveLength(4);
    expect(clock.slept).toEqual([LIVE_RETRY_DELAY_MS]);
    expect(result).toEqual({
      ok: false,
      lines: [
        "live size: /a gzip: 13000 B, limit 14000 B: pass",
        "live size: /a br: 14001 B, limit 14000 B: FAIL (over budget)",
      ],
    });
  });

  it("asks again only for the pages that are not yet the deployed build", async () => {
    let stale = true;
    const { fetch, asked } = stub((_url, encoding) => {
      if (encoding === "br" && stale) {
        stale = false;
        return { status: 404, contentEncoding: encoding, bytes: 10, sha256: undefined };
      }
      return ok(10, encoding);
    });
    expect((await evaluate(fetch)).ok).toBe(true);
    expect(asked).toEqual([`${ORIGIN}/a gzip`, `${ORIGIN}/a br`, `${ORIGIN}/a br`]);
  });

  it("fails, naming why, when the edge never serves the deployed build within the window", async () => {
    const clock = fakeClock();
    const { fetch, asked } = stub((_url, encoding) => ok(10, encoding, "the previous build"));
    const result = await evaluate(fetch, clock);
    expect(result).toEqual({
      ok: false,
      lines: ["gzip", "br"].map(
        (encoding) =>
          `live size: /a ${encoding}: FAIL (not the deployed build after 90 s: the body differs from the built file), limit 14000 B`,
      ),
    });
    const rounds = Math.ceil(LIVE_FRESH_WINDOW_MS / LIVE_RETRY_DELAY_MS);
    expect(asked).toHaveLength(rounds * 2);
    expect(clock.time).toBe((rounds - 1) * LIVE_RETRY_DELAY_MS);
    expect(clock.time).toBeLessThan(LIVE_FRESH_WINDOW_MS);
  });

  it("fails a page whose request fails, and still checks the rest", async () => {
    const { fetch, asked } = stub((_url, encoding) =>
      encoding === "gzip" ? new Error("getaddrinfo ENOTFOUND") : ok(10, "br"),
    );
    const result = await evaluate(fetch);
    expect(result.ok).toBe(false);
    expect(asked).toHaveLength(2);
    expect(result.lines).toEqual([
      "live size: /a gzip: FAIL (request failed: getaddrinfo ENOTFOUND), limit 14000 B",
      "live size: /a br: 10 B, limit 14000 B: pass",
    ]);
  });

  it("asks again for a page that timed out, before or after its headers, then judges that reply", async () => {
    const late = new LateReplyError(LIVE_REQUEST_TIMEOUT_MS);
    const first = new Map<string, Error>([
      ["gzip", late],
      ["br", new IncompleteResponseError(200, late)],
    ]);
    const { fetch, asked } = stub((_url, encoding) => {
      const error = first.get(encoding);
      first.delete(encoding);
      return error ?? ok(encoding === "br" ? 14001 : 13000, encoding);
    });
    const clock = fakeClock();
    expect(await evaluate(fetch, clock)).toEqual({
      ok: false,
      lines: [
        "live size: /a gzip: 13000 B, limit 14000 B: pass",
        "live size: /a br: 14001 B, limit 14000 B: FAIL (over budget)",
      ],
    });
    expect(asked).toHaveLength(4);
    expect(clock.slept).toEqual([LIVE_RETRY_DELAY_MS]);
  });

  it("fails a page that keeps timing out until the window ends", async () => {
    const { fetch } = stub((_url, encoding) =>
      encoding === "gzip" ? new LateReplyError(LIVE_REQUEST_TIMEOUT_MS) : ok(10, "br"),
    );
    expect(await evaluate(fetch)).toEqual({
      ok: false,
      lines: [
        "live size: /a gzip: FAIL (not the deployed build after 90 s: no complete reply within 6000 ms), limit 14000 B",
        "live size: /a br: 10 B, limit 14000 B: pass",
      ],
    });
  });

  it("keeps the set number of requests in flight and reports in row order, whatever order replies come in", async () => {
    // Two rows a page, so twice as many rows as run at once.
    const names = Array.from({ length: LIVE_CONCURRENCY }, (_, index) => `p${index + 1}`);
    const many = {
      "size-limit": names.map((name) => ({ path: `apps/web/dist/client/${name}.html`, brotli: true, limit: "14 kB" })),
    };
    const built = site(...names.map((name) => `${name}.html`));
    for (const name of names) {
      many["size-limit"].push({ path: `apps/web/dist/client/${name}.html`, gzip: true, limit: "14 kB" } as never);
    }
    const open: (() => void)[] = [];
    let most = 0;
    const fetch: RawFetch = (url, encoding) =>
      new Promise((done) => {
        open.push(() => done(ok(Number(url.slice(`${ORIGIN}/p`.length)), encoding)));
        most = Math.max(most, open.length);
      });
    const heard: string[] = [];
    const run = evaluateLiveSizes(many, built, ORIGIN, fetch, (line) => heard.push(line), fakeClock());
    expect(LIVE_CONCURRENCY).toBe(96);
    expect(open).toHaveLength(LIVE_CONCURRENCY);
    while (open.length > 0) {
      open.pop()?.();
      await new Promise((turn) => setImmediate(turn));
    }
    const result = await run;
    expect(most).toBe(LIVE_CONCURRENCY);
    expect(result.lines).toEqual(
      ["br", "gzip"].flatMap((encoding) =>
        names.map((name) => `live size: /${name} ${encoding}: ${name.slice(1)} B, limit 14000 B: pass`),
      ),
    );
    expect(heard).toEqual(result.lines);
  });

  it("fails, fetching nothing, when the rows have a problem", async () => {
    const { fetch, asked } = stub(() => ok(1, "br"));
    const result = await evaluateLiveSizes({ "size-limit": [] }, folder, ORIGIN, fetch);
    expect(result.ok).toBe(false);
    expect(asked).toEqual([]);
  });
});

describe("rawFetch", () => {
  let close: (() => void) | undefined;
  afterEach(() => {
    close?.();
    close = undefined;
  });

  async function serve(handler?: Parameters<typeof createServer>[1]): Promise<{ base: string; seen: string[] }> {
    const seen: string[] = [];
    const page = "<!DOCTYPE html><p>".concat("a measured page ".repeat(400));
    const server = createServer(
      handler ??
        ((req, res) => {
          const asked = String(req.headers["accept-encoding"]);
          seen.push(asked);
          const body = asked === "br" ? brotliCompressSync(page) : gzipSync(page);
          res.writeHead(200, { "content-encoding": asked, "content-type": "text/html" });
          res.end(body);
        }),
    );
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    close = () => server.close();
    return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
  }

  it("sends the one encoding it is given and counts the bytes as they arrive, without decoding them", async () => {
    const { base, seen } = await serve();
    const page = "<!DOCTYPE html><p>".concat("a measured page ".repeat(400));
    const br = await rawFetch(5000)(`${base}/a`, "br");
    const gzip = await rawFetch(5000)(`${base}/a`, "gzip");
    expect(seen).toEqual(["br", "gzip"]);
    const sha256 = sha(page);
    expect(br).toEqual({
      status: 200,
      contentEncoding: "br",
      contentType: "text/html",
      bytes: brotliCompressSync(page).length,
      sha256,
      rawHeaders: expect.arrayContaining(["content-encoding", "br"]),
    });
    expect(gzip).toEqual({
      status: 200,
      contentEncoding: "gzip",
      contentType: "text/html",
      bytes: gzipSync(page).length,
      sha256,
      rawHeaders: expect.arrayContaining(["content-encoding", "gzip"]),
    });
  });

  it("hashes an uncompressed body as it is, and gives no hash for one that does not decode", async () => {
    const { base } = await serve((req, res) => {
      if (req.url === "/broken") res.writeHead(200, { "content-encoding": "br" });
      res.end("plain");
    });
    expect((await rawFetch(5000)(`${base}/a`, "br")).sha256).toBe(sha("plain"));
    expect((await rawFetch(5000)(`${base}/broken`, "br")).sha256).toBeUndefined();
  });

  it("gives no hash for a small reply that decodes past the size cap", async () => {
    const { base } = await serve((_req, res) => {
      res.writeHead(200, { "content-encoding": "gzip" });
      res.end(gzipSync("x".repeat(10_000)));
    });
    const reply = await rawFetch(5000, () => () => {}, 1000)(`${base}/a`, "gzip");
    expect(reply.sha256).toBeUndefined();
  });

  it("abandons the request in flight once its signal aborts, and sends none after", async () => {
    let requests = 0;
    const { base } = await serve(() => {
      requests += 1;
    });
    const stop = new AbortController();
    const fetch = rawFetch(60_000, () => () => {}, undefined, stop.signal);
    const pending = fetch(`${base}/a`, "br");
    await vi.waitFor(() => expect(requests).toBe(1));
    stop.abort(new Error("stopped by SIGINT"));
    await expect(pending).rejects.toThrow("stopped by SIGINT");
    await expect(fetch(`${base}/b`, "br")).rejects.toThrow("stopped by SIGINT");
    expect(requests).toBe(1);
  });

  async function deploying(staleReplies: number): Promise<{ base: string; requests: () => number }> {
    let requests = 0;
    const { base } = await serve((req, res) => {
      requests += 1;
      const encoding = String(req.headers["accept-encoding"]);
      const body = requests <= staleReplies ? "<!DOCTYPE html><p>the previous build" : BUILT;
      res.writeHead(200, { "content-encoding": encoding });
      res.end(encoding === "br" ? brotliCompressSync(body) : gzipSync(body));
    });
    return { base, requests: () => requests };
  }

  const pageA = { "size-limit": ROWS.slice(0, 2) };

  it("measures a server that first serves the old body only once it serves the new one", async () => {
    const { base, requests } = await deploying(4);
    const clock = fakeClock();
    const result = await evaluateLiveSizes(pageA, site("a.html"), base, rawFetch(5000), () => {}, clock);
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual([
      `live size: /a gzip: ${gzipSync(BUILT).length} B, limit 14000 B: pass`,
      `live size: /a br: ${brotliCompressSync(BUILT).length} B, limit 14000 B: pass`,
    ]);
    expect(requests()).toBe(6);
    expect(clock.slept).toEqual([LIVE_RETRY_DELAY_MS, LIVE_RETRY_DELAY_MS]);
  });

  it("fails a server that never serves the deployed body", async () => {
    const { base } = await deploying(Number.POSITIVE_INFINITY);
    const result = await evaluateLiveSizes(pageA, site("a.html"), base, rawFetch(5000), () => {}, fakeClock());
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toBe(
      "live size: /a gzip: FAIL (not the deployed build after 90 s: the body differs from the built file), limit 14000 B",
    );
  });

  it("keeps a header sent twice as two values", async () => {
    const { base } = await serve((_req, res) => {
      res.writeHead(200, ["X-Robots-Tag", "noindex", "X-Robots-Tag", "nofollow"]);
      res.end();
    });
    expect((await rawFetch(5000)(`${base}/a`, "br")).rawHeaders?.slice(0, 4)).toEqual([
      "X-Robots-Tag",
      "noindex",
      "X-Robots-Tag",
      "nofollow",
    ]);
  });

  it("gives one request less time than the others when asked, never more", async () => {
    const { base } = await serve(() => {});
    const limits: number[] = [];
    const fetch = rawFetch(5000, (fire, ms) => {
      limits.push(ms);
      queueMicrotask(fire);
      return () => {};
    });
    await expect(fetch(`${base}/a`, "br", 1200)).rejects.toThrow("no complete reply within 1200 ms");
    await expect(fetch(`${base}/a`, "br", 9000)).rejects.toThrow("no complete reply within 5000 ms");
    expect(limits).toEqual([1200, 5000]);
  });

  it("does not follow a redirect", async () => {
    const { base } = await serve((_req, res) => {
      res.writeHead(307, { location: "/elsewhere" });
      res.end();
    });
    expect(await rawFetch(5000)(`${base}/a`, "br")).toEqual({
      status: 307,
      contentEncoding: undefined,
      bytes: 0,
      sha256: sha(""),
      rawHeaders: expect.arrayContaining(["location", "/elsewhere"]),
    });
  });

  it("fails a reply over the size cap as a failure of its own, not a timeout", async () => {
    const { base } = await serve((_req, res) => {
      res.writeHead(200, { "content-encoding": "br" });
      res.end("x".repeat(101));
    });
    const reply = rawFetch(5000, () => () => {}, 100)(`${base}/a`, "br");
    await expect(reply).rejects.toThrow("the reply is over 100 B");
  });

  it("rejects when the reply does not finish in time", async () => {
    let wrote: () => void = () => {};
    const written = new Promise<void>((done) => {
      wrote = done;
    });
    const { base } = await serve((_req, res) => {
      res.writeHead(200, { "content-encoding": "br" });
      res.write("partial", () => wrote());
    });
    let fire: () => void = () => {};
    let delay = 0;
    const reply = rawFetch(50, (callback, ms) => {
      fire = callback;
      delay = ms;
      return () => {};
    })(`${base}/a`, "br");
    await written;
    expect(delay).toBe(50);
    fire();
    await expect(reply).rejects.toThrow("no complete reply within 50 ms");
    const error: unknown = await reply.catch((reason) => reason);
    expect(error instanceof IncompleteResponseError ? error.cause : error).toBeInstanceOf(LateReplyError);
  });
});

const LARGE_SITE_PAGES = 1150;

describe("a first round slower than the window", () => {
  const ROUND_MS = Math.ceil((LARGE_SITE_PAGES * 2) / LIVE_CONCURRENCY) * LIVE_REQUEST_TIMEOUT_MS;
  const large = {
    "size-limit": [
      { path: "apps/web/dist/client/*.html", gzip: true, limit: "14 kB" },
      { path: "apps/web/dist/client/*.html", brotli: true, limit: "14 kB" },
    ],
  };
  let folder = "";
  beforeAll(() => {
    folder = site(...Array.from({ length: LARGE_SITE_PAGES }, (_, index) => `p${index}.html`));
  });
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Runs the check with every reply taking the whole request limit, and keeps when each page was asked for. */
  async function slowRun(answer: (encoding: LiveEncoding, askedAt: number, time: number) => RawResponse | Error) {
    const start = performance.now();
    const asked = new Map<string, number[]>();
    const run = evaluateLiveSizes(
      large,
      folder,
      ORIGIN,
      async (url, encoding) => {
        const askedAt = performance.now() - start;
        const key = `${url} ${encoding}`;
        const times = asked.get(key) ?? [];
        asked.set(key, [...times, askedAt]);
        await new Promise((resolve) => setTimeout(resolve, LIVE_REQUEST_TIMEOUT_MS));
        const reply = answer(encoding, askedAt, times.length + 1);
        if (reply instanceof Error) throw reply;
        return reply;
      },
      () => {},
      liveClock,
    );
    await vi.runAllTimersAsync();
    const result = await run;
    return { result, asked: [...asked.values()], spent: performance.now() - start };
  }

  it("asks again for each page it first asked for inside the window, so an edge that updates in time passes", async () => {
    const { result, asked, spent } = await slowRun((encoding, askedAt) =>
      ok(10, encoding, askedAt < LIVE_FRESH_WINDOW_MS ? "the previous build" : BUILT),
    );
    expect(ROUND_MS).toBeGreaterThan(LIVE_FRESH_WINDOW_MS);
    expect(result.ok).toBe(true);
    expect(result.lines).toHaveLength(LARGE_SITE_PAGES * 2);
    for (const [first = 0, ...later] of asked) expect(later).toHaveLength(first < LIVE_FRESH_WINDOW_MS ? 1 : 0);
    expect(spent).toBeLessThanOrEqual(LIVE_FRESH_WINDOW_MS + ROUND_MS);
  });

  it("fails every page an edge never updates, and asks only once for an old copy served after the window", async () => {
    const { result, asked, spent } = await slowRun((encoding) => ok(10, encoding, "the previous build"));
    expect(result.ok).toBe(false);
    expect(result.lines).toHaveLength(LARGE_SITE_PAGES * 2);
    for (const line of result.lines) expect(line).toContain("FAIL (not the deployed build after 90 s");
    for (const [first = 0, ...later] of asked) expect(later).toHaveLength(first < LIVE_FRESH_WINDOW_MS ? 1 : 0);
    expect(spent).toBeLessThanOrEqual(LIVE_FRESH_WINDOW_MS + ROUND_MS);
  });

  it("asks twice for every page that times out, then fails those that time out again", async () => {
    const late = () => new LateReplyError(LIVE_REQUEST_TIMEOUT_MS);
    const recovered = await slowRun((encoding, _askedAt, time) => (time === 1 ? late() : ok(10, encoding)));
    expect(recovered.result.ok).toBe(true);
    const { result, asked, spent } = await slowRun(late);
    expect(result.ok).toBe(false);
    for (const line of result.lines) expect(line).toContain("FAIL (not the deployed build after 90 s");
    for (const times of asked) expect(times).toHaveLength(2);
    expect(spent).toBe(2 * ROUND_MS);
  });
});

describe("the live size check fits its workflow step", () => {
  const stepMs = (): number => {
    const workflow = readFileSync(join(REPO_ROOT, ".github/workflows/deploy-public.yml"), "utf8");
    const step = /timeout-minutes:\s*(\d+)\s*\n\s*run: node packages\/checks\/src\/cli\/live-size\.ts/.exec(workflow);
    expect(step, "the live size step and its timeout-minutes").not.toBeNull();
    return Number(step?.[1]) * 60_000;
  };

  it("counts every page the build emits, the home page and the listings included", () => {
    const { files, rows } = repoPages();
    expect(files).toEqual(builtPageFiles(REPO_ROOT));
    expect(files).toEqual(expect.arrayContaining(["index.html", "bags.html", "backpacks.html", "learn.html"]));
    expect(files).toEqual(expect.arrayContaining(sourcePages(REPO_ROOT)));
    expect(rows).toBe(files.length * 2);
  });

  it("keeps its slowest run inside the step's timeout, for this site and for one of 1,150 pages", () => {
    const { rows } = repoPages();
    expect(rows).toBeGreaterThan(0);
    for (const count of [rows, LARGE_SITE_PAGES * 2]) {
      const round = Math.ceil(count / LIVE_CONCURRENCY) * LIVE_REQUEST_TIMEOUT_MS;
      // 20 s for Node to start, read the rows and hash the built pages.
      expect(Math.max(LIVE_FRESH_WINDOW_MS + round, 2 * round) + 20_000).toBeLessThan(stepMs());
    }
  });

  it("ends within the window plus one round when every reply is stale and takes the whole request limit", async () => {
    const { pkg, files, rows } = repoPages();
    const clock = fakeClock();
    let started = 0;
    const fetch: RawFetch = async (_url, encoding) => {
      if (started % LIVE_CONCURRENCY === 0) clock.time += LIVE_REQUEST_TIMEOUT_MS;
      started += 1;
      return ok(10, encoding, "the previous build");
    };
    const result = await evaluateLiveSizes(pkg, site(...files), ORIGIN, fetch, () => {}, clock);
    expect(result.lines).toHaveLength(rows);
    const round = Math.ceil(rows / LIVE_CONCURRENCY) * LIVE_REQUEST_TIMEOUT_MS;
    expect(clock.time).toBeLessThanOrEqual(LIVE_FRESH_WINDOW_MS + round);
  });

  it("hands each line to the caller as soon as it is known, before the run ends", async () => {
    const { pkg, files } = repoPages();
    const heard: string[] = [];
    let calls = 0;
    const early: number[] = [];
    const fetch: RawFetch = async () => {
      calls += 1;
      if (calls === LIVE_CONCURRENCY + 1) early.push(heard.length);
      throw new Error("offline");
    };
    const result = await evaluateLiveSizes(pkg, site(...files), "https://example.com", fetch, (line) =>
      heard.push(line),
    );
    expect(early).toEqual([1]);
    expect(heard).toEqual(result.lines);
    expect(result.ok).toBe(false);
  });
});
