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
 * with the build. Any other header (a `Set-Cookie`, an `Authorization`, whatever the measured site adds) never enters
 * the result: Lighthouse CI keeps the reports of a failed run. The deploy gate's security headers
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
