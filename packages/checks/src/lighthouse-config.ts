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
 * - It is Lighthouse's default config with three changes, built here rather than with `extends: "lighthouse:default"`
 *   because `extends` cannot replace a default gatherer with an implementation (Lighthouse's merge refuses an object
 *   over the default's gatherer name). Both the default config and the `SourceMaps` symbol come from the Lighthouse
 *   Lighthouse CI runs (`LIGHTHOUSE_DIR`), so they are the very modules the run uses.
 * - Only the four categories the gate scores run (`GATE_CATEGORIES`). Lighthouse 13's default config also runs the
 *   Agentic Browsing category, whose gatherers fetch the robots.txt and the manifests it points at, which may sit on
 *   another origin; nothing in the gate reads them, so they stay off.
 * - `SourceMaps` finds no source maps and fetches nothing (`NoSourceMaps`). Lighthouse's own gatherer fetches the map
 *   each script names in a `sourceMappingURL` comment or a `SourceMap` header, wherever that points: the measured
 *   site could have Lighthouse fetch any URL. This site ships no source maps, so `[]` is its true artifact.
 * - `ResponseBodies` hashes the body Chromium received for every response the measured page load got and records
 *   each document response's `X-Robots-Tag`; the `RESPONSE_BODIES_AUDIT` audit writes those, and the SHA-256 of the
 *   robots.txt Lighthouse scored, into the result, so the gate can compare each with the build
 *   (`receivedBodyProblems` in `lighthouse.ts`).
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

const ARTIFACT = "CarryResponseBodies";

/** What the gatherer uses of Lighthouse's CDP session (`core/gather/session.js`). */
interface Session {
  on(event: string, listener: (params: never) => void): void;
  off(event: string, listener: (params: never) => void): void;
  sendCommand(method: string, params: Record<string, unknown>): Promise<unknown>;
}
interface GatherContext {
  driver: { defaultSession: Session };
}

interface Response {
  url: string;
  /** Set once the load ends: whether the whole body arrived. */
  finished?: boolean;
}

/** `ResponseBodies`' artifact. */
interface ReceivedLoad {
  bodies: ReceivedBody[];
  documents: ReceivedDocument[];
}

/** Every value of the `X-Robots-Tag` header in CDP's headers, whose names keep their case and repeats join on `\n`. */
function xRobotsTag(headers: Record<string, string>): string[] {
  return Object.entries(headers)
    .filter(([name]) => name.toLowerCase() === "x-robots-tag")
    .flatMap(([, value]) => value.split("\n"));
}

/**
 * Lighthouse's gatherer contract (`core/gather/base-gatherer.js`): listens to the page's Network events from the
 * start of the measured navigation to its end, then asks Chromium for each finished response's body
 * (`Network.getResponseBody`, the decoded bytes it kept) and hashes it. A response whose body Chromium no longer has,
 * or whose load did not finish, is listed with the reason, never left out. Each document response's `X-Robots-Tag`
 * is kept as it arrived, since the SEO category scores the page's own.
 */
class ResponseBodies {
  meta = { supportedModes: ["navigation"] };
  #responses = new Map<string, Response>();
  #documents: ReceivedDocument[] = [];
  #onResponse = (event: {
    requestId: string;
    type?: string;
    response: { url: string; headers?: Record<string, string> };
  }): void => {
    this.#responses.set(event.requestId, { url: event.response.url });
    if (event.type === "Document") {
      this.#documents.push({ url: event.response.url, xRobotsTag: xRobotsTag(event.response.headers ?? {}) });
    }
  };
  #onFinished = (event: { requestId: string }): void => {
    const response = this.#responses.get(event.requestId);
    if (response !== undefined) response.finished = true;
  };
  #onFailed = (event: { requestId: string }): void => {
    const response = this.#responses.get(event.requestId);
    if (response !== undefined) response.finished = false;
  };

  startInstrumentation(context: GatherContext): void {
    const session = context.driver.defaultSession;
    session.on("Network.responseReceived", this.#onResponse);
    session.on("Network.loadingFinished", this.#onFinished);
    session.on("Network.loadingFailed", this.#onFailed);
  }
  startSensitiveInstrumentation(): void {}
  stopSensitiveInstrumentation(): void {}
  stopInstrumentation(context: GatherContext): void {
    const session = context.driver.defaultSession;
    session.off("Network.responseReceived", this.#onResponse);
    session.off("Network.loadingFinished", this.#onFinished);
    session.off("Network.loadingFailed", this.#onFailed);
  }

  async getArtifact(context: GatherContext): Promise<ReceivedLoad> {
    const bodies: ReceivedBody[] = [];
    for (const [requestId, { url, finished }] of this.#responses) {
      if (finished !== true) {
        bodies.push({ url, error: finished === false ? "its load failed" : "its load had not finished" });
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
}

/**
 * Lighthouse's audit contract (`core/audits/audit.js`), unscored: passes the gatherer's lists through, with the
 * status and SHA-256 of the robots.txt Lighthouse's own gatherer fetched, which the SEO category scored.
 */
const ResponseBodiesAudit = {
  meta: {
    id: RESPONSE_BODIES_AUDIT,
    title: "Response bodies received",
    description:
      "The SHA-256 of each response body Chromium received in the measured load, each document's X-Robots-Tag, and the robots.txt scored, for the Carry Index gate.",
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
    ...defaultConfig.artifacts.map((artifact) =>
      artifact.id === "SourceMaps" ? { id: artifact.id, gatherer: { implementation: NoSourceMaps } } : artifact,
    ),
    { id: ARTIFACT, gatherer: { implementation: ResponseBodies } },
  ],
  audits: [...defaultConfig.audits, { implementation: ResponseBodiesAudit }],
};
