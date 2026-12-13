import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { LIGHTHOUSE_PAGES } from "../src/lighthouse.ts";
import type {
  GhExec,
  GitHubAttemptRecord,
  ShadowLighthousePage,
  ShadowLighthouseSummary,
  ShadowRunArtifact,
} from "../src/shadow.ts";
import {
  ARTIFACT_FILENAME,
  buildShadowArtifact,
  classifyPageAgainstBase,
  DEFAULT_REPO,
  detectProcessorModel,
  evaluateOneRunLighthouse,
  extractArtifactJsonFromZip,
  fetchShadowRunsFromGitHub,
  formatShadowMarksReport,
  parseShadowArtifact,
  reconcileShadowMarks,
} from "../src/shadow.ts";
import type { SiteSnapshot } from "../src/site-fingerprint.ts";
import { serializeSiteSnapshot } from "../src/site-fingerprint.ts";
import type { PageSpeedResult, RunnerCloud } from "../src/speed-check.ts";
import { SPEED_CHECK_CONSTANTS } from "../src/speed-check.ts";

const sha = (ch: string) => ch.repeat(40);
const hash = (ch: string) => ch.repeat(64);
const BASE_SHA = sha("1");

function makeSnapshot(
  fileOverrides?: Record<string, string>,
  opts?: { headers?: string; config?: string },
): SiteSnapshot {
  const files = new Map<string, string>([
    ["index.html", hash("a")],
    ["learn.html", hash("b")],
    ["uhmwpe-backpacks.html", hash("c")],
    ["backpacks.html", hash("d")],
    ["bags.html", hash("e")],
    ["bags/evergoods-civic-travel-bag-26l.html", hash("f")],
    ["fabrics/ultra.html", hash("9")],
    ["assets/controls-11111111.js", hash("2")],
  ]);
  for (const [k, v] of Object.entries(fileOverrides ?? {})) files.set(k, v);
  return {
    config: opts?.config ?? '{"assets":{"directory":"."}}',
    headers: opts?.headers ?? "/*\n  content-security-policy: default-src 'none'; script-src 'self' 'sha256-AAA='\n",
    redirects: "",
    files,
  };
}

function pageFile(path: string): string {
  return path === "/" ? "index.html" : `${path.slice(1)}.html`;
}

function makeSpeedPages(failPath?: string, failMsg = "scaled LCP-TTFB=95 ms (limit <85 ms)"): PageSpeedResult[] {
  return LIGHTHOUSE_PAGES.map((page) => ({
    page,
    scaledLcpMs: page.path === failPath ? 95 : 42,
    scaledTbtMs: 0,
    lcpLimitMs: 85,
    wallLcpMs: 50,
    idleWaitMs: 5,
    preLcpBlinkMs: 30,
    preLcpJsMs: 4,
    maxTimerWaitMs: 0,
    forcedReflowPrePaint: 0,
    blockingCount: 0,
    preloadFonts: 0,
    fontBlockRules: 0,
    controlsMatched: true,
    controlsMatchedLoads: 3,
    totalLoads: 3,
    failures: page.path === failPath ? [failMsg] : [],
  }));
}

function makeLhPages(failPath?: string, failMsg = "Accessibility: 92 (budget 100)"): ShadowLighthousePage[] {
  return LIGHTHOUSE_PAGES.map((page) => ({
    path: page.path,
    performance: 99,
    accessibility: page.path === failPath ? 92 : 100,
    bestPractices: 100,
    seo: 100,
    cls: 0,
    serverResponseMs: 12,
    requestsBeforeLcp: 2,
    loadedComplete: true,
    loadedFiles: [pageFile(page.path), "assets/controls-11111111.js"],
    failures: page.path === failPath ? [failMsg] : [],
  }));
}

function makeAttempt(opts: {
  runId: number;
  attempt?: number;
  event?: "pull_request" | "push";
  prNumber?: number | null;
  headSha?: string;
  baseSha?: string | null;
  cloud?: RunnerCloud;
  calBlinkMs?: number;
  calJsMs?: number;
  isFork?: boolean;
  headRepo?: string | null;
  status?: string;
  conclusion?: string | null;
  snapshot?: SiteSnapshot;
  speedFailPath?: string;
  speedFailMsg?: string;
  lhFailPath?: string;
  lhFailMsg?: string;
  lhMissing?: boolean;
  lhError?: string | null;
  errors?: string[];
  artifactRawOverride?: string | null;
  artifactMissing?: boolean;
  artifactError?: string | null;
}): GitHubAttemptRecord {
  const attempt = opts.attempt ?? 1;
  const event = opts.event ?? "pull_request";
  const headSha = opts.headSha ?? `${opts.runId.toString(16).padStart(40, "0")}`;
  const prNumber = opts.prNumber === undefined ? (event === "pull_request" ? opts.runId : null) : opts.prNumber;
  const baseSha = opts.baseSha === undefined ? BASE_SHA : opts.baseSha;
  const cloud = opts.cloud ?? "Azure";
  const calBlinkMs = opts.calBlinkMs ?? (cloud === "AWS" ? 24.1 : 29.0);
  const calJsMs = opts.calJsMs ?? (cloud === "AWS" ? 16.7 : 21.0);
  const snap = opts.snapshot ?? makeSnapshot();
  const lh: ShadowLighthouseSummary | null = opts.lhMissing
    ? null
    : {
        ok: !opts.lhFailPath && !opts.lhError,
        pages: opts.lhError ? [] : makeLhPages(opts.lhFailPath, opts.lhFailMsg),
        bodyProblems: [],
        error: opts.lhError ?? null,
      };
  const pages = opts.errors?.length ? [] : makeSpeedPages(opts.speedFailPath, opts.speedFailMsg);
  const artifact: ShadowRunArtifact = buildShadowArtifact({
    runId: opts.runId,
    attempt,
    headSha,
    checkedOutSha: headSha,
    baseSha,
    event,
    prNumber,
    cloud,
    cpuModel: "AMD EPYC 9R14 Processor",
    recordedAt: new Date(Date.UTC(2026, 11, 13, 0, 0, opts.runId)).toISOString(),
    result: opts.errors?.length
      ? undefined
      : {
          ok: pages.every((p) => p.failures.length === 0),
          cloud,
          calBlinkMs,
          calJsMs,
          calSamples: [{ blinkMs: calBlinkMs, jsMs: calJsMs }],
          pages,
        },
    errors: opts.errors ?? [],
    lighthouse: lh,
    siteSnapshot: opts.errors?.length ? null : serializeSiteSnapshot(snap),
  });

  return {
    runId: opts.runId,
    attempt,
    event,
    headSha,
    baseSha,
    prNumber,
    headRepo: opts.headRepo === undefined ? DEFAULT_REPO : opts.headRepo,
    isFork: opts.isFork ?? false,
    status: opts.status ?? "completed",
    conclusion: opts.conclusion === undefined ? "success" : opts.conclusion,
    createdAt: artifact.recordedAt,
    ...(opts.artifactMissing
      ? { artifactMissing: true }
      : opts.artifactError
        ? { artifactError: opts.artifactError }
        : {
            artifactRaw: opts.artifactRawOverride !== undefined ? opts.artifactRawOverride : JSON.stringify(artifact),
          }),
  };
}

/** Builds a real-shaped READY dataset: 1 clean main push (base snapshot) + 25 distinct PRs (10 on AWS, 15 on Azure). */
function makeReadyDataset(): GitHubAttemptRecord[] {
  const baseSnap = makeSnapshot();
  return [
    makeAttempt({
      runId: 1000,
      event: "push",
      prNumber: null,
      headSha: BASE_SHA,
      baseSha: null,
      cloud: "Azure",
      snapshot: baseSnap,
    }),
    ...Array.from({ length: 25 }, (_, i) =>
      makeAttempt({
        runId: 2000 + i,
        prNumber: 101 + i,
        cloud: i < 10 ? "AWS" : "Azure",
        calBlinkMs: i < 10 ? 24.0 + (i % 3) * 0.1 : 29.0,
        calJsMs: i < 10 ? 16.7 : 21.0,
        snapshot: baseSnap,
      }),
    ),
  ];
}

/** Builds a minimal valid ZIP containing one entry (method 0 stored or 8 deflated). */
function makeZip(filename: string, content: string, deflate = true): Buffer {
  const nameBuf = Buffer.from(filename, "utf8");
  const rawBuf = Buffer.from(content, "utf8");
  const dataBuf = deflate ? deflateRawSync(rawBuf) : rawBuf;
  const method = deflate ? 8 : 0;

  const lfh = Buffer.alloc(30 + nameBuf.length);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt16LE(method, 8);
  lfh.writeUInt32LE(dataBuf.length, 18);
  lfh.writeUInt32LE(rawBuf.length, 22);
  lfh.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(lfh, 30);

  const cdOffset = lfh.length + dataBuf.length;
  const cdh = Buffer.alloc(46 + nameBuf.length);
  cdh.writeUInt32LE(0x02014b50, 0);
  cdh.writeUInt16LE(20, 4);
  cdh.writeUInt16LE(20, 6);
  cdh.writeUInt16LE(method, 10);
  cdh.writeUInt32LE(dataBuf.length, 20);
  cdh.writeUInt32LE(rawBuf.length, 24);
  cdh.writeUInt16LE(nameBuf.length, 28);
  cdh.writeUInt32LE(0, 42);
  nameBuf.copy(cdh, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdh.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([lfh, dataBuf, cdh, eocd]);
}

describe("shadow evidence reconciliation and switch-over marks", () => {
  it("parses processor model strings and strictly validates v2 artifacts", () => {
    expect(detectProcessorModel("processor\t: 0\nmodel name\t: AMD EPYC 9R14 Processor\n")).toBe(
      "AMD EPYC 9R14 Processor",
    );
    expect(parseShadowArtifact({ version: 1 }).ok).toBe(false);
    expect(parseShadowArtifact(null).ok).toBe(false);

    // Rejects an error-free artifact missing Lighthouse or missing pages (Sol #3, Opus P1-1).
    const noLh = makeAttempt({ runId: 1, lhMissing: true });
    expect(parseShadowArtifact(JSON.parse(noLh.artifactRaw as string)).ok).toBe(false);

    const valid = makeAttempt({ runId: 2 });
    const parsed = parseShadowArtifact(JSON.parse(valid.artifactRaw as string));
    expect(parsed.ok).toBe(true);
  });

  it("returns READY FOR PR 2 on a real-shaped 25-PR / 10-AWS dataset (including changed-page failure, cancelled attempt, and excluded fork)", () => {
    const dataset = makeReadyDataset();
    // Legitimate regression on a CHANGED page does not block switchover.
    const changedSnap = makeSnapshot({ "backpacks.html": hash("7") });
    dataset.push(
      makeAttempt({
        runId: 3001,
        prNumber: 126,
        cloud: "Azure",
        snapshot: changedSnap,
        speedFailPath: "/backpacks",
        speedFailMsg: "scaled LCP-TTFB=150 ms (limit <85 ms)",
      }),
    );
    // Cancelled run and fork run are listed separately and never counted.
    dataset.push(
      makeAttempt({ runId: 3002, prNumber: 127, conclusion: "cancelled", artifactMissing: true }),
      makeAttempt({
        runId: 3003,
        prNumber: 999,
        isFork: true,
        headRepo: "attacker/carry-index",
        cloud: "AWS",
        conclusion: "failure",
      }),
    );

    const summary = reconcileShadowMarks(dataset);
    expect(summary.readyForPr2).toBe(true);
    expect(summary.blockers).toEqual([]);
    expect(summary.distinctPrs).toBe(26);
    expect(summary.awsRuns).toBe(10);
    expect(summary.changedPageFailures).toHaveLength(1);
    expect(summary.unchangedPageFailures).toEqual([]);
    expect(summary.unknownPageFailures).toEqual([]);
    expect(summary.cancelledAttempts).toHaveLength(1);
    expect(summary.forkRuns).toHaveLength(1);
    expect(formatShadowMarksReport(summary)).toContain("READY FOR PR 2");
  });

  it("blocks READY on every individual blocker class", () => {
    // 1. Fewer than 25 distinct PRs (pushes to main do not count toward 25 PRs).
    const only24 = makeReadyDataset().slice(0, 25); // 1 main push + 24 PRs
    const s1 = reconcileShadowMarks(only24);
    expect(s1.readyForPr2).toBe(false);
    expect(s1.distinctPrs).toBe(24);
    expect(s1.blockers.some((b) => b.includes("distinct PRs"))).toBe(true);

    // 2. Duplicate/re-run AWS attempts count as 1 distinct AWS run, not 10 (Sol #3, Opus P2-1).
    const dupAws = makeReadyDataset().map((r) =>
      r.runId >= 2001 && r.runId < 2010 ? makeAttempt({ runId: r.runId, prNumber: r.prNumber, cloud: "Azure" }) : r,
    );
    for (let a = 2; a <= 10; a++) {
      dupAws.push(makeAttempt({ runId: 2000, attempt: a, prNumber: 101, cloud: "AWS" }));
    }
    const s2 = reconcileShadowMarks(dupAws);
    expect(s2.readyForPr2).toBe(false);
    expect(s2.awsRuns).toBe(1);
    expect(s2.blockers.some((b) => b.includes("distinct AWS runs"))).toBe(true);

    // 3. False failure on an UNCHANGED page blocks (Sol #1, Opus P1-2).
    const s3 = reconcileShadowMarks([
      ...makeReadyDataset(),
      makeAttempt({ runId: 4001, prNumber: 201, speedFailPath: "/backpacks" }),
    ]);
    expect(s3.readyForPr2).toBe(false);
    expect(s3.unchangedPageFailures).toHaveLength(1);

    // 4. Failure on a page with UNKNOWN base snapshot blocks (Sol #1, Opus P1-2).
    const s4 = reconcileShadowMarks([
      ...makeReadyDataset(),
      makeAttempt({ runId: 4002, prNumber: 202, baseSha: sha("9"), speedFailPath: "/backpacks" }),
    ]);
    expect(s4.readyForPr2).toBe(false);
    expect(s4.unknownPageFailures).toHaveLength(1);

    // 5. 1-run Lighthouse non-timing failure blocks (Sol #2, Opus P1-1).
    const s5 = reconcileShadowMarks([
      ...makeReadyDataset(),
      makeAttempt({
        runId: 4003,
        prNumber: 203,
        lhFailPath: "/learn",
        lhFailMsg: "cumulative layout shift: 0.05 (budget 0)",
      }),
    ]);
    expect(s5.readyForPr2).toBe(false);
    expect(s5.lighthouseNonTimingFailures).toHaveLength(1);

    // 6. Measurement / timeout error blocks, even if attempt 2 passed (Opus P2-1).
    const s6 = reconcileShadowMarks([
      ...makeReadyDataset(),
      makeAttempt({ runId: 4004, attempt: 1, prNumber: 204, errors: ["timeout: exceeded 480000 ms watchdog"] }),
      makeAttempt({ runId: 4004, attempt: 2, prNumber: 204 }),
    ]);
    expect(s6.readyForPr2).toBe(false);
    expect(s6.measurementErrors).toHaveLength(1);

    // 7. Red or timed-out attempt blocks (Sol #4, Opus P1-3).
    const s7 = reconcileShadowMarks([
      ...makeReadyDataset(),
      makeAttempt({ runId: 4005, prNumber: 205, conclusion: "timed_out", artifactMissing: true }),
    ]);
    expect(s7.readyForPr2).toBe(false);
    expect(s7.failedOrTimedOutAttempts).toHaveLength(1);

    // 8. In-progress attempt blocks.
    const s8 = reconcileShadowMarks([
      ...makeReadyDataset(),
      makeAttempt({ runId: 4006, prNumber: 206, status: "in_progress", conclusion: null, artifactMissing: true }),
    ]);
    expect(s8.readyForPr2).toBe(false);
    expect(s8.inProgressAttempts).toHaveLength(1);

    // 9. Completed run with missing artifact blocks (Opus P1-3).
    const s9 = reconcileShadowMarks([
      ...makeReadyDataset(),
      makeAttempt({ runId: 4007, prNumber: 207, conclusion: "success", artifactMissing: true }),
    ]);
    expect(s9.readyForPr2).toBe(false);
    expect(s9.missingArtifactAttempts).toHaveLength(1);

    // 10. Truncated / broken JSON blocks and does not crash the report (Opus P3-1).
    const s10 = reconcileShadowMarks([
      ...makeReadyDataset(),
      makeAttempt({ runId: 4008, prNumber: 208, artifactRawOverride: '{"version": 2, "broken' }),
    ]);
    expect(s10.readyForPr2).toBe(false);
    expect(s10.brokenArtifacts).toHaveLength(1);
    expect(s10.distinctPrs).toBe(25);

    // 11. Tampered artifact claiming wrong headSha is rejected (Opus P2-2).
    const tampered = makeAttempt({ runId: 4009, prNumber: 209 });
    tampered.headSha = sha("e"); // GitHub says head_sha is eee..., file claims 000...
    const s11 = reconcileShadowMarks([...makeReadyDataset(), tampered]);
    expect(s11.readyForPr2).toBe(false);
    expect(s11.brokenArtifacts.some((b) => b.reason.includes("headSha"))).toBe(true);

    // 12. AWS 10-run median drift > 5% blocks.
    const drifted = makeReadyDataset().map((r) =>
      r.runId >= 2000 && r.runId < 2010
        ? makeAttempt({ runId: r.runId, prNumber: r.prNumber, cloud: "AWS", calBlinkMs: 26.5 })
        : r,
    );
    const s12 = reconcileShadowMarks(drifted);
    expect(s12.readyForPr2).toBe(false);
    expect(s12.awsDriftWarning).toMatch(/median drift/i);

    // 13. GitHub listing cap hit blocks.
    const s13 = reconcileShadowMarks(makeReadyDataset(), { listingTruncated: true });
    expect(s13.readyForPr2).toBe(false);
    expect(s13.blockers.some((b) => b.includes("1,000-run cap"))).toBe(true);
  });

  it("strips control characters and ANSI escapes from untrusted artifact strings before printing (Opus P2-2)", () => {
    const evil = makeAttempt({
      runId: 5001,
      prNumber: 301,
      errors: ["boom \x1b[31mRED\x1b[0m\r\n::error::injected"],
    });
    const report = formatShadowMarksReport(reconcileShadowMarks([...makeReadyDataset(), evil]));
    expect(report).not.toContain("\x1b");
    expect(report).not.toContain("\r");
  });

  it("evaluates 1-run Lighthouse non-timing budgets while ignoring timing-only LCP/TBT", () => {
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
              tbt: 250, // timing: ignored by 1-run LH non-timing check
              lcpAfterTtfb: 180, // timing: ignored by 1-run LH non-timing check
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
    const learn = res.pages.find((p) => p.path === "/learn");
    expect(learn?.failures).toEqual(["Accessibility: 90 (budget 100)"]);
    const bp = res.pages.find((p) => p.path === "/backpacks");
    expect(bp?.failures).toEqual([]);
    expect(bp?.loadedComplete).toBe(true);
    expect(bp?.loadedFiles).toEqual(["assets/controls-11111111.js", "backpacks.html"]);

    // Verify page classification against matching and differing base snapshots.
    expect(classifyPageAgainstBase(bp, snap, snap)).toEqual({ status: "unchanged" });
    const diffSnap = makeSnapshot({ "backpacks.html": hash("8") });
    expect(classifyPageAgainstBase(bp, snap, diffSnap).status).toBe("changed");
    expect(classifyPageAgainstBase(bp, snap, null).status).toBe("unknown");
  });

  it("extracts artifact JSON from stored and deflated ZIPs and fetches runs/attempts via gh api", () => {
    const sample = JSON.stringify({ hello: "world" });
    expect(extractArtifactJsonFromZip(makeZip(ARTIFACT_FILENAME, sample, false))).toBe(sample);
    expect(extractArtifactJsonFromZip(makeZip(ARTIFACT_FILENAME, sample, true))).toBe(sample);
    expect(() => extractArtifactJsonFromZip(makeZip("other.json", sample, true))).toThrow(/not found/);

    const att1 = makeAttempt({ runId: 77, attempt: 1, prNumber: 55, cloud: "AWS" });
    const att2 = makeAttempt({ runId: 77, attempt: 2, prNumber: 55, cloud: "AWS" });
    const zip1 = makeZip(ARTIFACT_FILENAME, att1.artifactRaw as string, true);
    const zip2 = makeZip(ARTIFACT_FILENAME, att2.artifactRaw as string, true);

    const calls: string[] = [];
    const fakeGh: GhExec = (args) => {
      calls.push(args.join(" "));
      if (args[0] === "auth") return { status: 0, stdout: Buffer.from("ok"), stderr: "" };
      const path = args[args.length - 1] ?? "";
      if (path.includes("/workflows/speed-check-shadow.yml/runs")) {
        return {
          status: 0,
          stdout: Buffer.from(
            JSON.stringify([
              {
                total_count: 2,
                workflow_runs: [
                  {
                    id: 77,
                    run_attempt: 2,
                    event: "pull_request",
                    head_sha: att2.headSha,
                    status: "completed",
                    conclusion: "success",
                    created_at: att2.createdAt,
                    head_repository: { full_name: DEFAULT_REPO },
                    pull_requests: [{ number: 55, base: { sha: BASE_SHA } }],
                  },
                  {
                    id: 78,
                    run_attempt: 1,
                    event: "pull_request",
                    head_sha: sha("f"),
                    status: "completed",
                    conclusion: "success",
                    created_at: att2.createdAt,
                    head_repository: { full_name: "fork-owner/carry-index" },
                    pull_requests: [],
                  },
                ],
              },
            ]),
          ),
          stderr: "",
        };
      }
      if (path.endsWith("/actions/runs/77/attempts/1")) {
        return {
          status: 0,
          stdout: Buffer.from(JSON.stringify({ status: "completed", conclusion: "failure" })),
          stderr: "",
        };
      }
      if (path.includes("/actions/runs/77/artifacts")) {
        return {
          status: 0,
          stdout: Buffer.from(
            JSON.stringify([
              {
                artifacts: [
                  { id: 901, name: "speed-check-shadow-a1", expired: false },
                  { id: 902, name: "speed-check-shadow-a2", expired: false },
                ],
              },
            ]),
          ),
          stderr: "",
        };
      }
      if (path.endsWith("/actions/artifacts/901/zip")) return { status: 0, stdout: zip1, stderr: "" };
      if (path.endsWith("/actions/artifacts/902/zip")) return { status: 0, stdout: zip2, stderr: "" };
      return { status: 1, stdout: Buffer.alloc(0), stderr: `unexpected path ${path}` };
    };

    const fetched = fetchShadowRunsFromGitHub({ gh: fakeGh });
    expect(fetched.listingTruncated).toBe(false);
    expect(fetched.attempts).toHaveLength(3); // run 77 attempt 1, run 77 attempt 2, fork run 78
    expect(fetched.attempts[0]?.conclusion).toBe("failure");
    expect(fetched.attempts[1]?.conclusion).toBe("success");
    expect(fetched.attempts[2]?.isFork).toBe(true);
    // Never downloads artifacts for forks.
    expect(calls.some((c) => c.includes("/runs/78/artifacts"))).toBe(false);
    expect(SPEED_CHECK_CONSTANTS.refBlinkMs).toBe(24.01);
  });
});
