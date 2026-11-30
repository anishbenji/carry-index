import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { REPO_ROOT } from "../src/cli/root.ts";
import type { LiveEncoding, RawFetch, RawResponse } from "../src/live-size.ts";
import {
  evaluateLiveSizes,
  LIVE_CONCURRENCY,
  LIVE_REQUEST_TIMEOUT_MS,
  liveTargets,
  rawFetch,
} from "../src/live-size.ts";

const ORIGIN = "https://www.example.com";

/** Two pages, each with a gzip and a Brotli row, as the root package.json writes them. */
const ROWS = [
  { name: "page a, gzip", path: "apps/web/dist/client/a.html", gzip: true, limit: "14 kB" },
  { name: "page a, Brotli", path: "apps/web/dist/client/a.html", brotli: true, limit: "14 kB" },
  { name: "page b, gzip", path: "apps/web/dist/client/notes/b.html", gzip: true, limit: "40 kB" },
  { name: "page b, Brotli", path: "apps/web/dist/client/notes/b.html", brotli: true, limit: "40 kB" },
  { name: "a script", path: "apps/web/dist/client/assets/controls-*.js", brotli: true, limit: "7 kB" },
  { name: "the font", path: "apps/web/dist/client/assets/*.woff2", gzip: false, brotli: false, limit: "63 kB" },
];

/** A fetch that answers every request from `answer`, recording what it was asked. */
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

const ok = (bytes: number, encoding: string | undefined): RawResponse => ({
  status: 200,
  contentEncoding: encoding,
  bytes,
});

describe("liveTargets", () => {
  it("takes one target per HTML page row, its encoding and its limit, and skips the other rows", () => {
    expect(liveTargets({ "size-limit": ROWS })).toEqual({
      targets: [
        { path: "/a", encoding: "gzip", limit: 14000 },
        { path: "/a", encoding: "br", limit: 14000 },
        { path: "/notes/b", encoding: "gzip", limit: 40000 },
        { path: "/notes/b", encoding: "br", limit: 40000 },
      ],
      problems: [],
    });
  });

  it("reports a page row with no readable limit or no single encoding, and a list with no page rows", () => {
    const rows = [
      { path: "apps/web/dist/client/a.html", gzip: true, limit: "lots" },
      { path: "apps/web/dist/client/b.html", limit: "14 kB" },
      { path: "apps/web/dist/client/c.html", gzip: true, brotli: true, limit: "14 kB" },
    ];
    const { targets, problems } = liveTargets({ "size-limit": rows });
    expect(targets).toEqual([]);
    expect(problems).toEqual([
      "live size: apps/web/dist/client/a.html: has no readable limit",
      "live size: apps/web/dist/client/b.html: names neither gzip nor Brotli alone",
      "live size: apps/web/dist/client/c.html: names neither gzip nor Brotli alone",
    ]);
    expect(liveTargets({ "size-limit": [ROWS[4]] }).problems).toEqual([
      'live size: the root package.json\'s "size-limit" rows name no HTML page',
    ]);
    expect(liveTargets({}).problems).toEqual([
      'live size: the root package.json\'s "size-limit" rows name no HTML page',
    ]);
  });

  it("reads this repository's rows: every built page, at Brotli and gzip, at the budget its size rows give", () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      "size-limit": { path: unknown; limit: string }[];
    };
    const pageRows = pkg["size-limit"].filter(
      (row) => typeof row.path === "string" && /^apps\/web\/dist\/client\/.+\.html$/.test(row.path),
    );
    const { targets, problems } = liveTargets(pkg);
    expect(problems).toEqual([]);
    expect(targets).toHaveLength(pageRows.length);
    expect(targets).toContainEqual({ path: "/uhmwpe-backpacks", encoding: "br", limit: 40000 });
    expect(targets).toContainEqual({ path: "/fabrics/ultra", encoding: "gzip", limit: 14000 });
    expect(targets).toContainEqual({ path: "/404", encoding: "br", limit: 14000 });
    for (const path of new Set(targets.map((t) => t.path))) {
      expect(
        targets.filter((t) => t.path === path).map((t) => t.encoding),
        path,
      ).toEqual(["gzip", "br"]);
    }
  });
});

describe("evaluateLiveSizes", () => {
  const pkg = { "size-limit": ROWS.slice(0, 2) };

  it("fetches each page once per encoding from the origin and passes pages at or under their budget", async () => {
    const { fetch, asked } = stub((_url, encoding) => ok(encoding === "br" ? 14000 : 13000, encoding));
    const result = await evaluateLiveSizes(pkg, ORIGIN, fetch);
    expect(asked).toEqual([`${ORIGIN}/a gzip`, `${ORIGIN}/a br`]);
    expect(result).toEqual({
      ok: true,
      lines: ["live size: /a gzip: 13000 B, limit 14000 B: pass", "live size: /a br: 14000 B, limit 14000 B: pass"],
    });
  });

  it("fails a page one byte over its budget, naming the page, encoding, bytes and budget", async () => {
    const { fetch } = stub((_url, encoding) => ok(encoding === "br" ? 14001 : 13000, encoding));
    const result = await evaluateLiveSizes(pkg, ORIGIN, fetch);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain("live size: /a br: 14001 B, limit 14000 B: FAIL (over budget)");
  });

  it("fails a page served with no content-encoding: the edge's compression rule did not apply", async () => {
    const { fetch } = stub((_url, encoding) => ok(900, encoding === "gzip" ? undefined : encoding));
    const result = await evaluateLiveSizes(pkg, ORIGIN, fetch);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain(
      "live size: /a gzip: 900 B, limit 14000 B: FAIL (served uncompressed, no content-encoding; the edge's compression rule did not apply)",
    );
  });

  it("fails a page served in an encoding it was not asked for", async () => {
    const { fetch } = stub(() => ok(900, "zstd"));
    const result = await evaluateLiveSizes(pkg, ORIGIN, fetch);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain("live size: /a br: 900 B, limit 14000 B: FAIL (served as zstd, asked for br)");
  });

  it("fails a page that does not answer 200", async () => {
    const { fetch } = stub((_url, encoding) => ({ status: 404, contentEncoding: encoding, bytes: 3000 }));
    const result = await evaluateLiveSizes(pkg, ORIGIN, fetch);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain("live size: /a gzip: FAIL (HTTP 404, expected 200), limit 14000 B");
  });

  it("fails a page whose request fails, and still checks the rest", async () => {
    const { fetch, asked } = stub((_url, encoding) =>
      encoding === "gzip" ? new Error("getaddrinfo ENOTFOUND") : ok(10, "br"),
    );
    const result = await evaluateLiveSizes(pkg, ORIGIN, fetch);
    expect(result.ok).toBe(false);
    expect(asked).toHaveLength(2);
    expect(result.lines).toEqual([
      "live size: /a gzip: FAIL (request failed: getaddrinfo ENOTFOUND), limit 14000 B",
      "live size: /a br: 10 B, limit 14000 B: pass",
    ]);
  });

  it("keeps the set number of requests in flight and reports in row order, whatever order replies come in", async () => {
    const names = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    const many = {
      "size-limit": names.map((name) => ({ path: `apps/web/dist/client/${name}.html`, brotli: true, limit: "14 kB" })),
    };
    const open: (() => void)[] = [];
    let most = 0;
    const fetch: RawFetch = (url, encoding) =>
      new Promise((done) => {
        // Each reply's size names its page, so a line given to the wrong page would show.
        open.push(() => done(ok(url.charCodeAt(url.length - 1), encoding)));
        most = Math.max(most, open.length);
      });
    const heard: string[] = [];
    const run = evaluateLiveSizes(many, ORIGIN, fetch, (line) => heard.push(line));
    expect(LIVE_CONCURRENCY).toBe(4);
    expect(open).toHaveLength(LIVE_CONCURRENCY);
    // Newest first, so replies arrive out of row order; a zero-delay turn lets the next request start.
    while (open.length > 0) {
      open.pop()?.();
      await new Promise((turn) => setImmediate(turn));
    }
    const result = await run;
    expect(most).toBe(LIVE_CONCURRENCY);
    expect(result.lines).toEqual(
      names.map((name) => `live size: /${name} br: ${name.charCodeAt(0)} B, limit 14000 B: pass`),
    );
    expect(heard).toEqual(result.lines);
  });

  it("fails, fetching nothing, when the rows have a problem", async () => {
    const { fetch, asked } = stub(() => ok(1, "br"));
    const result = await evaluateLiveSizes({ "size-limit": [] }, ORIGIN, fetch);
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

  /** A local server that answers with the page compressed as asked, and records the Accept-Encoding it got. */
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
    expect(br).toEqual({ status: 200, contentEncoding: "br", bytes: brotliCompressSync(page).length });
    expect(gzip).toEqual({ status: 200, contentEncoding: "gzip", bytes: gzipSync(page).length });
  });

  it("does not follow a redirect", async () => {
    const { base } = await serve((_req, res) => {
      res.writeHead(307, { location: "/elsewhere" });
      res.end();
    });
    expect(await rawFetch(5000)(`${base}/a`, "br")).toEqual({ status: 307, contentEncoding: undefined, bytes: 0 });
  });

  it("fails a reply over the size cap as a failure of its own, not a timeout", async () => {
    const { base } = await serve((_req, res) => {
      res.writeHead(200, { "content-encoding": "br" });
      res.end("x".repeat(101));
    });
    // A deadline that never fires, so only the cap can end this request with an error.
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
    // The request's deadline, fired by hand once the server has sent part of a reply and stalled (no real wait).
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
  });
});

describe("the live size check fits its workflow step", () => {
  it("keeps every page row at the request limit inside the step's timeout, with time to start", () => {
    const pkg: unknown = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
    const rows = liveTargets(pkg).targets.length;
    const workflow = readFileSync(join(REPO_ROOT, ".github/workflows/deploy-public.yml"), "utf8");
    const step = /timeout-minutes:\s*(\d+)\s*\n\s*run: node packages\/checks\/src\/cli\/live-size\.ts/.exec(workflow);
    expect(step, "the live size step and its timeout-minutes").not.toBeNull();
    const stepMs = Number(step?.[1]) * 60_000;
    expect(rows).toBeGreaterThan(0);
    // 20 s for Node to start and read the rows.
    expect(Math.ceil(rows / LIVE_CONCURRENCY) * LIVE_REQUEST_TIMEOUT_MS + 20_000).toBeLessThan(stepMs);
  });

  it("hands each line to the caller as soon as it is known, before the run ends", async () => {
    const pkg: unknown = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
    const heard: string[] = [];
    let calls = 0;
    const early: number[] = [];
    const fetch: RawFetch = async () => {
      calls += 1;
      // The first request past the concurrent ones starts only after an earlier one's line has been handed over.
      if (calls === LIVE_CONCURRENCY + 1) early.push(heard.length);
      throw new Error("offline");
    };
    const result = await evaluateLiveSizes(pkg, "https://example.com", fetch, (line) => heard.push(line));
    expect(early).toEqual([1]);
    expect(heard).toEqual(result.lines);
    expect(result.ok).toBe(false);
  });
});
