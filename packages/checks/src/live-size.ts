import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { join, sep } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { NOT_FOUND_PROBE } from "../../deploy/src/redirects.ts";
import type { RouteBudgets } from "../../deploy/src/route-budgets.ts";
import { parseLimit } from "./edge.ts";
import { listFiles } from "./files.ts";
import { largestPassingSize, matchRouteTypes } from "./route-budgets.ts";

/**
 * The live size check (site audit P-2): after a deploy, every built page is fetched from the live site twice, asking
 * for Brotli alone and for gzip alone, and the bytes the edge sends are held to the budget its route type gives in
 * `packages/deploy/route-budgets.json` (ADR-0017 amendment of 4 Dec 2026), the same largest passing size `bun run size` uses. `bun run size` measures the built files at the edge's levels (`edge.ts`); this checks
 * what the edge actually serves. A deploy takes a while to reach every edge location, so a reply is measured only
 * once its decoded body is the built file's, and a stale one is asked for again within a bounded window. A page that
 * never serves the built file with a 200, arrives uncompressed (the edge's compression rule stopped applying) or in
 * another encoding, or cannot be fetched, fails, and so does a built page with no size row for either encoding.
 */

export type LiveEncoding = "br" | "gzip";

export interface RawResponse {
  status: number;
  /** The `content-encoding` header, or undefined when the reply has none. */
  contentEncoding: string | undefined;
  /** The `content-type` header, as `rawFetch` reports it. */
  contentType?: string | undefined;
  /** The body's bytes as they arrived, still encoded. */
  bytes: number;
  /** The SHA-256 of the decoded body; undefined when it does not decode (or decodes past the size cap). */
  sha256: string | undefined;
  /** Every header as it arrived, repeats apart: name, value, name, value (Node's own `rawHeaders`). Never print one. */
  rawHeaders?: readonly string[];
}

/**
 * Fetches a URL asking for one encoding only and reports the reply's status, encoding, encoded size and body hash.
 * `atMostMs` shortens the fetch's own time limit for this one request.
 */
export type RawFetch = (url: string, encoding: LiveEncoding, atMostMs?: number) => Promise<RawResponse>;

export interface LiveTarget {
  /** The page's path on the site (the built file `fabrics/ultra.html` is `/fabrics/ultra`). */
  path: string;
  /** The status the page answers with when it is not 200: the not-found page's 404. */
  status?: number;
  encoding: LiveEncoding;
  limit: number;
  /** The SHA-256 of the built file, which the live body must match before it is measured. */
  sha256: string;
}

export interface LiveResult {
  ok: boolean;
  lines: string[];
}

/** Where size rows name the built site; a deploy checks the same files from the downloaded artifact. */
const SITE_PREFIX = "apps/web/dist/client/";

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** The path a built page is served at (`html_handling: drop-trailing-slash`). */
const sitePath = (file: string): string => encodeURI(`/${file.replace(/\.html$/, "").replace(/(^|\/)index$/, "")}`);

/** The built not-found page. The not-found handler answers `NOT_FOUND_PROBE` with it and a 404. */
const NOT_FOUND_FILE = "404.html";

export { NOT_FOUND_PROBE };

/**
 * The pages to check: every HTML file in the built site at `siteDir`, each at both encodings, with the limit the root
 * package.json's `size-limit` rows give it. A row's path is one pattern or a list of patterns, resolved against the
 * built files as `edge.ts` resolves them; every page a row matches is held to that row's limit on its own (the
 * smallest limit where several rows match it). Rows that match no HTML page (scripts, drawings, the font) are
 * skipped. It is a problem, so the check never passes by leaving a page out, when: a built page has no row for an
 * encoding; a pattern naming an HTML file matches no built page; a page row has no readable limit, no single encoding
 * or an exclusion pattern; or the folder holds no page.
 */
export function liveTargets(pkg: unknown, siteDir: string): { targets: LiveTarget[]; problems: string[] } {
  const raw = typeof pkg === "object" && pkg !== null ? (pkg as { "size-limit"?: unknown })["size-limit"] : undefined;
  const rows = Array.isArray(raw) ? raw : [];
  const pages = listFiles(siteDir, ".", (name) => name.endsWith(".html"));
  if (pages.length === 0) return { targets: [], problems: [`live size: the built site ${siteDir} holds no HTML page`] };
  const built = new Set(pages);
  const targets = new Map<string, LiveTarget>();
  const problems: string[] = [];
  for (const row of rows) {
    const { path, limit, gzip, brotli } = (typeof row === "object" && row !== null ? row : {}) as {
      path?: unknown;
      limit?: unknown;
      gzip?: unknown;
      brotli?: unknown;
    };
    const patterns = (Array.isArray(path) ? path : [path]).filter((p): p is string => typeof p === "string");
    const excluded = patterns.filter((p) => p.startsWith("!"));
    if (excluded.length > 0) {
      for (const pattern of excluded) problems.push(`live size: ${pattern}: an exclusion pattern is not supported`);
      continue;
    }
    const files = new Set<string>();
    for (const pattern of patterns) {
      const matched = pattern.startsWith(SITE_PREFIX)
        ? globSync(pattern.slice(SITE_PREFIX.length), { cwd: siteDir })
            .map((file) => file.split(sep).join("/"))
            .filter((file) => built.has(file))
        : [];
      if (matched.length === 0 && pattern.endsWith(".html")) {
        problems.push(`live size: ${pattern}: matches no built page`);
      }
      for (const file of matched) files.add(file);
    }
    if (files.size === 0) continue;
    const label = patterns.join(", ");
    const max = typeof limit === "string" ? parseLimit(limit) : undefined;
    if (max === undefined) {
      problems.push(`live size: ${label}: has no readable limit`);
      continue;
    }
    if ((gzip === true) === (brotli === true)) {
      problems.push(`live size: ${label}: names neither gzip nor Brotli alone`);
      continue;
    }
    const encoding: LiveEncoding = gzip === true ? "gzip" : "br";
    for (const file of pages.filter((page) => files.has(page))) {
      const key = `${encoding} ${file}`;
      const known = targets.get(key);
      if (known) known.limit = Math.min(known.limit, max);
      else {
        const hash = sha256(readFileSync(join(siteDir, file)));
        targets.set(
          key,
          file === NOT_FOUND_FILE
            ? { path: NOT_FOUND_PROBE, status: 404, encoding, limit: max, sha256: hash }
            : { path: sitePath(file), encoding, limit: max, sha256: hash },
        );
      }
    }
  }
  for (const file of pages) {
    if (!targets.has(`gzip ${file}`)) problems.push(`live size: ${file}: a built page with no gzip size row`);
    if (!targets.has(`br ${file}`)) problems.push(`live size: ${file}: a built page with no Brotli size row`);
  }
  return { targets: [...targets.values()], problems };
}

/**
 * Size rows for the built site at `siteDir` from the route budgets: a gzip and a Brotli row per built page, at its
 * route type's largest passing size (`largestPassingSize`). A page that matches no route type, or several, is a
 * problem; so is a site with pages but no `404.html`, whose probe ADR-0046 requires. A site with no page gets no rows,
 * which `liveTargets` refuses.
 */
export function routeBudgetRows(
  budgets: RouteBudgets,
  siteDir: string,
): { pkg: { "size-limit": { path: string; gzip?: true; brotli?: true; limit: string }[] }; problems: string[] } {
  const pages = listFiles(siteDir, ".", (name) => name.endsWith(".html"));
  const { types, problems } = matchRouteTypes(pages, budgets);
  if (pages.length > 0 && !pages.includes(NOT_FOUND_FILE)) {
    problems.push("route size: the built site has no 404.html, so the not-found probe (ADR-0046) cannot run");
  }
  const rows = [...types].flatMap(([page, type]) => {
    const row = budgets.routeTypes[type];
    if (row === undefined) return [];
    const limit = `${largestPassingSize(row)} B`;
    const path = `${SITE_PREFIX}${page}`;
    return [
      { path, gzip: true as const, limit },
      { path, brotli: true as const, limit },
    ];
  });
  return {
    pkg: { "size-limit": rows },
    problems: problems.map((problem) => problem.replace(/^route size:/, "live size:")),
  };
}

/** Each live request's time limit. */
export const LIVE_REQUEST_TIMEOUT_MS = 6000;

/**
 * How many live requests run at once. With one round as ceil(page rows / this) x the request limit, the longer of two
 * rounds and LIVE_FRESH_WINDOW_MS plus a round must stay inside the workflow step's own limit, or a slow site gets the
 * step killed before it names a page (a test holds this).
 */
export const LIVE_CONCURRENCY = 96;

/**
 * How long, from the first request, an edge location may go on serving the previous build. A new round of requests starts
 * only inside this window, but for the one second chance a slow first round leaves owing (`evaluateLiveSizes`).
 */
export const LIVE_FRESH_WINDOW_MS = 90_000;

/** The pause before asking again for the pages that were not yet the deployed build. */
export const LIVE_RETRY_DELAY_MS = 5000;

/** The time and the pause between rounds; a seam so tests never wait. */
export interface LiveClock {
  now(): number;
  /** Resolves after `ms`, or as soon as `signal` aborts: the caller checks the signal. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export const liveClock: LiveClock = {
  now: () => performance.now(),
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const done = (): void => {
        clearTimeout(id);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      const id = setTimeout(done, ms);
      signal?.addEventListener("abort", done, { once: true });
    }),
};

/**
 * A target's verdict: final, or `stale` (why there is no reply from the deployed build) when it is worth asking again.
 * `late` is a reply that did not finish in time, which shows nothing about which build the edge holds.
 */
type Verdict = { ok: boolean; line: string } | { stale: string; late?: true };

const where = ({ path, encoding }: LiveTarget): string => `live size: ${path} ${encoding}`;

const failed = (target: LiveTarget, why: string): { ok: boolean; line: string } => ({
  ok: false,
  line: `${where(target)}: FAIL (${why}), limit ${target.limit} B`,
});

/** Fetches one target and, once the reply is the built file, judges it against its budget. */
async function checkTarget(target: LiveTarget, origin: string, fetch: RawFetch): Promise<Verdict> {
  const { path, encoding, limit } = target;
  let reply: RawResponse;
  try {
    reply = await fetch(`${origin}${path}`, encoding);
  } catch (error) {
    const cause = error instanceof IncompleteResponseError ? error.cause : error;
    if (cause instanceof LateReplyError) return { stale: cause.message, late: true };
    return failed(target, `request failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  const expected = target.status ?? 200;
  if (reply.status !== expected) return { stale: `HTTP ${reply.status}, expected ${expected}` };
  const measured = `${where(target)}: ${reply.bytes} B, limit ${limit} B`;
  const wrongEncoding =
    reply.contentEncoding !== undefined && reply.contentEncoding !== encoding
      ? `served as ${reply.contentEncoding}, asked for ${encoding}`
      : undefined;
  // An encoding the check cannot decode cannot be compared with the built file, and no newer build would change it.
  if (wrongEncoding !== undefined && !DECODABLE.has(reply.contentEncoding ?? "")) {
    return { ok: false, line: `${measured}: FAIL (${wrongEncoding})` };
  }
  if (reply.sha256 !== target.sha256) return { stale: "the body differs from the built file" };
  const problem =
    reply.contentEncoding === undefined
      ? "served uncompressed, no content-encoding; the edge's compression rule did not apply"
      : (wrongEncoding ?? (reply.bytes > limit ? "over budget" : undefined));
  return { ok: problem === undefined, line: `${measured}: ${problem === undefined ? "pass" : `FAIL (${problem})`}` };
}

/**
 * Fetches every page of the built site at `siteDir` from `origin`, `LIVE_CONCURRENCY` at a time, and holds each to its
 * budget. Pages that are not yet the deployed build, or whose reply timed out, are asked for again, round after round, until
 * `LIVE_FRESH_WINDOW_MS` is spent; then they fail. On a large site a slow first round can outlast that window by itself,
 * so one more round then asks again for what its single request could not settle: a page asked for inside the window,
 * whose edge had not had its full time, and a reply that timed out. An old copy served after the window fails at once.
 * Every target is checked even after one fails, so a red run lists
 * every page that is over or broken. Lines come in row order, and `onLine` hears each as soon as it and every line
 * before it are known, so a run that is killed part-way still shows the pages it reached. Fails without fetching
 * anything when the rows do not cover the built pages.
 */
export async function evaluateLiveSizes(
  pkg: unknown,
  siteDir: string,
  origin: string,
  fetch: RawFetch,
  onLine: (line: string) => void = () => {},
  clock: LiveClock = liveClock,
): Promise<LiveResult> {
  const { targets, problems } = liveTargets(pkg, siteDir);
  if (problems.length > 0) {
    for (const problem of problems) onLine(problem);
    return { ok: false, lines: problems };
  }
  const known: (string | undefined)[] = [];
  const lines: string[] = [];
  let ok = true;
  const record = (index: number, result: { ok: boolean; line: string }): void => {
    if (!result.ok) ok = false;
    known[index] = result.line;
    for (let line = known[lines.length]; line !== undefined; line = known[lines.length]) {
      lines.push(line);
      onLine(line);
    }
  };
  const start = clock.now();
  let pending = [...targets.entries()];
  for (let round = 1; pending.length > 0; round += 1) {
    const stale: { index: number; target: LiveTarget; why: string; unsettled: boolean }[] = [];
    // One iterator shared by every worker, so each target is taken once a round.
    const queue = pending.values();
    const worker = async (): Promise<void> => {
      for (const [index, target] of queue) {
        const inWindow = clock.now() - start < LIVE_FRESH_WINDOW_MS;
        const verdict = await checkTarget(target, origin, fetch);
        if ("stale" in verdict) {
          stale.push({ index, target, why: verdict.stale, unsettled: inWindow || verdict.late === true });
        } else record(index, verdict);
      }
    };
    await Promise.all(Array.from({ length: LIVE_CONCURRENCY }, worker));
    stale.sort((a, b) => a.index - b.index);
    const closed = clock.now() - start + LIVE_RETRY_DELAY_MS >= LIVE_FRESH_WINDOW_MS;
    const window = `${LIVE_FRESH_WINDOW_MS / 1000} s`;
    const again: [number, LiveTarget][] = [];
    for (const { index, target, why, unsettled } of stale) {
      if (!closed || (round === 1 && unsettled)) again.push([index, target]);
      else record(index, failed(target, `not the deployed build after ${window}: ${why}`));
    }
    // No pause once the window has closed: the round that outlasted it was pause enough.
    if (again.length > 0 && !closed) await clock.sleep(LIVE_RETRY_DELAY_MS);
    pending = again;
  }
  return { ok, lines };
}

/**
 * The live size check as the deploy runs it: the route budgets (as `loadRouteBudgets` returns them) turned into size
 * rows for the built site at `siteDir`, then `evaluateLiveSizes`. A budget file that did not load, a page with no single
 * route type or a missing `404.html` fails before the first request, so nothing is fetched.
 */
export async function evaluateLiveRouteSizes(
  loaded: { ok: true; budgets: RouteBudgets } | { ok: false; problems: string[] },
  siteDir: string,
  origin: string,
  fetch: RawFetch,
  onLine: (line: string) => void = () => {},
  clock: LiveClock = liveClock,
): Promise<LiveResult> {
  const rows = loaded.ok ? routeBudgetRows(loaded.budgets, siteDir) : { pkg: {}, problems: loaded.problems };
  if (rows.problems.length > 0) {
    for (const problem of rows.problems) onLine(problem);
    return { ok: false, lines: rows.problems };
  }
  return evaluateLiveSizes(rows.pkg, siteDir, origin, fetch, onLine, clock);
}

/** Starts a timer and returns its cancel; a seam so tests can fire a deadline without waiting for it. */
export type SetTimer = (callback: () => void, ms: number) => () => void;

const realTimer: SetTimer = (callback, ms) => {
  const id = setTimeout(callback, ms);
  return () => clearTimeout(id);
};

/** A page is a few tens of kilobytes; anything far larger is not a page, and reading stops. */
const MAX_BODY_BYTES = 5_000_000;

/** The encodings whose body the check can compare with the built file. */
const DECODABLE: ReadonlySet<string> = new Set(["br", "gzip"]);

/** The SHA-256 of a reply's decoded body, decoding at most `maxBytes`; undefined when that cannot be done. */
function bodyHash(body: Buffer, contentEncoding: string | undefined, maxBytes: number): string | undefined {
  if (contentEncoding === undefined) return sha256(body);
  if (!DECODABLE.has(contentEncoding)) return undefined;
  const decode = contentEncoding === "br" ? brotliDecompressSync : gunzipSync;
  try {
    return sha256(decode(body, { maxOutputLength: maxBytes }));
  } catch {
    // Corrupt or oversized: not the built file, which the caller reports.
    return undefined;
  }
}

/** The reply did not finish in time. One slow request says little about the page, so it is asked for again. */
export class LateReplyError extends Error {
  constructor(timeoutMs: number) {
    super(`no complete reply within ${timeoutMs} ms`);
  }
}

/** Headers arrived, so a failed body read still has an observed HTTP status. */
export class IncompleteResponseError extends Error {
  readonly status: number;

  constructor(status: number, cause: Error) {
    super(cause.message, { cause });
    this.status = status;
  }
}

/**
 * A `RawFetch` over Node's own HTTP client, which neither decodes the body nor follows redirects, so the bytes it
 * counts are the bytes the edge sent (it decodes a copy only to hash it). It sends `Accept-Encoding` with the one encoding asked for. A reply that has not
 * finished within `timeoutMs` of the request (or the request's own `atMostMs`, when shorter) is abandoned and the promise rejects, as does one whose body passes
 * `maxBytes`. Once `signal` aborts, the request in flight is abandoned and every later one rejects before it is sent,
 * each with the signal's reason.
 */
export function rawFetch(
  timeoutMs: number,
  setTimer: SetTimer = realTimer,
  maxBytes: number = MAX_BODY_BYTES,
  signal?: AbortSignal,
): RawFetch {
  return (url, encoding, atMostMs = timeoutMs) =>
    new Promise<RawResponse>((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const limitMs = Math.min(timeoutMs, atMostMs);
      let status: number | undefined;
      const fail = (error: Error) => reject(status === undefined ? error : new IncompleteResponseError(status, error));
      const send = url.startsWith("http:") ? httpRequest : httpsRequest;
      const req = send(
        url,
        { method: "GET", headers: { "accept-encoding": encoding, "user-agent": "carry-journal-live-size-check" } },
        (res) => {
          status = res.statusCode;
          let bytes = 0;
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes <= maxBytes) {
              chunks.push(chunk);
              return;
            }
            const large = new Error(`the reply is over ${maxBytes} B`);
            cancel();
            // Rejects first, as the deadline does below.
            fail(large);
            req.destroy(large);
          });
          res.on("end", () => {
            cancel();
            const header = res.headers["content-encoding"];
            resolve({
              status: res.statusCode ?? 0,
              contentEncoding: header,
              contentType: res.headers["content-type"],
              bytes,
              sha256: bodyHash(Buffer.concat(chunks), header, maxBytes),
              rawHeaders: res.rawHeaders,
            });
          });
          res.on("error", (error) => {
            cancel();
            fail(error);
          });
        },
      );
      const cancelTimer = setTimer(() => {
        signal?.removeEventListener("abort", onAbort);
        const late = new LateReplyError(limitMs);
        // Rejects first: once a reply has started, destroying the request surfaces as the reply's own "aborted".
        fail(late);
        req.destroy(late);
      }, limitMs);
      const onAbort = (): void => {
        cancel();
        reject(signal?.reason);
        req.destroy(signal?.reason instanceof Error ? signal.reason : new Error("aborted"));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      const cancel = (): void => {
        cancelTimer();
        signal?.removeEventListener("abort", onAbort);
      };
      req.on("error", (error) => {
        cancel();
        fail(error);
      });
      req.end();
    });
}
