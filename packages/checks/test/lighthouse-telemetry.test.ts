import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MAX_FILE_BYTES } from "../../deploy/src/seal.ts";
import type { RunMetrics } from "../src/lighthouse.ts";
import { readRun } from "../src/lighthouse.ts";
import {
  benchmarkIndexOf,
  benchmarkShadow,
  describeRunner,
  GATE_STAGES,
  gateErrorReason,
  manifestDigest,
  readTelemetry,
  runLine,
  runnerLines,
  runsTelemetry,
  scaleRun,
  sealedDigest,
  shadowLine,
  UNAVAILABLE,
  writeTelemetryFile,
} from "../src/lighthouse-telemetry.ts";
import type { Synthetic } from "./lighthouse-lhr.ts";
import { FONT, lhr, ORIGIN, page, SCRIPT, SKETCH, sketchSnippet } from "./lighthouse-lhr.ts";

const NOTE = "/fabrics/ultra";

/** A synthetic LHR with the fields only the telemetry reads, shaped as Lighthouse 13 writes them. */
function result(s: Synthetic = {}, extra: Record<string, unknown> = {}, audits: Record<string, unknown> = {}): unknown {
  const base = lhr(NOTE, s) as Record<string, unknown> & { audits: Record<string, unknown> };
  return {
    ...base,
    fetchTime: "2026-12-04T10:00:00.000Z",
    lighthouseVersion: "13.6.0",
    environment: {
      benchmarkIndex: 1834.5,
      hostUserAgent: "Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/143.0.0.0",
      networkUserAgent: "ignored",
    },
    configSettings: {
      ...(base.configSettings as object),
      throttling: { cpuSlowdownMultiplier: 4, rttMs: 150 },
    },
    audits: {
      ...base.audits,
      diagnostics: {
        details: {
          type: "debugdata",
          items: [
            { numTasks: 412, numTasksOver50ms: 1, totalTaskTime: 301.25, rtt: 0.04, label: "text", "bad key": 1 },
          ],
        },
      },
      "mainthread-work-breakdown": {
        details: {
          items: [
            { group: "styleLayout", groupLabel: "Style & Layout", duration: 98.125 },
            { group: "scriptEvaluation", duration: 40.5 },
          ],
        },
      },
      "long-tasks": {
        details: {
          items: [{ url: `${ORIGIN}/assets/controls-abc123.js?token=s3cr3t`, startTime: 812.5, duration: 61.25 }],
        },
      },
      ...audits,
    },
    ...extra,
  };
}

const run = (s: Synthetic = {}): RunMetrics => readRun(lhr(NOTE, s));
const fiveOf = (each: Synthetic[]): RunMetrics[] => each.map(run);
describe("readTelemetry", () => {
  it("keeps each reading in full precision, with the LCP subparts, the benchmarkIndex and the versions", () => {
    const t = readTelemetry(result({ tbt: 1.2345, afterTtfb: [41.987], serverResponse: 5.0625 }));
    expect(t.page).toBe(NOTE);
    expect(t.benchmarkIndex).toBe(1834.5);
    expect(t.lighthouseVersion).toBe("13.6.0");
    expect(t.cpuSlowdownMultiplier).toBe(4);
    expect(t.readings).toMatchObject({ tbt: 1.2345, lcpAfterTtfb: 41.987, serverResponse: 5.0625, cls: 0 });
    expect(t.lcpSubparts).toEqual([
      { name: "timeToFirstByte", ms: 9 },
      { name: "elementRenderDelay", ms: 41.987 },
    ]);
  });

  it("keeps the task summary's numbers, the main thread's groups and each long task's timing, never a task's URL", () => {
    const t = readTelemetry(result());
    expect(t.diagnostics).toEqual({ numTasks: 412, numTasksOver50ms: 1, totalTaskTime: 301.25, rtt: 0.04 });
    expect(t.mainThread).toEqual([
      { group: "styleLayout", ms: 98.125 },
      { group: "scriptEvaluation", ms: 40.5 },
    ]);
    expect(t.longTasks).toEqual([{ startMs: 812.5, ms: 61.25 }]);
    expect(JSON.stringify(t)).not.toMatch(/controls-abc123|token|s3cr3t/);
  });

  it("records a task table it cannot read instead of failing, and refuses a result without its benchmarkIndex", () => {
    const t = readTelemetry(
      result(
        {},
        {},
        { diagnostics: { errorMessage: "boom" }, "mainthread-work-breakdown": undefined, "long-tasks": {} },
      ),
    );
    expect(t.diagnostics).toEqual({ unreadable: "diagnostics reported an error" });
    expect(t.mainThread).toEqual({ unreadable: "no mainthread-work-breakdown audit" });
    expect(t.longTasks).toEqual({ unreadable: "long-tasks has no table" });
    expect(() => readTelemetry(result({}, { environment: { hostUserAgent: "x" } }))).toThrow(
      "environment.benchmarkIndex is not a number",
    );
    expect(() => readTelemetry(result({}, { lighthouseVersion: 13 }))).toThrow("lighthouseVersion is not a string");
  });

  it("escapes control characters and workflow markers in what the run reports, and cuts it short", () => {
    const t = readTelemetry(
      result({}, { environment: { benchmarkIndex: 1, hostUserAgent: `UA\n::warning::x${"y".repeat(400)}` } }),
    );
    expect(t.hostUserAgent).not.toMatch(/\n|::warning::/);
    expect(t.hostUserAgent.length).toBeLessThan(260);
  });
});

describe("describeRunner", () => {
  const machine = {
    cpus: [{ model: "AMD EPYC 7763 64-Core Processor" }, { model: "AMD EPYC 7763 64-Core Processor " }],
    totalmem: 16 * 1024 * 1024 * 1024,
    type: "Linux",
    release: "6.11.0-1015-azure",
    arch: "x64",
    node: "24.11.1",
    bun: "1.4.2",
    chrome: "Chromium 143.0.7499.4",
    lighthouseCi: "0.16.1",
    loadavg: [1.5, 0.75, 0.25],
  };

  it("names the CPU model once, the memory and the runner image, and keeps no other environment variable", () => {
    const facts = describeRunner({
      ...machine,
      env: {
        ImageOS: "ubuntu24",
        ImageVersion: "20261130.1.0",
        RUNNER_ENVIRONMENT: "github-hosted",
        GITHUB_TOKEN: "ghs_secretvalue",
        HOME: "/home/runner",
      },
    });
    expect(facts.cpuModel).toBe("AMD EPYC 7763 64-Core Processor");
    expect(facts.cpuCount).toBe(2);
    expect(facts.memoryMiB).toBe(16384);
    expect(facts.image).toEqual({ os: "ubuntu24", version: "20261130.1.0", runnerEnvironment: "github-hosted" });
    expect(JSON.stringify(facts)).not.toMatch(/ghs_|secretvalue|\/home\/runner/);
    expect(runnerLines(facts)[0]).toBe(
      "lighthouse telemetry: runner AMD EPYC 7763 64-Core Processor x2, 16384 MiB, Linux 6.11.0-1015-azure x64, image ubuntu24 20261130.1.0, load 1.5/0.75/0.25",
    );
  });

  it("keeps an image name only when it looks like one, and says when there is none", () => {
    const facts = describeRunner({ ...machine, env: { ImageOS: "ubuntu 24; rm -rf", ImageVersion: "x".repeat(65) } });
    expect(facts.image).toEqual({ os: null, version: null, runnerEnvironment: null });
    expect(runnerLines(facts)[0]).toContain("no GitHub image");
  });
});

describe("sealedDigest: the digest of a built site is its sealed manifest's, read within the seal's bounds", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  const temp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "carry-digest-"));
    dirs.push(dir);
    return dir;
  };
  const site = (files: [string, string | Uint8Array][]): string => {
    const dir = temp();
    for (const [name, body] of files) {
      mkdirSync(join(dir, name, ".."), { recursive: true });
      writeFileSync(join(dir, name), body);
    }
    return dir;
  };
  const ROBOTS = "User-agent: *\n";

  it("is the same for the same files whatever order they were written in, and differs for a changed byte or name", async () => {
    const parent = temp();
    const one = await sealedDigest(
      site([
        ["robots.txt", ROBOTS],
        ["sitemap.xml", "<urlset/>"],
      ]),
      parent,
    );
    expect(one).toMatch(/^[0-9a-f]{64}$/);
    expect(
      await sealedDigest(
        site([
          ["sitemap.xml", "<urlset/>"],
          ["robots.txt", ROBOTS],
        ]),
        parent,
      ),
    ).toBe(one);
    expect(
      await sealedDigest(
        site([
          ["robots.txt", "User-agent: x\n"],
          ["sitemap.xml", "<urlset/>"],
        ]),
        parent,
      ),
    ).not.toBe(one);
    expect(await sealedDigest(site([["robots.txt", ROBOTS]]), parent)).not.toBe(one);
    // The sealed copy is only for the digest: none is left behind.
    expect(readdirSync(parent)).toEqual([]);
  });

  it("is the manifest's own digest", async () => {
    const entries = [{ path: "robots.txt", size: ROBOTS.length, sha256: "a".repeat(64) }];
    expect(manifestDigest(entries)).toMatch(/^[0-9a-f]{64}$/);
    expect(manifestDigest(entries)).not.toBe(manifestDigest([{ ...entries[0], size: 1 } as (typeof entries)[0]]));
  });

  it("is unavailable when the seal refuses the folder: a stray file, a file over its size limit, no folder", async () => {
    const parent = temp();
    expect(
      await sealedDigest(
        site([
          ["robots.txt", ROBOTS],
          [".private-export.json", "{}"],
        ]),
        parent,
      ),
    ).toBe(UNAVAILABLE);
    expect(await sealedDigest(site([["robots.txt", new Uint8Array(MAX_FILE_BYTES + 1)]]), parent)).toBe(UNAVAILABLE);
    expect(await sealedDigest(join(parent, "missing"), parent)).toBe(UNAVAILABLE);
    expect(readdirSync(parent)).toEqual([]);
  });
});

describe("runsTelemetry: whatever reports a round left, read without ever throwing", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  const folder = (files: Record<string, string>): string => {
    const dir = mkdtempSync(join(tmpdir(), "carry-runs-"));
    dirs.push(dir);
    for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
    return dir;
  };
  const at = (time: string, extra: Record<string, unknown> = {}): string =>
    JSON.stringify(result({}, { fetchTime: time, ...extra }));

  it("keeps every run it can read, numbers each page's runs in time order, and records the rest as unreadable", () => {
    const dir = folder({
      "lhr-2.json": at("2026-12-04T10:02:00.000Z"),
      "lhr-1.json": at("2026-12-04T10:01:00.000Z"),
      "lhr-3.json": at("2026-12-04T10:03:00.000Z", { environment: { hostUserAgent: "x" } }),
      "lhr-4.json": "{ cut short CJ-REPORT-TEXT-MARKER",
      "lhr-5.json": JSON.stringify({ runtimeError: { code: "NO_FCP" } }),
      "lhci.log": "not a report",
    });
    const runs = runsTelemetry("candidate", dir);
    const read = runs.filter((entry) => !("unreadable" in entry));
    expect(read.map((entry) => [entry.round, "fetchTime" in entry ? entry.fetchTime : ""])).toEqual([
      [1, "2026-12-04T10:01:00.000Z"],
      [2, "2026-12-04T10:02:00.000Z"],
    ]);
    const unreadable = runs.filter((entry) => "unreadable" in entry);
    expect(unreadable).toHaveLength(3);
    // A report with a page and a time keeps its place; one without either is listed with no page.
    expect(unreadable.map((entry) => [entry.page, entry.round])).toEqual([
      [NOTE, 3],
      ["?", 0],
      ["?", 0],
    ]);
    for (const entry of runs) expect(entry.side).toBe("candidate");
    // Fixed reasons only: never a parser's message, which can quote the file (security r2, P2).
    expect(unreadable.map((entry) => ("unreadable" in entry ? entry.unreadable : ""))).toEqual([
      "the report's readings could not be read",
      "the report is not valid JSON",
      "the report names no page or time",
    ]);
    expect(JSON.stringify(runs)).not.toContain("CJ-REPORT-TEXT-MARKER");
  });

  it("records the budgets each run it read missed, as the gate reads them, whether or not the gate went on to judge it", () => {
    const dir = folder({
      "lhr-1.json": JSON.stringify(result({ tbt: 60, cls: 0.01 }, { fetchTime: "2026-12-04T10:01:00.000Z" })),
      "lhr-2.json": at("2026-12-04T10:02:00.000Z"),
    });
    expect(runsTelemetry("candidate", dir).map((entry) => ("missed" in entry ? entry.missed : "unreadable"))).toEqual([
      ["cumulative layout shift", "total blocking time"],
      [],
    ]);
  });

  it("records a report it cannot open with a fixed reason", () => {
    const dir = folder({});
    mkdirSync(join(dir, "lhr-1.json"));
    expect(runsTelemetry("candidate", dir)).toEqual([
      { side: "candidate", round: 0, page: "?", unreadable: "the report could not be read" },
    ]);
  });

  it("reads no folder as no runs", () => {
    expect(runsTelemetry("candidate", join(tmpdir(), "carry-runs-missing", ".lighthouseci"))).toEqual([]);
  });
});

describe("scaleRun", () => {
  it("scales the CPU-bound times only, never the scores, CLS or requests", () => {
    const scaled = scaleRun(run({ tbt: 10, afterTtfb: [100], serverResponse: 8, cls: 0.01, performance: 0.9 }), 0.5);
    expect([scaled.tbt, scaled.lcpAfterTtfb, scaled.serverResponse]).toEqual([5, 50, 4]);
    expect([scaled.cls, scaled.performance, scaled.neededBeforeLcp.length]).toEqual([0.01, 0.9, 2]);
  });
});

describe("benchmarkIndexOf", () => {
  it("reads a report's benchmarkIndex, and nothing that is not a positive number", () => {
    expect(benchmarkIndexOf(result())).toBe(1834.5);
    for (const environment of [{}, { benchmarkIndex: 0 }, { benchmarkIndex: -1 }, { benchmarkIndex: "1750" }]) {
      expect(benchmarkIndexOf(result({}, { environment })), JSON.stringify(environment)).toBeUndefined();
    }
    expect(benchmarkIndexOf(null)).toBeUndefined();
  });
});

describe("benchmarkShadow: the gate's own rule on each run's times scaled by its benchmarkIndex (B4)", () => {
  const note = page("fabric note");
  const five = (ms: number): RunMetrics[] => fiveOf([ms, ms, ms, ms, ms].map((t) => ({ afterTtfb: [t] })));

  it("multiplies each run's times by its benchmarkIndex over a normal runner's, so a slower run's times shrink", () => {
    expect(benchmarkShadow(note, five(110), [1400, 1400, 1400, 1400, 1400], 1750)).toMatchObject({
      computed: true,
      ok: true,
      passing: [1, 2, 3, 4, 5],
    });
    expect(benchmarkShadow(note, five(90), [2100, 2100, 2100, 2100, 2100], 1750)).toMatchObject({
      computed: true,
      ok: false,
      passing: [],
    });
  });

  it("never scales away a budget no time reads: a score, CLS or a request still fails", () => {
    const runs = fiveOf([{ cls: 0.01 }, { performance: 0.9 }, { renderBlocking: [SCRIPT] }, {}, {}]);
    expect(benchmarkShadow(note, runs, [100, 100, 100, 100, 100], 1750)).toMatchObject({
      computed: true,
      ok: false,
      passing: [4, 5],
    });
  });

  it("numbers its passing runs from 1, as the gate's own verdict does", () => {
    const runs = fiveOf([{ cls: 0.01 }, {}, {}, { cls: 0.01 }, {}]);
    expect(benchmarkShadow(note, runs, [1750, 1750, 1750, 1750, 1750], 1750)).toMatchObject({ passing: [2, 3, 5] });
  });

  it("fails as the gate does when a run of an image-led page has no image as its largest paint, at any scale", () => {
    const bag = page("bag page");
    const path = "/bags/aer-travel-pack-4-28l";
    const requests = [
      { url: `${ORIGIN}${path}`, resourceType: "Document", networkRequestTime: 0 },
      { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
      { url: FONT, resourceType: "Font", networkRequestTime: 12 },
    ];
    const runs = [
      ...[0, 1, 2, 3].map(() => readRun(lhr(path, { requests, snippet: sketchSnippet }))),
      readRun(lhr(path)),
    ];
    for (const index of [700, 1750, 4375]) {
      const shadow = benchmarkShadow(bag, runs, [index, index, index, index, index], 1750);
      expect(shadow, String(index)).toMatchObject({ computed: true, ok: false });
      expect(shadow.computed && shadow.detail, String(index)).toContain("run 5 has no image as the largest paint");
    }
    expect(
      benchmarkShadow(bag, runs.slice(0, 4).concat(runs.slice(0, 1)), [1750, 1750, 1750, 1750, 1750], 1750),
    ).toMatchObject({ computed: true, ok: true });
  });

  it("is not computed without five runs, each with a benchmarkIndex", () => {
    expect(benchmarkShadow(note, five(110), [1400, 1400], 1750)).toEqual({
      computed: false,
      why: "5 runs, 2 benchmarkIndex readings",
    });
    expect(benchmarkShadow(note, five(110), [1400, undefined, 1400, 1400, 1400], 1750)).toEqual({
      computed: false,
      why: "5 runs, 4 benchmarkIndex readings",
    });
    expect(benchmarkShadow(note, five(110).slice(0, 3), [1400, 1400, 1400], 1750)).toEqual({
      computed: false,
      why: "3 runs, 3 benchmarkIndex readings",
    });
  });
});

describe("writeTelemetryFile: a new file only, never one a checkout put in its place (security r3, P2)", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  const fresh = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "carry-telemetry-write-"));
    dirs.push(dir);
    return dir;
  };

  it("writes the value as JSON to a new file, making its folder when it is missing", () => {
    const file = join(fresh(), "nested", "telemetry.json");
    expect(writeTelemetryFile(file, { schema: 1, kind: "gate" })).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ schema: 1, kind: "gate" });
  });

  it("leaves a file already there as it was, and says it did not write", () => {
    const dir = fresh();
    const file = join(dir, "telemetry.json");
    writeFileSync(file, "stale");
    expect(writeTelemetryFile(file, { schema: 1 })).toBe(false);
    expect(readFileSync(file, "utf8")).toBe("stale");
  });

  it("never writes through a link, to a file or to nothing", () => {
    const dir = fresh();
    const target = join(dir, "runner-file");
    writeFileSync(target, "runner");
    symlinkSync(target, join(dir, "telemetry.json"));
    expect(writeTelemetryFile(join(dir, "telemetry.json"), { schema: 1 })).toBe(false);
    expect(readFileSync(target, "utf8")).toBe("runner");
    symlinkSync(join(dir, "missing"), join(dir, "dangling.json"));
    expect(writeTelemetryFile(join(dir, "dangling.json"), { schema: 1 })).toBe(false);
    expect(readdirSync(dir).sort()).toEqual(["dangling.json", "runner-file", "telemetry.json"]);
  });

  it("refuses a named pipe at once instead of waiting for a reader", () => {
    const dir = fresh();
    const fifo = join(dir, "telemetry.json");
    expect(spawnSync("mkfifo", [fifo]).status).toBe(0);
    expect(writeTelemetryFile(fifo, { schema: 1 })).toBe(false);
  });

  it("returns false rather than throwing when the folder cannot be made", () => {
    const dir = fresh();
    writeFileSync(join(dir, "a-file"), "");
    expect(writeTelemetryFile(join(dir, "a-file", "telemetry.json"), { schema: 1 })).toBe(false);
  });
});

describe("gateErrorReason: why the gate stopped, in a fixed phrase (gate review, P2)", () => {
  it("names the stage the gate was in, or the signal that stopped it, and nothing an error could carry", () => {
    expect(gateErrorReason("running Lighthouse CI", undefined)).toBe(
      "the gate stopped with an error while running Lighthouse CI",
    );
    expect(gateErrorReason("reading the reports", "SIGTERM")).toBe("stopped by SIGTERM");
    expect(gateErrorReason("serving the build", "SIGINT")).toBe("stopped by SIGINT");
    for (const stage of GATE_STAGES) {
      expect(gateErrorReason(stage, undefined)).toBe(`the gate stopped with an error while ${stage}`);
      expect(stage).toMatch(/^[a-z][a-z ]+[a-z]$/i);
    }
  });
});

describe("the telemetry's log lines", () => {
  it("print a run in full precision and a shadow verdict, saying it never gates", () => {
    const t = readTelemetry(result({ tbt: 1.2345, afterTtfb: [41.987] }));
    expect(runLine("candidate", 2, t)).toBe(
      "lighthouse telemetry: candidate round 2 /fabrics/ultra: benchmarkIndex 1834.5, LCP-TTFB 41.987 ms (timeToFirstByte 9, elementRenderDelay 41.987), TBT 1.2345 ms, CLS 0, server 20 ms, FCP 900 ms, TTI 1200 ms, scores 1/1/1/1, tasks over 50 ms 1",
    );
    expect(shadowLine(page("listing"), "B4", { computed: false, why: "5 runs, 4 benchmarkIndex readings" })).toBe(
      "lighthouse shadow (never gates) listing B4: not computed: 5 runs, 4 benchmarkIndex readings",
    );
    expect(shadowLine(page("listing"), "x", { computed: true, ok: false, detail: "d\n::error::", passing: [] })).toBe(
      "lighthouse shadow (never gates) listing x: would fail: d\\u000a:\\u003aerror:\\u003a",
    );
  });
});
