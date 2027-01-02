import { describe, expect, it } from "vitest";
import { readSpeedPages } from "../../pipeline/src/speed-pages.ts";
import { REPO_ROOT } from "../src/cli/root.ts";
import { LIGHTHOUSE_PAGES } from "../src/lighthouse.ts";
import { buildShadowArtifact, detectProcessorModel, evaluateOneRunLighthouse } from "../src/shadow.ts";
import type { SiteSnapshot } from "../src/site-fingerprint.ts";
import { serializeSiteSnapshot } from "../src/site-fingerprint.ts";
import { SPEED_CHECK_CONSTANTS } from "../src/speed-check.ts";

const hash = (ch: string) => ch.repeat(64);
const pageFile = (path: string): string => (path === "/" ? "index.html" : `${path.slice(1)}.html`);

function makeSnapshot(): SiteSnapshot {
  const listed = readSpeedPages(REPO_ROOT);
  return {
    config: '{"assets":{"directory":"."}}',
    headers: "/*\n  content-security-policy: default-src 'none'; script-src 'self' 'sha256-AAA='\n",
    redirects: "",
    files: new Map<string, string>([
      ["index.html", hash("a")],
      ["learn.html", hash("b")],
      ["backpacks/uhmwpe.html", hash("c")],
      ["backpacks.html", hash("d")],
      ["bags.html", hash("e")],
      [pageFile(listed["bag page"]), hash("f")],
      [pageFile(listed["fabric note"]), hash("9")],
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
        loads: [],
        pages: [],
        replacedLoads: [{ path: "/backpacks/uhmwpe", round: 1 }],
        recoveredLoads: [{ path: "/learn", round: 2, from: "load event" }],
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
    expect(artifact.replacedLoads).toEqual([{ path: "/backpacks/uhmwpe", round: 1 }]);
    expect(artifact.recoveredLoads).toEqual([{ path: "/learn", round: 2, from: "load event" }]);
    expect(artifact.ok).toBe(true);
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

  it.each([
    ["its own version", "777777", true],
    ["another version", "0a1b2c", false],
  ])("records a page that loaded a drawing at %s", (_, version, complete) => {
    const file = "drawings/abc/sketch/abc-sketch-front.svg";
    const base = makeSnapshot();
    const snap = { ...base, files: new Map([...base.files, [file, hash("7")]]) };
    const origin = "http://127.0.0.1:8828";
    const href = `${origin}/backpacks`;
    const drawing = `${origin}/${file}?v=${version}`;
    const run = {
      file: "lhr.json",
      url: href,
      performance: 1,
      accessibility: 1,
      bestPractices: 1,
      seo: 1,
      cls: 0,
      tbt: 0,
      lcpAfterTtfb: 0,
      serverResponse: 0,
      fcp: 0,
      tti: 0,
      simulatedLcp: 0,
      simulatedTtfb: 0,
      mainDocument: href,
      lcpImage: drawing,
      robotsTxt: { status: 200, sha256: hash("0") },
      neededBeforeLcp: [{ url: href, resourceType: "Document" }],
      startedBeforeLcp: [{ url: href, resourceType: "Document" }],
      loaded: [href, drawing].map((url) => ({ url, status: 200, finished: true, size: 100 })),
      documents: [{ url: href, headers: {} }],
      bodies: [
        { url: href, sha256: hash("d"), headers: {} },
        { url: drawing, sha256: hash("7"), headers: {} },
      ],
    };
    const pages = LIGHTHOUSE_PAGES.filter((page) => page.path === "/backpacks");
    const { pages: results } = evaluateOneRunLighthouse(
      pages,
      new Map([[href, [run]]]),
      origin,
      "/nonexistent",
      snap,
      [],
    );
    expect(results.map((page) => page.loadedComplete)).toEqual([complete]);
  });
});
