import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type {
  FileEdge,
  NavigationDiagnostics,
  ReceivedBody,
  ReceivedDocument,
  ReceivedHeaders,
  ReceivedRobotsTxt,
} from "./lighthouse-audit.ts";
import {
  DIAGNOSTIC_HEADERS,
  GATE_CATEGORIES,
  RECORDED_HEADERS,
  RESPONSE_BODIES_AUDIT,
  readNavigationDiagnostics,
  SPECULATION_RULES_PATH,
} from "./lighthouse-audit.ts";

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
 *   each response's `RECORDED_HEADERS`, and no other header; the `RESPONSE_BODIES_AUDIT` audit writes those, and the
 *   SHA-256 of the robots.txt Lighthouse scored, into the result, so the gate can compare each with the build
 *   (`receivedBodyProblems` in `lighthouse.ts`). It stops the page and fails the run once one response passes
 *   `RESPONSE_MAX_BYTES` or the load `LOAD_MAX_BYTES`, counted across the page and every worker and frame Lighthouse
 *   attaches to, so the measured site cannot make Chromium download unbounded. Lighthouse instruments no shared or
 *   service worker, so the page may start neither (`WITHOUT_WORKERS`).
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
  headers: ReceivedHeaders;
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
  navigationCandidates?: NavigationCandidate[];
  fileEdges?: FileEdge[];
}

interface DocumentRequest {
  frameId?: string;
  requestId: string;
  type?: string;
}
interface DiagnosticTiming {
  connectStart?: number;
  connectEnd?: number;
  sslStart?: number;
  sslEnd?: number;
  sendEnd?: number;
  receiveHeadersStart?: number;
  receiveHeadersEnd?: number;
}
interface ResponseEvent extends DocumentRequest {
  response: {
    url: string;
    headers?: Record<string, string>;
    timing?: DiagnosticTiming;
    connectionReused?: boolean;
    protocol?: string;
  };
}
interface NavigationCandidate {
  requestId: string;
  frame: string;
  url: string;
  diagnostics: NavigationDiagnostics;
}

const DIAGNOSTIC = new Set<string>(DIAGNOSTIC_HEADERS);
const RECORDED = new Set<string>(RECORDED_HEADERS);

/**
 * Of CDP's headers, whose names keep their case and whose repeats join on `\n`, the `RECORDED_HEADERS`, by lower-case
 * name with each value. Every other header is dropped here, before anything is kept: a cookie or a credential the
 * measured site sends must never reach the result.
 */
function recordedHeaders(headers: Record<string, string>): ReceivedHeaders {
  const lists = new Map<string, string[]>();
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    if (RECORDED.has(key)) lists.set(key, [...(lists.get(key) ?? []), ...value.split("\n")]);
  }
  return Object.fromEntries(lists);
}

function diagnosticHeaders(headers: Record<string, string>): Map<string, string | null> {
  const single = new Map<string, string | null>();
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    if (!DIAGNOSTIC.has(key)) continue;
    // CDP joins repeated values with newlines. Separate case variants and comma-joined values are ambiguous too.
    const valid = !single.has(key) && value.length <= 64 && /^[\t\x20-\x7e]+$/.test(value) && !value.includes(",");
    single.set(key, valid ? value.trim() : null);
  }
  return single;
}

function duration(start: number | undefined, end: number | undefined): number | null {
  return start !== undefined && end !== undefined && start >= 0 && end >= start ? end - start : null;
}

function edgeOf(raw: Record<string, string>): Pick<NavigationDiagnostics, "cacheStatus" | "edgeLocation"> {
  const headers = diagnosticHeaders(raw);
  const ray = /^[\da-f]{16}-([a-z]{3})$/i.exec(headers.get("cf-ray") ?? "");
  const known = readNavigationDiagnostics({
    cacheStatus: headers.get("cf-cache-status")?.toUpperCase(),
    edgeLocation: ray?.[1]?.toUpperCase(),
  });
  return { cacheStatus: known?.cacheStatus ?? null, edgeLocation: known?.edgeLocation ?? null };
}

function documentDiagnostics(response: ResponseEvent["response"], wallTime: number): NavigationDiagnostics | undefined {
  const headers = diagnosticHeaders(response.headers ?? {});
  const rules = headers.get("speculation-rules");
  const timing = response.timing;
  const start = new Date(wallTime * 1000);
  return readNavigationDiagnostics({
    requestStartedAt: Number.isFinite(start.getTime()) ? start.toISOString() : null,
    protocol: typeof response.protocol === "string" ? response.protocol.toLowerCase() : null,
    connectionReused: response.connectionReused,
    connectMs: duration(timing?.connectStart, timing?.connectEnd),
    tlsMs: duration(timing?.sslStart, timing?.sslEnd),
    requestWaitMs: duration(timing?.sendEnd, timing?.receiveHeadersStart ?? timing?.receiveHeadersEnd),
    ...edgeOf(response.headers ?? {}),
    contentEncoding: headers.get("content-encoding")?.toLowerCase(),
    speculationRules: rules === undefined ? undefined : rules === `"${SPECULATION_RULES_PATH}"` ? "known" : "other",
  });
}

/**
 * Run in every frame of the measured page before its own scripts (`Page.addScriptToEvaluateOnNewDocument`), the
 * initial `about:blank` of a new frame included: removes the APIs that start a service or shared worker. Lighthouse
 * 13 attaches to neither kind of target (`TargetManager`'s accepted types), so their requests never reach the
 * byte counts, and a service worker outlives the page it came from. Chromium's `--disable-blink-features=SharedWorker`
 * (`chromeFlags`) also removes `SharedWorker` in every process. A dedicated worker has no `navigator.serviceWorker`
 * in this Chromium; if one appears, `ResponseBodies` closes it as it attaches and fails the run.
 */
export const WITHOUT_WORKERS = [
  "delete Navigator.prototype.serviceWorker;",
  'for (const name of ["ServiceWorkerContainer", "ServiceWorkerRegistration", "ServiceWorker", "SharedWorker"]) {',
  "  delete globalThis[name];",
  "}",
].join("\n");

/** The target types Lighthouse leaves uninstrumented that the measured page could start. */
const UNCOUNTED_TARGETS = new Set(["service_worker", "shared_worker"]);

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
 * response's `RECORDED_HEADERS` are kept as they arrived, and no other header: the gate checks them against the built
 * `_headers`.
 *
 * It also counts the bytes each response brings (`Network.dataReceived`, the larger of the decoded and the wire
 * count), in every target. Once one response passes `RESPONSE_MAX_BYTES`, or the load passes `LOAD_MAX_BYTES`, it
 * stops the page (`Page.stopLoading`) so Chromium does not go on downloading what the measured site sends, and sends
 * it to `about:blank`: stopping cancels only the loads under way, and leaves the document's scripts, workers and frames
 * running to start more, so it ends the document, and their loads with it. The artifact fails, so the run fails the
 * gate.
 *
 * Before the navigation it has every frame run `WITHOUT_WORKERS`. Should a service or shared worker start anyway, it
 * closes that target as Lighthouse attaches to it, before Lighthouse resumes it (`Target.closeTarget`; leaving the page
 * would not end a service worker), and the artifact fails.
 */
class ResponseBodies {
  meta = { supportedModes: ["navigation"] };
  #responses = new Map<string, Response>();
  #documents: ReceivedDocument[] = [];
  #received = new Map<string, number>();
  #total = 0;
  #oversized: string | undefined;
  /** Set once a service or shared worker started: its downloads were never counted. */
  #uncounted: string | undefined;
  #page: Session | undefined;
  #pageSessionId: string | undefined;
  #topFrame: string | undefined;
  #documentStarts = new Map<string, { url: string; wallTime: number }>();
  #navigationCandidates = new Map<string, NavigationCandidate>();
  #fileEdges = new Map<string, FileEdge>();
  #onEvent = ({ method, params, sessionId }: ProtocolEvent): void => {
    if (method === "Network.responseReceived") this.#onResponse(sessionId, params as never);
    else if (method === "Network.requestWillBeSent") this.#onRequest(sessionId, params as never);
    else if (method === "Network.loadingFinished") this.#onEnd(sessionId, params as never, true);
    else if (method === "Network.loadingFailed") this.#onEnd(sessionId, params as never, false);
    else if (method === "Network.dataReceived") this.#onData(sessionId, params as never);
    else if (method === "Target.attachedToTarget") this.#onTarget(params as never);
  };
  #onTarget(event: { targetInfo: { targetId: string; type: string } }): void {
    const { targetId, type } = event.targetInfo;
    if (!UNCOUNTED_TARGETS.has(type)) return;
    this.#uncounted ??= `a ${type.replace("_", " ")} started, and Lighthouse counts none of its downloads`;
    // The artifact fails whether or not the close lands.
    this.#page?.sendCommand("Target.closeTarget", { targetId }).catch(() => {});
  }
  #isTopDocument(sessionId: string, event: DocumentRequest): boolean {
    return (
      this.#topFrame !== undefined &&
      sessionId === this.#pageSessionId &&
      event.frameId === this.#topFrame &&
      event.type === "Document"
    );
  }
  #onRequest(sessionId: string, event: DocumentRequest & { request: { url: string }; wallTime: number }): void {
    if (!this.#isTopDocument(sessionId, event)) return;
    // Redirects reuse a request ID. Keep the start for the final hop and discard any prior diagnostic response.
    this.#navigationCandidates.delete(event.requestId);
    this.#documentStarts.set(event.requestId, { url: event.request.url, wallTime: event.wallTime });
  }
  #onResponse(sessionId: string, event: ResponseEvent): void {
    const { requestId } = event;
    const { url } = event.response;
    const headers = recordedHeaders(event.response.headers ?? {});
    this.#responses.set(requestKey(sessionId, requestId), { url, headers, sessionId, requestId });
    if (event.type === "Document") this.#documents.push({ url, headers });
    else if (sessionId === this.#pageSessionId && !this.#documentStarts.has(requestId)) {
      const { cacheStatus, edgeLocation } = edgeOf(event.response.headers ?? {});
      if (cacheStatus !== null || edgeLocation !== null) {
        this.#fileEdges.set(requestId, { url, cacheStatus, edgeLocation });
      }
    }
    const frame = this.#topFrame;
    if (frame === undefined || !this.#isTopDocument(sessionId, event)) return;
    const start = this.#documentStarts.get(requestId);
    if (start?.url !== url) return;
    const diagnostics = documentDiagnostics(event.response, start.wallTime);
    if (diagnostics !== undefined) this.#navigationCandidates.set(requestId, { requestId, frame, url, diagnostics });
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
    if (this.#oversized !== undefined) return;
    if (received > RESPONSE_MAX_BYTES) this.#oversized = `a response passed ${RESPONSE_MAX_BYTES} bytes`;
    else if (this.#total > LOAD_MAX_BYTES) this.#oversized = `the load passed ${LOAD_MAX_BYTES} bytes`;
    else return;
    // The artifact fails whether or not either command lands, so a refused one changes nothing the gate reads.
    this.#page?.sendCommand("Page.stopLoading", {}).catch(() => {});
    this.#page?.sendCommand("Page.navigate", { url: "about:blank" }).catch(() => {});
  }

  async startInstrumentation(context: GatherContext): Promise<void> {
    this.#page = context.driver.defaultSession;
    this.#pageSessionId = this.#page.id();
    context.driver.targetManager.on("protocolevent", this.#onEvent);
    // Chromium runs the script only while the Page domain is on; Lighthouse turns it on already, and once more is
    // nothing. Not caught: a page that could start a worker is not measured, so a refusal fails the artifact.
    await this.#page.sendCommand("Page.enable", {});
    await this.#page.sendCommand("Page.addScriptToEvaluateOnNewDocument", { source: WITHOUT_WORKERS });
    // This CDP read identifies the top frame without a page request. A refusal leaves only the diagnostics absent.
    const tree = (await this.#page.sendCommand("Page.getFrameTree", {}).catch(() => undefined)) as
      | { frameTree?: { frame?: { id?: string } } }
      | undefined;
    this.#topFrame = tree?.frameTree?.frame?.id;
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
    if (this.#uncounted !== undefined) throw new Error(`the measured load was not bounded: ${this.#uncounted}`);
    const bodies: ReceivedBody[] = [];
    for (const { url, headers, finished, sessionId, requestId } of this.#responses.values()) {
      if (finished !== true) {
        bodies.push({ url, headers, error: finished === false ? "its load failed" : "its load had not finished" });
        continue;
      }
      if (sessionId !== this.#pageSessionId) {
        bodies.push({
          url,
          headers,
          error: "a worker or frame loaded it, and the gate reads only the page's own bodies",
        });
        continue;
      }
      try {
        const reply = (await context.driver.defaultSession.sendCommand("Network.getResponseBody", { requestId })) as {
          body: string;
          base64Encoded: boolean;
        };
        const bytes = Buffer.from(reply.body, reply.base64Encoded ? "base64" : "utf8");
        bodies.push({ url, headers, sha256: createHash("sha256").update(bytes).digest("hex") });
      } catch (error) {
        bodies.push({ url, headers, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return {
      bodies,
      documents: this.#documents,
      ...(this.#navigationCandidates.size > 0
        ? { navigationCandidates: [...this.#navigationCandidates.values()] }
        : {}),
      ...(this.#fileEdges.size > 0 ? { fileEdges: [...this.#fileEdges.values()] } : {}),
    };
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
      "The SHA-256 and the compared headers of each response Chromium received in the measured load, and the robots.txt scored, for the Carry Index gate.",
    scoreDisplayMode: "informative",
    requiredArtifacts: [ARTIFACT, "RobotsTxt"],
    // Lighthouse passes only declared artifacts. The trace lookup must be optional for build verification.
    __internalOptionalArtifacts: ["Trace", "SourceMaps", "HostDPR", "URL"],
  },
  async audit(artifacts: ResponseBodiesArtifacts, context: AuditContext) {
    const { status, content } = artifacts.RobotsTxt;
    const robotsTxt: ReceivedRobotsTxt = {
      status,
      sha256: content === null ? null : createHash("sha256").update(content).digest("hex"),
    };
    const { bodies, documents, fileEdges } = artifacts[ARTIFACT];
    const navigationDiagnostics = await measuredDocumentDiagnostics(artifacts, context);
    return {
      score: null,
      details: { type: "debugdata", items: bodies, documents, robotsTxt, navigationDiagnostics, fileEdges },
    };
  },
};

interface ResponseBodiesArtifacts {
  [ARTIFACT]: ReceivedLoad;
  RobotsTxt: RobotsTxtArtifact;
  Trace?: unknown;
  SourceMaps?: unknown;
  HostDPR?: unknown;
  URL?: { mainDocumentUrl: string };
}
interface AuditContext {
  settings: unknown;
}

async function measuredDocumentDiagnostics(
  artifacts: ResponseBodiesArtifacts,
  context: AuditContext,
): Promise<NavigationDiagnostics | undefined> {
  const candidates = artifacts[ARTIFACT].navigationCandidates;
  const { Trace: trace, SourceMaps, HostDPR, URL: urls } = artifacts;
  if (candidates === undefined || trace === undefined || SourceMaps === undefined || HostDPR === undefined || !urls) {
    return undefined;
  }
  try {
    // Use the same computed document as server-response-time. Lighthouse shares the computation between audits.
    const { NavigationInsights } = (await import(
      pathToFileURL(join(LIGHTHOUSE_DIR, "core/computed/navigation-insights.js")).href
    )) as {
      NavigationInsights: {
        request(
          dependencies: unknown,
          context: AuditContext,
        ): Promise<{
          model: {
            DocumentLatency?: {
              data?: { documentRequest?: { args: { data: Omit<NavigationCandidate, "diagnostics"> } } };
            };
          };
        }>;
      };
    };
    const { model } = await NavigationInsights.request(
      { trace, settings: context.settings, SourceMaps, HostDPR },
      context,
    );
    const request = model.DocumentLatency?.data?.documentRequest?.args.data;
    if (request === undefined || request.url !== urls.mainDocumentUrl) return undefined;
    return candidates.find(
      (candidate) =>
        candidate.requestId === request.requestId && candidate.frame === request.frame && candidate.url === request.url,
    )?.diagnostics;
  } catch {
    // A failed lookup leaves the existing body, header and robots.txt evidence readable.
    return undefined;
  }
}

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
