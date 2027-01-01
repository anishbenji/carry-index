/**
 * What the gate's own Lighthouse audit writes into each result (`lighthouse-config.ts` writes it, `lighthouse.ts`
 * reads it). Its own module so the gate can read results without loading the config, which loads Lighthouse.
 */

/** The categories the gate reads; Lighthouse runs no other. */
export const GATE_CATEGORIES = ["performance", "accessibility", "best-practices", "seo"] as const;

/**
 * The audit holding what the gate checks against the build, in its `details`: each response's SHA-256 and headers in
 * `items` (`ReceivedBody`), each document response's headers again in `documents` (`ReceivedDocument`), and the
 * robots.txt Lighthouse scored in `robotsTxt` (`ReceivedRobotsTxt`).
 */
export const RESPONSE_BODIES_AUDIT = "carry-response-bodies";

/**
 * The only response headers the gate records, lower case: the ones the built `_headers` sets, which the gate compares
 * with the build. Lighthouse CI keeps the reports of a failed run, so it retains raw values only for these headers.
 * Any other header (a `Set-Cookie`, an `Authorization`, whatever the measured site adds) never enters the result,
 * except the bounded, normalized values of `DIAGNOSTIC_HEADERS`.
 * The deploy gate's security headers
 * (`REQUIRED_HEADERS` in `packages/deploy/src/headers.ts`), `X-Robots-Tag` and `Cache-Control`; a name the built
 * `_headers` sets that is not here fails the gate as one it cannot check.
 */
export const RECORDED_HEADERS = [
  "content-security-policy",
  "strict-transport-security",
  "x-content-type-options",
  "referrer-policy",
  "permissions-policy",
  "cross-origin-opener-policy",
  "cross-origin-resource-policy",
  "x-robots-tag",
  "cache-control",
] as const;

/** The diagnostic headers of the measured page and its files. Only normalized values go into the report. */
export const DIAGNOSTIC_HEADERS = ["cf-cache-status", "cf-ray", "content-encoding", "speculation-rules"] as const;

export interface NavigationDiagnostics {
  requestStartedAt: string | null;
  connectMs: number | null;
  tlsMs: number | null;
  requestWaitMs: number | null;
  connectionReused: boolean | null;
  protocol: string | null;
  cacheStatus: string | null;
  edgeLocation: string | null;
  contentEncoding: string | null;
  /**
   * Left out when the page came without a `Speculation-Rules` header: our build sets none, so the edge added it.
   * `known` names only `SPECULATION_RULES_PATH`; `other` is any other value.
   */
  speculationRules?: string;
}

/** Where Cloudflare's Speed Brain has Chromium fetch its rules, by the header it adds to a page. */
export const SPECULATION_RULES_PATH = "/cdn-cgi/speculation";

/** Where one of the page's own files was answered from: its cache status and Cloudflare location, null when unknown. */
export interface FileEdge extends Pick<NavigationDiagnostics, "cacheStatus" | "edgeLocation"> {
  url: string;
}

/** Accept the canonical UTC format emitted by the deploy CLI and by the gatherer. */
export function utcTimestamp(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value ? value : null;
}

function knownValue(value: unknown, known: readonly string[]): string | null {
  return typeof value === "string" && known.includes(value) ? value : null;
}

function milliseconds(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Diagnostic fields are optional even in a valid report. Invalid values cannot affect verification or enter logs. */
export function readNavigationDiagnostics(value: unknown): NavigationDiagnostics | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  const fields = value as Record<string, unknown>;
  const connectionReused = typeof fields.connectionReused === "boolean" ? fields.connectionReused : null;
  const speculationRules = knownValue(fields.speculationRules, ["known", "other"]);
  return {
    requestStartedAt: utcTimestamp(fields.requestStartedAt),
    connectMs: connectionReused === false ? milliseconds(fields.connectMs) : null,
    tlsMs: connectionReused === false ? milliseconds(fields.tlsMs) : null,
    requestWaitMs: milliseconds(fields.requestWaitMs),
    connectionReused,
    protocol: knownValue(fields.protocol, ["http/0.9", "http/1.0", "http/1.1", "h2", "h2c", "h3"]),
    cacheStatus: knownValue(fields.cacheStatus, [
      "HIT",
      "MISS",
      "NONE",
      "UNKNOWN",
      "NONE/UNKNOWN",
      "EXPIRED",
      "STALE",
      "BYPASS",
      "REVALIDATED",
      "UPDATING",
      "DYNAMIC",
    ]),
    edgeLocation:
      typeof fields.edgeLocation === "string" && /^[A-Z]{3}$/.test(fields.edgeLocation) ? fields.edgeLocation : null,
    contentEncoding: knownValue(fields.contentEncoding, ["br", "gzip", "deflate", "zstd", "compress", "identity"]),
    ...(speculationRules === null ? {} : { speculationRules }),
  };
}

/** Like the navigation's diagnostics, optional and unable to fail a report: an entry without a URL is left out. */
export function readFileEdges(value: unknown): FileEdge[] {
  return (Array.isArray(value) ? value : []).flatMap((item: unknown) => {
    const url = (item as { url?: unknown } | null)?.url;
    const known = readNavigationDiagnostics(item);
    return typeof url === "string" && known !== undefined
      ? [{ url, cacheStatus: known.cacheStatus, edgeLocation: known.edgeLocation }]
      : [];
  });
}

/**
 * Response headers as the gate records them: only `RECORDED_HEADERS`, by lower-case name, each with its values as
 * Chromium received them (a repeated header is several values).
 */
export type ReceivedHeaders = Record<string, string[]>;

/**
 * One response of the measured load: its URL, its recorded headers, and the SHA-256 of the decoded body Chromium
 * received or why not.
 */
export type ReceivedBody = ({ url: string; sha256: string } | { url: string; error: string }) & {
  headers: ReceivedHeaders;
};

/** A document response of the measured load: its URL and its recorded headers. */
export interface ReceivedDocument {
  url: string;
  headers: ReceivedHeaders;
}

/**
 * The robots.txt Lighthouse fetched and the SEO category scored (its `RobotsTxt` artifact): the HTTP status, null
 * when the fetch failed, and the SHA-256 of the text, null when there was none.
 */
export interface ReceivedRobotsTxt {
  status: number | null;
  sha256: string | null;
}
