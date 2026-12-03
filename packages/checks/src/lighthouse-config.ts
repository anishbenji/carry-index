import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ReceivedBody, ReceivedDocument, ReceivedRobotsTxt } from "./lighthouse-audit.ts";
import { GATE_CATEGORIES, RESPONSE_BODIES_AUDIT } from "./lighthouse-audit.ts";

/**
 * The Lighthouse config `bun run lighthouse` runs (Lighthouse CI hands it to each Lighthouse as `configPath`; Node
 * imports this file directly, so it holds only erasable TypeScript).
 *
 * - It is Lighthouse's default config with four changes, built here rather than with `extends: "lighthouse:default"`
 *   because `extends` cannot replace a default gatherer with an implementation (Lighthouse's merge refuses an object
 *   over the default's gatherer name). The default config and the `SourceMaps` and `RobotsTxt` symbols come from the
 *   Lighthouse Lighthouse CI runs (`LIGHTHOUSE_DIR`), so they are the very modules the run uses.
 * - Only the four categories the gate scores run (`GATE_CATEGORIES`). Lighthouse 13's default config also runs the
 *   Agentic Browsing category, whose gatherers fetch the robots.txt and the manifests it points at, which may sit on
 *   another origin; nothing in the gate reads them, so they stay off.
 * - `SourceMaps` finds no source maps and fetches nothing (`NoSourceMaps`). Lighthouse's own gatherer fetches the map
 *   each script names in a `sourceMappingURL` comment or a `SourceMap` header, wherever that points: the measured
 *   site could have Lighthouse fetch any URL. This site ships no source maps, so `[]` is its true artifact.
 * - `RobotsTxt` is fetched by `BoundedRobotsTxt`: from the measured origin only, with no redirect, within
 *   `ROBOTS_TXT_TIMEOUT_MS` and at most `ROBOTS_TXT_MAX_BYTES`. Lighthouse's own gatherer has Chromium fetch it and
 *   reads the whole body into memory, however large the measured site makes it.
 * - `ResponseBodies` hashes the body Chromium received for every response the measured page load got and records
 *   each document response's headers; the `RESPONSE_BODIES_AUDIT` audit writes those, and the SHA-256 of the
 *   robots.txt Lighthouse scored, into the result, so the gate can compare each with the build
 *   (`receivedBodyProblems` in `lighthouse.ts`). It stops the page and fails the run once one response passes
 *   `RESPONSE_MAX_BYTES` or the load `LOAD_MAX_BYTES`, counted across the page and every worker and frame Lighthouse
 *   attaches to, so the measured site cannot make Chromium download unbounded.
 * - Error reporting is off, so a Sentry opt-in saved on this machine never sends a run's errors anywhere. The CLI
 *   flag (`collectArgs`) is what Lighthouse reads first; this setting keeps the config itself saying so.
 */

/** The Lighthouse Lighthouse CI runs, found as Lighthouse CI finds it (`@lhci/cli/src/collect/node-runner.js`). */
export const LIGHTHOUSE_DIR = join(
  createRequire(createRequire(import.meta.url).resolve("@lhci/cli/package.json")).resolve("lighthouse"),
  "..",
  "..",
);

async function lighthouseModule<T>(path: string): Promise<T> {
  return ((await import(pathToFileURL(join(LIGHTHOUSE_DIR, path)).href)) as { default: T }).default;
}

/** The parts of Lighthouse's default config (`core/config/default-config.js`) this config reads. */
interface LighthouseConfig {
  settings?: Record<string, unknown>;
  artifacts: { id: string; gatherer: unknown }[];
  audits: unknown[];
  categories: Record<string, unknown>;
  groups: Record<string, unknown>;
}
const defaultConfig = await lighthouseModule<LighthouseConfig>("core/config/default-config.js");
const LighthouseSourceMaps = await lighthouseModule<{ symbol: symbol }>("core/gather/gatherers/source-maps.js");
const LighthouseRobotsTxt = await lighthouseModule<{ symbol: symbol }>("core/gather/gatherers/seo/robots-txt.js");

const ARTIFACT = "CarryResponseBodies";

/** What the gatherer uses of Lighthouse's CDP session (`core/gather/session.js`). */
interface Session {
  id(): string;
  sendCommand(method: string, params: Record<string, unknown>): Promise<unknown>;
}
/** A CDP event from any target, as Lighthouse's `TargetManager` (`core/gather/driver/target-manager.js`) emits it. */
interface ProtocolEvent {
  method: string;
  params: unknown;
  sessionId: string;
}
interface TargetManager {
  on(event: "protocolevent", listener: (event: ProtocolEvent) => void): void;
  off(event: "protocolevent", listener: (event: ProtocolEvent) => void): void;
}
interface GatherContext {
  driver: { defaultSession: Session; targetManager: TargetManager };
}

interface Response {
  url: string;
  /** The CDP session of the target that made the request: the page's own, or a worker's or a frame's. */
  sessionId: string;
  requestId: string;
  /** Set once the load ends: whether the whole body arrived. */
  finished?: boolean;
}

/** A request's key: request IDs are unique within one target's session only, so a worker's may repeat the page's. */
function requestKey(sessionId: string, requestId: string): string {
  return JSON.stringify([sessionId, requestId]);
}

/** `ResponseBodies`' artifact. */
interface ReceivedLoad {
  bodies: ReceivedBody[];
  documents: ReceivedDocument[];
}

/**
 * CDP's headers, whose names keep their case and whose repeats join on `\n`, by lower-case name with each value.
 * Gathered in a `Map`: on a plain object a header named `Constructor` or `__proto__` would read `Object.prototype`'s.
 */
function headerLists(headers: Record<string, string>): Record<string, string[]> {
  const lists = new Map<string, string[]>();
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    lists.set(key, [...(lists.get(key) ?? []), ...value.split("\n")]);
  }
  return Object.fromEntries(lists);
}

/** The most one response may bring in the measured load: the site's own cap on a file (`MAX_FILE_BYTES`). */
export const RESPONSE_MAX_BYTES = 2 * 1024 * 1024;
/** The most the whole measured load may bring; the site's pages load well under 1 MiB each. */
export const LOAD_MAX_BYTES = 16 * 1024 * 1024;

/**
 * Lighthouse's gatherer contract (`core/gather/base-gatherer.js`): listens to the Network events of the page and of
 * every worker and frame target Lighthouse attaches to (its `TargetManager`'s `protocolevent`, which tags each event
 * with its target's session) from the start of the measured navigation to its end, then asks Chromium for each
 * finished response's body (`Network.getResponseBody`, the decoded bytes it kept) and hashes it. A response whose body
 * Chromium no longer has, whose load did not finish, or which another target loaded (its body lives in that target's
 * session, which may be gone by now) is listed with the reason, never left out: the gate fails it as unverified. Each
 * document response's headers are kept as they arrived: the gate checks the page's own against the built `_headers`.
 *
 * It also counts the bytes each response brings (`Network.dataReceived`, the larger of the decoded and the wire
 * count), in every target. Once one response passes `RESPONSE_MAX_BYTES`, or the load passes `LOAD_MAX_BYTES`, it
 * stops the page (`Page.stopLoading`) so Chromium does not go on downloading what the measured site sends, and the
 * artifact fails, so the run fails the gate. Stopping the page does not stop a worker's requests, so when another
 * target has received any bytes the page is also sent to `about:blank`, which ends the document that owns its workers
 * and frames, and their loads with it.
 */
class ResponseBodies {
  meta = { supportedModes: ["navigation"] };
  #responses = new Map<string, Response>();
  #documents: ReceivedDocument[] = [];
  #received = new Map<string, number>();
  #total = 0;
  #oversized: string | undefined;
  #page: Session | undefined;
  #pageSessionId: string | undefined;
  /** The worker and frame targets that have received any bytes: stopping the page alone stops nothing there. */
  #otherTargetsLoading = new Set<string>();
  /** Set once the page has been sent away: it is sent once. */
  #leftPage: Promise<unknown> | null | undefined;
  #onEvent = ({ method, params, sessionId }: ProtocolEvent): void => {
    if (method === "Network.responseReceived") this.#onResponse(sessionId, params as never);
    else if (method === "Network.loadingFinished") this.#onEnd(sessionId, params as never, true);
    else if (method === "Network.loadingFailed") this.#onEnd(sessionId, params as never, false);
    else if (method === "Network.dataReceived") this.#onData(sessionId, params as never);
  };
  #onResponse(
    sessionId: string,
    event: { requestId: string; type?: string; response: { url: string; headers?: Record<string, string> } },
  ): void {
    const { requestId } = event;
    this.#responses.set(requestKey(sessionId, requestId), { url: event.response.url, sessionId, requestId });
    if (event.type === "Document") {
      this.#documents.push({ url: event.response.url, headers: headerLists(event.response.headers ?? {}) });
    }
  }
  #onEnd(sessionId: string, event: { requestId: string }, finished: boolean): void {
    const response = this.#responses.get(requestKey(sessionId, event.requestId));
    if (response !== undefined) response.finished = finished;
  }
  #onData(sessionId: string, event: { requestId: string; dataLength: number; encodedDataLength: number }): void {
    const bytes = Math.max(event.dataLength, event.encodedDataLength);
    const key = requestKey(sessionId, event.requestId);
    const received = (this.#received.get(key) ?? 0) + bytes;
    this.#received.set(key, received);
    this.#total += bytes;
    if (sessionId !== this.#pageSessionId && bytes > 0) this.#otherTargetsLoading.add(sessionId);
    // The artifact fails whether or not a stop lands, so a refused command changes nothing the gate reads.
    if (this.#oversized === undefined) {
      if (received > RESPONSE_MAX_BYTES) this.#oversized = `a response passed ${RESPONSE_MAX_BYTES} bytes`;
      else if (this.#total > LOAD_MAX_BYTES) this.#oversized = `the load passed ${LOAD_MAX_BYTES} bytes`;
      else return;
      this.#page?.sendCommand("Page.stopLoading", {}).catch(() => {});
    }
    // Also when a worker's bytes arrive only after the page's own passed a cap.
    if (this.#otherTargetsLoading.size > 0 && this.#leftPage === undefined) {
      this.#leftPage = this.#page?.sendCommand("Page.navigate", { url: "about:blank" }).catch(() => {}) ?? null;
    }
  }

  startInstrumentation(context: GatherContext): void {
    this.#page = context.driver.defaultSession;
    this.#pageSessionId = this.#page.id();
    context.driver.targetManager.on("protocolevent", this.#onEvent);
  }
  startSensitiveInstrumentation(): void {}
  stopSensitiveInstrumentation(): void {}
  stopInstrumentation(context: GatherContext): void {
    context.driver.targetManager.off("protocolevent", this.#onEvent);
  }

  async getArtifact(context: GatherContext): Promise<ReceivedLoad> {
    if (this.#oversized !== undefined) {
      throw new Error(`the measured load was stopped: ${this.#oversized}, more than the site serves`);
    }
    const bodies: ReceivedBody[] = [];
    for (const { url, finished, sessionId, requestId } of this.#responses.values()) {
      if (finished !== true) {
        bodies.push({ url, error: finished === false ? "its load failed" : "its load had not finished" });
        continue;
      }
      if (sessionId !== this.#pageSessionId) {
        bodies.push({ url, error: "a worker or frame loaded it, and the gate reads only the page's own bodies" });
        continue;
      }
      try {
        const reply = (await context.driver.defaultSession.sendCommand("Network.getResponseBody", { requestId })) as {
          body: string;
          base64Encoded: boolean;
        };
        const bytes = Buffer.from(reply.body, reply.base64Encoded ? "base64" : "utf8");
        bodies.push({ url, sha256: createHash("sha256").update(bytes).digest("hex") });
      } catch (error) {
        bodies.push({ url, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return { bodies, documents: this.#documents };
  }
}

/**
 * Stands in for Lighthouse's `SourceMaps` gatherer under its symbol, so the gatherers that depend on it
 * (`TraceElements`) and the audits that read it get the artifact they expect: no source maps, found without a
 * single request.
 */
export class NoSourceMaps {
  meta = { symbol: LighthouseSourceMaps.symbol, supportedModes: ["timespan", "navigation"] };
  startInstrumentation(): void {}
  startSensitiveInstrumentation(): void {}
  stopSensitiveInstrumentation(): void {}
  stopInstrumentation(): void {}
  async getArtifact(): Promise<never[]> {
    return [];
  }
}

/** Lighthouse's `RobotsTxt` artifact (`core/gather/gatherers/seo/robots-txt.js`). */
interface RobotsTxtArtifact {
  status: number | null;
  content: string | null;
  errorMessage?: string;
}

/** The largest robots.txt the gate reads; Google reads 500 KiB, and the site's own is a few lines. */
export const ROBOTS_TXT_MAX_BYTES = 64 * 1024;
/** How long fetching robots.txt may take in all, headers and body. */
export const ROBOTS_TXT_TIMEOUT_MS = 10_000;

/**
 * The robots.txt at the origin of `pageUrl`, as Lighthouse's `RobotsTxt` artifact: the status and the text decoded as
 * UTF-8. Refused, as Lighthouse's fetcher reports a failure (no status, no content, the reason), when the URL is not
 * http(s), the answer redirects (never followed), the whole exchange takes over `timeoutMs`, or the body passes
 * `ROBOTS_TXT_MAX_BYTES`: reading stops there and the connection is dropped, so the measured site cannot make the
 * run hold more than that.
 */
export async function fetchRobotsTxt(pageUrl: string, timeoutMs = ROBOTS_TXT_TIMEOUT_MS): Promise<RobotsTxtArtifact> {
  const refused = (errorMessage: string): RobotsTxtArtifact => ({ status: null, content: null, errorMessage });
  const url = URL.parse("/robots.txt", pageUrl);
  if (url === null || (url.protocol !== "http:" && url.protocol !== "https:")) {
    return refused("the page has no http(s) origin to fetch robots.txt from");
  }
  try {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (response.body !== null) {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > ROBOTS_TXT_MAX_BYTES) {
          await reader.cancel();
          return refused(`robots.txt is over ${ROBOTS_TXT_MAX_BYTES} bytes`);
        }
        chunks.push(value);
      }
    }
    return { status: response.status, content: Buffer.concat(chunks).toString("utf8") };
  } catch (error) {
    // undici says only "fetch failed"; why (a redirect, a refused connection) is the cause.
    const why = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    return refused(`robots.txt could not be fetched: ${why instanceof Error ? why.message : String(why)}`);
  }
}

/**
 * Stands in for Lighthouse's `RobotsTxt` gatherer under its symbol, fetching with `fetchRobotsTxt` from the origin
 * Lighthouse was asked to measure (`requestedUrl`, the gate's own `--url`). The displayed page is the measured site's
 * to choose, and this fetch runs in Node, outside Chromium's egress rules, so a page displayed on any other origin
 * (or Chromium's error page) is refused, never fetched from.
 */
export class BoundedRobotsTxt {
  meta = { symbol: LighthouseRobotsTxt.symbol, supportedModes: ["snapshot", "navigation"] };
  startInstrumentation(): void {}
  startSensitiveInstrumentation(): void {}
  stopSensitiveInstrumentation(): void {}
  stopInstrumentation(): void {}
  async getArtifact(context: {
    baseArtifacts: { URL: { requestedUrl?: string | undefined; finalDisplayedUrl: string } };
  }): Promise<RobotsTxtArtifact> {
    const { requestedUrl, finalDisplayedUrl } = context.baseArtifacts.URL;
    const measured = URL.parse(requestedUrl ?? "")?.origin;
    if (measured === undefined || measured === "null" || URL.parse(finalDisplayedUrl)?.origin !== measured) {
      return { status: null, content: null, errorMessage: "the displayed page is not on the measured origin" };
    }
    return fetchRobotsTxt(measured);
  }
}

/**
 * Lighthouse's audit contract (`core/audits/audit.js`), unscored: passes the gatherer's lists through, with the
 * status and SHA-256 of the robots.txt `BoundedRobotsTxt` fetched, which the SEO category scored.
 */
const ResponseBodiesAudit = {
  meta: {
    id: RESPONSE_BODIES_AUDIT,
    title: "Response bodies received",
    description:
      "The SHA-256 of each response body Chromium received in the measured load, each document's headers, and the robots.txt scored, for the Carry Index gate.",
    scoreDisplayMode: "informative",
    requiredArtifacts: [ARTIFACT, "RobotsTxt"],
  },
  audit(artifacts: { [ARTIFACT]: ReceivedLoad; RobotsTxt: RobotsTxtArtifact }) {
    const { status, content } = artifacts.RobotsTxt;
    const robotsTxt: ReceivedRobotsTxt = {
      status,
      sha256: content === null ? null : createHash("sha256").update(content).digest("hex"),
    };
    const { bodies, documents } = artifacts[ARTIFACT];
    return { score: null, details: { type: "debugdata", items: bodies, documents, robotsTxt } };
  },
};

export default {
  ...defaultConfig,
  settings: {
    ...defaultConfig.settings,
    onlyCategories: [...GATE_CATEGORIES],
    onlyAudits: [RESPONSE_BODIES_AUDIT],
    enableErrorReporting: false,
  },
  artifacts: [
    ...defaultConfig.artifacts.map((artifact) => {
      if (artifact.id === "SourceMaps") return { id: artifact.id, gatherer: { implementation: NoSourceMaps } };
      if (artifact.id === "RobotsTxt") return { id: artifact.id, gatherer: { implementation: BoundedRobotsTxt } };
      return artifact;
    }),
    { id: ARTIFACT, gatherer: { implementation: ResponseBodies } },
  ],
  audits: [...defaultConfig.audits, { implementation: ResponseBodiesAudit }],
};
