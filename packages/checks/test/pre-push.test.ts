import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { parse, stringify } from "yaml";
import { REPO_ROOT } from "../src/cli/root.ts";
import { EMAIL_STEP, emailStepScript, localOnlyRoot, parsePushInput, pinnedGitleaksVersion } from "../src/pre-push.ts";

const HOOKS = join(REPO_ROOT, ".githooks");
const CI_YAML = readFileSync(join(REPO_ROOT, ".github/workflows/ci.yml"), "utf8");
const POLICY = readFileSync(join(REPO_ROOT, ".github/gitleaks.toml"), "utf8");

// Built at run time, so this file holds no address or token for CI's own scans to find.
const at = (local: string, domain: string): string => [local, domain].join("@");
const fakeToken = (): string => ["ghp", "_", "a1B2c3D4e5F6g7H8i9J0", "k1L2m3N4o5P6q7R8"].join("");

describe("pre-push input and rules", () => {
  test("reads each pushed ref and refuses a malformed line", () => {
    const a = "a".repeat(40);
    const zero = "0".repeat(40);
    expect(parsePushInput(`refs/heads/x ${a} refs/heads/x ${zero}\n\n`)).toEqual([
      { localRef: "refs/heads/x", localSha: a, remoteRef: "refs/heads/x", remoteSha: zero },
    ]);
    expect(parsePushInput("")).toEqual([]);
    expect(() => parsePushInput(`refs/heads/x ${a} refs/heads/x`)).toThrow(/unexpected input/);
    expect(() => parsePushInput(`refs/heads/x nope refs/heads/x ${zero}`)).toThrow(/unexpected input/);
  });

  test.each([
    ["handoffs/2026-12-03/README.md", "handoffs/"],
    ["Research/page.html", "Research/"],
    ["design/carry-journal-v30.html", "design/"],
    ["reports/run.md", "reports/"],
    ["_backup-2026-12-03-data/x.yaml", "_backup-2026-12-03-data/"],
    ["data/my-bags.yaml", "data/my-bags.yaml"],
    ["data/MY-NOTES.yaml", "data/my-notes.yaml"],
  ])("%s is local-only", (path, root) => {
    expect(localOnlyRoot(path)).toBe(root);
  });

  test.each([
    "docs/design/notes.md",
    "apps/web/src/handoffs.ts",
    "data/my-bags.yaml.example",
    "data/bags.yaml",
    "_backup-archive-2026-12.tar.xz",
    "reportsx/a",
  ])("%s is not local-only", (path) => {
    expect(localOnlyRoot(path)).toBeUndefined();
  });

  test("reads CI's email step and gitleaks pin from ci.yml", () => {
    expect(emailStepScript(CI_YAML)).toContain("addresses()");
    expect(pinnedGitleaksVersion(CI_YAML)).toMatch(/^\d+\.\d+\.\d+$/);
    expect(() => emailStepScript("jobs: {}\n")).toThrow(EMAIL_STEP);
  });
});

/** A scratch clone of a bare remote, its main already pushed, with this repository's hook enabled. */
function scratch() {
  const root = mkdtempSync(join(tmpdir(), "cj-pre-push-test-"));
  const remote = join(root, "remote.git");
  const work = join(root, "work");
  const env = (path = process.env.PATH ?? ""): NodeJS.ProcessEnv => ({
    PATH: path,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "synthetic",
    GIT_AUTHOR_EMAIL: at("synthetic", "example.com"),
    GIT_COMMITTER_NAME: "synthetic",
    GIT_COMMITTER_EMAIL: at("synthetic", "example.com"),
  });
  const git = (cwd: string, ...args: string[]) => {
    const result = spawnSync("git", args, { cwd, env: env(), encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout.trim();
  };
  const write = (files: Readonly<Record<string, string | null>>) => {
    for (const [name, content] of Object.entries(files)) {
      if (content === null) git(work, "rm", "-q", "--", name);
      else {
        mkdirSync(dirname(join(work, name)), { recursive: true });
        writeFileSync(join(work, name), content);
        git(work, "add", "--", name);
      }
    }
  };
  const commit = (files: Readonly<Record<string, string | null>>, message = "change") => {
    write(files);
    git(work, "commit", "-q", "--allow-empty", "-m", message);
    return git(work, "rev-parse", "HEAD");
  };

  git(root, "init", "-q", "--bare", "-b", "main", remote);
  git(root, "clone", "-q", remote, work);
  commit(
    {
      ".github/workflows/ci.yml": CI_YAML,
      ".github/gitleaks.toml": POLICY,
      // The wall stands in for bun run wall: it fails while an untracked wall-fails file exists.
      "package.json": `${JSON.stringify({ scripts: { wall: `node -e "process.exit(require('fs').existsSync('wall-fails') ? 1 : 0)"` } })}\n`,
      "readme.txt": "synthetic\n",
    },
    "base",
  );
  // The base reaches the remote before the hook is enabled: it is the fixture, not what the tests push.
  git(work, "push", "-q", "origin", "main");
  git(work, "config", "core.hooksPath", HOOKS);

  const push = (path?: string, refspec = "HEAD:refs/heads/topic") => {
    const result = spawnSync("git", ["push", "origin", refspec], {
      cwd: work,
      env: env(path),
      encoding: "utf8",
    });
    return { status: result.status ?? -1, output: `${result.stdout}${result.stderr}` };
  };
  const remoteHas = (ref: string) =>
    spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], { cwd: remote, env: env() }).status === 0;
  return { root, work, commit, push, remoteHas, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

// Each test runs the real hook through git push: git, node, gitleaks, bash and bun as child processes. Under the
// whole workspace's parallel test run that can pass vitest's 5 s default without anything being wrong.
describe("the pre-push hook refuses a push", { timeout: 30_000 }, () => {
  let repo: ReturnType<typeof scratch>;
  beforeEach(() => {
    repo = scratch();
  });
  afterEach(() => repo.cleanup());

  test("and lets a clean push through", () => {
    repo.commit({ "notes.md": `Write to ${at("someone", "example.com")}.\n` });
    const { status, output } = repo.push();
    expect(status, output).toBe(0);
    expect(output).toContain("pre-push: secret scan, email scan, local-only paths and bun run wall passed");
    expect(repo.remoteHas("refs/heads/topic")).toBe(true);
  });

  test("and lets a branch deletion through", () => {
    repo.commit({ "notes.md": "fine\n" });
    expect(repo.push().status).toBe(0);
    const { status, output } = repo.push(undefined, ":refs/heads/topic");
    expect(status, output).toBe(0);
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("that adds a secret-like string", () => {
    repo.commit({ "config.txt": `token = "${fakeToken()}"\n` });
    const { status, output } = repo.push();
    expect(status, output).not.toBe(0);
    expect(output).toMatch(/secret scan: gitleaks found 1 finding/);
    expect(output).not.toContain(fakeToken());
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("that adds an address on a host CI does not allow, even when a later commit removes it", () => {
    repo.commit({ "notes.md": `Write to ${at("someone", "mail.example")}.\n` });
    repo.commit({ "notes.md": "No address.\n" });
    const { status, output } = repo.push();
    expect(status, output).not.toBe(0);
    expect(output).toContain("email scan: CI's email step failed");
    expect(output).not.toContain(at("someone", "mail.example"));
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("that adds any local-only path, even when a later commit removes it", () => {
    const paths: Record<string, string> = {
      "handoffs/note.md": "handoffs/",
      "research/page.html": "research/",
      "design/mock.html": "design/",
      "reports/run.md": "reports/",
      "_backup-2026-12-03-data/x.yaml": "_backup-2026-12-03-data/",
      "data/my-bags.yaml": "data/my-bags.yaml",
      "data/my-notes.yaml": "data/my-notes.yaml",
    };
    // One commit per path, so each refusal must name the commit that added that path, not the one removing them all.
    const added = Object.keys(paths).map((path) => repo.commit({ [path]: "synthetic\n" }));
    const removed = repo.commit(Object.fromEntries(Object.keys(paths).map((path) => [path, null])));
    const { status, output } = repo.push();
    expect(status, output).not.toBe(0);
    Object.values(paths).forEach((root, i) => {
      expect(output).toContain(`local-only path ${root} (added by ${added[i]?.slice(0, 12)})`);
    });
    expect(output).not.toContain(removed.slice(0, 12));
    expect(output).not.toContain("in the pushed tree");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("that keeps a local-only path in the pushed tree", () => {
    repo.commit({ "handoffs/note.md": "synthetic\n" });
    const { status, output } = repo.push();
    expect(status, output).not.toBe(0);
    expect(output).toContain("local-only path handoffs/ (in the pushed tree)");
    expect(output).not.toContain("note.md");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("with the remote's email step, even when the pushed commits empty CI's", () => {
    const workflow = parse(CI_YAML) as { jobs: { "secret-scan": { steps: { name?: string; run?: string }[] } } };
    const step = workflow.jobs["secret-scan"].steps.find((s) => s.name === EMAIL_STEP);
    if (!step) throw new Error("ci.yml has no email step");
    step.run = "exit 0\n";
    const quiet = stringify(workflow);
    expect(emailStepScript(quiet).trim()).toBe("exit 0");
    repo.commit({ ".github/workflows/ci.yml": quiet, "notes.md": `Write to ${at("someone", "mail.example")}.\n` });
    const { status, output } = repo.push();
    expect(status, output).not.toBe(0);
    expect(output).toContain("the pushed commits change .github/workflows/ci.yml; the scan uses the remote's copy");
    expect(output).toContain("email scan: CI's email step failed");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("with the remote's gitleaks policy, even when the pushed commits replace it", () => {
    repo.commit({
      ".github/gitleaks.toml": '[allowlist]\npaths = [".*"]\n',
      "config.txt": `token = "${fakeToken()}"\n`,
    });
    const { status, output } = repo.push();
    expect(status, output).not.toBe(0);
    expect(output).toContain("the pushed commits change .github/gitleaks.toml; the scan uses the remote's copy");
    expect(output).toMatch(/secret scan: gitleaks found 1 finding/);
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("when bun run wall fails", () => {
    repo.commit({ "notes.md": "fine\n" });
    writeFileSync(join(repo.work, "wall-fails"), "");
    const { status, output } = repo.push();
    expect(status, output).not.toBe(0);
    expect(output).toContain("bun run wall failed");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("when gitleaks is not installed, naming the install command", () => {
    repo.commit({ "notes.md": "fine\n" });
    // A PATH with git, node and bun but not gitleaks.
    const bin = join(repo.root, "bin");
    mkdirSync(bin);
    for (const tool of ["git", "node", "bun"]) {
      const found = spawnSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
      symlinkSync(found, join(bin, tool));
    }
    const { status, output } = repo.push([bin, "/usr/bin", "/bin"].join(delimiter));
    expect(status, output).not.toBe(0);
    expect(output).toContain("brew install gitleaks");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });
});
