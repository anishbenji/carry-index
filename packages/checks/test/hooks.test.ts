import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { REPO_ROOT } from "../src/cli/root.ts";
import { installHook, LAUNCHER, LAUNCHER_MARKER } from "../src/hooks.ts";

const at = (local: string, domain: string): string => [local, domain].join("@");

/** A scratch repository with one commit, as a clone of a bare remote, so it has refs/remotes/origin/main. */
function scratch() {
  const root = mkdtempSync(join(tmpdir(), "cj-hooks-test-"));
  const work = join(root, "work");
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "",
    HOME: root,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "synthetic",
    GIT_AUTHOR_EMAIL: at("synthetic", "example.com"),
    GIT_COMMITTER_NAME: "synthetic",
    GIT_COMMITTER_EMAIL: at("synthetic", "example.com"),
  };
  const git = (cwd: string, ...args: string[]) => {
    const result = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout.trim();
  };
  git(root, "init", "-q", "--bare", "-b", "main", join(root, "remote.git"));
  git(root, "clone", "-q", join(root, "remote.git"), work);
  writeFileSync(join(work, "readme.txt"), "synthetic\n");
  git(work, "add", "readme.txt");
  git(work, "commit", "-q", "-m", "base");
  git(work, "push", "-q", "origin", "main");
  const hook = join(work, ".git", "hooks", "pre-push");
  return {
    root,
    work,
    hook,
    git: (...args: string[]) => git(work, ...args),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

describe("bun run hooks:install", () => {
  let repo: ReturnType<typeof scratch>;
  // The developer's global and system Git config must not reach the installer.
  const install = (checkout: string, log?: (line: string) => void) =>
    installHook(checkout, { log, env: { PATH: process.env.PATH ?? "", HOME: repo.root, GIT_CONFIG_NOSYSTEM: "1" } });
  beforeEach(() => {
    repo = scratch();
  });
  afterEach(() => repo.cleanup());

  test("writes the launcher, executable, into the Git folder every worktree shares", () => {
    const other = join(repo.root, "other");
    repo.git("worktree", "add", "-q", "-b", "elsewhere", other);
    install(other);
    expect(readFileSync(repo.hook, "utf8")).toBe(LAUNCHER);
    expect(statSync(repo.hook).mode & 0o777).toBe(0o755);
    expect(existsSync(join(repo.work, ".git", "worktrees", "other", "hooks"))).toBe(false);
  });

  test("unsets a core.hooksPath that points at the old tracked .githooks folder", () => {
    repo.git("config", "core.hooksPath", ".githooks");
    install(repo.work);
    expect(spawnSync("git", ["config", "--get", "core.hooksPath"], { cwd: repo.work }).status).toBe(1);
    expect(readFileSync(repo.hook, "utf8")).toBe(LAUNCHER);
  });

  test("refuses, writing nothing, when another core.hooksPath would stop git running the launcher", () => {
    repo.git("config", "core.hooksPath", "custom-hooks");
    expect(() => install(repo.work)).toThrow(/core\.hooksPath is set in the local config/);
    expect(existsSync(repo.hook)).toBe(false);
    expect(repo.git("config", "--get", "core.hooksPath")).toBe("custom-hooks");
  });

  test("never overwrites a pre-push hook it did not write, and rewrites its own", () => {
    mkdirSync(join(repo.work, ".git", "hooks"), { recursive: true });
    writeFileSync(repo.hook, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    expect(() => install(repo.work)).toThrow(/a pre-push hook this installer did not write is already there/);
    expect(readFileSync(repo.hook, "utf8")).toBe("#!/bin/sh\nexit 0\n");
    writeFileSync(repo.hook, `#!/bin/sh\n# ${LAUNCHER_MARKER}, an older version\n`, { mode: 0o755 });
    install(repo.work);
    expect(readFileSync(repo.hook, "utf8")).toBe(LAUNCHER);
    install(repo.work);
    expect(readFileSync(repo.hook, "utf8")).toBe(LAUNCHER);
  });

  test("says so when the installer running is not main's", () => {
    const lines: string[] = [];
    install(repo.work, (line) => lines.push(line));
    expect(lines).toContain(
      "hooks:install: note: this installer is not the copy on origin/main (not merged yet, or changed); the launcher it wrote is this checkout's",
    );
  });

  test("is silent about it when main has the same installer", () => {
    const source = readFileSync(join(REPO_ROOT, "packages/checks/src/hooks.ts"));
    mkdirSync(join(repo.work, "packages/checks/src"), { recursive: true });
    writeFileSync(join(repo.work, "packages/checks/src/hooks.ts"), source);
    repo.git("add", "packages/checks/src/hooks.ts");
    repo.git("commit", "-q", "-m", "installer");
    repo.git("push", "-q", "origin", "main");
    const lines: string[] = [];
    install(repo.work, (line) => lines.push(line));
    expect(lines.filter((line) => line.includes("note"))).toEqual([]);
  });
});

describe("the launcher", () => {
  test("is a fixed program that reads none of the remote's name or URL", () => {
    expect(LAUNCHER.startsWith("#!/bin/sh\n")).toBe(true);
    expect(LAUNCHER).toContain(LAUNCHER_MARKER);
    // Git passes the remote's name as $1 and its URL as $2; only refuse() may use $1, which is its own argument.
    const refuse = /^refuse\(\) \{\n[^}]*\n\}\n/m;
    expect(LAUNCHER).toMatch(refuse);
    expect(LAUNCHER.replace(refuse, "")).not.toMatch(/\$[1-9#@*]|\$\{[1-9#@*]/);
  });

  test("never runs a script taken from a workflow file", () => {
    expect(LAUNCHER).not.toMatch(/ci\.yml|workflows/);
  });
});
