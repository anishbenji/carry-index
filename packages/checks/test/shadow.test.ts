import { describe, expect, it } from "vitest";
import { LIGHTHOUSE_PAGES } from "../src/lighthouse.ts";
import { buildShadowArtifact, detectProcessorModel, evaluateOneRunLighthouse } from "../src/shadow.ts";
import type { SiteSnapshot } from "../src/site-fingerprint.ts";
import { serializeSiteSnapshot } from "../src/site-fingerprint.ts";
import { SPEED_CHECK_CONSTANTS } from "../src/speed-check.ts";

const hash = (ch: string) => ch.repeat(64);
const pageFile = (path: string): string => (path === "/" ? "index.html" : `${path.slice(1)}.html`);

function makeSnapshot(): SiteSnapshot {
  return {
    config: '{"assets":{"directory":"."}}',
    headers: "/*\n  content-security-policy: default-src 'none'; script-src 'self' 'sha256-AAA='\n",
    redirects: "",
    files: new Map<string, string>([
      ["index.html", hash("a")],
      ["learn.html", hash("b")],
      ["uhmwpe-backpacks.html", hash("c")],
      ["backpacks.html", hash("d")],
      ["bags.html", hash("e")],
      ["bags/evergoods-civic-travel-bag-26l.html", hash("f")],
      ["fabrics/ultra.html", hash("9")],
      ["assets/controls-11111111.js", hash("2")],
    ]),
  };
}

describe("shadow collector helpers", () => {
  it("parses processor model strings and builds v2 shadow artifacts", () => {
    expect(detectProcessorModel("processor\t: 0\nmodel name\t: AMD EPYC 9R14 Processor\n")).toBe(
      "AMD EPYC 9R14 Processor",
    );
    const snap = makeSnapshot();
    const artifact = buildShadowArtifact({
      runId: 123,
      attempt: 2,
      headSha: "a".repeat(40),
      checkedOutSha: "b".repeat(40),
      baseSha: "c".repeat(40),
      event: "pull_request",
      prNumber: 42,
      cloud: "AWS",
      cpuModel: "AMD EPYC 9R14 Processor",
      recordedAt: "2026-12-13T10:00:00.000Z",
      result: {
        ok: true,
        cloud: "AWS",
        calBlinkMs: 24.5,
        calJsMs: 16.5,
        calSamples: [{ blinkMs: 24.5, jsMs: 16.5 }],
        pages: [],
        replacedLoads: [{ path: "/uhmwpe-backpacks", round: 1 }],
      },
      errors: [],
      lighthouse: { ok: true, pages: [], bodyProblems: [], error: null },
      siteSnapshot: serializeSiteSnapshot(snap),
    });

    expect(artifact.version).toBe(2);
    expect(artifact.runId).toBe(123);
    expect(artifact.attempt).toBe(2);
    expect(artifact.checkedOutSha).toBe("b".repeat(40));
    expect(artifact.baseSha).toBe("c".repeat(40));
    expect(artifact.refBlinkMs).toBe(SPEED_CHECK_CONSTANTS.refBlinkMs);
    expect(artifact.refJsMs).toBe(SPEED_CHECK_CONSTANTS.refJsMs);
    expect(artifact.blinkDiffPct).toBe(2.04);
    expect(artifact.jsDiffPct).toBe(-1.32);
    expect(artifact.replacedLoads).toEqual([{ path: "/uhmwpe-backpacks", round: 1 }]);
    expect(artifact.ok).toBe(true);

    // An error record retains known cloud and calibration measured before the error.
    const errArt = buildShadowArtifact({
      runId: 124,
      attempt: 1,
      headSha: "a".repeat(40),
      checkedOutSha: "b".repeat(40),
      baseSha: "c".repeat(40),
      event: "pull_request",
      prNumber: 42,
      cloud: "AWS",
      cpuModel: "Intel Xeon 6975P-C",
      calibration: { calBlinkMs: 24.1, calJsMs: 16.7 },
      replacedLoads: [{ path: "/uhmwpe-backpacks", round: 1 }],
      errors: ["Measurement error: no largest contentful paint recorded"],
    });
    expect(errArt.ok).toBe(false);
    expect(errArt.cloud).toBe("AWS");
    expect(errArt.calBlinkMs).toBe(24.1);
    expect(errArt.calJsMs).toBe(16.7);
    expect(errArt.replacedLoads).toEqual([{ path: "/uhmwpe-backpacks", round: 1 }]);
  });

  it("evaluates 1-run Lighthouse non-timing budgets, ignores timing-only LCP/TBT, and extracts loadedFiles", () => {
    const snap = makeSnapshot();
    const origin = "http://127.0.0.1:8828";
    const runsByUrl = new Map(
      LIGHTHOUSE_PAGES.map((p) => {
        const href = new URL(p.path, origin).href;
        const jsHref = `${origin}/assets/controls-11111111.js`;
        return [
          href,
          [
            {
              file: "lhr.json",
              url: href,
              performance: 0.99,
              accessibility: p.path === "/learn" ? 0.9 : 1,
              bestPractices: 1,
              seo: 1,
              cls: 0,
              tbt: 250,
              lcpAfterTtfb: 180,
              serverResponse: 15,
              fcp: 200,
              tti: 300,
              simulatedLcp: 600,
              simulatedTtfb: 20,
              mainDocument: href,
              lcpImage: undefined,
              robotsTxt: { status: 200, sha256: hash("0") },
              neededBeforeLcp: [{ url: href, resourceType: "Document" }],
              startedBeforeLcp: [{ url: href, resourceType: "Document" }],
              loaded: [
                { url: href, status: 200, finished: true, size: 100 },
                { url: jsHref, status: 200, finished: true, size: 50 },
              ],
              documents: [{ url: href, headers: {} }],
              bodies: [
                { url: href, sha256: snap.files.get(pageFile(p.path)) as string, headers: {} },
                { url: jsHref, sha256: snap.files.get("assets/controls-11111111.js") as string, headers: {} },
              ],
            },
          ],
        ];
      }),
    );

    const res = evaluateOneRunLighthouse(LIGHTHOUSE_PAGES, runsByUrl, origin, "/nonexistent", snap, []);
    expect(res.ok).toBe(false);
    expect(res.pages.find((p) => p.path === "/learn")?.failures).toEqual(["Accessibility: 90 (budget 100)"]);
    const bp = res.pages.find((p) => p.path === "/backpacks");
    expect(bp?.failures).toEqual([]);
    expect(bp?.loadedComplete).toBe(true);
    expect(bp?.loadedFiles).toEqual(["assets/controls-11111111.js", "backpacks.html"]);
  });
});
