/**
 * T10: credentials stay where they belong (privacy-wall design v2, sections 7 and 8; ADR-0049). Reads every file
 * in `.github/workflows` and checks the structure that keeps the Cloudflare token away from the build: the build
 * job has no environment and no secret, the token and account id appear only in the gate step's `env:`, only
 * `deploy-kit.yml` may name `kit-production`, every action is pinned by a 40-character commit SHA, and every
 * install runs with `--ignore-scripts`.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { deflateSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { PUBLIC_CONTACT_ALIAS, QUOTED_SPAN } from "../src/canary.ts";
import { REPO_ROOT, tempDir } from "./helpers.ts";

/** The trusted gitleaks policy, relative to the checkout (security review, Sol round 1). */
const POLICY = ".github/gitleaks.toml";

const WORKFLOWS = join(REPO_ROOT, ".github", "workflows");
const EMAIL_PROGRAM_PATH = "packages/checks/src/email-scan.sh";
const EMAIL_PROGRAM = join(REPO_ROOT, EMAIL_PROGRAM_PATH);

/** Written here, not read from the workflows: the approved actions (director, user-delegated 2026-11-26). */
const APPROVED_ACTIONS = new Set([
  "actions/checkout",
  "actions/setup-node",
  "oven-sh/setup-bun",
  "astral-sh/setup-uv",
  "actions/upload-artifact",
  "actions/download-artifact",
  "gitleaks/gitleaks-action",
]);

/** The one command line the deploy job may give the token to. */
const GATE_DEPLOY = /^node packages\/deploy\/src\/bin\.ts deploy "?\$\{\{ runner\.temp \}\}\/[a-z-]+"?$/;

/** The read-only command line the deploy job gives the token to first (task 118, ADR-0049 amendment). */
const GATE_COMPARE = `node packages/deploy/src/bin.ts compare "\${{ runner.temp }}/public-site"`;

const CHECK_OVERTAKEN = "node packages/deploy/src/overtaken.ts";

interface Step {
  id?: string;
  name?: string;
  if?: string;
  shell?: string | undefined;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}

interface Job {
  name?: string;
  if?: string;
  needs?: string | string[];
  strategy?: { "fail-fast"?: boolean; matrix?: Record<string, unknown> };
  outputs?: Record<string, string>;
  environment?: string | { name?: string; url?: string };
  permissions?: Record<string, string> | string;
  env?: Record<string, unknown>;
  steps?: Step[];
}

interface Workflow {
  on?: Record<string, unknown>;
  permissions?: Record<string, string> | string;
  env?: Record<string, unknown>;
  concurrency?: { group?: string; "cancel-in-progress"?: boolean; queue?: string } | string;
  jobs: Record<string, Job>;
}

interface WorkflowFile {
  name: string;
  text: string;
  workflow: Workflow;
}

function loadWorkflows(): WorkflowFile[] {
  if (!existsSync(WORKFLOWS)) return [];
  return readdirSync(WORKFLOWS)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((name) => {
      const text = readFileSync(join(WORKFLOWS, name), "utf8");
      const workflow: unknown = parse(text);
      const jobs = (workflow as { jobs?: unknown } | null)?.jobs;
      if (typeof jobs !== "object" || jobs === null || Object.keys(jobs).length === 0) {
        throw new Error(`.github/workflows/${name} has no jobs`);
      }
      return { name, text, workflow: workflow as Workflow };
    });
}

const FILES = loadWorkflows();

function file(name: string): WorkflowFile {
  const found = FILES.find((f) => f.name === name);
  if (found === undefined) throw new Error(`missing .github/workflows/${name}`);
  return found;
}

function job(fileName: string, name: string): Job {
  const found: Job | undefined = file(fileName).workflow.jobs[name];
  if (found === undefined) throw new Error(`${fileName} has no job ${name}`);
  return found;
}

/** A GitHub expression, written without a literal placeholder in a plain string. */
const expr = (inner: string): string => `\${{ ${inner} }}`;

const byName = (a: string, b: string): number => a.localeCompare(b);

/** Every key and string value in `value`, with its dotted path, so a reference cannot hide in a nested field. */
function strings(value: unknown, path = ""): { path: string; text: string }[] {
  if (typeof value === "string") return [{ path, text: value }];
  if (Array.isArray(value)) return value.flatMap((item, i) => strings(item, `${path}[${i}]`));
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) => {
      const child = path === "" ? key : `${path}.${key}`;
      return [{ path: child, text: key }, ...strings(item, child)];
    });
  }
  return [];
}

function paths(value: unknown, pattern: RegExp): string[] {
  return strings(value)
    .filter((entry) => pattern.test(entry.text))
    .map((entry) => entry.path);
}

function allSteps(): { file: string; job: string; index: number; step: Step }[] {
  return FILES.flatMap((f) =>
    Object.entries(f.workflow.jobs).flatMap(([name, body]) =>
      (body.steps ?? []).map((step, index) => ({ file: f.name, job: name, index, step })),
    ),
  );
}

/**
 * The arguments GitHub runs a Linux `run:` step with: `bash -e {0}` when the step names no shell, and
 * `bash --noprofile --norc -eo pipefail {0}` for `shell: bash` (workflow syntax, jobs.<job_id>.steps[*].shell).
 */
function githubBash(step: Step): string[] {
  if (step.shell === undefined) return ["-e", "-c", step.run ?? "exit 1"];
  if (step.shell === "bash") return ["--noprofile", "--norc", "-eo", "pipefail", "-c", step.run ?? "exit 1"];
  throw new Error(`unexpected shell ${step.shell}`);
}

/** The Git blob id of `content`, as `git hash-object` gives it. */
function blobId(content: string | Buffer): string {
  const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : content;
  return createHash("sha1")
    .update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]))
    .digest("hex");
}

/** CRC-32 as PNG chunks use it (ISO 3309, the zlib polynomial). */
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A valid 1x1 greyscale PNG whose tEXt chunk is `Author` = `author`: binary (it has NUL bytes) with readable text. */
function syntheticPng(author: string): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("tEXt", Buffer.concat([Buffer.from("Author\0", "latin1"), Buffer.from(author, "latin1")])),
    chunk("IDAT", deflateSync(Buffer.from([0, 0]))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Built at run time, so no address literal sits in this file. Synthetic: .test and example.com are reserved. */
const at = (local: string, domain: string): string => [local, domain].join("@");

/** A scratch Git repository with a synthetic identity, for running workflow steps against real history. */
function scratchRepo(prefix: string): {
  root: string;
  git: (...args: string[]) => string;
  commit: (files: Readonly<Record<string, string | null>>, message: string) => string;
  cleanup: () => void;
} {
  const dir = tempDir(prefix);
  const git = (...args: string[]): string => {
    const result = spawnSync("git", args, {
      cwd: dir.root,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH ?? "",
        HOME: dir.root,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "synthetic",
        GIT_AUTHOR_EMAIL: at("synthetic", "example.com"),
        GIT_COMMITTER_NAME: "synthetic",
        GIT_COMMITTER_EMAIL: at("synthetic", "example.com"),
      },
    });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
    return result.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  const commit = (files: Readonly<Record<string, string | null>>, message: string): string => {
    for (const [name, content] of Object.entries(files)) {
      const path = join(dir.root, name);
      if (content === null) git("rm", "-q", "--", name);
      else {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, content);
        git("add", "--", name);
      }
    }
    git("commit", "-q", "--allow-empty", "-m", message);
    return git("rev-parse", "HEAD");
  };
  return { root: dir.root, git, commit, cleanup: dir.cleanup };
}

/** Runs `step` in `cwd` as GitHub would on Linux, with only `env` (plus PATH and HOME) set. */
function runStep(
  step: Step,
  cwd: string,
  env: Readonly<Record<string, string>> = {},
  path = process.env.PATH ?? "",
): { status: number; output: string } {
  const result = spawnSync("bash", githubBash(step), {
    cwd,
    encoding: "utf8",
    env: { PATH: path, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", ...env },
  });
  return { status: result.status ?? -1, output: `${result.stdout}${result.stderr}` };
}

function emailStep(): Step {
  const found = (job("ci.yml", "secret-scan").steps ?? []).filter(
    (step) => step.name === "No email addresses in tracked files",
  );
  expect(found).toHaveLength(1);
  return found[0] ?? { run: "exit 1" };
}

function runEmailStep(root: string, event: "push" | "pull_request", base = "", path?: string) {
  const script = join(root, EMAIL_PROGRAM_PATH);
  mkdirSync(dirname(script), { recursive: true });
  copyFileSync(EMAIL_PROGRAM, script);
  return runStep(emailStep(), root, { EVENT_NAME: event, BASE_SHA: base, RUNNER_TEMP: root }, path);
}

/**
 * The lighthouse job's condition: the run was not cancelled, and the gate step put the build live, or the daily run
 * found it live already (task 118).
 */
const LIGHTHOUSE_IF = expr(
  "!cancelled() && needs.deploy.outputs.stale != 'true' && (needs.deploy.outputs.deployed == 'true' || (github.event_name == 'schedule' && needs.deploy.outputs.same == 'true'))",
);

interface ExpressionScope {
  cancelled: boolean;
  /** Every job in `needs` succeeded: what success() reads. */
  needsSucceeded: boolean;
  /** The context values the expression may read, by dotted path; any other path throws. */
  context: Record<string, string>;
}

/**
 * Evaluates a job or step condition, or an output's expression, the way GitHub does for the subset the workflows use:
 * string literals, context paths, `!`, `==`, `!=`, `&&`, `||`, parentheses, `cancelled()` and `success()`. A condition
 * with no status function is read as `success() && (condition)`, an empty one as `success()`; a value (an output) is
 * returned as it is.
 */
function evaluate(source: string, scope: ExpressionScope, asCondition = true): boolean | string {
  const whole = /^\$\{\{([\s\S]*)\}\}$/.exec(source.trim());
  const body = (whole?.[1] ?? source).trim();
  const tokens = body.match(/'(?:[^']|'')*'|&&|\|\||==|!=|[!()]|[A-Za-z_][\w.-]*/g) ?? [];
  if (tokens.join("") !== body.replace(/\s+/g, "")) throw new Error(`unsupported expression: ${source}`);
  let at = 0;
  const peek = (): string | undefined => tokens[at];
  const take = (want?: string): string => {
    const token = tokens[at++];
    if (token === undefined || (want !== undefined && token !== want)) throw new Error(`unexpected end of ${source}`);
    return token;
  };
  const truthy = (value: boolean | string): boolean => value !== false && value !== "";
  const primary = (): boolean | string => {
    const token = take();
    if (token === "(") {
      const value = or();
      take(")");
      return value;
    }
    if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
    if (token === "true" || token === "false") return token === "true";
    if (peek() === "(") {
      take("(");
      take(")");
      if (token === "cancelled") return scope.cancelled;
      if (token === "success") return scope.needsSucceeded && !scope.cancelled;
      throw new Error(`unsupported function ${token}()`);
    }
    const value = scope.context[token];
    if (value === undefined) throw new Error(`unknown context ${token}`);
    return value;
  };
  const unary = (): boolean | string => {
    if (peek() !== "!") return primary();
    take("!");
    return !truthy(unary());
  };
  const equality = (): boolean | string => {
    const left = unary();
    const op = peek();
    if (op !== "==" && op !== "!=") return left;
    take();
    const right = unary();
    if (typeof left !== typeof right) throw new Error(`mixed comparison in ${source}`);
    // GitHub compares strings ignoring case.
    const same = typeof left === "string" ? left.toLowerCase() === String(right).toLowerCase() : left === right;
    return op === "==" ? same : !same;
  };
  const and = (): boolean | string => {
    let value = equality();
    while (peek() === "&&") {
      take();
      const right = equality();
      value = truthy(value) ? right : value;
    }
    return value;
  };
  const or = (): boolean | string => {
    let value = and();
    while (peek() === "||") {
      take();
      const right = and();
      value = truthy(value) ? value : right;
    }
    return value;
  };
  const success = scope.needsSucceeded && !scope.cancelled;
  if (tokens.length === 0) return asCondition ? success : "";
  const value = or();
  if (at !== tokens.length) throw new Error(`trailing tokens in ${source}`);
  if (!asCondition) return value;
  const status = tokens.some(
    (token, i) => /^(?:success|failure|always|cancelled)$/.test(token) && tokens[i + 1] === "(",
  );
  return status ? truthy(value) : success && truthy(value);
}

/** The index of the deploy job's single gate step, the step that runs `bin.ts deploy`. */
function gateStepIndex(): number {
  const steps = job("deploy-public.yml", "deploy").steps ?? [];
  const found = steps.flatMap((step, i) => (step.run !== undefined && /\bbin\.ts deploy\b/.test(step.run) ? [i] : []));
  expect(found).toHaveLength(1);
  return found[0] ?? -1;
}

/** The index of the deploy job's single compare step, the step that runs `bin.ts compare`. */
function compareStepIndex(): number {
  const steps = job("deploy-public.yml", "deploy").steps ?? [];
  const found = steps.flatMap((step, i) => (/\bbin\.ts compare\b/.test(step.run ?? "") ? [i] : []));
  expect(found).toHaveLength(1);
  return found[0] ?? -1;
}

/** The index of the triggers job's single gate step, the step that runs `bin.ts triggers`. */
function triggersStepIndex(): number {
  const steps = job("deploy-public.yml", "triggers").steps ?? [];
  const found = steps.flatMap((step, i) =>
    step.run !== undefined && /\bbin\.ts triggers\b/.test(step.run) ? [i] : [],
  );
  expect(found).toHaveLength(1);
  return found[0] ?? -1;
}

const READ_ONLY = { contents: "read" };

describe("T10 the workflow files exist and parse", () => {
  test("ci.yml and deploy-public.yml are present", () => {
    expect(FILES.map((f) => f.name)).toEqual(expect.arrayContaining(["ci.yml", "deploy-public.yml"]));
  });

  test("every workflow parses to an object with jobs", () => {
    expect(FILES.length).toBeGreaterThan(0);
    for (const f of FILES) expect(Object.keys(f.workflow.jobs).length, f.name).toBeGreaterThan(0);
  });
});

describe("T10 the build job never sees a credential", () => {
  test("deploy-public.yml has exactly the jobs build, deploy, lighthouse, overtaken and triggers, and deploy needs build", () => {
    const { jobs } = file("deploy-public.yml").workflow;
    // The one-time triggers job (after 92e548c) and the live Lighthouse job (P-4) are checked in their own describes
    // below.
    expect(Object.keys(jobs).sort(byName)).toEqual(["build", "deploy", "lighthouse", "overtaken", "triggers"]);
    expect([job("deploy-public.yml", "deploy").needs].flat()).toEqual(["build"]);
  });

  test("the build job names no environment and no secret", () => {
    const build = job("deploy-public.yml", "build");
    expect(build.environment).toBeUndefined();
    expect(paths(build, /\bsecrets\b/)).toEqual([]);
    expect(paths(build, /\bvars\b|CLOUDFLARE_/)).toEqual([]);
  });

  test("ci.yml names no environment, no secret and no variable", () => {
    const ci = file("ci.yml").workflow;
    for (const [name, body] of Object.entries(ci.jobs)) expect(body.environment, name).toBeUndefined();
    expect(paths(ci, /\bsecrets\b|\bvars\b|CLOUDFLARE_/)).toEqual([]);
  });

  test("ci.yml's build job runs copy-check as its own step straight before the gate's check, so it names a copy failure", () => {
    const runs = (job("ci.yml", "build").steps ?? []).map((step) => (step.run ?? "").trim());
    const check = runs.findIndex((run) => /^node packages\/deploy\/src\/bin\.ts check \S+$/.test(run));
    expect(check).toBeGreaterThan(0);
    expect(runs.filter((run) => run === "bun run copy-check")).toHaveLength(1);
    expect(runs[check - 1]).toBe("bun run copy-check");
  });

  test("the build job runs the gate's check on the site it uploads", () => {
    const steps = job("deploy-public.yml", "build").steps ?? [];
    const runs = steps.map((step) => step.run ?? "");
    const check = runs.findIndex((run) => /^node packages\/deploy\/src\/bin\.ts check \S+$/m.test(run));
    const upload = steps.findIndex((step) => step.uses?.startsWith("actions/upload-artifact@"));
    expect(check).toBeGreaterThanOrEqual(0);
    expect(upload).toBeGreaterThan(check);
  });
});

describe("T10 the token is only in the gate step's env", () => {
  test("the deploy job runs only on main, in environment public-production, and not on an apply_triggers run", () => {
    const deploy = job("deploy-public.yml", "deploy");
    const environment = typeof deploy.environment === "string" ? deploy.environment : deploy.environment?.name;
    expect(environment).toBe("public-production");
    // An apply_triggers run turns workers.dev on for the build a previous deploy-public run promoted (S5-5), so it
    // skips deploy.
    expect(deploy.if?.replace(/\s+/g, " ").trim()).toBe("github.ref == 'refs/heads/main' && !inputs.apply_triggers");
  });

  test("the gate step runs the fixed deploy command line and nothing else", () => {
    const step = job("deploy-public.yml", "deploy").steps?.[gateStepIndex()];
    expect(step?.uses).toBeUndefined();
    expect(step?.run?.trim()).toMatch(GATE_DEPLOY);
  });

  test("the gate step's env holds exactly the token and the account id", () => {
    const step = job("deploy-public.yml", "deploy").steps?.[gateStepIndex()];
    expect(step?.env).toStrictEqual({
      CLOUDFLARE_API_TOKEN: expr("secrets.CLOUDFLARE_API_TOKEN"),
      CLOUDFLARE_ACCOUNT_ID: expr("vars.CLOUDFLARE_ACCOUNT_ID"),
    });
  });

  test("no other place in any workflow names a secret, a variable or a Cloudflare credential", () => {
    const gate = `jobs.deploy.steps[${gateStepIndex()}].env`;
    const compare = `jobs.deploy.steps[${compareStepIndex()}].env`;
    const trig = `jobs.triggers.steps[${triggersStepIndex()}].env`;
    const allowed = new Set([
      `${compare}.CLOUDFLARE_API_TOKEN`,
      `${compare}.CLOUDFLARE_ACCOUNT_ID`,
      `${gate}.CLOUDFLARE_API_TOKEN`,
      `${gate}.CLOUDFLARE_ACCOUNT_ID`,
      `${trig}.CLOUDFLARE_API_TOKEN`,
      `${trig}.CLOUDFLARE_ACCOUNT_ID`,
      "jobs.overtaken.steps[2].env.GH_TOKEN",
    ]);
    // ci.yml's one: the run's own read-only token, for script contract to read this run's jobs (task 86 r2).
    const ciAllowed = new Set([`jobs.script-contract.steps[0].env.GH_TOKEN`]);
    for (const f of FILES) {
      const hits = paths(f.workflow, /\bsecrets\b|\bvars\b|CLOUDFLARE_|github\.token|GITHUB_TOKEN/);
      const outside =
        f.name === "deploy-public.yml"
          ? hits.filter((hit) => !allowed.has(hit))
          : f.name === "ci.yml"
            ? hits.filter((hit) => !ciAllowed.has(hit))
            : hits;
      // deploy-kit.yml (Kit Watch, not in Release 1) will carry its own token in its own environment.
      if (f.name === "deploy-kit.yml") continue;
      expect(outside, f.name).toEqual([]);
    }
  });

  test("the raw text names secrets once per gate step in deploy-public.yml and never in other public workflows", () => {
    for (const f of FILES) {
      if (f.name === "deploy-kit.yml") continue;
      const count = f.text.match(/\bsecrets\b/g)?.length ?? 0;
      // One per gate step: the deploy job's compare and deploy, and the triggers job's.
      expect(count, f.name).toBe(f.name === "deploy-public.yml" ? 3 : 0);
    }
  });

  test("no workflow uses pull_request_target or workflow_run", () => {
    for (const f of FILES) {
      expect(Object.keys(f.workflow.on ?? {}), f.name).not.toContain("pull_request_target");
      expect(Object.keys(f.workflow.on ?? {}), f.name).not.toContain("workflow_run");
      expect(f.text, f.name).not.toMatch(/pull_request_target|workflow_run/);
    }
  });

  test("permissions are read-only contents at both levels, script contract and overtaken adding only actions: read; no id-token", () => {
    for (const f of FILES) {
      expect(f.workflow.permissions, f.name).toStrictEqual(READ_ONLY);
      for (const [name, body] of Object.entries(f.workflow.jobs)) {
        // These two jobs read Actions metadata: this run's jobs, or runs for the tip of main.
        const readsActions =
          (f.name === "ci.yml" && name === "script-contract") ||
          (f.name === "deploy-public.yml" && name === "overtaken");
        const expected = readsActions ? CONTRACT_PERMISSIONS : READ_ONLY;
        expect(body.permissions, `${f.name} ${name}`).toStrictEqual(expected);
      }
      expect(f.text, f.name).not.toMatch(/id-token/);
    }
  });

  test("checkout never leaves the repository token in the working copy", () => {
    const checkouts = allSteps().filter((s) => s.step.uses?.startsWith("actions/checkout@"));
    expect(checkouts.length).toBeGreaterThan(0);
    for (const { file: name, job, step } of checkouts) {
      expect(step.with?.["persist-credentials"], `${name} ${job}`).toBe(false);
    }
  });

  test("one deploy at a time, and a running deploy is never cancelled", () => {
    const { concurrency } = file("deploy-public.yml").workflow;
    expect(typeof concurrency).toBe("object");
    if (typeof concurrency !== "object") return;
    // One group per ref (independent Fable review, P3): a run on another branch cannot displace a waiting main deploy.
    expect(concurrency.group).toBe(`deploy-public-${expr("github.ref")}`);
    expect(concurrency["cancel-in-progress"]).toBe(false);
  });

  test("deploy-public.yml runs on pushes to main, daily and by hand, and on nothing else", () => {
    const on = file("deploy-public.yml").workflow.on ?? {};
    expect(Object.keys(on).sort(byName)).toEqual(["push", "schedule", "workflow_dispatch"]);
    expect(on.push).toStrictEqual({ branches: ["main"] });
    const schedule = on.schedule as { cron?: string }[];
    expect(schedule).toHaveLength(1);
    expect(schedule[0]?.cron).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
  });

  test("the deploy job downloads the build's artifact and fails on a digest mismatch", () => {
    const steps = job("deploy-public.yml", "deploy").steps ?? [];
    const download = steps.findIndex((step) => step.uses?.startsWith("actions/download-artifact@"));
    expect(download).toBeGreaterThanOrEqual(0);
    expect(download).toBeLessThan(gateStepIndex());
    expect(steps[download]?.with?.["digest-mismatch"]).toBe("error");
  });
});

describe("T10 the deploy step skips when the build is already live or the run is stale (tasks 118 and 135)", () => {
  const steps = (): Step[] => job("deploy-public.yml", "deploy").steps ?? [];

  test("the compare step runs the fixed read-only command line with only the token and the account id", () => {
    const step = steps()[compareStepIndex()];
    expect(step?.id).toBe("compare");
    expect(steps().filter((s) => s.id === "compare")).toHaveLength(1);
    expect(step?.uses).toBeUndefined();
    expect(step?.run?.trim()).toBe(GATE_COMPARE);
    expect(step?.env).toStrictEqual({
      CLOUDFLARE_API_TOKEN: expr("secrets.CLOUDFLARE_API_TOKEN"),
      CLOUDFLARE_ACCOUNT_ID: expr("vars.CLOUDFLARE_ACCOUNT_ID"),
    });
  });

  test("it runs after the checked download and before the tip-of-main guard, which stays next to the deploy step", () => {
    const download = steps().findIndex((step) => step.uses?.startsWith("actions/download-artifact@"));
    expect(compareStepIndex()).toBeGreaterThan(download);
    expect(compareStepIndex()).toBe(gateStepIndex() - 2);
  });

  // `same` is the compare step's output: empty when it was skipped, found any doubt or wrote nothing.
  test.each([
    { event: "push", same: "true", compares: true, deploys: false },
    { event: "push", same: "", compares: true, deploys: true },
    { event: "push", same: "false", compares: true, deploys: true },
    { event: "push", same: "tru", compares: true, deploys: true },
    { event: "schedule", same: "true", compares: true, deploys: false },
    { event: "schedule", same: "", compares: true, deploys: true },
    { event: "workflow_dispatch", same: "", compares: false, deploys: true },
  ])("$event, same=$same: compares $compares, deploys $deploys", ({ event, same, compares, deploys }) => {
    const context = { "github.event_name": event, "steps.compare.outputs.same": same, "steps.tip.outputs.stale": "" };
    const run = { cancelled: false, needsSucceeded: true, context };
    expect(evaluate(steps()[compareStepIndex()]?.if ?? "", run)).toBe(compares);
    expect(evaluate(steps()[gateStepIndex()]?.if ?? "", run)).toBe(deploys);
    // A failed step before it (the tip-of-main guard) or a cancelled run still stops the deploy.
    expect(evaluate(steps()[gateStepIndex()]?.if ?? "", { ...run, needsSucceeded: false })).toBe(false);
    expect(evaluate(steps()[gateStepIndex()]?.if ?? "", { ...run, cancelled: true })).toBe(false);
    expect(
      evaluate(steps()[gateStepIndex()]?.if ?? "", {
        ...run,
        context: { ...context, "steps.tip.outputs.stale": "true" },
      }),
    ).toBe(false);
  });

  // A manual run starts one of the two jobs: deploy, which then always tries to deploy, or triggers.
  test.each([
    { apply: "", deploy: true, triggers: false },
    { apply: "true", deploy: false, triggers: true },
  ])("a manual run with apply_triggers=$apply: deploy $deploy, triggers $triggers", ({ apply, deploy, triggers }) => {
    const context = {
      "github.ref": "refs/heads/main",
      "github.event_name": "workflow_dispatch",
      "inputs.apply_triggers": apply,
    };
    const run = { cancelled: false, needsSucceeded: true, context };
    expect(evaluate(job("deploy-public.yml", "deploy").if ?? "", run)).toBe(deploy);
    expect(evaluate(job("deploy-public.yml", "triggers").if ?? "", run)).toBe(triggers);
  });
});

describe("T10 only deploy-kit.yml may name kit-production", () => {
  test("no other workflow names the Kit environment", () => {
    for (const f of FILES) {
      if (f.name === "deploy-kit.yml") continue;
      expect(f.text, f.name).not.toMatch(/kit-production/);
    }
  });

  test("the only environment any public workflow names is public-production, on the deploy job", () => {
    const named = FILES.filter((f) => f.name !== "deploy-kit.yml").flatMap((f) =>
      Object.entries(f.workflow.jobs).flatMap(([name, body]) => {
        const env = typeof body.environment === "string" ? body.environment : body.environment?.name;
        return env === undefined ? [] : [`${f.name} ${name} ${env}`];
      }),
    );
    expect(named).toEqual([
      "deploy-public.yml deploy public-production",
      "deploy-public.yml triggers public-production",
    ]);
  });
});

describe("T10 actions are pinned and approved", () => {
  test("every action is an approved action pinned by a full commit SHA with its version in a comment", () => {
    const steps = allSteps().filter((s) => s.step.uses !== undefined);
    expect(steps.length).toBeGreaterThan(0);
    for (const { file: name, job, step } of steps) {
      const uses = step.uses ?? "";
      const where = `${name} ${job} ${uses}`;
      const match = /^([\w.-]+\/[\w.-]+)@([0-9a-f]{40})$/.exec(uses);
      expect(match, where).not.toBeNull();
      expect(APPROVED_ACTIONS.has(match?.[1] ?? ""), where).toBe(true);
      const line = file(name)
        .text.split("\n")
        .find((l) => l.includes(`uses: ${uses}`));
      expect(line, where).toMatch(/uses: \S+ # v\d+\.\d+\.\d+$/);
    }
  });

  test("no job uses a container, a service or a reusable workflow", () => {
    for (const f of FILES) {
      for (const [name, body] of Object.entries(f.workflow.jobs)) {
        const keys = Object.keys(body);
        expect(keys, `${f.name} ${name}`).not.toContain("container");
        expect(keys, `${f.name} ${name}`).not.toContain("services");
        expect(keys, `${f.name} ${name}`).not.toContain("uses");
      }
    }
  });
});

describe("T10 installs run no package scripts", () => {
  test("every install is bun install --frozen-lockfile --ignore-scripts", () => {
    const installs = allSteps().flatMap(({ file: name, job, step }) =>
      (step.run ?? "")
        .split("\n")
        .filter((line) => /\b(?:bun|npm|pnpm|yarn)\s+(?:install|i|ci|add)\b/.test(line))
        .map((line) => ({ where: `${name} ${job}`, line: line.trim() })),
    );
    expect(installs.length).toBeGreaterThan(0);
    for (const { where, line } of installs) {
      expect(line, where).toBe("bun install --frozen-lockfile --ignore-scripts");
    }
  });

  test("jobs running Bun or workspace Node scripts install first, with one standalone Node check", () => {
    for (const f of FILES) {
      for (const [name, body] of Object.entries(f.workflow.jobs)) {
        const runs = (body.steps ?? []).map((step) => step.run ?? "");
        if (f.name === "deploy-public.yml" && name === "overtaken") {
          expect(runs.filter(Boolean)).toStrictEqual([CHECK_OVERTAKEN]);
          continue;
        }
        const usesBun = runs.findIndex((run) => /\bbun (?:run|x)\b|\bnode packages\//.test(run));
        if (usesBun < 0) continue;
        const install = runs.findIndex((run) => run.includes("bun install"));
        expect(install, `${f.name} ${name}`).toBeGreaterThanOrEqual(0);
        expect(install, `${f.name} ${name}`).toBeLessThan(usesBun);
      }
    }
  });

  test("Node comes from .node-version wherever it is set up", () => {
    const setups = allSteps().filter((s) => s.step.uses?.startsWith("actions/setup-node@"));
    expect(setups.length).toBeGreaterThan(0);
    for (const { file: name, job, step } of setups) {
      expect(step.with?.["node-version-file"], `${name} ${job}`).toBe(".node-version");
      expect(step.with?.["node-version"], `${name} ${job}`).toBeUndefined();
    }
  });
});

describe("T10 the secret scan cannot be silenced from inside a change (security review r1)", () => {
  const scanJob = (): Job => job("ci.yml", "secret-scan");
  const runs = (): string[] => (scanJob().steps ?? []).map((step) => step.run ?? "");
  const scanIndex = (): number => runs().findIndex((run) => /\bgitleaks"? git\b/.test(run));
  /** The step that refuses gitleaks config files, run with the shell GitHub uses for `run:` on Linux. */
  const runGuard = (cwd: string): number => {
    const guard = (scanJob().steps ?? []).find((step) => (step.run ?? "").includes(".gitleaksignore"));
    expect(guard).toBeDefined();
    return spawnSync("bash", githubBash(guard ?? { run: "exit 0" }), { cwd }).status ?? -1;
  };

  test("the scan ignores gitleaks:allow comments", () => {
    expect(scanIndex()).toBeGreaterThanOrEqual(0);
    expect(runs()[scanIndex()]).toMatch(/\s--ignore-gitleaks-allow(?:\s|'|$)/);
  });

  test("a step before the scan refuses .gitleaksignore and .gitleaks.toml", () => {
    const guard = runs().findIndex((run) => run.includes(".gitleaksignore") && run.includes(".gitleaks.toml"));
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(guard).toBeLessThan(scanIndex());
  });

  test.each([".gitleaksignore", ".gitleaks.toml"])("the guard fails when %s is in the checkout", (name) => {
    const dir = tempDir("cj-t10-guard-");
    try {
      writeFileSync(join(dir.root, name), "synthetic\n");
      expect(runGuard(dir.root)).not.toBe(0);
    } finally {
      dir.cleanup();
    }
  });

  test("the guard passes when neither file is there", () => {
    const dir = tempDir("cj-t10-guard-");
    try {
      expect(runGuard(dir.root)).toBe(0);
    } finally {
      dir.cleanup();
    }
  });

  test("no workflow points gitleaks at another config", () => {
    for (const f of FILES) {
      expect(f.text, f.name).not.toMatch(/GITLEAKS_CONFIG|\s-c\s|--gitleaks-ignore-path|\s-i\s/);
      // The one config allowed is the trusted policy under .github/ (security review, Sol round 1).
      for (const m of f.text.matchAll(/--config[=\s]+(\S+)/g)) expect(m[1], f.name).toBe(POLICY);
    }
  });
});

describe("T10 the validator's PyPI packages are pinned (security review r1)", () => {
  test("validation and unittest discovery use a shared hash-checked virtual environment", () => {
    const runs = (job("ci.yml", "data").steps ?? []).map((step) => (step.run ?? "").trim());
    const venv = '"$RUNNER_TEMP/validator-venv"';
    const python = '"$RUNNER_TEMP/validator-venv/bin/python"';
    const setup = runs.findIndex((run) => run.includes("uv venv"));
    expect(runs[setup]?.split("\n")).toEqual([
      "set -euo pipefail",
      `uv venv --python 3.12 ${venv}`,
      `uv pip install --python ${venv} --require-hashes -r tools/validate-requirements.txt`,
    ]);
    for (const command of [`${python} tools/validate.py`, `${python} -m unittest discover`]) {
      const step = runs.findIndex((run) => run.split("\n").some((line) => line.startsWith(`${command} `)));
      expect(step, command).toBeGreaterThan(setup);
      expect(runs[step], command).toMatch(/^set -euo pipefail\n/);
    }
    for (const { file: name, job: jobName, step } of allSteps()) {
      expect(step.run ?? "", `${name} ${jobName}`).not.toMatch(/--with(?:[=\s]|$)/);
    }
  });

  test("the validator requirements lock pins every package and supplies SHA-256 hashes", () => {
    const requirements = readFileSync(join(REPO_ROOT, "tools/validate-requirements.txt"), "utf8")
      .replace(/\\\r?\n[ \t]*/g, "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"));
    const pins = requirements.map((requirement) => {
      const match =
        /^([a-zA-Z0-9_.-]+==\d+(?:\.\d+)*)(?:\s*;\s*python_full_version < '[0-9.]+')?(?:\s+--hash=sha256:[a-f0-9]{64})+$/.exec(
          requirement,
        );
      expect(match, requirement).not.toBeNull();
      return match?.[1];
    });
    expect(pins).toEqual(expect.arrayContaining(["pyyaml==6.0.4", "jsonschema==4.26.0"]));
  });
});

describe("T10 a failing check fails its job (security review, Sol round 1, P0)", () => {
  test("no job or step continues on error", () => {
    for (const f of FILES) {
      for (const [name, body] of Object.entries(f.workflow.jobs)) {
        expect(Object.keys(body), `${f.name} ${name}`).not.toContain("continue-on-error");
        for (const step of body.steps ?? []) {
          expect(Object.keys(step), `${f.name} ${name}`).not.toContain("continue-on-error");
        }
      }
    }
  });

  test("no run step masks a failure", () => {
    for (const { file: name, job: jobName, step } of allSteps()) {
      expect(step.run ?? "", `${name} ${jobName}`).not.toMatch(/\|\|\s*(?:true\b|:|exit 0\b)|\bset \+e\b|\bset \+o\b/);
    }
  });

  test("the validator tests run unittest discovery as is, on a Python where finding no tests fails (3.12+)", () => {
    const steps = job("ci.yml", "data").steps ?? [];
    const discover = steps.filter((step) => /\bunittest discover\b/.test(step.run ?? ""));
    expect(discover).toHaveLength(1);
    expect(discover[0]?.run?.trim()).toMatch(/bin\/python" -m unittest discover -s tools -p "test_validate_\*\.py"$/);
    const uv = steps.find((step) => step.uses?.startsWith("astral-sh/setup-uv@"));
    const [major, minor] = String(uv?.with?.["python-version"]).split(".").map(Number);
    expect((major ?? 0) * 100 + (minor ?? 0)).toBeGreaterThanOrEqual(312);
  });
});

describe("T10 the secret scan reads every change, with a trusted policy (security review, Sol round 1, P1)", () => {
  const scanStep = (): Step | undefined =>
    (job("ci.yml", "secret-scan").steps ?? []).find((step) => /\bgitleaks"? git\b/.test(step.run ?? ""));

  test("the scan uses the policy under .github/ and covers all refs, merges and binary-marked text", () => {
    const run = scanStep()?.run ?? "";
    expect(run).toContain(`--config ${POLICY}`);
    expect(POLICY.startsWith(".github/")).toBe(true);
    const logOpts = /--log-opts="([^"]*)"/.exec(run)?.[1]?.split(" ") ?? [];
    // Exact (independent Fable review, P2): `t` stays in, so a key added through a file type change is read.
    expect(logOpts).toEqual(["--full-history", "--all", "--diff-filter=uxdb", "--text", "--diff-merges=first-parent"]);
  });

  test("the scan's checkout has the whole history", () => {
    const checkout = (job("ci.yml", "secret-scan").steps ?? []).find((step) =>
      step.uses?.startsWith("actions/checkout@"),
    );
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
  });

  /** The policy's global allowlist `paths`, as JavaScript regular expressions (Go's leading `(?i)` becomes a flag). */
  function policyPaths(): RegExp[] {
    const text = readFileSync(join(REPO_ROOT, POLICY), "utf8");
    expect(text).not.toMatch(/^\[extend\]/m);
    const block = /^\[allowlist\][\s\S]*?^paths = \[([\s\S]*?)^\]/m.exec(text)?.[1] ?? "";
    const patterns = [...block.matchAll(/'''(.*?)'''/g)].map((m) => m[1] ?? "");
    expect(patterns.length).toBeGreaterThan(0);
    return patterns.map((p) => (p.startsWith("(?i)") ? new RegExp(p.slice(4), "i") : new RegExp(p)));
  }

  test.each([
    "drawings/bag/sketch/front.svg",
    "bun.lock",
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "go.sum",
    "scene.gltf",
    "javascript.json",
    ".github/gitleaks.toml",
    "vendor/modules.txt",
    "assets/jquery-3.7.1.min.js",
    // Text files the default policy skipped by name (security review r2, C2-1).
    "docs/notes.pdf",
    "apps/web/notes.bin",
    "docs/report.DOCX",
    "docs/sheet.xlsx",
    "apps/web/tool.exe",
    "pkg-1.0.gem",
    "apps/web/src/vendor/github.com/x/conf.ts",
    "vendor/golang.org/x/a.go",
    "vendor/bundle/ruby/a.rb",
    "bower_components/x/a.js",
    "node_modules/x/index.js",
    "apps/web/src/env/lib/conf.ts",
    "packages/pipeline/src/env/lib/keys.ts",
    "tools/venv/lib/conf.py",
    "packages/x/lib/python3.12/conf.py",
    "docs/notes-1.0.dist-info/x.md",
  ])("the policy scans the text file %s", (path) => {
    expect(policyPaths().filter((re) => re.test(path))).toEqual([]);
  });

  test("the global allowlist skips only images and fonts (security review r2, C2-1; independent r2 re-run)", () => {
    expect(policyPaths().map((re) => (re.flags.includes("i") ? `(?i)${re.source}` : re.source))).toStrictEqual([
      String.raw`(?i)\.(?:bmp|gif|jpe?g|png|tiff?)$`,
      String.raw`(?i)\.(?:eot|[ot]tf|woff2?)$`,
      String.raw`(?:^|\/)\.git$`,
    ]);
  });

  test.each(["og/page.png", "fonts/a.woff2"])("the policy still skips %s", (path) => {
    expect(policyPaths().some((re) => re.test(path))).toBe(true);
  });
});

describe("T10 no email address in a tracked file (security review, Sol round 1, P2)", () => {
  /**
   * Runs the step in a fresh repository holding `files`, with the shell GitHub itself uses for this step (Sol
   * security, C3-2: `bash -e` when the step names no shell, which has no pipefail). With `failing`, a stub `git` on
   * the PATH makes that git subcommand fail with exit 2, as a read error would.
   */
  function runIn(
    files: Readonly<Record<string, string | Buffer>>,
    failing?: string,
  ): { status: number; output: string } {
    const dir = tempDir("cj-t10-email-");
    try {
      const git = (...args: string[]) => spawnSync("git", args, { cwd: dir.root, encoding: "utf8" });
      git("init", "-q");
      for (const [name, content] of Object.entries(files)) {
        mkdirSync(dirname(join(dir.root, name)), { recursive: true });
        writeFileSync(join(dir.root, name), content);
      }
      git("add", "-A");
      let path = process.env.PATH ?? "";
      if (failing !== undefined) {
        const realGit = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
        const bin = join(dir.root, ".stub-bin");
        mkdirSync(bin);
        writeFileSync(
          join(bin, "git"),
          `#!/bin/sh\nif [ "$1" = ${failing} ]; then echo "fatal: synthetic read error" >&2; exit 2; fi\nexec "${realGit}" "$@"\n`,
          { mode: 0o755 },
        );
        path = `${bin}:${path}`;
      }
      // A push: the tracked files only. Pull request runs are covered with real commits below (C3-3).
      return runEmailStep(dir.root, "push", "", path);
    } finally {
      dir.cleanup();
    }
  }

  test("the step runs with pipefail (shell: bash), so a failing git command fails it", () => {
    expect(emailStep().shell).toBe("bash");
    expect(readFileSync(EMAIL_PROGRAM, "utf8")).toMatch(/^set -euo pipefail$/m);
  });

  // The step reads every blob with git ls-files and git cat-file (C3-4), so a read error is injected into each.
  test.each(["ls-files", "cat-file"])("fails when git %s exits 2, as on a read error", (subcommand) => {
    const { status, output } = runIn({ "readme.txt": "clean\n" }, subcommand);
    expect(status, output).not.toBe(0);
  });

  test("the step reads blobs only through the git commands those cases break", () => {
    const run = readFileSync(EMAIL_PROGRAM, "utf8").replace(/^\s*#.*$/gm, "");
    const used = new Set([...run.matchAll(/\bgit ([a-z-]+)/g)].map((m) => m[1] ?? ""));
    // diff-tree and rev-list read a pull request's commits (C3-3); their read errors are tested with that check.
    expect([...used].sort(byName)).toEqual(["cat-file", "diff-tree", "ls-files", "rev-list"]);
  });

  test("passes when the only addresses are noreply or example ones", () => {
    const text = `${at("someone", "users.noreply.github.com")}\n${at("someone", "example.com")}\nlogo@2x.png\n`;
    expect(runIn({ "readme.txt": text }).status).toBe(0);
  });

  test.each([
    ["a version", "pkg@1.2.3-beta\n"],
    ["an image density suffix", "logo@3x.webp\n"],
    ["a subdomain of example.org", `${at("someone", "mail.example.org")}\n`],
  ])("passes on %s", (_shape, text) => {
    expect(runIn({ "readme.txt": text }).status).toBe(0);
  });

  test("passes on a URL path with an encoded @ and no domain after it", () => {
    expect(runIn({ "readme.txt": "https://example.com/v%401\n" }).status).toBe(0);
  });

  // The site's one public contact alias (ADR-0033) passes, written exactly; nothing near it does.
  const alias = at("hello", "carryjournal.com");

  // Any byte of 0x80 or above, as the step reads bytes (LC_ALL=C).
  const HIGH_BYTE = "[^[:cntrl:][:print:]]";

  // The files that write the alias out, including the shared program, must pass the step themselves (site audit 66 r6: a
  // comment that showed the alias followed by an @ made every run fail).
  test.each([".github/workflows/ci.yml", EMAIL_PROGRAM_PATH, "docs/deploy.md", "packages/deploy/src/canary.ts"])(
    "the step passes on the repository's own %s",
    (path) => {
      const { status, output } = runIn({ "file.txt": readFileSync(join(REPO_ROOT, path)) });
      expect(status, output).toBe(0);
    },
  );

  test("the step's alias is the deploy gate's PUBLIC_CONTACT_ALIAS, so the two scans cannot drift", () => {
    const run = readFileSync(EMAIL_PROGRAM, "utf8");
    expect(run).toMatch(/^\s*alias="([^"]*)"$/m);
    expect(run.match(/^\s*alias="([^"]*)"$/m)?.[1]).toBe(PUBLIC_CONTACT_ALIAS);
    expect(run.match(/^\s*continued='([^']*)'$/m)?.[1]).toBe(
      `${PUBLIC_CONTACT_ALIAS.replaceAll(".", "\\.")}([A-Za-z0-9-]|${HIGH_BYTE}|\\.([A-Za-z0-9]|${HIGH_BYTE})|@|"@)`,
    );
    // A complete quoted mailbox around the alias, each quote at most QUOTED_SPAN characters from it, as the deploy
    // gate's inQuotedLocalPart reads one (site audit 66 r7).
    const span = `(\\\\"|[^"]){0,${QUOTED_SPAN}}`;
    expect(run.match(/^\s*quoted='([^']*)'$/m)?.[1]).toBe(
      `"${span}${PUBLIC_CONTACT_ALIAS.replaceAll(".", "\\.")}${span}"@(\\[[^]]{1,128}]|([A-Za-z0-9]|${HIGH_BYTE})([A-Za-z0-9-]|${HIGH_BYTE})*\\.([A-Za-z0-9]|${HIGH_BYTE}))`,
    );
    expect(QUOTED_SPAN).toBe(40);
    expect(PUBLIC_CONTACT_ALIAS).toBe(alias);
  });

  // Both scans count any non-ASCII character before the alias as part of its local part (site audit 66 r3, P3): the
  // deploy gate's lookbehind holds U+0080 and above (T9), and the step reads bytes (LC_ALL=C) in every command of
  // addresses(), its local part holding any byte of 0x80 or above.
  test("the step reads bytes, a non-ASCII one part of a local part, as the deploy gate reads characters", () => {
    const run = readFileSync(EMAIL_PROGRAM, "utf8");
    const localPart = run.match(/^\s*local_part='(.*)'$/m)?.[1] ?? "";
    expect(localPart.startsWith("([A-Za-z0-9.!#$%&'\\''*+/=?^_`{|}~-]|[^[:cntrl:][:print:]])*")).toBe(true);
    expect(run).toMatch(/^pattern="\$local_part@\$domain"$/m);
    const body = run.match(/^\s*addresses\(\) \{\n([\s\S]*?)\n\s*\}$/m)?.[1] ?? "";
    const filter = run.match(/^\s*unallowed\(\) \{\n([\s\S]*?)\n\s*\}$/m)?.[1] ?? "";
    expect(body.trimEnd()).toMatch(/\|\s*unallowed$/);
    const pipeline = body + filter;
    expect(pipeline.match(/\b(?:grep|sed)\b/g)).toHaveLength(4);
    expect(pipeline.match(/\bLC_ALL=C (?:grep|sed)\b/g)).toHaveLength(4);
    expect(run).toMatch(/^with_encoded_addresses\(\) \{\n +LC_ALL=C perl /m);
    expect(body.trimStart()).toMatch(/^with_encoded_addresses addresses \|/);
  });

  test.each([
    ["the public contact alias", `write to ${alias}\n`],
    ["the alias in a mailto link", `<a href="mailto:${alias}">${alias}</a>\n`],
    ["the alias at the end of a sentence", `Contact: ${alias}.\n`],
  ])("passes on %s (ADR-0033)", (_shape, text) => {
    expect(runIn({ "readme.txt": text }).status).toBe(0);
  });

  test.each([
    ["another address at the alias's domain", at("owner", "carryjournal.com")],
    ["an address at a subdomain of it", at("hello", "kit.carryjournal.com")],
    ["the alias with a longer local part", at("xhello", "carryjournal.com")],
    ["the alias as a prefix of a longer domain", at("hello", "carryjournal.com.mail-provider.org")],
    ["the alias with a longer last label", at("hello", "carryjournal.community")],
    ["an upper-case local part", at("HELLO", "carryjournal.com")],
    ["an upper-case domain", at("hello", "CarryJournal.com")],
  ])("fails on %s", (_shape, address) => {
    const text = `write to ${address}\n`;
    const { status, output } = runIn({ "readme.txt": text });
    expect(status).not.toBe(0);
    expect(output).toContain(blobId(text));
  });

  // A character the email standard allows in a local part before the alias, or a domain that goes on after it,
  // makes a different address that contains it; grep -o must print all of it, so it is not the alias (site audit
  // 66, security P2).
  test.each([
    ["an apostrophe before it", `o'${alias}`],
    ["an equals sign before it", `bounce=${alias}`],
    ["an exclamation mark before it", `x!${alias}`],
    ["a backtick before it", `x\`${alias}`],
    ["two more labels after it", `${alias}.a.b`],
    ["a punycode label after it", `${alias}.xn--p1ai`],
    ["a digit after it", `${alias}1`],
    ["a hyphen and a letter after it", `${alias}-x`],
    // An internationalised mailbox (RFC 6531) ending in the alias (site audit 66 r3, P3).
    ["a non-ASCII letter before it", `é${alias}`],
    ["a non-ASCII letter and an ASCII one before it", `éx${alias}`],
    // A non-ASCII character straight after it (owner decision, 1 Dec 2026): copy must not glue one to the address.
    ["an internationalised label after it", `${alias}.рф`],
    ["a non-ASCII letter after it", `${alias}é`],
    ["a closing curly quote after it", `${alias}\u201d`],
    ["an em dash after it", `${alias}\u2014`],
    ["a no-break space after it", `${alias}\u00a0`],
    // A quoted local part or a second @ (site audit 66 r5).
    ["a quoted local part around it", at(`"${alias}"`, "example.org")],
    ["a letter and a quoted local part around it", at(`x"${alias}"`, "example.org")],
    ["another domain after it", at(alias, "example.org")],
    // A quoted local part holding the alias and more text (site audit 66 r6).
    ["more text after it in a quoted local part", at(`"${alias} x"`, "example.org")],
    ["other text around it in a quoted local part", at(`"x ${alias} y"`, "example.org")],
    // The quotes at most 40 characters from it, or an escaped quote passed (site audit 66 r7).
    ["40 characters before it in a quoted local part", at(`"${"x ".repeat(20)}${alias}"`, "example.org")],
    ["40 characters after it in a quoted local part", at(`"${alias}${" x".repeat(20)}"`, "example.org")],
    ["an escaped quote after it in a quoted local part", at(`"${alias} \\" x"`, "example.org")],
    ["an IPv4 address literal after a quoted local part", at(`"${alias} x"`, "[127.0.0.1]")],
    ["an IPv6 address literal after a quoted local part", at(`"${alias} x"`, "[IPv6:2001:db8::1]")],
  ])("fails on the alias with %s", (_shape, address) => {
    const text = `write to ${address}\n`;
    const { status, output } = runIn({ "readme.txt": text });
    expect(status).not.toBe(0);
    expect(output).toContain(blobId(text));
  });

  test.each([
    ["in double quotes", `contact = "${alias}"\n`],
    ["in angle brackets", `Contact <${alias}>\n`],
    ["after a label and a colon", `Email:${alias}\n`],
    ["at the end of a line with no newline", `Contact: mailto:${alias}`],
    ["before a full stop", `Write to ${alias}.\n`],
    ["before a comma", `Write to ${alias}, or not.\n`],
    ["in brackets", `(Write to ${alias})\n`],
    ["before a space and an end tag", `<p>${alias} </p>\n`],
    ["before a line break tag", `<p>${alias}<br>next</p>\n`],
    // A later quote and @ are a quoted local part only as a complete quoted mailbox (site audit 66 r7, P2).
    ["then a quoted handle", `Write to ${alias} or find us as "@handle".\n`],
    ["after quoted text, then a quoted handle", `"Hi": write to ${alias} or find us as "@handle".\n`],
    ["then a quoted handle with a second @", `Write to ${alias} or "@handle@social".\n`],
    ["between quotes 41 characters before it", `${at(`" ${"x ".repeat(20)}${alias} x"`, "example.org")}\n`],
    ["between quotes 41 characters after it", `${at(`"${alias}${" x".repeat(20)} "`, "example.org")}\n`],
  ])("passes on the alias %s (ADR-0033)", (_shape, text) => {
    expect(runIn({ "readme.txt": text }).status).toBe(0);
  });

  // The wider local part reaches further left only from a character that already began a match: a quote or backtick
  // alone before an @ is not an address, as before (site audit 66).
  test.each([
    ["a quoted scoped package with a dotted scope", "import { x } from '@scope.example/pkg';\n"],
    ["a scoped package in a code span", "Install `@scope.example/pkg` first.\n"],
    ["a scoped package after an equals sign", 'dependency="@scope.example/pkg"\n'],
  ])("passes on %s", (_shape, text) => {
    expect(runIn({ "readme.txt": text }).status).toBe(0);
  });

  test("fails on a file holding the alias and another address", () => {
    const text = `${alias}\n${at("hello", "CarryJournal.com")}\n`;
    const { status, output } = runIn({ "readme.txt": text });
    expect(status).not.toBe(0);
    expect(output).toContain(blobId(text));
  });

  test("fails on a file whose name is a near miss of the alias", () => {
    const { status } = runIn({ [`${at("xhello", "carryjournal.com")}.txt`]: "clean\n" });
    expect(status).not.toBe(0);
  });

  test.each([
    ["an upper-case address", "readme.txt", `${at("SYNTHETIC.PERSON", "MAIL-PROVIDER.TEST")}\n`],
    ["a domain that starts with a digit", "readme.txt", `${at("someone", "163mail.test")}\n`],
    ["noreply in the local part only", "readme.txt", `${at("noreply-person", "mail-provider.test")}\n`],
    ["a lock file other than bun.lock", "other.lock", `${at("someone", "mail-provider.test")}\n`],
    ["a file marked binary", "data.bin", `\u0000${at("someone", "mail-provider.test")}\n`],
  ])("fails on %s (independent Fable review, P3)", (_shape, name, text) => {
    const { status, output } = runIn({ ".gitattributes": "*.bin binary\n", [name]: text });
    expect(status).not.toBe(0);
    // Named by blob id, never by path: a path can itself hold an address (Sol security, C3-4).
    expect(output).toContain(blobId(text));
    expect(output).not.toContain(name);
  });

  test.each([["bun.lock", `${at("someone", "mail-provider.test")}\n`]])("skips %s", (name, text) => {
    expect(runIn({ [name]: text }).status).toBe(0);
  });

  // Images and fonts are read too (Sol security re-run, C5-3): metadata can hold a creator's address.
  test.each([
    ["icon.PNG", `${at("someone", "mail-provider.test")}\n`],
    ["font.woff2", `${at("someone", "mail-provider.test")}\n`],
  ])("reads the content of %s too", (name, text) => {
    const { status, output } = runIn({ [name]: text });
    expect(status).not.toBe(0);
    expect(output).toContain(blobId(text));
    expect(output).not.toContain(name);
  });

  test("fails on a real binary PNG whose tEXt chunk holds an address, by blob id only", () => {
    const address = at("synthetic.person", "mail-provider.test");
    const png = syntheticPng(address);
    const { status, output } = runIn({ "photo.png": png });
    expect(status).not.toBe(0);
    expect(output).toContain("the content of 1 tracked file(s)");
    expect(output).toContain(blobId(png));
    expect(output).not.toContain(address);
    expect(output).not.toContain("photo.png");
  });

  test("passes on a real binary PNG with no address", () => {
    expect(runIn({ "photo.png": syntheticPng("synthetic creator") }).status).toBe(0);
  });

  test("passes on a repository with no address at all", () => {
    expect(runIn({ "readme.txt": "nothing here\n" }).status).toBe(0);
  });

  test("fails on an address in a tracked file, giving a count and the blob id but never the path or address", () => {
    const address = at("synthetic.person", "mail-provider.test");
    const notes = `write to ${address}\n`;
    const { status, output } = runIn({ "readme.txt": "clean\n", "notes.txt": notes });
    expect(status).not.toBe(0);
    expect(output).toContain("the content of 1 tracked file(s)");
    expect(output).toContain(blobId(notes));
    expect(output).not.toContain(blobId("clean\n"));
    expect(output).not.toContain("notes.txt");
    expect(output).not.toContain("readme.txt");
    expect(output).not.toContain(address);
    expect(output).not.toContain("synthetic.person");
  });

  test("an address in a file's name and content never reaches the log (Sol security, C3-4)", () => {
    const address = at("synthetic.person", "mail-provider.test");
    const { status, output } = runIn({ [`order-${address}.json`]: `{"to": "${address}"}\n` });
    expect(status).not.toBe(0);
    expect(output).not.toContain(address);
    expect(output).not.toContain("synthetic.person");
    expect(output).not.toContain("order-");
  });

  test.each([
    ["a text file", "txt"],
    ["a skipped image", "png"],
  ])("fails on an address only in the name of %s, giving a count and the blob id", (_what, ext) => {
    const address = at("synthetic.person", "mail-provider.test");
    const { status, output } = runIn({ [`to-${address}.${ext}`]: "clean\n" });
    expect(status).not.toBe(0);
    expect(output).toContain("1 tracked file name(s)");
    expect(output).toContain(blobId("clean\n"));
    expect(output).not.toContain(address);
  });

  test.each([
    ["an image density suffix", "logo@2x.png"],
    ["a package version folder", "patches/pkg@1.2.3/notes.txt"],
    ["a noreply address", `${at("someone", "users.noreply.github.com")}.txt`],
  ])("passes on %s in a file name", (_what, name) => {
    expect(runIn({ [name]: "clean\n" }).status).toBe(0);
  });
});

describe("T10 the one-time triggers job (after 92e548c: versions deploy applies no triggers)", () => {
  const GATE_TRIGGERS = /^node packages\/deploy\/src\/bin\.ts triggers "?\$\{\{ runner\.temp \}\}\/public-site"?$/;

  test("runs only on a manual run from main with apply_triggers on, after build and without deploy", () => {
    const triggers = job("deploy-public.yml", "triggers");
    // Triggers come after the first deploy, on the same commit (S5-5: workers.dev goes on only for the sealed build).
    expect([triggers.needs].flat().map(String).sort(byName)).toEqual(["build"]);
    expect(triggers.if?.replace(/\s+/g, " ").trim()).toBe(
      "github.event_name == 'workflow_dispatch' && inputs.apply_triggers && github.ref == 'refs/heads/main'",
    );
  });

  test("its input is one boolean that defaults to false", () => {
    const dispatch = file("deploy-public.yml").workflow.on?.workflow_dispatch as {
      inputs?: Record<string, { type?: string; default?: unknown }>;
    };
    expect(Object.keys(dispatch.inputs ?? {})).toEqual(["apply_triggers"]);
    expect(dispatch.inputs?.apply_triggers?.type).toBe("boolean");
    expect(dispatch.inputs?.apply_triggers?.default).toBe(false);
  });

  test("its gate step runs the fixed triggers command line with only the token and the account id", () => {
    const step = job("deploy-public.yml", "triggers").steps?.[triggersStepIndex()];
    expect(step?.uses).toBeUndefined();
    expect(step?.run?.trim()).toMatch(GATE_TRIGGERS);
    expect(step?.env).toStrictEqual({
      CLOUDFLARE_API_TOKEN: expr("secrets.CLOUDFLARE_API_TOKEN"),
      CLOUDFLARE_ACCOUNT_ID: expr("vars.CLOUDFLARE_ACCOUNT_ID"),
    });
  });

  test("it gates the build's own artifact, downloaded with a digest check, before the gate step", () => {
    const steps = job("deploy-public.yml", "triggers").steps ?? [];
    const download = steps.findIndex((step) => step.uses?.startsWith("actions/download-artifact@"));
    expect(download).toBeGreaterThanOrEqual(0);
    expect(download).toBeLessThan(triggersStepIndex());
    expect(steps[download]?.with?.name).toBe("public-site");
    expect(steps[download]?.with?.["digest-mismatch"]).toBe("error");
  });
});

/** The `with.path` of a step, one entry per non-empty line. */
function withPaths(step: Step | undefined): string[] {
  return String(step?.with?.path ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

describe("T10 the gate jobs get the build's module-graph report with the site (security-sol r2, S2-4)", () => {
  const buildSteps = (): Step[] => job("deploy-public.yml", "build").steps ?? [];
  /** The folder the build job's `check` step checks. */
  const checkedSite = (): string => {
    const dirs = buildSteps().flatMap(
      (step) => /^node packages\/deploy\/src\/bin\.ts check (\S+)$/m.exec(step.run ?? "")?.[1] ?? [],
    );
    expect(dirs).toHaveLength(1);
    return dirs[0] ?? "";
  };
  const siteName = (): string => checkedSite().split("/").at(-1) ?? "";

  test("the build job checks the site after the build and uploads it with the report beside it, in one artifact", () => {
    const steps = buildSteps();
    const build = steps.findIndex((step) => (step.run ?? "").trim() === "bun run build");
    const check = steps.findIndex((step) => /\bbin\.ts check\b/.test(step.run ?? ""));
    const uploads = steps.flatMap((step, i) => (step.uses?.startsWith("actions/upload-artifact@") ? [i] : []));
    expect(build).toBeGreaterThanOrEqual(0);
    expect(check).toBeGreaterThan(build);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toBeGreaterThan(check);
    const upload = steps[uploads[0] ?? -1];
    expect(upload?.with?.name).toBe("public-site");
    // The gate reads `<siteDir>.module-graph.json` (graph-plugin.ts), so the report must sit beside the folder.
    expect(withPaths(upload)).toStrictEqual([checkedSite(), `${checkedSite()}.module-graph.json`]);
  });

  test.each([
    ["deploy", "deploy"],
    ["triggers", "triggers"],
  ])("the %s job downloads that artifact to the folder above the site its gate step reads", (jobName, command) => {
    const steps = job("deploy-public.yml", jobName).steps ?? [];
    const download = steps.find((step) => step.uses?.startsWith("actions/download-artifact@"));
    expect(download?.with?.name).toBe("public-site");
    expect(withPaths(download)).toStrictEqual([expr("runner.temp")]);
    const gate = steps.find((step) => new RegExp(`\\bbin\\.ts ${command}\\b`).test(step.run ?? ""));
    expect(gate?.run?.trim()).toBe(`node packages/deploy/src/bin.ts ${command} "${expr("runner.temp")}/${siteName()}"`);
  });

  test.each(["deploy", "triggers"])(
    "the %s job never builds: build code does not run where the token is",
    (jobName) => {
      for (const step of job("deploy-public.yml", jobName).steps ?? []) {
        expect(step.run ?? "", jobName).not.toMatch(/\bbun run build\b|\bvite\b|\bbun x\b|\bbunx\b|\bnpx\b/);
      }
    },
  );
});

describe("T10 the gate's private diagnostics never leave the runner (security-sol r2, S2-10)", () => {
  /** Jobs that run the gate, which writes full paths to `cj-gate-diagnostics-*` in RUNNER_TEMP on a failure. */
  const gateJobs = (): { file: string; job: string; body: Job }[] =>
    FILES.flatMap((f) =>
      Object.entries(f.workflow.jobs)
        .filter(([, body]) =>
          (body.steps ?? []).some((step) => /\bpackages\/deploy\/src\/bin\.ts\b/.test(step.run ?? "")),
        )
        .map(([name, body]) => ({ file: f.name, job: name, body })),
    );
  const TEMP = /runner\.temp|RUNNER_TEMP|\bTMPDIR\b|\/tmp\b|cj-gate-diagnostics|diagnostics\.txt/;

  test("the gate runs in ci.yml's build and in every deploy-public job that builds or deploys", () => {
    expect(gateJobs().map((g) => `${g.file} ${g.job}`)).toEqual(
      expect.arrayContaining([
        "ci.yml build",
        "deploy-public.yml build",
        "deploy-public.yml deploy",
        "deploy-public.yml triggers",
      ]),
    );
  });

  test("artifact uploads in any workflow name only repository-relative build paths", () => {
    const uploads = allSteps().filter((s) => s.step.uses?.startsWith("actions/upload-artifact@"));
    expect(uploads.map((s) => `${s.file} ${s.job}`)).toEqual([
      "deploy-public.yml build",
      "speed-check-shadow.yml speed-check-shadow",
    ]);
    for (const { step } of uploads) {
      // An upload on failure is how a diagnostics file would leave the runner.
      expect(step.if).toBeUndefined();
      for (const path of withPaths(step)) {
        expect(path).not.toMatch(TEMP);
        expect(path).toMatch(/^apps\/web\/dist\/[\w.-]+$/);
      }
    }
  });

  test("no workflow caches anything or sets the temp folder", () => {
    for (const f of FILES) {
      expect(f.text, f.name).not.toMatch(/actions\/cache\b/);
      for (const env of [
        f.workflow.env,
        ...Object.values(f.workflow.jobs).flatMap((b) => [b.env, ...(b.steps ?? []).map((s) => s.env)]),
      ]) {
        expect(Object.keys(env ?? {}), f.name).not.toEqual(expect.arrayContaining(["RUNNER_TEMP"]));
        expect(Object.keys(env ?? {}), f.name).not.toEqual(expect.arrayContaining(["TMPDIR"]));
      }
    }
    for (const { file: name, job: jobName, step } of allSteps()) {
      const where = `${name} ${jobName} ${step.uses ?? step.name ?? ""}`;
      if (step.uses?.startsWith("actions/setup-node@")) expect(step.with?.["package-manager-cache"], where).toBe(false);
      if (step.uses?.startsWith("astral-sh/setup-uv@")) expect(step.with?.["enable-cache"], where).toBe(false);
      // setup-bun's post step saves the Bun binary to the Actions cache unless no-cache is set (independent review
      // r2, C2-4): a later job, the deploy job included, could restore a binary saved after a build had run.
      if (step.uses?.startsWith("oven-sh/setup-bun@")) expect(step.with?.["no-cache"], where).toBe(true);
    }
  });

  test("in a job that runs the gate, only the download and the gate step name the temp folder", () => {
    for (const { file: name, job: jobName, body } of gateJobs()) {
      for (const step of body.steps ?? []) {
        const where = `${name} ${jobName} ${step.uses ?? step.name ?? ""}`;
        const isGate =
          /^node packages\/deploy\/src\/bin\.ts (?:check [\w./-]+|(?:compare|deploy|triggers) "\$\{\{ runner\.temp \}\}\/[\w.-]+")$/.test(
            step.run?.trim() ?? "",
          );
        const isDownload = step.uses?.startsWith("actions/download-artifact@") === true;
        if (isGate || isDownload) continue;
        expect(paths(step, TEMP), where).toEqual([]);
      }
    }
  });

  test("no workflow names the diagnostics folder or file at all", () => {
    for (const f of FILES) expect(f.text, f.name).not.toMatch(/cj-gate-diagnostics|diagnostics\.txt/);
  });
});

describe("T10 no workflow step makes links or writes into the public folder (security r4, S4-2)", () => {
  test("no run step creates a symbolic or hard link, or names apps/web/public", () => {
    for (const { file: name, job: jobName, step } of allSteps()) {
      const run = step.run ?? "";
      const where = `${name} ${jobName} ${step.name ?? ""}`;
      expect(run, where).not.toMatch(/(?:^|[\s;&|(])(?:ln|link)\s|\bcp\s+-\S*[lsa]|\brsync\b|\bmklink\b/m);
      expect(run, where).not.toMatch(/apps\/web\/public/);
    }
  });
});

describe("T10 a file named as an image or font must be binary (security review r2, C2-1)", () => {
  /** Every extension the scan's policy or the email check skips as an image or font. */
  const MEDIA = [
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "avif",
    "ico",
    "bmp",
    "tif",
    "tiff",
    "woff",
    "woff2",
    "ttf",
    "otf",
    "eot",
  ];
  /** Synthetic binary content: a PNG signature and a NUL-bearing chunk header, as every real image and font has. */
  const BINARY = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48]);
  /** A made-up token, built at run time so no token-shaped literal is tracked. */
  const TOKEN = `token = ${["ghp", "SYNTHETICsyntheticSYNTHETICsynthetic00"].join("_")}\n`;

  const mediaStepObject = (): Step => {
    const steps = job("ci.yml", "secret-scan").steps ?? [];
    const found = steps.filter((step) => (step.run ?? "").includes("image or font"));
    expect(found).toHaveLength(1);
    return found[0] ?? { run: "exit 1" };
  };
  const mediaStep = (): string => mediaStepObject().run ?? "exit 1";

  /**
   * Runs the step in a fresh repository holding `files`, with the shell GitHub uses for it, as a push. With
   * `failing`, a stub `git` makes that subcommand fail with exit 2, as a read error would.
   */
  function runIn(
    files: Readonly<Record<string, string | Buffer>>,
    failing?: string,
  ): { status: number; output: string } {
    const dir = tempDir("cj-t10-media-");
    try {
      const git = (...args: string[]) => spawnSync("git", args, { cwd: dir.root, encoding: "utf8" });
      git("init", "-q");
      for (const [name, content] of Object.entries(files)) writeFileSync(join(dir.root, name), content);
      git("add", "-A");
      let path = process.env.PATH ?? "";
      if (failing !== undefined) {
        const realGit = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
        const bin = join(dir.root, ".stub-bin");
        mkdirSync(bin);
        writeFileSync(
          join(bin, "git"),
          `#!/bin/sh\nif [ "$1" = ${failing} ]; then echo "fatal: synthetic read error" >&2; exit 2; fi\nexec "${realGit}" "$@"\n`,
          { mode: 0o755 },
        );
        path = `${bin}:${path}`;
      }
      return runStep(mediaStepObject(), dir.root, { EVENT_NAME: "push", BASE_SHA: "" }, path);
    } finally {
      dir.cleanup();
    }
  }

  test("the step reads every tracked blob, as the index records it, with pipefail", () => {
    expect(mediaStep()).toContain("git ls-files -s -z");
    expect(mediaStepObject().shell).toBe("bash");
  });

  test.each(["ls-files", "cat-file"])("fails when git %s exits 2, as on a read error", (subcommand) => {
    const { status, output } = runIn({ "page.png": BINARY }, subcommand);
    expect(status, output).not.toBe(0);
  });

  test("passes when every image and font is binary", () => {
    expect(runIn({ "page.png": BINARY, "a.woff2": BINARY, "readme.txt": "text\n" }).status).toBe(0);
  });

  test("passes on a repository with no image or font", () => {
    expect(runIn({ "readme.txt": "text\n" }).status).toBe(0);
  });

  test.each(MEDIA)("fails on a text file named *.%s, giving a count and its blob id but never its name", (ext) => {
    const { status, output } = runIn({ [`token.${ext}`]: TOKEN, "page.png": BINARY });
    expect(status).not.toBe(0);
    // Named by blob id, never by path: a path can itself be private (independent-neon r1, C4-2).
    expect(output).toContain("1 tracked file(s)");
    expect(output).toContain(blobId(TOKEN));
    expect(output).not.toContain(`token.${ext}`);
    expect(output).not.toContain(blobId(BINARY));
    expect(output).not.toContain("page.png");
    expect(output).not.toContain("SYNTHETIC");
  });

  test("fails on an upper-case extension", () => {
    expect(runIn({ "TOKEN.PNG": TOKEN }).status).not.toBe(0);
  });

  test("fails when .gitattributes marks the text file binary", () => {
    const { status, output } = runIn({ ".gitattributes": "*.png binary\n", "token.png": TOKEN });
    expect(status).not.toBe(0);
    expect(output).toContain(blobId(TOKEN));
    expect(output).not.toContain("token.png");
  });
});

describe("T10 a re-run of an older run never deploys an older commit (security review r2, C2-2)", () => {
  const LS_REMOTE = 'git ls-remote "https://github.com/$GITHUB_REPOSITORY" refs/heads/main';
  const SHA_A = "a".repeat(40);
  const SHA_B = "b".repeat(40);

  /** The job's one tip-of-main guard, and where it sits. */
  function guard(jobName: string): { index: number; run: string; shell?: string | undefined } {
    const steps = job("deploy-public.yml", jobName).steps ?? [];
    const found = steps.flatMap((step, i) => ((step.run ?? "").includes("git ls-remote") ? [i] : []));
    expect(found, jobName).toHaveLength(1);
    const index = found[0] ?? -1;
    return { index, run: steps[index]?.run ?? "exit 1", shell: steps[index]?.shell };
  }

  /** Runs the guard with a stub `git` that prints `remote` (or fails), as GitHub's Linux shell would. */
  function runGuard(
    { run, shell }: { run: string; shell?: string | undefined },
    remote: string | undefined,
    sha: string,
  ): { status: number | null; output: string } {
    const dir = tempDir("cj-t10-tip-");
    try {
      const stub =
        remote === undefined
          ? "#!/bin/sh\necho 'fatal: unable to access' >&2\nexit 128\n"
          : `#!/bin/sh\n[ "$1" = ls-remote ] || exit 99\n[ "$2" = "https://github.com/synthetic-owner/synthetic-repo" ] || exit 98\n[ "$3" = refs/heads/main ] || exit 97\nprintf '%s' '${remote}'\n`;
      writeFileSync(join(dir.root, "git"), stub, { mode: 0o755 });
      const output = join(dir.root, "output");
      writeFileSync(output, "");
      const result = spawnSync("bash", githubBash({ run, shell }), {
        cwd: dir.root,
        env: {
          PATH: `${dir.root}:${process.env.PATH ?? ""}`,
          GITHUB_REPOSITORY: "synthetic-owner/synthetic-repo",
          GITHUB_SHA: sha,
          GITHUB_OUTPUT: output,
        },
        encoding: "utf8",
      });
      return { status: result.status, output: readFileSync(output, "utf8") };
    } finally {
      dir.cleanup();
    }
  }

  test.each([
    ["deploy", "deploy"],
    ["triggers", "triggers"],
  ])("the %s job checks the tip of main in the step just before its gate", (jobName, command) => {
    const steps = job("deploy-public.yml", jobName).steps ?? [];
    const gate = steps.findIndex((step) => new RegExp(`\\bbin\\.ts ${command}\\b`).test(step.run ?? ""));
    const { index, run } = guard(jobName);
    expect(index).toBe(gate - 1);
    expect(run).toContain(LS_REMOTE);
    expect(run).toContain("$GITHUB_SHA");
    // Environment variables only: no expression is expanded into the script.
    expect(run).not.toContain("${{");
    expect(steps[index]?.env).toBeUndefined();
    expect(steps[index]?.if).toBeUndefined();
  });

  test.each(["deploy", "triggers"])("the %s guard passes when the run's commit is the tip of main", (jobName) => {
    expect(runGuard(guard(jobName), `${SHA_A}\trefs/heads/main\n`, SHA_A)).toEqual({ status: 0, output: "" });
  });

  test("the deploy guard records stale and passes when main has moved", () => {
    expect(runGuard(guard("deploy"), `${SHA_B}\trefs/heads/main\n`, SHA_A)).toEqual({
      status: 0,
      output: "stale=true\n",
    });
  });

  test("the triggers guard still fails when main has moved", () => {
    expect(runGuard(guard("triggers"), `${SHA_B}\trefs/heads/main\n`, SHA_A)).toEqual({ status: 1, output: "" });
  });

  test.each(["deploy", "triggers"])("the %s guard stops when main cannot be read", (jobName) => {
    expect(runGuard(guard(jobName), undefined, SHA_A).status).not.toBe(0);
  });

  test.each(["deploy", "triggers"])("the %s guard stops when the remote has no main", (jobName) => {
    expect(runGuard(guard(jobName), "", SHA_A)).toEqual({ status: 1, output: "" });
  });

  test.each(["deploy", "triggers"])("the %s guard stops when GITHUB_SHA is empty", (jobName) => {
    expect(runGuard(guard(jobName), "\trefs/heads/main\n", "")).toEqual({ status: 1, output: "" });
  });

  test.each([
    { sha: "bad-sha", tip: SHA_B },
    { sha: SHA_A, tip: "g".repeat(40) },
  ])("the deploy guard fails for a malformed run or tip SHA ($sha, $tip)", ({ sha, tip }) => {
    expect(runGuard(guard("deploy"), `${tip}\trefs/heads/main\n`, sha)).toEqual({ status: 1, output: "" });
  });
});

describe("T10 overtaken checks for a waiting successor only on a stale run (task 135)", () => {
  test("the job has only its read-only token, and runs the checked-out script without installing packages", () => {
    const verify = job("deploy-public.yml", "overtaken");
    expect([verify.needs].flat()).toEqual(["deploy"]);
    expect(verify.if).toBe("needs.deploy.outputs.stale == 'true'");
    expect(verify.environment).toBeUndefined();
    expect(verify.env).toBeUndefined();
    expect(verify.permissions).toStrictEqual({ contents: "read", actions: "read" });
    expect(paths(verify, /\bsecrets\b|\bvars\b|CLOUDFLARE_/)).toEqual([]);
    const steps = verify.steps ?? [];
    expect(steps.map((step) => step.uses?.split("@")[0] ?? step.run)).toEqual([
      "actions/checkout",
      "actions/setup-node",
      CHECK_OVERTAKEN,
    ]);
    expect(steps[0]?.with).toStrictEqual({ ref: expr("github.sha"), "persist-credentials": false });
    expect(steps[2]?.env).toStrictEqual({ GH_TOKEN: expr("github.token") });
  });
});

describe("T10 the dependency audit runs on its own (independent review r2, C2-3)", () => {
  /** The one Bun version every workflow pins. */
  const BUN = "1.4.2";

  test("ci.yml has a dependency-audit job, named for branch protection, that runs bun audit with the pinned Bun", () => {
    const audit = job("ci.yml", "dependency-audit") as Job & { name?: string };
    expect(audit.name).toBe("dependency audit");
    const steps = audit.steps ?? [];
    const setup = steps.filter((step) => step.uses?.startsWith("oven-sh/setup-bun@"));
    expect(setup).toHaveLength(1);
    expect(setup[0]?.with?.["bun-version"]).toBe(BUN);
    const audits = steps.filter((step) => /\bbun audit\b/.test(step.run ?? ""));
    expect(audits).toHaveLength(1);
    expect(audits[0]?.run?.trim()).toBe("bun audit");
    expect(audit.needs).toBeUndefined();
    expect(audit.if).toBeUndefined();
  });

  function expectAuditSteps(
    repo: ReturnType<typeof scratchRepo>,
    context: Record<string, string>,
    expected: boolean,
    path?: string,
  ): void {
    const steps = job("ci.yml", "dependency-audit").steps ?? [];
    const decision = steps[1];
    const checkout = steps[0];
    expect(checkout?.uses).toMatch(/^actions\/checkout@/);
    expect(checkout?.if).toBeUndefined();
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
    expect(decision?.id).toBe("audit-inputs");
    if (!decision) throw new Error("missing audit inputs step");
    expect(decision.if).toBeUndefined();
    const scope = { cancelled: false, needsSucceeded: true, context };
    const baseSha = evaluate(String(decision.env?.BASE_SHA ?? ""), scope, false);
    const output = join(repo.root, "audit-output");
    writeFileSync(output, "");
    const result = runStep(decision, repo.root, { BASE_SHA: String(baseSha), GITHUB_OUTPUT: output }, path);
    expect(result.status, result.output).toBe(0);
    const auditNeeded = /^needed=(true|false)$/m.exec(readFileSync(output, "utf8"))?.[1];
    expect(auditNeeded).toBe(String(expected));
    const stepsScope = { ...scope, context: { "steps.audit-inputs.outputs.needed": auditNeeded ?? "" } };
    expect(steps.slice(2)).toHaveLength(3);
    for (const step of steps.slice(2)) {
      expect(evaluate(step.if ?? "", stepsScope), step.name ?? step.uses).toBe(expected);
    }
  }

  test.each([
    ["pull_request", "package.json", true],
    ["pull_request", "apps/web/package.json", true],
    ["pull_request", ".github/workflows/ci.yml", true],
    ["pull_request", "docs/deploy.md", false],
    ["push", "bun.lock", true],
    ["push", "bunfig.toml", true],
    ["push", ".github/workflows/dependency-audit.yml", true],
    ["push", "docs/deploy.md", false],
  ] as const)("%s checks %s against the event base (audit needed: %s)", (event, changed, expected) => {
    const repo = scratchRepo("cj-t10-audit-");
    try {
      const base = repo.commit({ "README.md": "base\n" }, "base");
      if (event === "pull_request") repo.git("checkout", "-q", "-b", "pr");
      repo.commit({ [changed]: "change\n" }, "change");
      repo.commit({ "README.md": "follow-up\n" }, "follow-up");
      if (event === "pull_request") {
        repo.git("checkout", "-q", "main");
        repo.git("merge", "-q", "--no-ff", "pr", "-m", "merge pr");
      }
      expectAuditSteps(
        repo,
        {
          "github.event.pull_request.base.sha": event === "pull_request" ? base : "",
          "github.event.before": event === "push" ? base : "",
        },
        expected,
      );
    } finally {
      repo.cleanup();
    }
  });

  test("runs the audit if the base commit is missing or git diff fails", () => {
    const repo = scratchRepo("cj-t10-audit-fallback-");
    const stub = tempDir("cj-t10-audit-git-");
    try {
      const base = repo.commit({ "README.md": "base\n" }, "base");
      const context = { "github.event.pull_request.base.sha": "", "github.event.before": "1".repeat(40) };
      expectAuditSteps(repo, context, true);
      writeFileSync(
        join(stub.root, "git"),
        `#!/bin/bash
if [ "$1" = diff ]; then exit 128; fi
PATH=\${PATH#*:} exec git "$@"
`,
        { mode: 0o755 },
      );
      expectAuditSteps(
        repo,
        { ...context, "github.event.before": base },
        true,
        `${stub.root}:${process.env.PATH ?? ""}`,
      );
    } finally {
      repo.cleanup();
      stub.cleanup();
    }
  });

  test("the separate workflow runs only the pinned audit daily", () => {
    const ci = file("ci.yml").workflow;
    expect(ci.on).toStrictEqual({ pull_request: null, push: { branches: ["main"] } });
    const scheduled = file("dependency-audit.yml").workflow;
    expect(scheduled.on).toStrictEqual({ schedule: [{ cron: "41 5 * * *" }] });
    expect(Object.keys(scheduled.jobs)).toEqual(["dependency-audit"]);
    const audit = job("dependency-audit.yml", "dependency-audit");
    expect(audit.if).toBeUndefined();
    expect(audit.steps?.map((step) => step.if)).toEqual([undefined, undefined, undefined, undefined]);
    expect(audit.steps?.map((step) => step.run).filter(Boolean)).toEqual([
      "bun install --frozen-lockfile --ignore-scripts",
      "bun audit",
    ]);
  });

  test("the chrome-launcher override lasts only while @lhci/cli still asks for 0.13", () => {
    // @lhci/cli 0.16.1 (the latest release) asks for chrome-launcher ^0.13.4, whose rimraf 3 locks glob 7
    // (GHSA-c6wh-w8c3-cv3g, fixed only in glob 14). Lighthouse CI's main branch moved to 1.2.3 with no code change
    // (GoogleChrome/lighthouse-ci#1214), so the root override does the same (task 90). Once a release asks for 1.x
    // itself, this fails so the override is removed.
    const root = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      overrides?: Record<string, string>;
    };
    expect(root.overrides?.["chrome-launcher"]).toBe("1.2.3");
    const lhci = JSON.parse(readFileSync(join(REPO_ROOT, "node_modules", "@lhci", "cli", "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    expect(lhci.dependencies?.["chrome-launcher"], "@lhci/cli no longer asks for 0.13: remove the override").toMatch(
      /^\^0\.13\./,
    );
  });

  test("the audit is part of no other ci.yml job", () => {
    for (const [name, body] of Object.entries(file("ci.yml").workflow.jobs)) {
      if (name === "dependency-audit") continue;
      for (const step of body.steps ?? []) expect(step.run ?? "", name).not.toMatch(/\bbun audit\b/);
    }
  });

  test("every setup-bun step pins the same Bun", () => {
    const setups = allSteps().filter((s) => s.step.uses?.startsWith("oven-sh/setup-bun@"));
    expect(setups.length).toBeGreaterThan(0);
    for (const { file: name, job: jobName, step } of setups) {
      expect(step.with?.["bun-version"], `${name} ${jobName}`).toBe(BUN);
    }
  });
});

describe("T10 the triggers job outlasts the gate's own worst case (independent review r2, C2-6)", () => {
  test("timeout-minutes is 45, above the gate's worst case with one active version plus the job's setup", () => {
    const triggers = job("deploy-public.yml", "triggers") as Job & { "timeout-minutes"?: number };
    // The independent review's sum with one active version, 1,584 s: API reads of up to 60 s each (bin.ts) with
    // three tries (cli.ts LIVE_TRIES) and wrangler triggers deploy's 600 s limit (runner.ts). S5-5 adds two single
    // reads, the live version's tag and the re-read of the active deployment before the write (60 s each). Plus the
    // dry run's 600 s, and five minutes for checkout, setup, install and the artifact download.
    const worstSeconds = 60 + 186 + 366 + 600 + 186 + 186 + 60 + 60 + 600;
    const setupSeconds = 300;
    expect(triggers["timeout-minutes"]).toBe(45);
    expect((triggers["timeout-minutes"] ?? 0) * 60).toBeGreaterThanOrEqual(worstSeconds + setupSeconds);
  });
});

describe("T10 a pull request is scanned with its base's gitleaks policy (Sol security, C3-1)", () => {
  const POLICY_BASE = "# synthetic base policy\n";
  const POLICY_PR = "# synthetic policy with a rule removed\n";
  const steps = (): Step[] => job("ci.yml", "secret-scan").steps ?? [];
  const policyIndex = (): number => {
    const found = steps().flatMap((step, i) => ((step.run ?? "").includes("policy changed: owner review") ? [i] : []));
    expect(found).toHaveLength(1);
    return found[0] ?? -1;
  };
  const policyStep = (): Step => steps()[policyIndex()] ?? {};
  const scanIndex = (): number => steps().findIndex((step) => /\bgitleaks"? git\b/.test(step.run ?? ""));

  test("the step takes the event and the base commit from env, runs with pipefail, and comes before the scan", () => {
    const step = policyStep();
    expect(step.env).toStrictEqual({
      EVENT_NAME: expr("github.event_name"),
      BASE_SHA: expr("github.event.pull_request.base.sha"),
    });
    expect(step.shell).toBe("bash");
    expect(step.run).not.toContain("${{");
    expect(step.if).toBeUndefined();
    const checkout = steps().findIndex((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout).toBeGreaterThanOrEqual(0);
    expect(steps()[checkout]?.with?.["fetch-depth"]).toBe(0);
    expect(policyIndex()).toBeGreaterThan(checkout);
    expect(policyIndex()).toBeLessThan(scanIndex());
  });

  /** A base commit with `base` as its policy (or none), then a pull request commit with `pr` applied. */
  function pullRequest(base: string | null, pr: Readonly<Record<string, string | null>>) {
    const repo = scratchRepo("cj-t10-policy-");
    const baseSha = repo.commit(
      base === null ? { "readme.txt": "base\n" } : { "readme.txt": "base\n", ".github/gitleaks.toml": base },
      "base",
    );
    repo.commit(pr, "pull request");
    return { repo, baseSha };
  }
  const policyOnDisk = (root: string): string => readFileSync(join(root, ".github/gitleaks.toml"), "utf8");

  test("a pull request that leaves the policy alone is scanned with the base commit's copy, and says so", () => {
    const { repo, baseSha } = pullRequest(POLICY_BASE, { "readme.txt": "changed\n" });
    try {
      // Even a working-tree edit the commits do not show is replaced by the base's copy.
      writeFileSync(join(repo.root, ".github/gitleaks.toml"), POLICY_PR);
      const { status, output } = runStep(policyStep(), repo.root, { EVENT_NAME: "pull_request", BASE_SHA: baseSha });
      expect(status, output).toBe(0);
      expect(output).toContain(`policy from the base commit ${baseSha}`);
      expect(policyOnDisk(repo.root)).toBe(POLICY_BASE);
    } finally {
      repo.cleanup();
    }
  });

  test.each([
    ["changes", POLICY_PR],
    ["deletes", null],
  ])("a pull request that %s the policy fails for owner review", (_what, content) => {
    const { repo, baseSha } = pullRequest(POLICY_BASE, { ".github/gitleaks.toml": content });
    try {
      const { status, output } = runStep(policyStep(), repo.root, { EVENT_NAME: "pull_request", BASE_SHA: baseSha });
      expect(status).not.toBe(0);
      expect(output).toContain("policy changed: owner review");
    } finally {
      repo.cleanup();
    }
  });

  test("the bootstrap pull request, whose base has no policy, uses its own and says so", () => {
    const { repo, baseSha } = pullRequest(null, { ".github/gitleaks.toml": POLICY_PR });
    try {
      const { status, output } = runStep(policyStep(), repo.root, { EVENT_NAME: "pull_request", BASE_SHA: baseSha });
      expect(status, output).toBe(0);
      expect(output).toContain("the base commit has no policy");
      expect(policyOnDisk(repo.root)).toBe(POLICY_PR);
    } finally {
      repo.cleanup();
    }
  });

  test("a push uses its own commit's policy and needs no base", () => {
    const { repo } = pullRequest(POLICY_BASE, { ".github/gitleaks.toml": POLICY_PR });
    try {
      const { status, output } = runStep(policyStep(), repo.root, { EVENT_NAME: "push", BASE_SHA: "" });
      expect(status, output).toBe(0);
      expect(output).toContain("policy from this commit (push)");
      expect(policyOnDisk(repo.root)).toBe(POLICY_PR);
    } finally {
      repo.cleanup();
    }
  });

  test.each([
    ["empty", ""],
    ["not a commit id", "main"],
    ["a commit the clone does not have", "c".repeat(40)],
  ])("a pull request whose base is %s fails", (_what, base) => {
    const { repo } = pullRequest(POLICY_BASE, { "readme.txt": "changed\n" });
    try {
      expect(runStep(policyStep(), repo.root, { EVENT_NAME: "pull_request", BASE_SHA: base }).status).not.toBe(0);
    } finally {
      repo.cleanup();
    }
  });
});

describe("T10 every step that pipes runs with pipefail (Sol security, C3-2)", () => {
  test("a run step with a pipeline names shell: bash or sets pipefail itself", () => {
    for (const { file: name, job: jobName, step } of allSteps()) {
      const run = step.run ?? "";
      if (!/(?<!\|)\|(?!\|)/.test(run)) continue;
      const where = `${name} ${jobName} ${step.name ?? ""}`;
      const setsPipefail = /^\s*set -[a-z]*o pipefail\b|^\s*set -euo pipefail\b/m.test(run);
      expect(step.shell === "bash" || setsPipefail, where).toBe(true);
    }
  });
});

describe("T10 the email check reads every blob a pull request's commits add (Sol security, C3-3)", () => {
  const address = at("synthetic.person", "mail-provider.test");

  /** A clean base commit, then the pull request's commits; returns the repository and the base SHA. */
  function pullRequest(
    commits: ReadonlyArray<Readonly<Record<string, string | null>>>,
    base?: (r: ReturnType<typeof scratchRepo>) => void,
  ) {
    const repo = scratchRepo("cj-t10-range-");
    base?.(repo);
    const baseSha = repo.commit(
      { "readme.txt": "base\n", [EMAIL_PROGRAM_PATH]: readFileSync(EMAIL_PROGRAM, "utf8") },
      "base",
    );
    for (const [i, files] of commits.entries()) repo.commit(files, `pull request ${i}`);
    return { repo, baseSha };
  }

  /** A PATH whose git fails `failing` with exit 2 and runs every other subcommand. */
  function failingGitPath(root: string, failing: string): string {
    const realGit = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
    const bin = join(root, ".stub-bin");
    mkdirSync(bin);
    writeFileSync(
      join(bin, "git"),
      `#!/bin/sh\nif [ "$1" = ${failing} ]; then echo "fatal: synthetic read error" >&2; exit 2; fi\nexec "${realGit}" "$@"\n`,
      { mode: 0o755 },
    );
    return `${bin}:${process.env.PATH ?? ""}`;
  }

  test("the step takes the event and the base commit from env, and the checkout has the whole history", () => {
    const step = emailStep();
    expect(step.env).toStrictEqual({
      EVENT_NAME: expr("github.event_name"),
      BASE_SHA: expr("github.event.pull_request.base.sha"),
    });
    expect(step.run).not.toContain("${{");
    const checkout = (job("ci.yml", "secret-scan").steps ?? []).find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
  });

  test("an address added by one commit and removed by the next fails, by blob id only", () => {
    const added = `write to ${address}\n`;
    const { repo, baseSha } = pullRequest([{ "notes.txt": added }, { "notes.txt": "clean\n" }]);
    try {
      const { status, output } = runEmailStep(repo.root, "pull_request", baseSha);
      expect(status, output).not.toBe(0);
      expect(output).toContain("the content of 1 blob(s) added by this pull request's commits");
      expect(output).toContain(blobId(added));
      expect(output).not.toContain(address);
      expect(output).not.toContain("notes.txt");
    } finally {
      repo.cleanup();
    }
  });

  test("an address in a file name added by one commit and renamed by the next fails", () => {
    const { repo, baseSha } = pullRequest([
      { [`to-${address}.txt`]: "clean\n" },
      { [`to-${address}.txt`]: null, "to.txt": "clean\n" },
    ]);
    try {
      const { status, output } = runEmailStep(repo.root, "pull_request", baseSha);
      expect(status, output).not.toBe(0);
      expect(output).toContain("1 file name(s) added by this pull request's commits");
      expect(output).not.toContain(address);
    } finally {
      repo.cleanup();
    }
  });

  test("an address that only a merge commit inside the pull request adds fails", () => {
    const evil = `${address}\n`;
    const { repo, baseSha } = pullRequest([{ "notes.txt": "one\n" }]);
    try {
      // A side branch from the base, merged into the pull request with an extra file only the merge commit adds.
      repo.git("checkout", "-q", "-b", "side", baseSha);
      repo.commit({ "side.txt": "side\n" }, "side");
      repo.git("checkout", "-q", "main");
      repo.git("merge", "-q", "--no-ff", "--no-commit", "side");
      writeFileSync(join(repo.root, "merged.txt"), evil);
      repo.git("add", "merged.txt");
      repo.git("commit", "-q", "-m", "merge side");
      // Removed again, so the address is in no tree but the merge commit's.
      repo.commit({ "merged.txt": null }, "remove it");
      const { status, output } = runEmailStep(repo.root, "pull_request", baseSha);
      expect(status, output).not.toBe(0);
      expect(output).toContain(blobId(evil));
    } finally {
      repo.cleanup();
    }
  });

  test("a text file named as an image, added and then removed, is read, not skipped", () => {
    const text = `${address}\n`;
    const { repo, baseSha } = pullRequest([{ "logo.png": text }, { "logo.png": null }]);
    try {
      const { status, output } = runEmailStep(repo.root, "pull_request", baseSha);
      expect(status, output).not.toBe(0);
      expect(output).toContain(blobId(text));
    } finally {
      repo.cleanup();
    }
  });

  test("a real binary PNG with an address in its tEXt chunk, added and then removed, fails (C5-3)", () => {
    const png = syntheticPng(address);
    const { repo, baseSha } = pullRequest([{ "notes.txt": "one\n" }]);
    try {
      writeFileSync(join(repo.root, "photo.png"), png);
      repo.git("add", "photo.png");
      repo.git("commit", "-q", "-m", "add a photo");
      repo.commit({ "photo.png": null }, "remove it");
      const { status, output } = runEmailStep(repo.root, "pull_request", baseSha);
      expect(status, output).not.toBe(0);
      expect(output).toContain("the content of 1 blob(s) added by this pull request's commits");
      expect(output).toContain(blobId(png));
      expect(output).not.toContain(address);
      expect(output).not.toContain("photo.png");
    } finally {
      repo.cleanup();
    }
  });

  test("a clean pull request passes", () => {
    const { repo, baseSha } = pullRequest([{ "notes.txt": "one\n" }, { "notes.txt": "two\n" }]);
    try {
      const { status, output } = runEmailStep(repo.root, "pull_request", baseSha);
      expect(status, output).toBe(0);
    } finally {
      repo.cleanup();
    }
  });

  test("history before the base is not scanned: a known item, not a pull request's", () => {
    const { repo, baseSha } = pullRequest([{ "notes.txt": "clean\n" }], (r) => {
      r.commit({ "old.txt": `${address}\n` }, "old");
      r.commit({ "old.txt": null }, "old removed");
    });
    try {
      const { status, output } = runEmailStep(repo.root, "pull_request", baseSha);
      expect(status, output).toBe(0);
    } finally {
      repo.cleanup();
    }
  });

  test("a push checks the tracked files only, and says so", () => {
    const { repo } = pullRequest([{ "notes.txt": `${address}\n` }, { "notes.txt": "clean\n" }]);
    try {
      const { status, output } = runEmailStep(repo.root, "push");
      expect(status, output).toBe(0);
      expect(output).toContain("push: tracked files only");
    } finally {
      repo.cleanup();
    }
  });

  test.each([
    ["empty", ""],
    ["not a commit id", "main"],
    ["a commit the clone does not have", "c".repeat(40)],
  ])("a pull request whose base is %s fails", (_what, base) => {
    const { repo } = pullRequest([{ "notes.txt": "clean\n" }]);
    try {
      expect(runEmailStep(repo.root, "pull_request", base).status).not.toBe(0);
    } finally {
      repo.cleanup();
    }
  });

  test.each(["rev-list", "diff-tree"])("fails when git %s exits 2 on a pull request", (subcommand) => {
    const { repo, baseSha } = pullRequest([{ "notes.txt": "clean\n" }]);
    try {
      const path = failingGitPath(repo.root, subcommand);
      const { status } = runEmailStep(repo.root, "pull_request", baseSha, path);
      expect(status).not.toBe(0);
    } finally {
      repo.cleanup();
    }
  });

  test("fails for owner review when comparing the email programs exits 2", () => {
    const { repo, baseSha } = pullRequest([{ "notes.txt": "clean\n" }]);
    try {
      const path = failingGitPath(repo.root, "diff");
      const { status, output } = runEmailStep(repo.root, "pull_request", baseSha, path);
      expect(status, output).toBe(1);
      expect(output).toContain("fatal: synthetic read error");
      expect(output).toContain("secret scan: email program changed: owner review");
      expect(output).not.toContain("email program from the base commit");
    } finally {
      repo.cleanup();
    }
  });
});

describe("T10 a text file named as an image or font in a pull request's commits fails (independent-neon r1, C4-1)", () => {
  const mediaStep = (): Step => {
    const found = (job("ci.yml", "secret-scan").steps ?? []).filter((step) =>
      (step.run ?? "").includes("image or font"),
    );
    expect(found).toHaveLength(1);
    return found[0] ?? { run: "exit 1" };
  };
  /** A made-up token, built at run time so no token-shaped literal is tracked. */
  const TOKEN = `${["ghp", "SYNTHETICsyntheticSYNTHETICsynthetic00"].join("_")}\n`;
  const BINARY = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48]);

  /** A clean base commit, then the pull request's commits; returns the repository and the base SHA. */
  function pullRequest(commits: ReadonlyArray<Readonly<Record<string, string | Buffer | null>>>) {
    const repo = scratchRepo("cj-t10-media-range-");
    const baseSha = repo.commit({ "readme.txt": "base\n" }, "base");
    for (const [i, files] of commits.entries()) {
      for (const [name, content] of Object.entries(files)) {
        if (Buffer.isBuffer(content)) {
          writeFileSync(join(repo.root, name), content);
          repo.git("add", "--", name);
        }
      }
      const rest = Object.fromEntries(Object.entries(files).filter(([, c]) => !Buffer.isBuffer(c))) as Record<
        string,
        string | null
      >;
      repo.commit(rest, `pull request ${i}`);
    }
    return { repo, baseSha };
  }
  const asPullRequest = (baseSha: string) => ({ EVENT_NAME: "pull_request", BASE_SHA: baseSha });

  test("the step takes the event and the base commit from env, never from an expression in its script", () => {
    expect(mediaStep().env).toStrictEqual({
      EVENT_NAME: expr("github.event_name"),
      BASE_SHA: expr("github.event.pull_request.base.sha"),
    });
    expect(mediaStep().run).not.toContain("${{");
  });

  test("a token-only .png added in one commit and removed in the next fails, by count and blob id only", () => {
    const { repo, baseSha } = pullRequest([{ "token.png": TOKEN }, { "token.png": null }]);
    try {
      const { status, output } = runStep(mediaStep(), repo.root, asPullRequest(baseSha));
      expect(status, output).not.toBe(0);
      expect(output).toContain("1 blob(s) named as an image or font added by this pull request's commits are text");
      expect(output).toContain(blobId(TOKEN));
      expect(output).not.toContain("token.png");
      expect(output).not.toContain("SYNTHETIC");
    } finally {
      repo.cleanup();
    }
  });

  test("an upper-case name is read too", () => {
    const { repo, baseSha } = pullRequest([{ "TOKEN.WOFF2": TOKEN }, { "TOKEN.WOFF2": null }]);
    try {
      expect(runStep(mediaStep(), repo.root, asPullRequest(baseSha)).status).not.toBe(0);
    } finally {
      repo.cleanup();
    }
  });

  test("a text file named as an image that only a merge commit adds fails", () => {
    const { repo, baseSha } = pullRequest([{ "notes.txt": "one\n" }]);
    try {
      repo.git("checkout", "-q", "-b", "side", baseSha);
      repo.commit({ "side.txt": "side\n" }, "side");
      repo.git("checkout", "-q", "main");
      repo.git("merge", "-q", "--no-ff", "--no-commit", "side");
      writeFileSync(join(repo.root, "merged.png"), TOKEN);
      repo.git("add", "merged.png");
      repo.git("commit", "-q", "-m", "merge side");
      repo.commit({ "merged.png": null }, "remove it");
      const { status, output } = runStep(mediaStep(), repo.root, asPullRequest(baseSha));
      expect(status, output).not.toBe(0);
      expect(output).toContain(blobId(TOKEN));
    } finally {
      repo.cleanup();
    }
  });

  test("a binary image added and removed, and a text file with another name, pass", () => {
    const { repo, baseSha } = pullRequest([{ "logo.png": BINARY, "notes.txt": "text\n" }, { "logo.png": null }]);
    try {
      const { status, output } = runStep(mediaStep(), repo.root, asPullRequest(baseSha));
      expect(status, output).toBe(0);
    } finally {
      repo.cleanup();
    }
  });

  test("a push checks the tracked files only, and says so", () => {
    const { repo } = pullRequest([{ "token.png": TOKEN }, { "token.png": null }]);
    try {
      const { status, output } = runStep(mediaStep(), repo.root, { EVENT_NAME: "push", BASE_SHA: "" });
      expect(status, output).toBe(0);
      expect(output).toContain("push: tracked files only");
    } finally {
      repo.cleanup();
    }
  });

  test.each([
    ["empty", ""],
    ["not a commit id", "main"],
    ["a commit the clone does not have", "c".repeat(40)],
  ])("a pull request whose base is %s fails", (_what, base) => {
    const { repo } = pullRequest([{ "notes.txt": "clean\n" }]);
    try {
      expect(runStep(mediaStep(), repo.root, asPullRequest(base)).status).not.toBe(0);
    } finally {
      repo.cleanup();
    }
  });

  test.each(["rev-list", "diff-tree"])("fails when git %s exits 2 on a pull request", (subcommand) => {
    const { repo, baseSha } = pullRequest([{ "notes.txt": "clean\n" }]);
    try {
      const realGit = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
      const bin = join(repo.root, ".stub-bin");
      mkdirSync(bin);
      writeFileSync(
        join(bin, "git"),
        `#!/bin/sh\nif [ "$1" = ${subcommand} ]; then echo "fatal: synthetic read error" >&2; exit 2; fi\nexec "${realGit}" "$@"\n`,
        { mode: 0o755 },
      );
      const path = `${bin}:${process.env.PATH ?? ""}`;
      expect(runStep(mediaStep(), repo.root, asPullRequest(baseSha), path).status).not.toBe(0);
    } finally {
      repo.cleanup();
    }
  });
});

describe("T10 the deploy job outlasts the gate's own worst case (after Neon N5 and N12)", () => {
  test("timeout-minutes is 100, above the gate's worst case on the rollback path plus the job's setup", () => {
    const deploy = job("deploy-public.yml", "deploy") as Job & { "timeout-minutes"?: number };
    // API reads of up to 60 s each (bin.ts: 30 s for the reply, 30 s for the body). A confirmed read retries an API
    // error to LIVE_TRIES (3) reads, waiting 2 and 4 s; after a write it also retries a not-yet-converged deployment
    // to CONVERGE_TRIES (5) reads, waiting 2, 4, 6 and 8 s, on its own counter (cli.ts, Neon N12). Wrangler runs
    // stop at 600 s (runner.ts). The rollback path, in order:
    const read = 60;
    const confirmedVersion = 3 * (2 * read) + 2 + 4; // versions/<id> and settings, three tries: 366 s
    const confirmedSubdomain = 3 * read + 2 + 4; // 186 s
    // After a write, at most 7 reads: four not-yet-converged tries (the deployments read only), two API-error
    // tries (deployments and settings), and a last full try that finds a definite check-3 problem, so the rollback
    // path follows (N5a stops without a rollback only when the reads run out still pending); waits 20 + 6 s: 626 s.
    const converged = 4 * read + 2 * (2 * read) + 2 * read + (2 + 4 + 6 + 8) + (2 + 4);
    const wrangler = 600;
    const worstSeconds =
      wrangler + // dry run
      read + // active deployment
      confirmedSubdomain +
      wrangler + // versions upload
      confirmedVersion +
      read + // compare and swap before the promote
      wrangler + // versions deploy
      converged +
      read + // active deployment before the rollback
      confirmedVersion + // the rollback target
      read + // compare and swap before the rollback
      wrangler + // rollback
      converged;
    const setupSeconds = 300;
    expect(converged).toBe(626);
    expect(worstSeconds).toBe(4810);
    // compare tries each of its reads once (compare.test.ts holds the number).
    const compareSeconds = 7 * read;
    expect(deploy["timeout-minutes"]).toBe(100);
    expect((deploy["timeout-minutes"] ?? 0) * 60).toBeGreaterThanOrEqual(compareSeconds + worstSeconds + setupSeconds);
  });
});

describe("T10 the secret scan refuses an incomplete history read (Sol security re-run, C5-2)", () => {
  const scanStep = (): Step => {
    const found = (job("ci.yml", "secret-scan").steps ?? []).filter((step) =>
      /\bgitleaks"? git\b/.test(step.run ?? ""),
    );
    expect(found).toHaveLength(1);
    return found[0] ?? { run: "exit 1" };
  };

  /**
   * Runs the scan step on a scratch repository of three commits, with a stub gitleaks in RUNNER_TEMP that prints
   * `report` and exits with `exit`, and optionally a stub git that fails `failing`.
   */
  function runScan(report: string, exit = 0, failing?: string): { status: number; output: string } {
    const repo = scratchRepo("cj-t10-gitleaks-");
    try {
      repo.commit({ "a.txt": "a\n" }, "one");
      repo.commit({ "b.txt": "b\n" }, "two");
      repo.commit({ "c.txt": "c\n" }, "three");
      const temp = join(repo.root, ".runner-temp");
      mkdirSync(join(temp, "gitleaks"), { recursive: true });
      writeFileSync(join(temp, "gitleaks", "gitleaks"), `#!/bin/sh\nprintf '%s\\n' '${report}' >&2\nexit ${exit}\n`, {
        mode: 0o755,
      });
      let path = process.env.PATH ?? "";
      if (failing !== undefined) {
        const realGit = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
        const bin = join(repo.root, ".stub-bin");
        mkdirSync(bin);
        writeFileSync(
          join(bin, "git"),
          `#!/bin/sh\nif [ "$1" = ${failing} ]; then echo "fatal: synthetic read error" >&2; exit 128; fi\nexec "${realGit}" "$@"\n`,
          { mode: 0o755 },
        );
        path = `${bin}:${path}`;
      }
      return runStep(scanStep(), repo.root, { RUNNER_TEMP: temp }, path);
    } finally {
      repo.cleanup();
    }
  }

  test("the step runs with pipefail, so a failing gitleaks or git fails it", () => {
    expect(scanStep().shell).toBe("bash");
  });

  test("passes when gitleaks reports every commit the history has", () => {
    const { status, output } = runScan("1:00AM INF 3 commits scanned.");
    expect(status, output).toBe(0);
  });

  test("fails when gitleaks reports fewer commits than the history has", () => {
    const { status, output } = runScan("1:00AM INF 2 commits scanned.");
    expect(status).not.toBe(0);
    expect(output).toContain("gitleaks scanned 2 commits, but the history has 3");
  });

  test("fails when gitleaks reports no commit count at all", () => {
    const { status, output } = runScan("1:00AM INF no leaks found");
    expect(status).not.toBe(0);
    expect(output).toContain("gitleaks scanned no commits, but the history has 3");
  });

  test("fails when the history cannot be read in full (git rev-list fails), before gitleaks runs", () => {
    const { status, output } = runScan("1:00AM INF 3 commits scanned.", 0, "rev-list");
    expect(status).not.toBe(0);
    expect(output).toContain("the history cannot be read in full");
    expect(output).not.toContain("commits scanned");
  });

  test("fails when gitleaks itself fails, whatever it reports", () => {
    expect(runScan("1:00AM INF 3 commits scanned.", 1).status).not.toBe(0);
  });

  // G1 (final gate): gitleaks prints each finding's file, commit, author and email; none of it may reach the log.
  test("a finding fails the step with only the count and exit status, never gitleaks' own output", () => {
    const address = at("synthetic.person", "mail-provider.test");
    const report = [
      "Finding:     token = REDACTED",
      "File:        private/synthetic-notes.txt",
      `Email:       ${address}`,
      "1:00AM INF 3 commits scanned.",
      "1:00AM WRN leaks found: 1",
    ].join("\n");
    const { status, output } = runScan(report, 1);
    expect(status).not.toBe(0);
    expect(output).toContain("secret scan: gitleaks found 1 finding(s), exit status 1");
    expect(output).not.toContain("synthetic-notes.txt");
    expect(output).not.toContain(address);
    expect(output).not.toContain("Finding:");
  });

  test("a clean scan prints only the count and exit status too", () => {
    const { status, output } = runScan("1:00AM INF 3 commits scanned.\n1:00AM INF no leaks found", 0);
    expect(status, output).toBe(0);
    expect(output).toContain("secret scan: gitleaks found 0 finding(s), exit status 0");
    expect(output).not.toContain("no leaks found");
  });

  // G2 (final gate): matching commit counts do not prove every patch was read, so git log with the scan's patch
  // options must read the whole history first.
  test("the step reads every patch with the scan's own options before gitleaks", () => {
    expect(scanStep().run).toContain(
      "git log --full-history --all --diff-filter=uxdb --text --diff-merges=first-parent -p > /dev/null",
    );
  });

  test("fails when git log cannot read every patch, before gitleaks runs", () => {
    const { status, output } = runScan("1:00AM INF 3 commits scanned.", 0, "log");
    expect(status).not.toBe(0);
    expect(output).toContain("the history's patches cannot be read in full");
    expect(output).not.toContain("gitleaks found");
  });
});

describe("T10 the data validator's messages stay on the runner (Sol security re-run, C5-4)", () => {
  const validateStep = (): Step => {
    const found = (job("ci.yml", "data").steps ?? []).filter((step) => /\btools\/validate\.py\b/.test(step.run ?? ""));
    expect(found).toHaveLength(1);
    return found[0] ?? { run: "exit 1" };
  };
  const address = at("synthetic.person", "mail-provider.test");

  /** Runs the step with a stub Python interpreter that prints `stdout` and `stderr` and exits with `exit`. */
  function runValidate(stdout: string, stderr: string, exit: number): { status: number; output: string; temp: string } {
    const dir = tempDir("cj-t10-validate-");
    try {
      const temp = join(dir.root, "runner-temp");
      const bin = join(temp, "validator-venv", "bin");
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(dir.root, "out.txt"), stdout);
      writeFileSync(join(dir.root, "err.txt"), stderr);
      writeFileSync(
        join(bin, "python"),
        `#!/bin/sh\ncat "${join(dir.root, "out.txt")}"\ncat "${join(dir.root, "err.txt")}" >&2\nexit ${exit}\n`,
        { mode: 0o755 },
      );
      const result = runStep(validateStep(), dir.root, { RUNNER_TEMP: temp });
      const kept = readdirSync(temp)
        .filter((name) => name !== "validator-venv")
        .map((name) => readFileSync(join(temp, name), "utf8"))
        .join("\n");
      return { ...result, temp: kept };
    } finally {
      dir.cleanup();
    }
  }

  test("the step still runs the validator with its report in the run temp folder, with pipefail", () => {
    const step = validateStep();
    expect(step.shell).toBe("bash");
    expect(step.run).toContain(
      '"$RUNNER_TEMP/validator-venv/bin/python" tools/validate.py --report "$RUNNER_TEMP/validation-report.md"',
    );
  });

  test("a failing validation prints only the error count and the exit status, never a rejected value", () => {
    const stdout = `3 models\n2 errors, 0 warnings -> report\nERROR status: '${address}' is not one of the allowed values\nERROR notes: '${address}' is too long\n`;
    const { status, output, temp } = runValidate(stdout, "", 1);
    expect(status).not.toBe(0);
    expect(output).toContain("data validator: 2 error(s), exit status 1");
    expect(output).not.toContain(address);
    expect(output).not.toContain("is not one of");
    // The full output stays in the run temp folder, which nothing uploads.
    expect(temp).toContain(address);
  });

  test("a clean validation passes and says so", () => {
    const { status, output } = runValidate("3 models\n0 errors, 1 warnings -> report\n", "", 0);
    expect(status, output).toBe(0);
    expect(output).toContain("data validator: 0 error(s), exit status 0");
  });

  test("a validator that fails without ERROR lines (a crash) still fails, printing nothing of it", () => {
    const { status, output } = runValidate("", `Traceback: ValueError: '${address}'\n`, 2);
    expect(status).not.toBe(0);
    expect(output).toContain("data validator: 0 error(s), exit status 2");
    expect(output).not.toContain(address);
    expect(output).not.toContain("Traceback");
  });
});

describe("T10 every waiting deploy keeps its place in the queue (Sol security re-run, C5-5)", () => {
  test("deploy-public queues every pending run (queue: max), and never cancels a running one", () => {
    const { concurrency } = file("deploy-public.yml").workflow;
    expect(typeof concurrency).toBe("object");
    if (typeof concurrency !== "object") return;
    // GitHub's workflow syntax: queue max keeps up to 100 pending runs in order instead of replacing the one pending
    // run; it may not be combined with cancel-in-progress: true. The tip-of-main guard stops the stale ones.
    expect(concurrency.queue).toBe("max");
    expect(concurrency["cancel-in-progress"]).toBe(false);
  });
});

describe("T10 the live size check runs after a successful deploy, with nothing to deploy with (site audit P-2)", () => {
  // The check compares each live page with its built file, from its own copy of the deployed artifact: only the
  // downloads and the gate step may name the run temp folder (S2-10, below).
  const LIVE = "node packages/checks/src/cli/live-size.ts live-size-artifact/public-site";
  const liveSteps = (jobName: string): Step[] =>
    (job("deploy-public.yml", jobName).steps ?? []).filter((step) => (step.run ?? "").includes("live-size.ts"));

  test("the deploy job runs it once, as the step right after the gate step, never after a failed one", () => {
    const steps = job("deploy-public.yml", "deploy").steps ?? [];
    expect(liveSteps("deploy")).toHaveLength(1);
    const step = steps[gateStepIndex() + 1] as Step & { "timeout-minutes"?: number };
    expect(step.run?.trim()).toBe(LIVE);
    expect(step.if).toBe("steps.tip.outputs.stale != 'true'");
    for (const needsSucceeded of [true, false]) {
      const scope = { cancelled: false, needsSucceeded, context: { "steps.tip.outputs.stale": "" } };
      expect(evaluate(step.if ?? "", scope)).toBe(needsSucceeded);
      expect(evaluate(step.if ?? "", { ...scope, context: { "steps.tip.outputs.stale": "true" } })).toBe(false);
    }
    expect(step.uses).toBeUndefined();
    expect(step.env).toBeUndefined();
    expect(step.shell).toBeUndefined();
    expect(step["timeout-minutes"]).toBe(4);
  });

  test("it compares with the build's own artifact, downloaded again with a digest check before the gate step", () => {
    const steps = job("deploy-public.yml", "deploy").steps ?? [];
    const copies = steps.filter((step) => withPaths(step).includes("live-size-artifact"));
    expect(copies).toHaveLength(1);
    const copy = copies[0] as Step;
    expect(copy.uses).toMatch(/^actions\/download-artifact@[0-9a-f]{40}$/);
    expect(copy.with).toStrictEqual({ name: "public-site", path: "live-size-artifact", "digest-mismatch": "error" });
    expect(steps.indexOf(copy)).toBeLessThan(gateStepIndex());
  });

  test("no other job runs it", () => {
    for (const f of FILES) {
      for (const name of Object.keys(f.workflow.jobs)) {
        if (f.name === "deploy-public.yml" && name === "deploy") continue;
        const runs = (f.workflow.jobs[name]?.steps ?? []).map((step) => step.run ?? "");
        expect(
          runs.filter((run) => run.includes("packages/checks/src/cli/live-size.ts")),
          `${f.name} ${name}`,
        ).toEqual([]);
      }
    }
  });

  test("the deploy job's 100 minutes cover compare, the gate's worst case, the setup, this check's 4 minutes and the photo check's 3", () => {
    const deploy = job("deploy-public.yml", "deploy") as Job & { "timeout-minutes"?: number };
    const compareSeconds = 7 * 60;
    const gateWorstSeconds = 4810; // the rollback path, worked out in the timeout test above
    const setupSeconds = 300;
    const liveCheckSeconds = 4 * 60;
    const photoCheckSeconds = 3 * 60;
    expect((deploy["timeout-minutes"] ?? 0) * 60).toBeGreaterThanOrEqual(
      compareSeconds + gateWorstSeconds + setupSeconds + liveCheckSeconds + photoCheckSeconds,
    );
  });
});

/** A job's one photo check step. */
function photoStep(fileName: string, jobName: string): Step & { "timeout-minutes"?: number } {
  const found = (job(fileName, jobName).steps ?? []).filter((step) => (step.run ?? "").includes("photo-check"));
  expect(found).toHaveLength(1);
  return found[0] as Step & { "timeout-minutes"?: number };
}

describe("T10 the photo check runs in CI and after a deploy, with no credential (task 113)", () => {
  const CHECK = "packages/checks/src/photos.ts";

  test("both steps hold no secret, only run the check, and outlast its own deadline", () => {
    const deadline = /PHOTO_DEADLINE_MS = ([\d_]+);/.exec(readFileSync(join(REPO_ROOT, CHECK), "utf8"))?.[1];
    for (const [f, name] of [
      ["ci.yml", "build"],
      ["deploy-public.yml", "deploy"],
    ] as const) {
      const step = photoStep(f, name);
      expect(step.env).toBeUndefined();
      expect(step.uses).toBeUndefined();
      expect(JSON.stringify(step)).not.toMatch(/secrets|vars\.|token/i);
      expect((step["timeout-minutes"] ?? 0) * 60_000).toBeGreaterThan(Number(deadline?.replaceAll("_", "")));
    }
  });

  test.each([
    ["after a deploy", "success", "false", "", "success", true],
    ["when the live site is this build already", "skipped", "true", "", "success", true],
    ["never after a failed gate step", "failure", "false", "", "success", false],
    ["never when the gate step was cut short", "cancelled", "false", "", "success", false],
    ["never on a stale run", "skipped", "true", "true", "success", false],
    ["never when the tip could not be read", "skipped", "true", "", "failure", false],
  ])("the deploy job runs it %s, whatever the live size check found", (_when, gate, same, stale, tip, runs) => {
    const condition = photoStep("deploy-public.yml", "deploy").if ?? "";
    const context = {
      "steps.deploy.outcome": gate,
      "steps.compare.outputs.same": same,
      "steps.tip.outputs.stale": stale,
      "steps.tip.outcome": tip,
    };
    for (const needsSucceeded of [true, false]) {
      expect(evaluate(condition, { cancelled: false, needsSucceeded, context })).toBe(runs);
      expect(evaluate(condition, { cancelled: true, needsSucceeded, context })).toBe(false);
    }
  });

  /** Runs CI's step in `cwd` with a `bun` that says what it was asked to run and exits with `exit`. */
  function runPhotoStep(cwd: string, exit = 0): { status: number; output: string } {
    const bin = tempDir("photo-bin-");
    try {
      writeFileSync(join(bin.root, "bun"), `#!/bin/sh\necho "ran bun $*"\nexit ${exit}\n`, { mode: 0o755 });
      return runStep(photoStep("ci.yml", "build"), cwd, {}, `${bin.root}:${process.env.PATH ?? ""}`);
    } finally {
      bin.cleanup();
    }
  }

  test.each([
    ["a bag row", "data/bags/example-maker/pack.yaml", true],
    ["a maker's permission", "data/brands.yaml", true],
    ["the rows' reader", "packages/pipeline/src/photos.ts", true],
    ["the check", CHECK, true],
    ["its command", "packages/checks/src/cli/photos.ts", true],
    ["anything else", "apps/web/src/page.ts", false],
  ])("CI's step decides on %s changing", (_what, path, runs) => {
    const repo = scratchRepo("photo-check-");
    try {
      repo.commit({ [path]: "a\n", "README.md": "a\n" }, "base");
      repo.commit({ [path]: "b\n" }, "change");
      const ran = runPhotoStep(repo.root);
      expect(ran.status).toBe(0);
      expect(ran.output.includes("ran bun run photo-check")).toBe(runs);
      expect(runPhotoStep(repo.root, 1).status).toBe(runs ? 1 : 0);
      repo.commit({ "README.md": "b\n" }, "unrelated");
      expect(runPhotoStep(repo.root, 1).status).toBe(0);
      repo.commit({ [path]: null }, "remove");
      expect(runPhotoStep(repo.root, 1).status).toBe(runs ? 1 : 0);
    } finally {
      repo.cleanup();
    }
  });

  test("CI's checkout fetches the commit before, and the step runs the check when that cannot be read", () => {
    expect(job("ci.yml", "build").steps?.[0]?.with).toStrictEqual({ "persist-credentials": false, "fetch-depth": 2 });
    const repo = scratchRepo("photo-check-root-");
    try {
      repo.commit({ "README.md": "a\n" }, "only commit");
      expect(runPhotoStep(repo.root, 1).status).toBe(1);
    } finally {
      repo.cleanup();
    }
  });
});

describe("T10 the Lighthouse gate runs on the sealed build and on the live site, with no credential (P-4)", () => {
  const LOCAL = "bun run lighthouse";
  const LIVE =
    "bun run lighthouse --warn-speed-budgets live --base-url https://carryjournal.com --built lighthouse-artifact/public-site";
  const LOCAL_STEP = [
    "set -euo pipefail",
    `if [ "\${EVENT_NAME:-}" = push ] && [ "\${REF:-}" = refs/heads/main ]; then`,
    '  echo "lighthouse: push to main; the two speed budgets will warn"',
    "  bun run lighthouse --warn-speed-budgets main",
    `elif [ "\${EVENT_NAME:-}" = pull_request ] && [ -n "\${BASE_SITE:-}" ]; then`,
    "  base_file=$(mktemp)",
    `  trap 'rm -f "$base_file"' EXIT`,
    `  printf '%s\\n' "$BASE_SITE" > "$base_file"`,
    '  bun run lighthouse --base-site "$base_file" --base-root "$BASE_DIR"',
    "else",
    `  if [ "\${EVENT_NAME:-}" = pull_request ]; then`,
    `    echo "lighthouse: base could not be compared (\${BASE_REASON:-missing or empty base build list}); the two speed budgets will fail as today"`,
    "  else",
    `    echo "lighthouse: event \${EVENT_NAME:-unset} on \${REF:-unset}; the two speed budgets will fail as today"`,
    "  fi",
    `  ${LOCAL}`,
    "fi",
  ].join("\n");
  const runsLighthouse = (step: Step): boolean => /\blighthouse\b/.test(step.run ?? "");

  test("ci.yml's lighthouse job runs it once, on the site it built and gate-checked, with Playwright's Chromium", () => {
    const lighthouse = job("ci.yml", "lighthouse");
    // It builds for itself, so it waits for no other job (the task 89 tests below hold the order).
    expect(lighthouse.needs).toBeUndefined();
    expect(lighthouse.if).toBeUndefined();
    expect(lighthouse.env).toBeUndefined();
    const steps = lighthouse.steps ?? [];
    // Set up, record base build list on pull requests before installing PR code, install, build and gate-check the PR
    // site, install Playwright Chromium, measure and compare loaded files per page.
    expect(steps.map((s) => s.uses?.replace(/@[0-9a-f]{40}$/, "") ?? s.id ?? s.run?.trim())).toEqual([
      "actions/checkout",
      "actions/setup-node",
      "oven-sh/setup-bun",
      "base-install",
      "base-fingerprint",
      "bun install --frozen-lockfile --ignore-scripts",
      "bun run build",
      "node packages/deploy/src/bin.ts check apps/web/dist/client",
      "sudo rm -f /etc/apt/sources.list.d/microsoft-prod.list\nbun x playwright install --with-deps chromium",
      LOCAL_STEP,
      "base-cleanup",
    ]);
    const found = steps.filter(runsLighthouse);
    expect(found).toHaveLength(1);
    const step = found[0] as Step;
    expect(step.if).toBeUndefined();
    expect(step.uses).toBeUndefined();
    expect(step.env).toStrictEqual({
      EVENT_NAME: expr("github.event_name"),
      REF: expr("github.ref"),
      BASE_SITE: expr("steps.base-fingerprint.outputs.base_site"),
      BASE_DIR: expr("steps.base-install.outputs.base_dir"),
      BASE_REASON: expr("steps.base-fingerprint.outputs.reason"),
    });
    expect(step.shell).toBe("bash");
    // First pass plus up to 15 minutes for paired comparison against base; job timeout covers setup and step.
    expect((step as Step & { "timeout-minutes"?: number })["timeout-minutes"]).toBe(22);
    expect((lighthouse as Job & { "timeout-minutes"?: number })["timeout-minutes"]).toBe(32);
    const cleanup = steps[steps.length - 1] as Step;
    expect(cleanup.id).toBe("base-cleanup");
    expect(cleanup.if).toBe("always()");
    expect(cleanup.env).toStrictEqual({ BASE_DIR: expr("steps.base-install.outputs.base_dir") });
  });

  test("the lighthouse job runs it once on the live origin with Chrome's path and the deploy confirmation timestamp in env", () => {
    const lighthouse = job("deploy-public.yml", "lighthouse") as Job & { "timeout-minutes"?: number };
    // Its condition is held by the scenarios below.
    expect([lighthouse.needs].flat()).toEqual(["deploy"]);
    expect(lighthouse.if).toBe(LIGHTHOUSE_IF);
    expect(lighthouse.environment).toBeUndefined();
    expect(lighthouse.permissions).toStrictEqual(READ_ONLY);
    expect(lighthouse.env).toBeUndefined();
    expect(paths(lighthouse, /\bsecrets\b|\bvars\b|CLOUDFLARE_|github\.token|GITHUB_TOKEN/)).toEqual([]);
    const steps = lighthouse.steps ?? [];
    // Set up, install, download the build to compare with, measure: nothing built, no gate command.
    expect(steps.map((step) => step.uses?.replace(/@[0-9a-f]{40}$/, "") ?? step.run?.trim())).toEqual([
      "actions/checkout",
      "actions/setup-node",
      "oven-sh/setup-bun",
      "bun install --frozen-lockfile --ignore-scripts",
      "actions/download-artifact",
      LIVE,
    ]);
    expect(steps[0]?.with).toStrictEqual({ ref: expr("github.sha"), "persist-credentials": false });
    const step = steps[steps.length - 1] as Step & { "timeout-minutes"?: number };
    expect(step.if).toBeUndefined();
    expect(step.shell).toBeUndefined();
    expect(step.env).toStrictEqual({
      CHROME_PATH: "/usr/bin/google-chrome",
      LIGHTHOUSE_GATE_CONFIRMED_AT: expr("needs.deploy.outputs.gate_confirmed_at"),
    });
    expect(step["timeout-minutes"]).toBe(10);
  });

  test("the deploy job says whether its gate step succeeded, from that step's own outcome", () => {
    const deploy = job("deploy-public.yml", "deploy");
    const steps = deploy.steps ?? [];
    expect(steps[gateStepIndex()]?.id).toBe("deploy");
    expect(steps.filter((step) => step.id === "deploy")).toHaveLength(1);
    expect(deploy.outputs).toStrictEqual({
      deployed: expr("steps.deploy.outcome == 'success'"),
      same: expr(
        "steps.tip.outputs.stale != 'true' && steps.tip.outcome == 'success' && steps.compare.outputs.same == 'true'",
      ),
      stale: expr("steps.tip.outputs.stale"),
      gate_confirmed_at: expr("steps.deploy.outputs.gate_confirmed_at"),
    });
    expect(steps[gateStepIndex() - 1]?.id).toBe("tip");
  });

  test.each([
    { tip: "success", stale: "", same: "true", said: true },
    { tip: "success", stale: "true", same: "true", said: false },
    { tip: "failure", stale: "", same: "true", said: false },
    { tip: "success", stale: "", same: "", said: false },
    { tip: "skipped", stale: "", same: "", said: false },
  ])(
    "the deploy job says the build is live already only at the tip of main ($tip, stale=$stale, same=$same): $said",
    ({ tip, stale, same, said }) => {
      const context = {
        "steps.tip.outcome": tip,
        "steps.tip.outputs.stale": stale,
        "steps.compare.outputs.same": same,
      };
      const output = job("deploy-public.yml", "deploy").outputs?.same ?? "";
      expect(evaluate(output, { cancelled: false, needsSucceeded: true, context }, false)).toBe(said);
    },
  );

  // The release is the production deploy step (AGENTS.md, "Changelog"), not the deploy job's result: a live size
  // failure after a good gate step fails the job and the run, and Lighthouse still measures the release. `gate` is the
  // gate step's outcome, or undefined when the deploy job was skipped and set no output.
  test.each([
    { when: "the gate step and the live size check succeeded", result: "success", gate: "success", runs: true },
    {
      when: "the gate step succeeded, then the live size check failed",
      result: "failure",
      gate: "success",
      runs: true,
    },
    { when: "the gate step failed", result: "failure", gate: "failure", runs: false },
    { when: "a step before the gate step failed", result: "failure", gate: "skipped", runs: false },
    {
      when: "the deploy job was skipped (apply_triggers, or not main)",
      result: "skipped",
      gate: undefined,
      runs: false,
    },
    { when: "the run was cancelled during the gate step", result: "cancelled", gate: "cancelled", runs: false },
    { when: "the run was cancelled during the live size check", result: "cancelled", gate: "success", runs: false },
  ])("the lighthouse job runs when $when: $runs", ({ result, gate, runs }) => {
    const cancelled = result === "cancelled";
    const deployed =
      gate === undefined
        ? ""
        : String(
            evaluate(
              job("deploy-public.yml", "deploy").outputs?.deployed ?? "",
              { cancelled, needsSucceeded: true, context: { "steps.deploy.outcome": gate } },
              false,
            ),
          );
    const value = evaluate(job("deploy-public.yml", "lighthouse").if ?? "", {
      cancelled,
      needsSucceeded: result === "success",
      context: {
        "needs.deploy.outputs.deployed": deployed,
        "needs.deploy.outputs.same": "",
        "needs.deploy.outputs.stale": "",
        "needs.deploy.result": result,
        "github.event_name": "push",
      },
    });
    expect(value).toBe(runs);
  });

  // The daily run measures a site it did not have to deploy: Lighthouse also notices missing security headers and
  // outdated files on the live site, which the comparison cannot see (task 118).
  test.each([
    { when: "a daily run found the build live", event: "schedule", same: "true", cancelled: false, runs: true },
    { when: "a push found the build live", event: "push", same: "true", cancelled: false, runs: false },
    { when: "a daily run's deploy step failed", event: "schedule", same: "", cancelled: false, runs: false },
    { when: "that daily run was cancelled", event: "schedule", same: "true", cancelled: true, runs: false },
  ])("with nothing deployed, the lighthouse job runs when $when: $runs", ({ event, same, cancelled, runs }) => {
    // Whatever the live size check then found: the job's result is not read.
    for (const needsSucceeded of [true, false]) {
      const context = {
        "needs.deploy.outputs.deployed": "false",
        "needs.deploy.outputs.same": same,
        "needs.deploy.outputs.stale": "",
        "github.event_name": event,
      };
      const condition = job("deploy-public.yml", "lighthouse").if ?? "";
      expect(evaluate(condition, { cancelled, needsSucceeded, context })).toBe(runs);
      expect(
        evaluate(condition, {
          cancelled,
          needsSucceeded,
          context: { ...context, "needs.deploy.outputs.stale": "true" },
        }),
      ).toBe(false);
    }
  });

  test("the scenarios' evaluator reads a condition as GitHub does: no status function means success() as well", () => {
    // The old condition (none: `needs` alone) and a bare output test both skip the job after a live size failure.
    const scope = {
      cancelled: false,
      needsSucceeded: false,
      context: {
        "needs.deploy.outputs.deployed": "true",
        "needs.deploy.outputs.same": "",
        "needs.deploy.outputs.stale": "",
        "needs.deploy.result": "failure",
        "github.event_name": "push",
      },
    };
    expect(evaluate("", scope)).toBe(false);
    expect(evaluate(expr("needs.deploy.outputs.deployed == 'true'"), scope)).toBe(false);
    expect(evaluate(expr("!cancelled() && needs.deploy.result == 'success'"), scope)).toBe(false);
    expect(evaluate(LIGHTHOUSE_IF, scope)).toBe(true);
    expect(evaluate(LIGHTHOUSE_IF, { ...scope, cancelled: true })).toBe(false);
    expect(
      evaluate(LIGHTHOUSE_IF, { ...scope, context: { ...scope.context, "needs.deploy.outputs.deployed": "" } }),
    ).toBe(false);
    expect(() => evaluate(expr("needs.deploy.outputs.other == 'true'"), scope)).toThrow();
  });

  test("a live result counts only for this run's build: a re-run of the job after a newer release fails", () => {
    // GitHub's "Re-run failed jobs" re-runs this job without the deploy job, when a newer release may be live. The
    // command fails unless each measured page and each file the runs loaded is this run's built file, around the runs
    // (packages/checks/test/lighthouse.test.ts holds that), so the job must hand it this run's own artifact: downloaded
    // with a digest check, to a folder of its own (only the downloads and the gate step name the run temp folder).
    const steps = job("deploy-public.yml", "lighthouse").steps ?? [];
    const downloads = steps.filter((step) => step.uses?.startsWith("actions/download-artifact@"));
    expect(downloads).toHaveLength(1);
    const download = downloads[0] as Step;
    expect(download.uses).toMatch(/^actions\/download-artifact@[0-9a-f]{40}$/);
    expect(download.with).toStrictEqual({
      name: "public-site",
      path: "lighthouse-artifact",
      "digest-mismatch": "error",
    });
    expect(download.if).toBeUndefined();
    const measure = steps.findIndex((step) => runsLighthouse(step));
    expect(steps.indexOf(download)).toBe(measure - 1);
    expect(steps[measure]?.run?.trim().endsWith(" --built lighthouse-artifact/public-site")).toBe(true);
    expect(paths(job("deploy-public.yml", "lighthouse"), /runner\.temp|RUNNER_TEMP/)).toEqual([]);
  });

  test("the deploy job no longer runs it, and still ends with the live size check and then the photo check", () => {
    const steps = job("deploy-public.yml", "deploy").steps ?? [];
    expect(steps.filter(runsLighthouse)).toEqual([]);
    expect(steps.slice(gateStepIndex() + 1).map((step) => step.run?.trim())).toEqual([
      "node packages/checks/src/cli/live-size.ts live-size-artifact/public-site",
      "bun run photo-check",
    ]);
  });

  test("no other job runs it", () => {
    for (const f of FILES) {
      for (const name of Object.keys(f.workflow.jobs)) {
        if ((f.name === "ci.yml" || f.name === "deploy-public.yml") && name === "lighthouse") continue;
        // Shadow speed-check job runs 1-run Lighthouse with no credentials or environment (ADR-0017 amendment).
        if (f.name === "speed-check-shadow.yml" && name === "speed-check-shadow") continue;
        const found = (f.workflow.jobs[name]?.steps ?? []).filter(runsLighthouse);
        expect(found, `${f.name} ${name}`).toEqual([]);
      }
    }
  });

  test("the lighthouse job's 15 minutes cover its setup and the step's own 10", () => {
    const lighthouse = job("deploy-public.yml", "lighthouse") as Job & { "timeout-minutes"?: number };
    // Checkout, Node, Bun and the frozen install: the same five minutes of setup the deploy job allows for. The
    // deploy job's 100 minutes still cover the gate, its setup and both live checks (the timeout test above).
    const setupSeconds = 300;
    const lighthouseSeconds = 10 * 60;
    expect(lighthouse["timeout-minutes"]).toBe(15);
    expect((lighthouse["timeout-minutes"] ?? 0) * 60).toBeGreaterThanOrEqual(setupSeconds + lighthouseSeconds);
  });
});

describe("T10 Dependabot's config is one GitHub accepts, for the two ecosystems from the root (audit S-13)", () => {
  // GitHub rejects the whole file on one unknown key or a wrong value, and then opens no update at all; nothing in
  // CI would show it. So the shape is held here, with only keys from GitHub's version 2 options reference.
  const DEPENDABOT = join(REPO_ROOT, ".github", "dependabot.yml");
  const UPDATE_KEYS = new Set([
    "package-ecosystem",
    "directory",
    "schedule",
    "open-pull-requests-limit",
    "cooldown",
    "groups",
  ]);
  // Moved by hand, each for the reason in docs/deploy.md, "Dependency updates".
  const BY_HAND = ["wrangler", "vite", "@types/bun"];
  const EVERY_LEVEL = ["version-update:semver-major", "version-update:semver-minor", "version-update:semver-patch"];
  const BUN_IGNORE = BY_HAND.map((name) => ({ "dependency-name": name, "update-types": EVERY_LEVEL }));
  const GROUPS: Record<string, unknown> = {
    "github-actions": { actions: { patterns: ["*"] } },
    // ADR-0047: each TypeScript and each Biome upgrade is its own pull request.
    bun: { packages: { patterns: ["*"], "exclude-patterns": ["typescript", "@biomejs/biome"] } },
  };
  const config = (): { version?: unknown; updates?: Record<string, unknown>[] } =>
    parse(readFileSync(DEPENDABOT, "utf8")) as { version?: unknown; updates?: Record<string, unknown>[] };

  test("it parses, is version 2, and has exactly the github-actions and bun updates", () => {
    const parsed = config();
    expect(Object.keys(parsed).sort(byName)).toEqual(["updates", "version"]);
    expect(parsed.version).toBe(2);
    expect((parsed.updates ?? []).map((update) => update["package-ecosystem"])).toEqual(["github-actions", "bun"]);
  });

  test("each update reads the repository root, weekly, with a small pull-request limit and only known keys", () => {
    for (const update of config().updates ?? []) {
      const where = String(update["package-ecosystem"]);
      for (const key of Object.keys(update)) {
        expect(UPDATE_KEYS.has(key) || (where === "bun" && key === "ignore"), `${where} ${key}`).toBe(true);
      }
      // `directories` may not sit beside `directory`, and the Bun workspace is read from its root lockfile.
      expect(update.directory, where).toBe("/");
      expect(update.schedule, where).toStrictEqual({ interval: "weekly", day: "monday" });
      const limit = update["open-pull-requests-limit"];
      expect(Number.isInteger(limit) && (limit as number) >= 1 && (limit as number) <= 5, where).toBe(true);
      // default-days only: GitHub's semver-*-days do not apply to github-actions.
      expect(update.cooldown, where).toStrictEqual({ "default-days": 7 });
      expect(update.groups, where).toStrictEqual(GROUPS[where]);
    }
  });

  test("the Bun update leaves exactly the packages moved by hand alone, and the actions update leaves none", () => {
    const ignored = (config().updates ?? []).map((update) => [update["package-ecosystem"], update.ignore]);
    expect(ignored).toStrictEqual([
      ["github-actions", undefined],
      ["bun", BUN_IGNORE],
    ]);
  });
});

describe("T10 CI chooses the email program from the base commit on a pull request", () => {
  const withCi = 'case "$1" in\n  ci) echo base-scanner; exit 1 ;;\nesac\n';
  const reformatted = withCi.replace("  ci)", "    ci)");
  const submitted = "echo checkout-scanner\n";

  function run(base: string | null, change: boolean, event: "pull_request" | "push" = "pull_request") {
    const repo = scratchRepo("cj-t10-email-policy-");
    try {
      const baseSha = repo.commit(base === null ? { "readme.txt": "base\n" } : { [EMAIL_PROGRAM_PATH]: base }, "base");
      repo.commit(change ? { [EMAIL_PROGRAM_PATH]: submitted } : { "readme.txt": "clean\n" }, "pull request");
      return runStep(emailStep(), repo.root, { EVENT_NAME: event, BASE_SHA: baseSha, RUNNER_TEMP: repo.root });
    } finally {
      repo.cleanup();
    }
  }

  test.each([
    ["with the original CI arm indentation", withCi],
    ["with a reformatted CI arm", reformatted],
  ])("a pull request that changes a base program %s fails for owner review", (_shape, base) => {
    const { status, output } = run(base, true);
    expect(status, output).toBe(1);
    expect(output).toContain("secret scan: email program changed: owner review");
    expect(output).not.toContain("base-scanner");
    expect(output).not.toContain("checkout-scanner");
  });

  test("a pull request that leaves a reformatted program alone runs the base copy", () => {
    const repo = scratchRepo("cj-t10-email-policy-");
    try {
      const baseSha = repo.commit({ [EMAIL_PROGRAM_PATH]: reformatted }, "base");
      repo.commit({ "readme.txt": "clean\n" }, "pull request");
      writeFileSync(join(repo.root, EMAIL_PROGRAM_PATH), submitted);
      const { status, output } = runStep(emailStep(), repo.root, {
        EVENT_NAME: "pull_request",
        BASE_SHA: baseSha,
        RUNNER_TEMP: repo.root,
      });
      expect(status, output).toBe(1);
      expect(output).toContain(`email program from the base commit ${baseSha}`);
      expect(output).toContain("base-scanner");
      expect(output).not.toContain("checkout-scanner");
    } finally {
      repo.cleanup();
    }
  });

  test("a pull request whose base has no email program fails", () => {
    const { status, output } = run(null, true);
    expect(status).toBeGreaterThan(0);
    expect(output).not.toContain("checkout-scanner");
  });

  test("a push runs the checked-out program", () => {
    const { status, output } = run(withCi, true, "push");
    expect(status, output).toBe(0);
    expect(output).toContain("checkout-scanner");
    expect(output).not.toContain("base-scanner");
  });
});

describe("T10 the pre-push hook's email program reads addresses by the email step's rule (pre-push review r1)", () => {
  const alias = at("hello", "carryjournal.com");
  const address = at("synthetic.person", "mail-provider.test");
  const encodedAts = ["%40", "&#64;", "&#x40;", "&#X40;"];
  // A mailbox at an example domain is still refused when its quoted local part contains the public alias.
  const quotedAlias = at(`"x ${alias}"`, "example.org");
  test.each<[string, boolean, ReadonlyArray<Readonly<Record<string, string | Buffer | null>>>]>([
    [
      "noreply and example addresses",
      false,
      [{ "a.txt": `${at("x", "users.noreply.github.com")} ${at("y", "mail.example.org")}\n` }],
    ],
    ["the public contact alias", false, [{ "a.txt": `<a href="mailto:${alias}">${alias}</a>.\n` }]],
    ["a version and an image density suffix", false, [{ "a.txt": "pkg@1.2.3-beta logo@3x.webp\n" }]],
    ["another address at the alias's domain", true, [{ "a.txt": `${at("owner", "carryjournal.com")}\n` }]],
    ["the alias as a prefix of a longer domain", true, [{ "a.txt": `${alias}.mail-provider.org\n` }]],
    ["the alias inside a quoted mailbox", true, [{ "a.txt": `"x ${alias}"@example.org\n` }]],
    ["a non-ASCII character before the alias", true, [{ "a.txt": `\u00e9${alias}\n` }]],
    ["an address in a file name", true, [{ [`to-${address}.txt`]: "clean\n" }]],
    ["an address one commit adds and the next removes", true, [{ "a.txt": `${address}\n` }, { "a.txt": "clean\n" }]],
    ["an address in an image's metadata", true, [{ "photo.png": syntheticPng(address) }]],
    ["an address in bun.lock's content", false, [{ "bun.lock": `${address}\n` }]],
    ...["@", ...encodedAts].map((separator): [string, boolean, Record<string, string | Buffer>[]] => [
      `an encoding-shaped local part before ${separator}`,
      true,
      [{ "a.txt": ["x%40hello", "carryjournal.com"].join(separator) }],
    ]),
    ...encodedAts.flatMap((encodedAt): [string, boolean, Record<string, string | Buffer>[]][] => [
      [
        `a plain address with ${encodedAt} in file contents`,
        true,
        [{ "a.txt": alias.toUpperCase().replace("@", encodedAt) }],
      ],
      [
        `a plain address with ${encodedAt} in a file name`,
        true,
        [{ [`to-${alias.toUpperCase().replace("@", encodedAt)}.txt`]: "clean\n" }],
      ],
      [
        `an example address with ${encodedAt} in a file name`,
        false,
        [{ [`${["someone", "example.org"].join(encodedAt)}`]: "clean\n" }],
      ],
      [
        `the alias inside a quoted mailbox with ${encodedAt}`,
        true,
        [{ "a.txt": quotedAlias.replaceAll("@", encodedAt) }],
      ],
      [
        `example addresses and the public alias with ${encodedAt}`,
        false,
        [
          {
            "a.txt": [at("x", "example.com"), at("y", "EXAMPLE.ORG"), at("z", "mail.example.net"), alias]
              .map((mailbox) => mailbox.replace("@", encodedAt))
              .join("\n"),
          },
        ],
      ],
    ]),
    ["an encoded @ in image metadata", true, [{ "a.png": syntheticPng(quotedAlias.replaceAll("@", "%40")) }]],
  ])("agrees with the step on %s (refused: %s)", (_shape, refused, commits) => {
    const repo = scratchRepo("cj-t10-program-");
    try {
      const base = repo.commit(
        { "readme.txt": "base\n", [EMAIL_PROGRAM_PATH]: readFileSync(EMAIL_PROGRAM, "utf8") },
        "base",
      );
      for (const [i, files] of commits.entries()) {
        for (const [name, content] of Object.entries(files)) {
          if (content === null) repo.git("rm", "-q", "--", name);
          else {
            writeFileSync(join(repo.root, name), content);
            repo.git("add", "--", name);
          }
        }
        repo.git("commit", "-q", "-m", `pull request ${i}`);
      }
      const head = repo.git("rev-parse", "HEAD");
      const step = runEmailStep(repo.root, "pull_request", base);
      const program = spawnSync(
        "bash",
        ["--noprofile", "--norc", "-eo", "pipefail", EMAIL_PROGRAM, "blobs", head, base],
        {
          cwd: repo.root,
          encoding: "utf8",
          env: { PATH: process.env.PATH ?? "", HOME: repo.root, GIT_CONFIG_NOSYSTEM: "1" },
        },
      );
      expect(step.status, step.output).toBe(refused ? 1 : 0);
      expect(program.status, `${program.stdout}${program.stderr}`).toBe(step.status);
      expect(`${program.stdout}${program.stderr}`).not.toContain(address);
    } finally {
      repo.cleanup();
    }
  });
});

describe("T10 the unit-test legs install the secret scan's gitleaks before the tests (pre-push review r1)", () => {
  test("one pinned release and checksum, set once for the whole workflow", () => {
    const ci = file("ci.yml");
    expect(String(ci.workflow.env?.GITLEAKS_VERSION)).toMatch(/^\d+\.\d+\.\d+$/);
    expect(String(ci.workflow.env?.GITLEAKS_SHA256)).toMatch(/^[0-9a-f]{64}$/);
    expect(ci.text.match(/GITLEAKS_VERSION:/g)).toHaveLength(1);
    expect(ci.text.match(/GITLEAKS_SHA256:/g)).toHaveLength(1);
  });

  test("the unit-tests job downloads it over HTTPS, checks its SHA-256 and puts it on PATH before its tests", () => {
    const steps = job("ci.yml", "unit-tests").steps ?? [];
    const install = steps.findIndex((step) => /\bgitleaks\b/.test(step.run ?? ""));
    const tests = steps.findIndex((step) => step.run?.trim() === LEG_TESTS);
    expect(install).toBeGreaterThanOrEqual(0);
    expect(install).toBeLessThan(tests);
    expect(steps.filter((step) => /\bgitleaks\b/.test(step.run ?? ""))).toHaveLength(1);
    const run = steps[install]?.run ?? "";
    expect(run).toMatch(/^set -euo pipefail$/m);
    const download = "curl -fsSL --proto '=https'";
    const release = `https://github.com/gitleaks/gitleaks/releases/download/v\${GITLEAKS_VERSION}/\${archive}`;
    const archive = `archive="gitleaks_\${GITLEAKS_VERSION}_linux_x64.tar.gz"`;
    const scan = (job("ci.yml", "secret-scan").steps ?? []).find((step) => step.name?.startsWith("Install gitleaks"));
    for (const part of [download, release, archive, `echo "\${GITLEAKS_SHA256}  `, "| sha256sum --check --strict"]) {
      expect(run, part).toContain(part);
      expect(scan?.run ?? "", part).toContain(part);
    }
    // Extracted only after the checksum check passed (set -e), and put on PATH for the steps after this one.
    expect(run.indexOf("sha256sum")).toBeLessThan(run.indexOf("tar -xzf"));
    expect(run).toContain('echo "$HOME/gitleaks" >> "$GITHUB_PATH"');
  });

  // A stalled or oversized download must fail the step quickly, not hold the job until its timeout or fill the disk
  // before the checksum check can reject it (pre-push review r2, security-sol P2).
  test("both downloads fail on an HTTP error and are bounded in time, size and retries", () => {
    const installs = ["unit-tests", "secret-scan"].map(
      (name) => (job("ci.yml", name).steps ?? []).find((step) => step.name?.startsWith("Install gitleaks"))?.run ?? "",
    );
    for (const run of installs) {
      const curl = /^\s*curl\b[^\n]*(?:\\\n[^\n]*)*/m.exec(run)?.[0] ?? "";
      expect(curl).toMatch(/ (?:--fail|-[A-Za-z]*f[A-Za-z]*)\b/);
      expect(curl).toMatch(/ --connect-timeout [1-9]\d?\b/);
      expect(curl).toMatch(/ --max-time [1-9]\d{0,2}\b/);
      expect(curl).toMatch(/ --max-filesize [1-9]\d{6,7}\b/);
      expect(curl).toMatch(/ --retry [1-5]\b/);
      expect(curl).not.toMatch(/--retry-all-errors/);
    }
  });
});

/** What each unit-test leg runs: its one workspace's tests, with CI's per-test timeout policy (task 86). */
const LEG_TESTS = 'bun run --cwd "$WORKSPACE" test --testTimeout=15000';

/** script contract's permissions: read-only, plus reading this run's jobs (task 86 r2). */
const CONTRACT_PERMISSIONS = { contents: "read", actions: "read" };

/**
 * The ci.yml jobs script contract deliberately does not need: itself, data validator and secret scan (required checks
 * of their own) and dependency audit (advisory by design, independent review r2, C2-3). Every other job must be in
 * its needs (task 89), so a new job cannot escape the required check.
 */
const NOT_AGGREGATED = new Set(["script-contract", "data", "secret-scan", "dependency-audit"]);

/** The jobs in `jobs` that are neither in `needs` nor deliberately left out of it, sorted. */
function unaggregated(jobs: Record<string, Job>, needs: Job["needs"]): string[] {
  const needed = new Set([needs ?? []].flat().map(String));
  return Object.keys(jobs)
    .filter((id) => !NOT_AGGREGATED.has(id) && !needed.has(id))
    .sort(byName);
}

/** The one leg that installs gitleaks: only packages/checks' pre-push tests run it (task 86 r2). */
const GITLEAKS_LEG = "matrix.workspace == 'packages/checks'";

/** The gitleaks install's script in the packages/checks leg, as the workflow writes it. */
const LEG_GITLEAKS_RUN = [
  "set -euo pipefail",
  `archive="gitleaks_\${GITLEAKS_VERSION}_linux_x64.tar.gz"`,
  'mkdir "$HOME/gitleaks"',
  "# Bounded, so a stalled or oversized download fails the step rather than holding the job or filling the disk.",
  "curl -fsSL --proto '=https' --connect-timeout 20 --max-time 120 --max-filesize 52428800 --retry 3 \\",
  `  -o "$HOME/gitleaks/$archive" "https://github.com/gitleaks/gitleaks/releases/download/v\${GITLEAKS_VERSION}/\${archive}"`,
  `echo "\${GITLEAKS_SHA256}  $HOME/gitleaks/$archive" | sha256sum --check --strict`,
  'tar -xzf "$HOME/gitleaks/$archive" -C "$HOME/gitleaks" gitleaks',
  'echo "$HOME/gitleaks" >> "$GITHUB_PATH"',
].join("\n");

interface StepShape {
  name?: string;
  uses?: string;
  if?: string;
  run?: string;
  env?: Record<string, unknown>;
}

/**
 * The unit-tests job's steps, exactly (task 86 r3). An allow-list, not a list of refused spellings: any step added,
 * removed or changed fails, however it names the tests it runs.
 */
const UNIT_TESTS_STEPS: StepShape[] = [
  { uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1" },
  { uses: "actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1" },
  { uses: "oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6" },
  { name: "Install (frozen lockfile, no package scripts)", run: "bun install --frozen-lockfile --ignore-scripts" },
  { name: "Install gitleaks (pinned release, checksum verified)", if: GITLEAKS_LEG, run: LEG_GITLEAKS_RUN },
  {
    name: "Unit and contract tests (15 s per-test timeout)",
    run: LEG_TESTS,
    env: { WORKSPACE: expr("matrix.workspace") },
  },
];

/** A step reduced to what UNIT_TESTS_STEPS compares, with each script's surrounding whitespace dropped. */
function stepShape(step: Step): StepShape {
  return Object.fromEntries(
    Object.entries({ name: step.name, uses: step.uses, if: step.if, run: step.run?.trim(), env: step.env }).filter(
      ([, value]) => value !== undefined,
    ),
  );
}

/** A matrix leg's step list matches the allow-list exactly. */
function unitTestStepsAllowed(steps: readonly Step[]): boolean {
  return JSON.stringify(steps.map(stepShape)) === JSON.stringify(UNIT_TESTS_STEPS);
}

/**
 * Every other job's command lines that start bun, bunx, node, npx or vitest, exactly (task 86 r3): the same allow-list
 * for the jobs the earlier refused-spellings guard read, so a test run added to any of them fails however spelt.
 */
const COMMAND_LINES: Record<string, string[]> = {
  "ci.yml static-checks": ["bun install --frozen-lockfile --ignore-scripts", "bun run typecheck", "bun run lint"],
  "ci.yml build": [
    "bun install --frozen-lockfile --ignore-scripts",
    "bun run build",
    "bun run wall",
    "bun run size",
    "bun run copy-check",
    "node packages/deploy/src/bin.ts check apps/web/dist/client",
    "bun run photo-check",
  ],
  "ci.yml browser-tests": [
    "bun install --frozen-lockfile --ignore-scripts",
    "bun run build",
    "node packages/deploy/src/bin.ts check apps/web/dist/client",
    "bun x playwright install --with-deps chromium",
    'bun run test:e2e --shard="$SHARD"',
  ],
  "ci.yml lighthouse": [
    "bun install --frozen-lockfile --ignore-scripts",
    "bun run build",
    "fp=$(node packages/checks/src/cli/site-fingerprint.ts)",
    "bun install --frozen-lockfile --ignore-scripts",
    "bun run build",
    "node packages/deploy/src/bin.ts check apps/web/dist/client",
    "bun x playwright install --with-deps chromium",
    "bun run lighthouse --warn-speed-budgets main",
    'bun run lighthouse --base-site "$base_file" --base-root "$BASE_DIR"',
    "bun run lighthouse",
  ],
  "ci.yml script-contract": [
    'gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/attempts/$GITHUB_RUN_ATTEMPT/jobs?per_page=100" | node -e "$CHECK_LEGS"',
  ],
  "ci.yml dependency-audit": ["bun install --frozen-lockfile --ignore-scripts", "bun audit"],
  "ci.yml data": [],
  "ci.yml secret-scan": [],
  "dependency-audit.yml dependency-audit": ["bun install --frozen-lockfile --ignore-scripts", "bun audit"],
  "deploy-public.yml build": [
    "bun install --frozen-lockfile --ignore-scripts",
    "bun run build",
    "node packages/deploy/src/bin.ts check apps/web/dist/public-site",
  ],
  "deploy-public.yml deploy": [
    "bun install --frozen-lockfile --ignore-scripts",
    GATE_COMPARE,
    `node packages/deploy/src/bin.ts deploy "${expr("runner.temp")}/public-site"`,
    "node packages/checks/src/cli/live-size.ts live-size-artifact/public-site",
    "bun run photo-check",
  ],
  "deploy-public.yml lighthouse": [
    "bun install --frozen-lockfile --ignore-scripts",
    "bun run lighthouse --warn-speed-budgets live --base-url https://carryjournal.com --built lighthouse-artifact/public-site",
  ],
  "deploy-public.yml overtaken": [CHECK_OVERTAKEN],
  "deploy-public.yml triggers": [
    "bun install --frozen-lockfile --ignore-scripts",
    `node packages/deploy/src/bin.ts triggers "${expr("runner.temp")}/public-site"`,
  ],
  "speed-check-shadow.yml speed-check-shadow": [
    "bun install --frozen-lockfile --ignore-scripts",
    "bun run build",
    "node packages/deploy/src/bin.ts check apps/web/dist/client",
    "bun x playwright install --with-deps chromium",
    "bun run speed-check --warn-only --with-lighthouse --artifact-out apps/web/dist/speed-check-shadow.json",
  ],
};

/** The lines of `steps`' scripts that start one of the JavaScript tools, trimmed. */
function commandLines(steps: readonly Step[]): string[] {
  return steps
    .flatMap((step) => (step.run ?? "").split("\n"))
    .map((line) => line.trim())
    .filter((line) => /(?:^|[\s;&|(`])(?:bun|bunx|node|npx|vitest)\s/.test(line));
}

/** Workspace folders, relative to the root, whose package.json has a test script, from the root's workspace globs. */
function workspacesWithTests(): string[] {
  const root = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as { workspaces?: string[] };
  return (root.workspaces ?? []).flatMap((glob) => {
    // Every glob is "<folder>/*"; another shape would need its own reading, so it fails here rather than be skipped.
    const parent = /^([\w.-]+)\/\*$/.exec(glob)?.[1];
    if (parent === undefined) throw new Error(`unexpected workspace glob ${glob}`);
    return readdirSync(join(REPO_ROOT, parent), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(REPO_ROOT, parent, entry.name, "package.json")))
      .map((entry) => `${parent}/${entry.name}`)
      .filter((dir) => {
        const pkg = JSON.parse(readFileSync(join(REPO_ROOT, dir, "package.json"), "utf8")) as {
          scripts?: Record<string, string>;
        };
        return typeof pkg.scripts?.test === "string";
      });
  });
}

interface LegJob {
  name: string;
  conclusion: string | null;
}

/** The shards the browser-tests matrix lists. */
function shards(): string[] {
  const listed = job("ci.yml", "browser-tests").strategy?.matrix?.shard;
  return Array.isArray(listed) ? listed.map(String) : [];
}

/** The jobs script contract needs that have no matrix, by the name the jobs API lists them under. */
const SINGLE_JOBS = ["static checks", "build", "lighthouse"];

/** Every expected job and leg, concluded `success`, as the jobs API lists them. */
function passingLegs(): LegJob[] {
  return [
    ...SINGLE_JOBS,
    ...shards().map((shard) => `browser tests (${shard})`),
    ...workspacesWithTests().map((ws) => `unit tests (${ws})`),
  ].map((name) => ({ name, conclusion: "success" }));
}

/** script contract's `needs` context as `toJSON(needs)` writes it, every needed job with `result`. */
function needsJson(result: (id: string) => string = () => "success"): string {
  const ids = [job("ci.yml", "script-contract").needs].flat().map(String);
  return JSON.stringify(Object.fromEntries(ids.map((id) => [id, { result: result(id), outputs: {} }])));
}

/**
 * Runs script contract's step with a stub `gh` that records its arguments and prints `pages` as `gh api --paginate
 * --slurp` does (one JSON array of the pages), or fails when `pages` is undefined. The stub reads its fixture paths
 * from the environment, so a temp path is never Bash source. PATH holds the stub, `node` and /bin only: no jq.
 */
function runContract(
  pages: { jobs: LegJob[] }[] | undefined,
  env: Readonly<Record<string, string>> = {},
  prefix = "cj-t10-contract-",
): { status: number; output: string; args: string; jqOnPath: boolean } {
  const step = job("ci.yml", "script-contract").steps?.[0] ?? {};
  const dir = tempDir(prefix);
  try {
    const bin = join(dir.root, "bin");
    mkdirSync(bin);
    const pagesFile = join(dir.root, "pages.json");
    const argsFile = join(dir.root, "args");
    writeFileSync(pagesFile, pages === undefined ? "" : JSON.stringify(pages));
    writeFileSync(
      join(bin, "gh"),
      [
        "#!/bin/bash",
        'printf \'%s\\n\' "$*" > "$STUB_ARGS"',
        'if [ -n "$STUB_FAIL" ]; then echo "gh: Not Found (HTTP 404)" >&2; exit 1; fi',
        'cat "$STUB_PAGES"',
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    symlinkSync(process.execPath, join(bin, "node"));
    // Only the system commands the step and the stub run, never a system folder: on Ubuntu runners /bin is
    // /usr/bin, which holds jq, so "/bin" on PATH did not prove the step works without jq.
    const sys = join(dir.root, "sys");
    mkdirSync(sys);
    for (const tool of ["bash", "cat"]) symlinkSync(`/bin/${tool}`, join(sys, tool));
    const path = `${bin}:${sys}`;
    const jqOnPath = spawnSync("bash", ["-c", "command -v jq"], { env: { PATH: path } }).status === 0;
    const stepEnv = (step.env ?? {}) as Record<string, string | undefined>;
    const result = runStep(
      step,
      dir.root,
      {
        NEEDS: needsJson(),
        JOBS: stepEnv.JOBS ?? "",
        WORKSPACES: stepEnv.WORKSPACES ?? "",
        SHARDS: stepEnv.SHARDS ?? "",
        CHECK_LEGS: stepEnv.CHECK_LEGS ?? "",
        GH_TOKEN: "test-token",
        GITHUB_REPOSITORY: "owner/repo",
        GITHUB_RUN_ID: "42",
        GITHUB_RUN_ATTEMPT: "2",
        STUB_PAGES: pagesFile,
        STUB_ARGS: argsFile,
        ...(pages === undefined ? { STUB_FAIL: "1" } : {}),
        ...env,
      },
      path,
    );
    const args = existsSync(argsFile) ? readFileSync(argsFile, "utf8").trim() : "";
    return { ...result, args, jqOnPath };
  } finally {
    dir.cleanup();
  }
}

// Five workspaces' Vitest processes started at once on one 4-vCPU runner, each with its own pool, made the heaviest
// tests miss the 5 s timeout: 15 of 42 failed CI attempts from 2 to 5 Dec 2026 (task 86). These hold the fix: one
// workspace per runner, all legs at once, and one required check over them.
describe("T10 CI runs each workspace's unit tests on a runner of its own, under one required check (task 86)", () => {
  test("the unit-tests job's steps are exactly the allow-list, the leg command the only one that runs tests", () => {
    const steps = job("ci.yml", "unit-tests").steps ?? [];
    expect(steps.map(stepShape)).toStrictEqual(UNIT_TESTS_STEPS);
    expect(unitTestStepsAllowed(steps)).toBe(true);
  });

  test.each([
    ["an extra quoted root test run", (steps: Step[]) => [...steps, { name: "More tests", run: 'bun run "test"' }]],
    [
      "a changed leg command",
      (steps: Step[]) => steps.map((s) => (s.run === LEG_TESTS ? { ...s, run: "bun run test" } : s)),
    ],
    ["a dropped step", (steps: Step[]) => steps.slice(1)],
    [
      "a condition added to the leg command",
      (steps: Step[]) => steps.map((s) => (s.run === LEG_TESTS ? { ...s, if: "false" } : s)),
    ],
  ])("the unit-tests allow-list refuses %s", (_, change) => {
    expect(unitTestStepsAllowed(change(job("ci.yml", "unit-tests").steps ?? []))).toBe(false);
  });

  test("every other job's bun, node and vitest command lines are exactly the allow-list", () => {
    const seen: Record<string, string[]> = {};
    for (const f of FILES) {
      for (const [name, body] of Object.entries(f.workflow.jobs)) {
        if (f.name === "ci.yml" && name === "unit-tests") continue;
        seen[`${f.name} ${name}`] = commandLines(body.steps ?? []);
      }
    }
    expect(seen).toStrictEqual(COMMAND_LINES);
  });

  test("the command-line allow-list sees an extra quoted root test run in another job", () => {
    for (const name of ["static-checks", "build", "browser-tests", "lighthouse"]) {
      const steps = [...(job("ci.yml", name).steps ?? []), { run: 'bun run "test"' }];
      expect(COMMAND_LINES[`ci.yml ${name}`], name).toBeDefined();
      expect(commandLines(steps), name).not.toStrictEqual(COMMAND_LINES[`ci.yml ${name}`]);
    }
  });

  test("the legs, and script contract's list of them, are exactly the workspaces with a test script", () => {
    const legs = job("ci.yml", "unit-tests").strategy?.matrix?.workspace;
    expect(Array.isArray(legs)).toBe(true);
    const expected = workspacesWithTests().sort(byName);
    expect(expected.length).toBeGreaterThan(0);
    expect([...(legs as string[])].sort(byName)).toEqual(expected);
    const listed = String(job("ci.yml", "script-contract").steps?.[0]?.env?.WORKSPACES ?? "");
    expect(listed.split(" ")).toEqual(legs);
  });

  test("each leg runs its one workspace's tests with the CI timeout policy, and every leg reports", () => {
    const unit = job("ci.yml", "unit-tests");
    expect(unit.strategy?.["fail-fast"]).toBe(false);
    expect(Object.keys(unit.strategy?.matrix ?? {})).toEqual(["workspace"]);
    const tests = (unit.steps ?? []).filter((step) => (step.run ?? "").trim() === LEG_TESTS);
    expect(tests).toHaveLength(1);
    expect(tests[0]?.env).toStrictEqual({ WORKSPACE: expr("matrix.workspace") });
    expect(tests[0]?.if).toBeUndefined();
  });

  test("only the packages/checks leg installs gitleaks, before its tests", () => {
    const steps = job("ci.yml", "unit-tests").steps ?? [];
    const installs = steps.filter((step) => step.name?.startsWith("Install gitleaks"));
    expect(installs).toHaveLength(1);
    expect(installs[0]?.if).toBe(GITLEAKS_LEG);
    expect(job("ci.yml", "unit-tests").strategy?.matrix?.workspace).toContain("packages/checks");
    // Its pre-push tests fail, never skip, without the binary (packages/checks/test/pre-push.test.ts).
    const prePush = readFileSync(join(REPO_ROOT, "packages/checks/test/pre-push.test.ts"), "utf8");
    expect(prePush).toContain('test("gitleaks is installed, so the push tests run"');
    expect(prePush).not.toMatch(/\b(?:test|it|describe)\.(?:skip|skipIf|runIf|todo)\b/);
  });

  test("script contract is one job that needs every other ci.yml job that is not a check of its own, whatever they did", () => {
    const { jobs } = file("ci.yml").workflow;
    const named = Object.entries(jobs).filter(([, body]) => body.name === "script contract");
    expect(named.map(([key]) => key)).toEqual(["script-contract"]);
    const aggregate = job("ci.yml", "script-contract");
    const legs = Object.keys(jobs).filter((key) => !NOT_AGGREGATED.has(key));
    expect([aggregate.needs].flat().map(String).sort(byName)).toEqual(legs.sort(byName));
    expect(legs).toEqual(
      expect.arrayContaining(["static-checks", "build", "browser-tests", "lighthouse", "unit-tests"]),
    );
    expect(unaggregated(jobs, aggregate.needs)).toEqual([]);
    // A required check that is skipped counts as passed, so it must run when a leg failed or was skipped.
    expect(aggregate.if).toBe("always()");
  });

  test("a job added to ci.yml and left out of script contract's needs is caught", () => {
    const { jobs } = file("ci.yml").workflow;
    const added = { ...jobs, "new-check": { name: "new check", "runs-on": "ubuntu-24.04" } as Job };
    expect(unaggregated(added, job("ci.yml", "script-contract").needs)).toEqual(["new-check"]);
  });

  test("script contract reads every job it needs from the jobs API, under the name that job runs as", () => {
    const env = job("ci.yml", "script-contract").steps?.[0]?.env ?? {};
    const listed = String(env.JOBS ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "");
    const matrixEnv: Record<string, string> = { "unit-tests": "WORKSPACES", "browser-tests": "SHARDS" };
    const singles: string[] = [];
    for (const id of [job("ci.yml", "script-contract").needs].flat().map(String)) {
      const body = job("ci.yml", id) as Job & { name?: string };
      const keys = Object.keys(body.strategy?.matrix ?? {});
      if (keys.length === 0) {
        singles.push(String(body.name));
        continue;
      }
      // A matrix job: its legs are "<prefix> (<value>)", and script contract lists the same values.
      expect(keys, id).toHaveLength(1);
      const key = keys[0] as string;
      expect(matrixEnv[id], id).toBeDefined();
      const prefix = id === "unit-tests" ? "unit tests" : "browser tests";
      expect(body.name, id).toBe(`${prefix} (${expr(`matrix.${key}`)})`);
      expect(String(env[matrixEnv[id] as string] ?? "").split(" "), id).toEqual(body.strategy?.matrix?.[key]);
    }
    expect(listed.sort(byName)).toEqual(singles.sort(byName));
    expect(SINGLE_JOBS.toSorted(byName)).toEqual(singles);
  });

  test("script contract alone may read the run's jobs, with the token in its one step and nothing else run there", () => {
    const aggregate = job("ci.yml", "script-contract");
    expect(aggregate.permissions).toStrictEqual(CONTRACT_PERMISSIONS);
    for (const [name, body] of Object.entries(file("ci.yml").workflow.jobs)) {
      if (name !== "script-contract") expect(body.permissions, name).toStrictEqual(READ_ONLY);
    }
    const steps = aggregate.steps ?? [];
    expect(steps).toHaveLength(1);
    expect(steps[0]?.uses).toBeUndefined();
    expect(steps[0]?.shell).toBe("bash");
    expect(Object.keys(steps[0]?.env ?? {}).sort(byName)).toEqual([
      "CHECK_LEGS",
      "GH_TOKEN",
      "JOBS",
      "NEEDS",
      "SHARDS",
      "WORKSPACES",
    ]);
    expect(steps[0]?.env?.GH_TOKEN).toBe(expr("github.token"));
    // Every needed job's result, so a job added to needs is checked without another line here.
    expect(steps[0]?.env?.NEEDS).toBe(expr("toJSON(needs)"));
    expect(file("ci.yml").text.match(/github\.token/g)).toHaveLength(1);
  });

  test("script contract passes when every job it needs and every leg passed, reading this run attempt's jobs", () => {
    const result = runContract([{ jobs: passingLegs() }]);
    expect(result.status, result.output).toBe(0);
    expect(result.args).toBe("api --paginate --slurp repos/owner/repo/actions/runs/42/attempts/2/jobs?per_page=100");
  });

  test("script contract reads legs spread over several pages", () => {
    const legs = passingLegs();
    const result = runContract([
      { jobs: legs.slice(0, 2) },
      { jobs: [{ name: "script contract", conclusion: null }, ...legs.slice(2)] },
    ]);
    expect(result.status, result.output).toBe(0);
  });

  test.each(["failure", "cancelled", "skipped", ""])(
    "script contract fails when any one job it needs has the result %j, every job and leg listed as passing",
    (result) => {
      const ids = [job("ci.yml", "script-contract").needs].flat().map(String);
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        const run = runContract([{ jobs: passingLegs() }], {
          NEEDS: needsJson((other) => (other === id ? result : "success")),
        });
        expect(run.status, `${id}: ${run.output}`).toBe(1);
        // The problem line, not the result line the step prints for every needed job.
        expect(run.output, id).toContain(`script contract: ${id}: ${result || "no result"}`);
        for (const other of ids.filter((x) => x !== id)) {
          expect(run.output, `${id} blamed ${other}`).not.toMatch(new RegExp(`script contract: ${other}: `));
        }
      }
    },
  );

  test.each(["", "{}", "null", "not json", '{"build":null}'])(
    "script contract fails when the needed jobs' results read %j",
    (needs) => {
      const run = runContract([{ jobs: passingLegs() }], { NEEDS: needs });
      expect(run.status, run.output).toBe(1);
    },
  );

  test.each(["cancelled", "failure", "skipped", null])(
    "script contract fails when any one job or leg concluded %j, though every needs result says success",
    (conclusion) => {
      for (const { name } of passingLegs()) {
        const legs = passingLegs().map((leg) => (leg.name === name ? { ...leg, conclusion } : leg));
        const result = runContract([{ jobs: legs }]);
        expect(result.status, `${name}: ${result.output}`).toBe(1);
        expect(result.output, name).toContain(name);
      }
    },
  );

  test("script contract fails when any one job or leg is missing", () => {
    for (const { name } of passingLegs()) {
      const legs = passingLegs().filter((leg) => leg.name !== name);
      const result = runContract([{ jobs: legs }]);
      expect(result.status, `${name}: ${result.output}`).toBe(1);
      expect(result.output, name).toContain(`${name}: missing`);
    }
  });

  test("script contract fails on a job or leg listed twice, or a leg it does not expect", () => {
    const legs = passingLegs();
    for (const leg of legs) {
      const twice = runContract([{ jobs: [...legs, leg] }]);
      expect(twice.status, `${leg.name}: ${twice.output}`).toBe(1);
      expect(twice.output, leg.name).toContain(`${leg.name}: listed 2 times`);
    }
    for (const name of ["unit tests (packages/extra)", "browser tests (4/4)"]) {
      const extra = runContract([{ jobs: [...legs, { name, conclusion: "success" }] }]);
      expect(extra.status, extra.output).toBe(1);
      expect(extra.output).toContain(`${name}: not an expected leg`);
    }
  });

  test("the browser-tests shards are 1/n to n/n, each once, so together they run the whole suite", () => {
    const listed = shards();
    expect(listed.length).toBeGreaterThan(0);
    expect(listed).toEqual(listed.map((_, i) => `${i + 1}/${listed.length}`));
    const browser = job("ci.yml", "browser-tests");
    expect(browser.strategy?.["fail-fast"]).toBe(false);
    expect(Object.keys(browser.strategy?.matrix ?? {})).toEqual(["shard"]);
  });

  test("script contract runs with no jq on PATH", () => {
    const result = runContract([{ jobs: passingLegs() }]);
    expect(result.jqOnPath).toBe(false);
    expect(result.status, result.output).toBe(0);
    expect(result.output).not.toMatch(/jq/);
  });

  test("script contract's stub reads a temp path holding a dollar sign as written", () => {
    const result = runContract([{ jobs: passingLegs() }], {}, "cj-t10-contract-cost$center-");
    expect(result.status, result.output).toBe(0);
  });

  test("script contract fails when the jobs cannot be read, when none are listed, or when it expects no leg", () => {
    expect(runContract(undefined).status).toBe(1);
    expect(runContract([]).status).toBe(1);
    expect(runContract([{ jobs: [] }]).status).toBe(1);
    expect(runContract([{ jobs: [] }], { WORKSPACES: "" }).status).toBe(1);
    expect(runContract([{ jobs: passingLegs() }], { CHECK_LEGS: "" }).status).toBe(1);
    // Each list empty on its own, with every job listed as passing.
    for (const list of ["JOBS", "WORKSPACES", "SHARDS"]) {
      const result = runContract([{ jobs: passingLegs() }], { [list]: "" });
      expect(result.status, `${list}: ${result.output}`).toBe(1);
    }
  });
});

// The browser tests and Lighthouse used to share one job with the build; split, each builds the site and runs the
// gate's check on it before testing it, so every job tests exactly what it built and checked, and nothing passes
// between jobs (task 89 round 3: an artifact cost a public download and a gap between the check and the upload).
describe("T10 ci.yml's browser tests and Lighthouse build and check the site they test, with no artifact (task 89)", () => {
  const SETUP = [
    "actions/checkout",
    "actions/setup-node",
    "oven-sh/setup-bun",
    "bun install --frozen-lockfile --ignore-scripts",
  ];
  const BUILD_AND_CHECK = ["bun run build", "node packages/deploy/src/bin.ts check apps/web/dist/client"];
  const CHROMIUM =
    "sudo rm -f /etc/apt/sources.list.d/microsoft-prod.list\nbun x playwright install --with-deps chromium";
  const shape = (steps: readonly Step[]): (string | undefined)[] =>
    steps.map((s) => s.uses?.replace(/@[0-9a-f]{40}$/, "") ?? s.run?.trim());

  test("no ci.yml job uploads or downloads an artifact", () => {
    const steps = allSteps().filter((s) => s.file === "ci.yml");
    expect(steps.length).toBeGreaterThan(0);
    for (const { job: name, step } of steps) {
      expect(step.uses ?? "", name).not.toMatch(/^actions\/(?:upload|download)-artifact@/);
    }
    expect(file("ci.yml").text).not.toMatch(/upload-artifact|download-artifact/);
  });

  test("the static checks job type-checks and lints, and nothing else", () => {
    expect(shape(job("ci.yml", "static-checks").steps ?? [])).toEqual([...SETUP, "bun run typecheck", "bun run lint"]);
    expect(job("ci.yml", "static-checks").needs).toBeUndefined();
  });

  test("the build job keeps every build check and uploads nothing", () => {
    expect(shape(job("ci.yml", "build").steps ?? [])).toEqual([
      ...SETUP,
      "bun run build",
      "bun run wall",
      "bun run size",
      "bun run copy-check",
      "node packages/deploy/src/bin.ts check apps/web/dist/client",
      photoStep("ci.yml", "build").run?.trim(),
    ]);
    expect(job("ci.yml", "build").needs).toBeUndefined();
  });

  test("the browser-tests job builds, runs the gate's check, then tests what it built, waiting for no other job", () => {
    const body = job("ci.yml", "browser-tests");
    expect(body.needs).toBeUndefined();
    const steps = body.steps ?? [];
    expect(shape(steps)).toEqual([...SETUP, ...BUILD_AND_CHECK, CHROMIUM, 'bun run test:e2e --shard="$SHARD"']);
    for (const step of steps) {
      expect(step.if, `browser-tests ${step.name ?? step.uses ?? ""}`).toBeUndefined();
    }
    expect(steps[0]?.with?.["persist-credentials"]).toBe(false);
  });

  test("the lighthouse job records the base build before installing PR code, builds and gate-checks the PR site, then tests what it built", () => {
    const body = job("ci.yml", "lighthouse");
    expect(body.needs).toBeUndefined();
    const steps = body.steps ?? [];
    expect(steps.map((s) => s.uses?.replace(/@[0-9a-f]{40}$/, "") ?? s.id ?? s.run?.trim())).toEqual([
      "actions/checkout",
      "actions/setup-node",
      "oven-sh/setup-bun",
      "base-install",
      "base-fingerprint",
      "bun install --frozen-lockfile --ignore-scripts",
      ...BUILD_AND_CHECK,
      CHROMIUM,
      [
        "set -euo pipefail",
        `if [ "\${EVENT_NAME:-}" = push ] && [ "\${REF:-}" = refs/heads/main ]; then`,
        '  echo "lighthouse: push to main; the two speed budgets will warn"',
        "  bun run lighthouse --warn-speed-budgets main",
        `elif [ "\${EVENT_NAME:-}" = pull_request ] && [ -n "\${BASE_SITE:-}" ]; then`,
        "  base_file=$(mktemp)",
        `  trap 'rm -f "$base_file"' EXIT`,
        `  printf '%s\\n' "$BASE_SITE" > "$base_file"`,
        '  bun run lighthouse --base-site "$base_file" --base-root "$BASE_DIR"',
        "else",
        `  if [ "\${EVENT_NAME:-}" = pull_request ]; then`,
        `    echo "lighthouse: base could not be compared (\${BASE_REASON:-missing or empty base build list}); the two speed budgets will fail as today"`,
        "  else",
        `    echo "lighthouse: event \${EVENT_NAME:-unset} on \${REF:-unset}; the two speed budgets will fail as today"`,
        "  fi",
        "  bun run lighthouse",
        "fi",
      ].join("\n"),
      "base-cleanup",
    ]);
    for (const step of steps) {
      if (step.id === "base-cleanup") {
        expect(step.if, "lighthouse base-cleanup").toBe("always()");
      } else {
        expect(step.if, `lighthouse ${step.name ?? step.uses ?? ""}`).toBeUndefined();
      }
    }
    expect(steps[0]?.with?.["persist-credentials"]).toBe(false);
  });

  test("each browser-tests shard passes its shard to the end-to-end gate as data", () => {
    const steps = job("ci.yml", "browser-tests").steps ?? [];
    const tests = steps[steps.length - 1];
    // The shard reaches the shell as data, never as workflow-expression text inside the script.
    expect(tests?.env).toStrictEqual({ SHARD: expr("matrix.shard") });
    expect(tests?.run ?? "").not.toMatch(/\$\{\{/);
  });

  test("nothing under apps/web/dist is tracked, so each job's build is the only build it tests", () => {
    const tracked = spawnSync("git", ["ls-files", "--", "apps/web/dist"], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(tracked.status).toBe(0);
    expect(tracked.stdout).toBe("");
  });
});

describe("T10 ci.yml's lighthouse job enforces the loaded-files page rule (ADR-0017 amendment)", () => {
  const lhSteps = (): Step[] => job("ci.yml", "lighthouse").steps ?? [];
  const byId = (id: string): Step => {
    const found = lhSteps().filter((step) => step.id === id);
    expect(found, `step id ${id}`).toHaveLength(1);
    return found[0] as Step;
  };
  const lhStep = (): Step => lhSteps().find((step) => /\blighthouse\b/.test(step.run ?? "")) as Step;

  /** Parses `key=value` lines written to a mock GITHUB_OUTPUT file. */
  function readOutputs(path: string): Record<string, string | undefined> {
    if (!existsSync(path)) return {};
    const out: Record<string, string | undefined> = {};
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const idx = line.indexOf("=");
      if (idx > 0) out[line.slice(0, idx)] = line.slice(idx + 1);
    }
    return out;
  }

  /**
   * Builds a tiny stub `bin/` on PATH with `bun` and `node` controlled by environment variables, plus the real `git`,
   * `bash`, `tar`, `mktemp`, `wc`, `tr`, `rm` so the actual workflow steps run unmodified.
   */
  function makeStubBin(root: string): string {
    const bin = join(root, "stub-bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(
      join(bin, "bun"),
      [
        "#!/bin/bash",
        'if [ "$1" = "install" ]; then',
        `  if [ -n "\${STUB_INSTALL_FAIL:-}" ]; then exit 1; fi`,
        "  exit 0",
        "fi",
        'if [ "$1" = "run" ] && [ "$2" = "build" ]; then',
        `  if [ -n "\${STUB_BUILD_FAIL:-}" ]; then exit 1; fi`,
        "  exit 0",
        "fi",
        'if [ "$1" = "run" ] && [ "$2" = "lighthouse" ]; then',
        `  printf "%s\\n" "$*" > "\${STUB_LH_ARGS}"`,
        `  if [ "$3" = "--base-site" ] && [ -n "\${STUB_LH_COPY:-}" ] && [ -f "$4" ]; then`,
        '    cp "$4" "$STUB_LH_COPY"',
        "  fi",
        "  exit 0",
        "fi",
        "exit 1",
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    writeFileSync(
      join(bin, "node"),
      [
        "#!/bin/bash",
        'if [ "$1" = "packages/checks/src/cli/site-fingerprint.ts" ]; then',
        `  if [ -n "\${STUB_FP_FAIL:-}" ]; then exit 1; fi`,
        `  printf "%s\\n" "\${STUB_FP_VALUE:-}"`,
        "  exit 0",
        "fi",
        "exit 1",
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    return `${bin}:${process.env.PATH ?? ""}`;
  }

  /** Creates a scratch repo with a two-parent merge commit at HEAD whose base has the fingerprint script. */
  function mergeRepo(withBaseScript = true): ReturnType<typeof scratchRepo> {
    const repo = scratchRepo("cj-t10-lh-merge-");
    repo.commit(
      withBaseScript
        ? { "packages/checks/src/cli/site-fingerprint.ts": "// stub\n", "site.txt": "v1\n" }
        : { "site.txt": "v1\n" },
      "base",
    );
    repo.git("checkout", "-q", "-b", "pr");
    repo.commit({ "changelog.txt": "note\n" }, "pr change");
    repo.git("checkout", "-q", "main");
    repo.git("merge", "-q", "--no-ff", "pr", "-m", "merge pr");
    return repo;
  }

  const SNAP_A = JSON.stringify({
    v: 2,
    config: '{"name":"carry-journal"}',
    headers: "/*\n  X-Content-Type-Options: nosniff\n",
    redirects: "/ /uhmwpe-backpacks 302\n",
    files: [["fabrics/ultra.html", "a".repeat(64)]],
  });

  test("checks out with fetch-depth 2 and records the base build list before installing PR code", () => {
    const steps = lhSteps();
    const checkout = steps[0];
    expect(checkout?.with).toStrictEqual({ "persist-credentials": false, "fetch-depth": 2 });
    const baseInstall = steps.findIndex((s) => s.id === "base-install");
    const baseFp = steps.findIndex((s) => s.id === "base-fingerprint");
    const prInstall = steps.findIndex((s) => s.run?.trim() === "bun install --frozen-lockfile --ignore-scripts");
    expect(baseInstall).toBeGreaterThan(0);
    expect(baseFp).toBe(baseInstall + 1);
    expect(prInstall).toBeGreaterThan(baseFp);
  });

  test("pull request records base build list, passes it to lighthouse via --base-site and cleans up temp files", () => {
    const repo = mergeRepo(true);
    const out = tempDir("cj-t10-lh-out-");
    try {
      const path = makeStubBin(out.root);
      const out1 = join(out.root, "out1");
      const r1 = runStep(byId("base-install"), repo.root, { EVENT_NAME: "pull_request", GITHUB_OUTPUT: out1 }, path);
      expect(r1.status).toBe(0);
      const o1 = readOutputs(out1);
      expect(o1.ok).toBe("true");
      expect(o1.base_dir).toBeTruthy();

      const out2 = join(out.root, "out2");
      const r2 = runStep(
        byId("base-fingerprint"),
        repo.root,
        {
          EVENT_NAME: "pull_request",
          BASE_OK: o1.ok ?? "",
          BASE_DIR: o1.base_dir ?? "",
          BASE_SHA: o1.base_sha ?? "",
          BASE_REASON: o1.reason ?? "",
          GITHUB_OUTPUT: out2,
          STUB_FP_VALUE: SNAP_A,
        },
        path,
      );
      expect(r2.status).toBe(0);
      const o2 = readOutputs(out2);
      expect(o2.base_site).toBe(SNAP_A);
      // Base temp folder stays available for paired comparison until base-cleanup runs.
      expect(existsSync(o1.base_dir ?? "")).toBe(true);

      const argsFile = join(out.root, "lh-args");
      const copyFile = join(out.root, "lh-base-copy");
      const r3 = runStep(
        lhStep(),
        repo.root,
        {
          EVENT_NAME: "pull_request",
          REF: "refs/pull/96/merge",
          BASE_SITE: o2.base_site ?? "",
          BASE_DIR: o1.base_dir ?? "",
          BASE_REASON: o2.reason ?? "",
          STUB_LH_ARGS: argsFile,
          STUB_LH_COPY: copyFile,
        },
        path,
      );
      expect(r3.status).toBe(0);
      const argsText = readFileSync(argsFile, "utf8").trim();
      expect(argsText).toMatch(/^run lighthouse --base-site \S+ --base-root \S+$/);
      const argsParts = argsText.split(" ");
      const passedPath = argsParts[3] ?? "";
      const passedRoot = argsParts[5] ?? "";
      expect(passedRoot).toBe(o1.base_dir);
      expect(readFileSync(copyFile, "utf8").trim()).toBe(SNAP_A);
      // Temp file passed to --base-site is removed on step exit.
      expect(existsSync(passedPath)).toBe(false);

      const r4 = runStep(byId("base-cleanup"), repo.root, { BASE_DIR: o1.base_dir ?? "" }, path);
      expect(r4.status).toBe(0);
      expect(existsSync(o1.base_dir ?? "")).toBe(false);
    } finally {
      repo.cleanup();
      out.cleanup();
    }
  });

  test("pull request whose HEAD is not a two-parent merge falls back to fail mode and says why", () => {
    const repo = scratchRepo("cj-t10-lh-single-");
    const out = tempDir("cj-t10-lh-single-out-");
    try {
      repo.commit({ "a.txt": "1\n" }, "one");
      repo.commit({ "b.txt": "2\n" }, "two");
      const path = makeStubBin(out.root);
      const out1 = join(out.root, "out1");
      const r1 = runStep(byId("base-install"), repo.root, { EVENT_NAME: "pull_request", GITHUB_OUTPUT: out1 }, path);
      expect(r1.status).toBe(0);
      const o1 = readOutputs(out1);
      expect(o1.ok).toBe("false");
      expect(o1.reason).toContain("two-parent merge");
      expect(r1.output).toContain("two-parent merge");

      const out2 = join(out.root, "out2");
      const r2 = runStep(
        byId("base-fingerprint"),
        repo.root,
        {
          EVENT_NAME: "pull_request",
          BASE_OK: o1.ok ?? "",
          BASE_DIR: "",
          BASE_SHA: "",
          BASE_REASON: o1.reason ?? "",
          GITHUB_OUTPUT: out2,
        },
        path,
      );
      expect(r2.status).toBe(0);
      const o2 = readOutputs(out2);
      expect(o2.base_site).toBe("");

      const argsFile = join(out.root, "lh-args");
      const r3 = runStep(
        lhStep(),
        repo.root,
        {
          EVENT_NAME: "pull_request",
          REF: "refs/pull/96/merge",
          BASE_SITE: o2.base_site ?? "",
          BASE_REASON: o2.reason ?? "",
          STUB_LH_ARGS: argsFile,
        },
        path,
      );
      expect(r3.status).toBe(0);
      expect(readFileSync(argsFile, "utf8").trim()).toBe("run lighthouse");
      expect(r3.output).toContain("two-parent merge");
    } finally {
      repo.cleanup();
      out.cleanup();
    }
  });

  test.each([
    ["base has no site-fingerprint script", false, {}, /site-fingerprint/],
    ["base build fails", true, { STUB_BUILD_FAIL: "1" }, /build failed/],
    ["base build list fails", true, { STUB_FP_FAIL: "1" }, /failed or empty/],
    ["base build list is empty", true, { STUB_FP_VALUE: "" }, /failed or empty/],
    [
      "base emits old 64-hex whole-site fingerprint",
      true,
      { STUB_FP_VALUE: "a".repeat(64) },
      /old whole-site fingerprint/,
    ],
    ["base build list is malformed", true, { STUB_FP_VALUE: "not-json" }, /malformed or oversized/],
    ["base build list is multiline", true, { STUB_FP_VALUE: `${SNAP_A}\nextra=1` }, /malformed or oversized/],
    [
      "base build list is oversized",
      true,
      { STUB_FP_VALUE: `{"v":2,"x":"${"a".repeat(100_005)}"}` },
      /malformed or oversized/,
    ],
  ])("pull request falls back to fail mode and says why when %s", (_label, withScript, extraEnv, reasonPattern) => {
    const repo = mergeRepo(withScript);
    const out = tempDir("cj-t10-lh-basefail-");
    try {
      const path = makeStubBin(out.root);
      const out1 = join(out.root, "out1");
      const r1 = runStep(byId("base-install"), repo.root, { EVENT_NAME: "pull_request", GITHUB_OUTPUT: out1 }, path);
      expect(r1.status).toBe(0);
      const o1 = readOutputs(out1);
      const out2 = join(out.root, "out2");
      const r2 = runStep(
        byId("base-fingerprint"),
        repo.root,
        {
          EVENT_NAME: "pull_request",
          BASE_OK: o1.ok ?? "",
          BASE_DIR: o1.base_dir ?? "",
          BASE_SHA: o1.base_sha ?? "",
          BASE_REASON: o1.reason ?? "",
          GITHUB_OUTPUT: out2,
          ...extraEnv,
        },
        path,
      );
      expect(r2.status).toBe(0);
      expect(readOutputs(out2).base_site).toBe("");
      expect(readOutputs(out2).reason).toMatch(reasonPattern);
      expect(r2.output).toContain("will fail as today");
      expect(existsSync(o1.base_dir ?? "")).toBe(false);
    } finally {
      repo.cleanup();
      out.cleanup();
    }
  });

  test("a failed install of the base leaves the job running in fail mode and says why", () => {
    const repo = mergeRepo(true);
    const out = tempDir("cj-t10-lh-baseinstall-");
    try {
      const path = makeStubBin(out.root);
      const out1 = join(out.root, "out1");
      const r1 = runStep(
        byId("base-install"),
        repo.root,
        { EVENT_NAME: "pull_request", GITHUB_OUTPUT: out1, STUB_INSTALL_FAIL: "1" },
        path,
      );
      expect(r1.status).toBe(0);
      const o1 = readOutputs(out1);
      expect(o1.ok).toBe("false");
      expect(o1.reason).toBe("base install failed");
      expect(r1.output).toContain("will fail as today");

      const out2 = join(out.root, "out2");
      const r2 = runStep(
        byId("base-fingerprint"),
        repo.root,
        {
          EVENT_NAME: "pull_request",
          BASE_OK: o1.ok ?? "",
          BASE_DIR: o1.base_dir ?? "",
          BASE_SHA: o1.base_sha ?? "",
          BASE_REASON: o1.reason ?? "",
          GITHUB_OUTPUT: out2,
        },
        path,
      );
      expect(r2.status).toBe(0);
      expect(readOutputs(out2).base_site).toBe("");
      expect(readOutputs(out2).reason).toBe("base install failed");
    } finally {
      repo.cleanup();
      out.cleanup();
    }
  });

  test("push to main skips base build and passes --warn-speed-budgets main; push to another ref fails closed", () => {
    const out = tempDir("cj-t10-lh-push-");
    try {
      const path = makeStubBin(out.root);
      const out1 = join(out.root, "out1");
      const r1 = runStep(byId("base-install"), out.root, { EVENT_NAME: "push", GITHUB_OUTPUT: out1 }, path);
      expect(r1.status).toBe(0);
      expect(readOutputs(out1).ok).toBe("false");

      const argsMain = join(out.root, "args-main");
      const rMain = runStep(
        lhStep(),
        out.root,
        {
          EVENT_NAME: "push",
          REF: "refs/heads/main",
          BASE_SITE: "",
          BASE_REASON: "",
          STUB_LH_ARGS: argsMain,
        },
        path,
      );
      expect(rMain.status).toBe(0);
      expect(readFileSync(argsMain, "utf8").trim()).toBe("run lighthouse --warn-speed-budgets main");

      const argsOther = join(out.root, "args-other");
      const rOther = runStep(
        lhStep(),
        out.root,
        {
          EVENT_NAME: "push",
          REF: "refs/heads/feature",
          BASE_SITE: "",
          BASE_REASON: "",
          STUB_LH_ARGS: argsOther,
        },
        path,
      );
      expect(rOther.status).toBe(0);
      expect(readFileSync(argsOther, "utf8").trim()).toBe("run lighthouse");
    } finally {
      out.cleanup();
    }
  });
});

describe("T10 speed-check-shadow.yml runs warnings-only beside Lighthouse (ADR-0017 amendment)", () => {
  test("triggers on pull_request and push to main, runs --warn-only with a 90-day artifact, and uses no PR text in shell", () => {
    const wf = file("speed-check-shadow.yml").workflow;
    expect(Object.keys(wf.on ?? {}).sort(byName)).toEqual(["pull_request", "push"]);
    expect(wf.on?.push).toStrictEqual({ branches: ["main"] });

    const shadowJob = job("speed-check-shadow.yml", "speed-check-shadow");
    expect(shadowJob.environment).toBeUndefined();
    expect(paths(shadowJob, /\bsecrets\b|\bvars\b|CLOUDFLARE_|github\.token|GITHUB_TOKEN/)).toEqual([]);
    const steps = shadowJob.steps ?? [];
    const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout?.with?.["fetch-depth"]).toBe(2);
    const runStep = steps.find((s) => (s.run ?? "").includes("bun run speed-check"));
    expect(runStep?.run?.trim()).toBe(
      "bun run speed-check --warn-only --with-lighthouse --artifact-out apps/web/dist/speed-check-shadow.json",
    );
    expect(runStep?.run ?? "").not.toContain("${{");
    expect(runStep?.env).toStrictEqual({
      SPEED_CHECK_RUN_ID: expr("github.run_id"),
      SPEED_CHECK_RUN_ATTEMPT: expr("github.run_attempt"),
      SPEED_CHECK_HEAD_SHA: expr("github.event.pull_request.head.sha || github.sha"),
      SPEED_CHECK_BASE_SHA: expr("github.event.pull_request.base.sha"),
      SPEED_CHECK_EVENT: expr("github.event_name"),
      SPEED_CHECK_PR: expr("github.event.pull_request.number"),
    });

    const upload = steps.find((s) => s.uses?.startsWith("actions/upload-artifact@"));
    expect(upload?.with?.name).toBe(`speed-check-shadow-a${expr("github.run_attempt")}`);
    expect(upload?.with?.["retention-days"]).toBe(90);
    expect(upload?.with?.path).toBe("apps/web/dist/speed-check-shadow.json");
    expect(upload?.with?.["if-no-files-found"]).toBe("warn");
  });
});
