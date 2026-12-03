import { createHash } from "node:crypto";

/**
 * The Lighthouse config `bun run lighthouse` runs (Lighthouse CI hands it to each Lighthouse as `configPath`; Node
 * imports this file directly, so it holds only erasable TypeScript and imports nothing outside Node).
 *
 * - Only the four categories the gate scores run (`GATE_CATEGORIES`). Lighthouse 13's default config also runs the
 *   Agentic Browsing category, whose gatherers fetch the robots.txt and the manifests it points at, which may sit on
 *   another origin; nothing in the gate reads them, so they stay off.
 * - `ResponseBodies` hashes the body Chromium received for every response the measured page load got, and the
 *   `RESPONSE_BODIES_AUDIT` audit writes those hashes into the result, so the gate can compare each one with the
 *   built file it should be (`receivedBodyProblems` in `lighthouse.ts`).
 */

/** The categories the gate reads; Lighthouse runs no other. */
export const GATE_CATEGORIES = ["performance", "accessibility", "best-practices", "seo"] as const;

/** The audit holding each response body's SHA-256, in `details.items` (`ReceivedBody`). */
export const RESPONSE_BODIES_AUDIT = "carry-response-bodies";
const ARTIFACT = "CarryResponseBodies";

/** One response of the measured load: its URL, and the SHA-256 of the decoded body Chromium received or why not. */
export type ReceivedBody = { url: string; sha256: string } | { url: string; error: string };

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

/**
 * Lighthouse's gatherer contract (`core/gather/base-gatherer.js`): listens to the page's Network events from the
 * start of the measured navigation to its end, then asks Chromium for each finished response's body
 * (`Network.getResponseBody`, the decoded bytes it kept) and hashes it. A response whose body Chromium no longer has,
 * or whose load did not finish, is listed with the reason, never left out.
 */
class ResponseBodies {
  meta = { supportedModes: ["navigation"] };
  #responses = new Map<string, Response>();
  #onResponse = (event: { requestId: string; response: { url: string } }): void => {
    this.#responses.set(event.requestId, { url: event.response.url });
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

  async getArtifact(context: GatherContext): Promise<ReceivedBody[]> {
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
    return bodies;
  }
}

/** Lighthouse's audit contract (`core/audits/audit.js`): passes the gatherer's list through, unscored. */
const ResponseBodiesAudit = {
  meta: {
    id: RESPONSE_BODIES_AUDIT,
    title: "Response bodies received",
    description: "The SHA-256 of each response body Chromium received in the measured load, for the Carry Index gate.",
    scoreDisplayMode: "informative",
    requiredArtifacts: [ARTIFACT],
  },
  audit(artifacts: Record<string, ReceivedBody[]>) {
    return { score: null, details: { type: "debugdata", items: artifacts[ARTIFACT] } };
  },
};

export default {
  extends: "lighthouse:default",
  settings: { onlyCategories: [...GATE_CATEGORIES], onlyAudits: [RESPONSE_BODIES_AUDIT] },
  artifacts: [{ id: ARTIFACT, gatherer: { implementation: ResponseBodies } }],
  audits: [{ implementation: ResponseBodiesAudit }],
};
