/**
 * What the gate's own Lighthouse audit writes into each result (`lighthouse-config.ts` writes it, `lighthouse.ts`
 * reads it). Its own module so the gate can read results without loading the config, which loads Lighthouse.
 */

/** The categories the gate reads; Lighthouse runs no other. */
export const GATE_CATEGORIES = ["performance", "accessibility", "best-practices", "seo"] as const;

/**
 * The audit holding what the gate checks against the build, in its `details`: each response body's SHA-256 in
 * `items` (`ReceivedBody`), each document response's headers in `documents` (`ReceivedDocument`), and the robots.txt
 * Lighthouse scored in `robotsTxt` (`ReceivedRobotsTxt`).
 */
export const RESPONSE_BODIES_AUDIT = "carry-response-bodies";

/** One response of the measured load: its URL, and the SHA-256 of the decoded body Chromium received or why not. */
export type ReceivedBody = { url: string; sha256: string } | { url: string; error: string };

/**
 * A document response of the measured load: its URL and every header it carried, by lower-case name, each with its
 * values as Chromium received them (a repeated header is several values).
 */
export interface ReceivedDocument {
  url: string;
  headers: Record<string, string[]>;
}

/**
 * The robots.txt Lighthouse fetched and the SEO category scored (its `RobotsTxt` artifact): the HTTP status, null
 * when the fetch failed, and the SHA-256 of the text, null when there was none.
 */
export interface ReceivedRobotsTxt {
  status: number | null;
  sha256: string | null;
}
