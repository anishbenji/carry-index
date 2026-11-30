import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { parseLimit } from "./edge.ts";

/**
 * The live size check (site audit P-2): after a deploy, every public page is fetched from the live site twice, asking
 * for Brotli alone and for gzip alone, and the bytes the edge sends are held to the budget the page's `size-limit`
 * row gives for that encoding. `bun run size` measures the built files at the edge's levels (`edge.ts`); this checks
 * what the edge actually serves. A page that does not answer 200, arrives uncompressed (the edge's compression rule
 * stopped applying) or in another encoding, or cannot be fetched, fails too.
 */

export type LiveEncoding = "br" | "gzip";

export interface RawResponse {
  status: number;
  /** The `content-encoding` header, or undefined when the reply has none. */
  contentEncoding: string | undefined;
  /** The body's bytes as they arrived, still encoded. */
  bytes: number;
}

/** Fetches a URL asking for one encoding only and reports the reply's status, encoding and encoded size. */
export type RawFetch = (url: string, encoding: LiveEncoding) => Promise<RawResponse>;

export interface LiveTarget {
  /** The page's path on the site, as its `size-limit` row's file names it (`fabrics/ultra.html` is `/fabrics/ultra`). */
  path: string;
  encoding: LiveEncoding;
  limit: number;
}

export interface LiveResult {
  ok: boolean;
  lines: string[];
}

/** A `size-limit` row for one built page; the page's site path is the file's path without `.html`. */
const PAGE_ROW = /^apps\/web\/dist\/client\/((?:[\w-]+\/)*[\w-]+)\.html$/;

/**
 * The pages to check, read from the root package.json's `size-limit` rows: each row whose path is one built HTML
 * page gives that page, its encoding (`gzip: true` or `brotli: true`, exactly one) and its limit. Every other row
 * (scripts, drawings, the font) is skipped. A page row with no readable limit or no single encoding is a problem, and
 * so is a list with no page rows at all, so the check never passes by checking nothing.
 */
export function liveTargets(pkg: unknown): { targets: LiveTarget[]; problems: string[] } {
  const raw = typeof pkg === "object" && pkg !== null ? (pkg as { "size-limit"?: unknown })["size-limit"] : undefined;
  const rows = Array.isArray(raw) ? raw : [];
  const targets: LiveTarget[] = [];
  const problems: string[] = [];
  for (const row of rows) {
    const { path, limit, gzip, brotli } = (typeof row === "object" && row !== null ? row : {}) as {
      path?: unknown;
      limit?: unknown;
      gzip?: unknown;
      brotli?: unknown;
    };
    const page = typeof path === "string" ? PAGE_ROW.exec(path)?.[1] : undefined;
    if (page === undefined) continue;
    const max = typeof limit === "string" ? parseLimit(limit) : undefined;
    if (max === undefined) {
      problems.push(`live size: ${path}: has no readable limit`);
      continue;
    }
    if ((gzip === true) === (brotli === true)) {
      problems.push(`live size: ${path}: names neither gzip nor Brotli alone`);
      continue;
    }
    targets.push({ path: `/${page}`, encoding: gzip === true ? "gzip" : "br", limit: max });
  }
  if (targets.length === 0 && problems.length === 0) {
    problems.push('live size: the root package.json\'s "size-limit" rows name no HTML page');
  }
  return { targets, problems };
}

/**
 * Fetches every target from `origin`, one request at a time, and holds each to its budget. Every target is checked
 * even after one fails, so a red run lists every page that is over or broken. Fails without fetching anything when
 * the rows have a problem.
 */
/**
 * Each live request's time limit. The check runs the page rows one at a time, so rows x this limit must stay inside
 * the workflow step's own limit, or a slow site gets the step killed before it names a page (a test holds this).
 */
export const LIVE_REQUEST_TIMEOUT_MS = 4000;

/**
 * Fetches every page row from `origin` and judges it against its budget. `onLine` hears each line as soon as it is
 * known, so a run that is killed part-way still shows the pages it reached.
 */
export async function evaluateLiveSizes(
  pkg: unknown,
  origin: string,
  fetch: RawFetch,
  onLine: (line: string) => void = () => {},
): Promise<LiveResult> {
  const { targets, problems } = liveTargets(pkg);
  if (problems.length > 0) {
    for (const problem of problems) onLine(problem);
    return { ok: false, lines: problems };
  }
  const collected: string[] = [];
  const lines = {
    push(line: string): void {
      collected.push(line);
      onLine(line);
    },
  };
  let ok = true;
  for (const { path, encoding, limit } of targets) {
    const where = `live size: ${path} ${encoding}`;
    let reply: RawResponse;
    try {
      reply = await fetch(`${origin}${path}`, encoding);
    } catch (error) {
      ok = false;
      lines.push(
        `${where}: FAIL (request failed: ${error instanceof Error ? error.message : String(error)}), limit ${limit} B`,
      );
      continue;
    }
    if (reply.status !== 200) {
      ok = false;
      lines.push(`${where}: FAIL (HTTP ${reply.status}, expected 200), limit ${limit} B`);
      continue;
    }
    const measured = `${where}: ${reply.bytes} B, limit ${limit} B`;
    const problem =
      reply.contentEncoding === undefined
        ? "served uncompressed, no content-encoding; the edge's compression rule did not apply"
        : reply.contentEncoding !== encoding
          ? `served as ${reply.contentEncoding}, asked for ${encoding}`
          : reply.bytes > limit
            ? "over budget"
            : undefined;
    if (problem !== undefined) ok = false;
    lines.push(`${measured}: ${problem === undefined ? "pass" : `FAIL (${problem})`}`);
  }
  return { ok, lines: collected };
}

/** Starts a timer and returns its cancel; a seam so tests can fire a deadline without waiting for it. */
export type SetTimer = (callback: () => void, ms: number) => () => void;

const realTimer: SetTimer = (callback, ms) => {
  const id = setTimeout(callback, ms);
  return () => clearTimeout(id);
};

/** A page is a few tens of kilobytes; anything far larger is not a page, and reading stops. */
const MAX_BODY_BYTES = 5_000_000;

/**
 * A `RawFetch` over Node's own HTTP client, which neither decodes the body nor follows redirects, so the bytes it
 * counts are the bytes the edge sent. It sends `Accept-Encoding` with the one encoding asked for. A reply that has not
 * finished within `timeoutMs` of the request is abandoned and the promise rejects.
 */
export function rawFetch(timeoutMs: number, setTimer: SetTimer = realTimer): RawFetch {
  return (url, encoding) =>
    new Promise<RawResponse>((resolve, reject) => {
      const send = url.startsWith("http:") ? httpRequest : httpsRequest;
      const req = send(
        url,
        { method: "GET", headers: { "accept-encoding": encoding, "user-agent": "carry-journal-live-size-check" } },
        (res) => {
          let bytes = 0;
          res.on("data", (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes > MAX_BODY_BYTES) req.destroy(new Error(`the reply is over ${MAX_BODY_BYTES} B`));
          });
          res.on("end", () => {
            cancel();
            const header = res.headers["content-encoding"];
            resolve({ status: res.statusCode ?? 0, contentEncoding: header === undefined ? undefined : header, bytes });
          });
          res.on("error", (error) => {
            cancel();
            reject(error);
          });
        },
      );
      const cancel = setTimer(() => {
        const late = new Error(`no complete reply within ${timeoutMs} ms`);
        // Rejects first: once a reply has started, destroying the request surfaces as the reply's own "aborted".
        reject(late);
        req.destroy(late);
      }, timeoutMs);
      req.on("error", (error) => {
        cancel();
        reject(error);
      });
      req.end();
    });
}
