import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MAX_FILE_BYTES } from "../../deploy/src/seal.ts";
import type { RunMetrics } from "../src/lighthouse.ts";
import { jointVerdict, LIGHTHOUSE_PAGES, readRun } from "../src/lighthouse.ts";
import type { ReferenceValues } from "../src/lighthouse-telemetry.ts";
import {
  benchmarkShadow,
  calibratedShadow,
  describeRunner,
  gateRuns,
  loadGateTelemetry,
  loadReference,
  manifestDigest,
  parseReference,
  readGateTelemetry,
  readTelemetry,
  regressionShadow,
  runLine,
  runnerLines,
  runsTelemetry,
  scaledVerdict,
  scaleRun,
  sealedDigest,
  shadowLine,
  UNAVAILABLE,
} from "../src/lighthouse-telemetry.ts";
import type { Synthetic } from "./lighthouse-lhr.ts";
import { lhr, ORIGIN, page, SCRIPT } from "./lighthouse-lhr.ts";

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
const NORMAL = { lcpAfterTtfb: 84, tbt: 0, serverResponse: 5 };
const MARGIN: ReferenceValues["regressionMargin"] = {
  lcpAfterTtfb: 15,
  tbt: 10,
  serverResponse: 10,
  performance: 0.02,
};

describe("the tracked reference file", () => {
  it("parses: a full commit id, a positive normal-runner benchmarkIndex, and values for every measured page", () => {
    const reference = loadReference();
    expect(reference.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(reference.normalRunner.benchmarkIndex).toBeGreaterThan(0);
    const byName = (a: string, b: string): number => a.localeCompare(b);
    expect(Object.keys(reference.normalRunner.pages).sort(byName)).toEqual(
      LIGHTHOUSE_PAGES.map((p) => p.path).sort(byName),
    );
  });

  const good = (): Record<string, unknown> => JSON.parse(JSON.stringify(rawReference())) as Record<string, unknown>;
  const rawReference = (): unknown => ({
    status: "provisional",
    note: "n",
    commit: "3d3a1b74a60cf160f8e7c3a36b1ed770b9e25294",
    normalRunner: {
      benchmarkIndex: 1750,
      benchmarkIndexSource: "s",
      pagesSource: "s",
      pages: Object.fromEntries(LIGHTHOUSE_PAGES.map((p) => [p.path, { ...NORMAL }])),
    },
    regressionMargin: { note: "n", ...MARGIN },
  });

  it("is refused when its shape is not its own, rather than read as something else", () => {
    expect(parseReference(rawReference()).normalRunner.pages[NOTE]).toEqual(NORMAL);
    const broken: [string, (r: Record<string, unknown> & { normalRunner: Record<string, unknown> }) => void][] = [
      ["status is neither", (r) => Object.assign(r, { status: "final" })],
      ["commit is not a full commit id", (r) => Object.assign(r, { commit: "3d3a1b7" })],
      ["the file has keys", (r) => Object.assign(r, { extra: 1 })],
      [
        "normalRunner.benchmarkIndex is not a positive number",
        (r) => Object.assign(r.normalRunner, { benchmarkIndex: 0 }),
      ],
      [
        "normalRunner.pages has keys",
        (r) => {
          delete (r.normalRunner.pages as Record<string, unknown>)[NOTE];
        },
      ],
      [
        `normalRunner.pages["${NOTE}"].lcpAfterTtfb is not a positive number`,
        (r) => Object.assign((r.normalRunner.pages as Record<string, object>)[NOTE] as object, { lcpAfterTtfb: 0 }),
      ],
      [
        `normalRunner.pages["${NOTE}"].tbt is not a non-negative number`,
        (r) => Object.assign((r.normalRunner.pages as Record<string, object>)[NOTE] as object, { tbt: -1 }),
      ],
      [
        "regressionMargin.lcpAfterTtfb is not a non-negative number",
        (r) => Object.assign(r.regressionMargin as object, { lcpAfterTtfb: "15" }),
      ],
    ];
    for (const [message, change] of broken) {
      const value = good() as Record<string, unknown> & { normalRunner: Record<string, unknown> };
      change(value);
      expect(() => parseReference(value), message).toThrow(message);
    }
  });
});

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

  it("records a report it cannot open with a fixed reason", () => {
    const dir = folder({});
    mkdirSync(join(dir, "lhr-1.json"));
    expect(runsTelemetry("reference", dir)).toEqual([
      { side: "reference", round: 0, page: "?", unreadable: "the report could not be read" },
    ]);
  });

  it("reads no folder as no runs", () => {
    expect(runsTelemetry("reference", join(tmpdir(), "carry-runs-missing", ".lighthouseci"))).toEqual([]);
  });
});

describe("scaleRun", () => {
  it("scales the CPU-bound times only, never the scores, CLS or requests", () => {
    const scaled = scaleRun(run({ tbt: 10, afterTtfb: [100], serverResponse: 8, cls: 0.01, performance: 0.9 }), 0.5);
    expect([scaled.tbt, scaled.lcpAfterTtfb, scaled.serverResponse]).toEqual([5, 50, 4]);
    expect([scaled.cls, scaled.performance, scaled.neededBeforeLcp.length]).toEqual([0.01, 0.9, 2]);
  });
});

describe("scaledVerdict: what the gate judged, with its times scaled, after the gate has exited", () => {
  const RUNS: Synthetic[] = [
    {},
    { tbt: 30 },
    { tbt: 60 },
    { afterTtfb: [95] },
    { afterTtfb: [140] },
    { afterTtfb: [250] },
    { serverResponse: 90 },
    { serverResponse: 150 },
    { cls: 0.01 },
    { performance: 0.9 },
    { accessibility: 0.9 },
    { renderBlocking: [SCRIPT] },
    { tbt: 60, afterTtfb: [140], serverResponse: 150 },
  ];
  const FACTORS = [0.4, 0.8, 1, 1.25, 2.5];

  it("matches the gate's joint rule on the scaled runs themselves, for every page, run and factor", () => {
    for (const p of LIGHTHOUSE_PAGES) {
      const runs = RUNS.map((s) => readRun(lhr(p.path, s)));
      for (const factor of FACTORS) {
        for (let at = 0; at + 5 <= runs.length; at++) {
          const five = runs.slice(at, at + 5);
          const factors = five.map((_, i) => factor * (1 + i / 10));
          const expected = jointVerdict(
            p,
            five.map((r, i) => scaleRun(r, factors[i] as number)),
          );
          expect(scaledVerdict(p, gateRuns(p, five), factors), `${p.name} ${factor} ${at}`).toEqual({
            passing: expected.passing,
            ok: expected.ok,
          });
        }
      }
    }
  });

  it("keeps each budget the gate missed that no time scales: a score, CLS or a request is never scaled away", () => {
    const note = page("fabric note");
    const runs = gateRuns(note, fiveOf([{ cls: 0.01 }, { performance: 0.9 }, { renderBlocking: [SCRIPT] }, {}, {}]));
    expect(runs.map((r) => r.failed)).toEqual([
      ["cumulative layout shift"],
      ["Performance"],
      ["requests LCP needs", "requests LCP needs other than the page, the font"],
      [],
      [],
    ]);
    expect(scaledVerdict(note, runs, [0.1, 0.1, 0.1, 0.1, 0.1])).toEqual({ passing: [3, 4], ok: false });
  });
});

describe("readGateTelemetry: the candidate's runs as the gate step recorded them, read strictly", () => {
  const listing = page("listing");
  const good = (): Record<string, unknown> => {
    const pages = LIGHTHOUSE_PAGES.map((p) => ({
      page: p.path,
      gate: {
        ok: true,
        passingRuns: [1, 2, 3, 4, 5],
        runs: gateRuns(
          p,
          [1, 2, 3, 4, 5].map(() => readRun(lhr(p.path))),
        ),
      },
    }));
    const runs = LIGHTHOUSE_PAGES.flatMap((p) =>
      [1, 2, 3, 4, 5].map((round) => ({ side: "candidate", round, ...readTelemetry(result()), page: p.path })),
    );
    return JSON.parse(JSON.stringify({ schema: 1, kind: "gate", gate: "local", status: "pass", runs, pages }));
  };

  it("reads each page's five runs and their benchmarkIndex readings", () => {
    const read = readGateTelemetry(good());
    if (!read.ok) throw new Error(read.problem);
    expect([...read.pages.keys()]).toEqual(LIGHTHOUSE_PAGES.map((p) => p.path));
    const one = read.pages.get(listing.path);
    expect(one?.runs).toHaveLength(5);
    expect(one?.benchmarks).toEqual([1834.5, 1834.5, 1834.5, 1834.5, 1834.5]);
  });

  it("refuses anything but the local gate's own shape, with a fixed reason", () => {
    const broken: [string, (t: Record<string, unknown> & { pages: Record<string, unknown>[] }) => void][] = [
      ["not the local gate's telemetry", (t) => Object.assign(t, { kind: "reference" })],
      ["not the local gate's telemetry", (t) => Object.assign(t, { gate: "live" })],
      ["not the local gate's telemetry", (t) => Object.assign(t, { schema: 2 })],
      ["the gate's telemetry does not list every page once", (t) => t.pages.pop()],
      [
        "the gate's telemetry does not list every page once",
        (t) => t.pages.push(t.pages[0] as Record<string, unknown>),
      ],
      [
        "the gate's telemetry does not hold five runs of every page",
        (t) => ((t.pages[0] as { gate: { runs: unknown[] } }).gate.runs as unknown[]).pop(),
      ],
      [
        "the gate's telemetry holds a run it cannot read",
        (t) => Object.assign((t.pages[0] as { gate: { runs: object[] } }).gate.runs[0] as object, { tbt: "1" }),
      ],
      [
        "the gate's telemetry holds a run it cannot read",
        (t) => Object.assign((t.pages[0] as { gate: { runs: object[] } }).gate.runs[0] as object, { failed: ["x"] }),
      ],
      [
        "the gate's telemetry holds a run it cannot read",
        (t) => Object.assign((t.pages[0] as { gate: { runs: object[] } }).gate.runs[0] as object, { extra: 1 }),
      ],
    ];
    for (const [problem, change] of broken) {
      const value = good() as Record<string, unknown> & { pages: Record<string, unknown>[] };
      change(value);
      expect(readGateTelemetry(value), problem).toEqual({ ok: false, problem });
    }
    expect(readGateTelemetry(null)).toEqual({ ok: false, problem: "not the local gate's telemetry" });
  });

  it("leaves a page's benchmarkIndex readings out unless all five runs have one", () => {
    const value = good() as { runs: Record<string, unknown>[] };
    value.runs = value.runs.filter((r) => !(r.page === listing.path && r.round === 5));
    const read = readGateTelemetry(value);
    if (!read.ok) throw new Error(read.problem);
    expect(read.pages.get(listing.path)?.benchmarks).toBeNull();
    expect(read.pages.get(page("fabric note").path)?.benchmarks).toHaveLength(5);
  });

  it("loads the file bounded, and says so with a fixed reason when it is missing, too large or not JSON", () => {
    const dir = mkdtempSync(join(tmpdir(), "carry-gate-telemetry-"));
    try {
      writeFileSync(join(dir, "good.json"), JSON.stringify(good()));
      expect(loadGateTelemetry(join(dir, "good.json")).ok).toBe(true);
      writeFileSync(join(dir, "bad.json"), "{ CJ-GATE-TEXT-MARKER");
      expect(loadGateTelemetry(join(dir, "bad.json"))).toEqual({
        ok: false,
        problem: "the gate's telemetry is not valid JSON",
      });
      writeFileSync(join(dir, "big.json"), new Uint8Array(16 * 1024 * 1024 + 1));
      expect(loadGateTelemetry(join(dir, "big.json"))).toEqual({
        ok: false,
        problem: "the gate's telemetry is too large to read",
      });
      expect(loadGateTelemetry(join(dir, "missing.json"))).toEqual({
        ok: false,
        problem: "the gate's telemetry could not be read",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("calibratedShadow", () => {
  const note = page("fabric note");

  it("divides the candidate's times by how much slower this runner measured the reference, then judges the budgets", () => {
    // The reference measures 105 ms here against 84 ms on a normal runner: this runner is 1.25x slower.
    const reference = fiveOf([101, 103, 105, 107, 109].map((ms) => ({ afterTtfb: [ms] })));
    const candidate = fiveOf([110, 110, 110, 110, 110].map((ms) => ({ afterTtfb: [ms] })));
    const shadow = calibratedShadow(note, gateRuns(note, candidate), reference, NORMAL);
    expect(shadow).toMatchObject({ computed: true, ok: true, passing: [0, 1, 2, 3, 4] });
    expect(shadow.computed && shadow.detail).toContain("this runner measured the reference 1.25x a normal runner");
  });

  it("makes the candidate's times larger on a runner faster than a normal one", () => {
    const reference = fiveOf([42, 42, 42, 42, 42].map((ms) => ({ afterTtfb: [ms] })));
    const candidate = fiveOf([60, 60, 60, 60, 60].map((ms) => ({ afterTtfb: [ms] })));
    expect(calibratedShadow(note, gateRuns(note, candidate), reference, NORMAL)).toMatchObject({
      computed: true,
      ok: false,
    });
  });

  it("keeps the budgets together: budgets passing in different runs still fail", () => {
    const reference = fiveOf([84, 84, 84, 84, 84].map((ms) => ({ afterTtfb: [ms] })));
    const candidate = fiveOf([{ tbt: 5 }, { tbt: 5 }, {}, { afterTtfb: [120] }, { afterTtfb: [120] }]);
    expect(calibratedShadow(note, gateRuns(note, candidate), reference, NORMAL)).toMatchObject({
      computed: true,
      ok: false,
      passing: [2],
    });
  });

  it("is not computed without all five reference runs", () => {
    const candidate = fiveOf([{}, {}, {}, {}, {}]);
    expect(calibratedShadow(note, gateRuns(note, candidate), fiveOf([{}, {}, {}, {}]), NORMAL)).toEqual({
      computed: false,
      why: "4 of 5 reference runs",
    });
  });
});

describe("regressionShadow", () => {
  const reference = fiveOf([{}, {}, {}, {}, {}]);

  it("passes a candidate whose medians sit within the margins of the reference's, on the same runner", () => {
    const candidate = fiveOf([50, 52, 54, 200, 40].map((ms) => ({ afterTtfb: [ms] })));
    const shadow = regressionShadow(candidate, reference, MARGIN);
    expect(shadow).toMatchObject({ computed: true, ok: true });
    expect(shadow.computed && shadow.detail).toContain("lcpAfterTtfb +12 ms (margin 15)");
  });

  it("names each median past its margin: a slower LCP, more blocking time, a lower score", () => {
    const candidate = fiveOf([
      { afterTtfb: [60], tbt: 11, performance: 0.97 },
      ...Array(4).fill({ afterTtfb: [60], tbt: 11, performance: 0.97 }),
    ]);
    const shadow = regressionShadow(candidate, reference, MARGIN);
    expect(shadow).toMatchObject({ computed: true, ok: false });
    expect(shadow.computed && shadow.detail).toMatch(/over: tbt, lcpAfterTtfb, performance$/);
  });

  it("is not computed without five runs of each", () => {
    expect(regressionShadow(reference, reference.slice(0, 3), MARGIN)).toMatchObject({ computed: false });
  });
});

describe("benchmarkShadow", () => {
  const note = page("fabric note");
  const candidate = gateRuns(note, fiveOf([110, 110, 110, 110, 110].map((ms) => ({ afterTtfb: [ms] }))));

  it("multiplies each run's times by its benchmarkIndex over a normal runner's, so a slower run's times shrink", () => {
    expect(benchmarkShadow(note, candidate, [1400, 1400, 1400, 1400, 1400], 1750)).toMatchObject({
      computed: true,
      ok: true,
    });
    expect(
      benchmarkShadow(
        note,
        gateRuns(note, fiveOf([90, 90, 90, 90, 90].map((ms) => ({ afterTtfb: [ms] })))),
        [2100, 2100, 2100, 2100, 2100],
        1750,
      ),
    ).toMatchObject({
      computed: true,
      ok: false,
    });
  });

  it("is not computed without a benchmarkIndex for every run", () => {
    expect(benchmarkShadow(note, candidate, [1400, 1400], 1750)).toEqual({
      computed: false,
      why: "5 runs, 2 benchmarkIndex readings",
    });
  });
});

describe("the telemetry's log lines", () => {
  it("print a run in full precision and a shadow verdict, saying it never gates", () => {
    const t = readTelemetry(result({ tbt: 1.2345, afterTtfb: [41.987] }));
    expect(runLine("candidate", 2, t)).toBe(
      "lighthouse telemetry: candidate round 2 /fabrics/ultra: benchmarkIndex 1834.5, LCP-TTFB 41.987 ms (timeToFirstByte 9, elementRenderDelay 41.987), TBT 1.2345 ms, CLS 0, server 20 ms, FCP 900 ms, TTI 1200 ms, scores 1/1/1/1, tasks over 50 ms 1",
    );
    expect(
      shadowLine(page("listing"), "calibrated", { computed: false, why: "no reference measured (no --reference)" }),
    ).toBe("lighthouse shadow (never gates) listing calibrated: not computed: no reference measured (no --reference)");
    expect(shadowLine(page("listing"), "x", { computed: true, ok: false, detail: "d\n::error::" })).toBe(
      "lighthouse shadow (never gates) listing x: would fail: d\\u000a:\\u003aerror:\\u003a",
    );
  });
});
