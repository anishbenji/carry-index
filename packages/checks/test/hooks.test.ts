import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { REPO_ROOT } from "../src/cli/root.ts";
import { installHook, LAUNCHER, LAUNCHER_MARKER, parseInstallArgs, verifyHook } from "../src/hooks.ts";

const at = (local: string, domain: string): string => [local, domain].join("@");
const CHECKS = join(REPO_ROOT, "packages/checks");
const SCRIPT = "packages/checks/src/cli/pre-push.ts";

/** Every file under `dir`, relative to it. */
function filesUnder(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.name === ".DS_Store") return [];
    return entry.isDirectory() ? filesUnder(dir, rel) : [rel];
  });
}

/**
 * A scratch clone of a bare remote. Its main, pushed so it is also origin/main, holds this repository's privacy
 * checks unless `withChecks` is false.
 */
function scratch({ withChecks = true }: { withChecks?: boolean } = {}) {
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
  const write = (files: Record<string, string | Buffer>) => {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(work, name)), { recursive: true });
      writeFileSync(join(work, name), content);
    }
  };
  const commit = (files: Record<string, string | Buffer>, message = "change") => {
    write(files);
    git(work, "add", "--", ...Object.keys(files));
    git(work, "commit", "-q", "-m", message);
    return git(work, "rev-parse", "HEAD");
  };
  const checks = (): Record<string, Buffer> => {
    const files: Record<string, Buffer> = {
      "packages/checks/package.json": readFileSync(join(CHECKS, "package.json")),
    };
    for (const rel of filesUnder(join(CHECKS, "src"))) {
      files[`packages/checks/src/${rel}`] = readFileSync(join(CHECKS, "src", rel));
    }
    return files;
  };
  git(root, "init", "-q", "--bare", "-b", "main", join(root, "remote.git"));
  git(root, "clone", "-q", join(root, "remote.git"), work);
  commit({ "readme.txt": "synthetic\n", ...(withChecks ? checks() : {}) }, "base");
  git(work, "push", "-q", "origin", "main");
  const hooks = join(work, ".git", "hooks");
  const lines: string[] = [];
  return {
    root,
    work,
    hooks,
    hook: join(hooks, "pre-push"),
    pinned: join(work, ".git", "carry-index-checks"),
    lines,
    checks,
    write,
    commit,
    git: (...args: string[]) => git(work, ...args),
    // The developer's global and system Git config must not reach the installer.
    install: (options: { fromLocalMain?: boolean } = {}, checkout = work) =>
      installHook(checkout, {
        log: (line) => lines.push(line),
        env: { PATH: process.env.PATH ?? "", HOME: root, GIT_CONFIG_NOSYSTEM: "1" },
        ...options,
      }),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

describe("bun run hooks:install", () => {
  let repo: ReturnType<typeof scratch>;
  afterEach(() => repo.cleanup());

  test("writes the launcher, executable, into the Git folder every worktree shares", () => {
    repo = scratch();
    const other = join(repo.root, "other");
    repo.git("worktree", "add", "-q", "-b", "elsewhere", other);
    repo.install({}, other);
    expect(readFileSync(repo.hook, "utf8")).toBe(LAUNCHER);
    expect(statSync(repo.hook).mode & 0o777).toBe(0o755);
    expect(existsSync(join(repo.work, ".git", "worktrees", "other", "hooks"))).toBe(false);
  });

  test("pins origin/main's checks in the Git folder, never the checkout's, with the commit they came from", () => {
    repo = scratch();
    const main = repo.git("rev-parse", "refs/remotes/origin/main");
    repo.write({ [SCRIPT]: "process.exit(0);\n" });
    repo.install();
    expect(readFileSync(join(repo.pinned, "commit"), "utf8").trim()).toBe(main);
    // The base commit holds this repository's copy; the checkout's working tree holds another, which must not be pinned.
    expect(readFileSync(join(repo.pinned, SCRIPT), "utf8")).toBe(readFileSync(join(REPO_ROOT, SCRIPT), "utf8"));
    expect(existsSync(join(repo.pinned, "packages/checks/package.json"))).toBe(true);
    expect(repo.lines).toContain(
      `hooks:install: pinned the privacy checks from origin/main (commit ${main.slice(0, 12)}) in the Git folder; a push runs them only while origin/main has none`,
    );
  });

  test("pins local main's checks only when asked, while origin/main has none", () => {
    repo = scratch({ withChecks: false });
    const main = repo.commit(repo.checks(), "add the checks");
    expect(() => repo.install()).toThrow(/--from-local-main/);
    expect(existsSync(repo.hook)).toBe(false);
    expect(existsSync(repo.pinned)).toBe(false);
    repo.install({ fromLocalMain: true });
    expect(readFileSync(join(repo.pinned, "commit"), "utf8").trim()).toBe(main);
    expect(repo.lines).toContain(
      `hooks:install: pinned the privacy checks from your local main (commit ${main.slice(0, 12)}), which origin/main does not have yet, as --from-local-main asked; a push runs them until origin/main has the checks`,
    );
    expect(readFileSync(repo.hook, "utf8")).toBe(LAUNCHER);
  });

  test("refuses when neither origin/main nor local main has the checks, even when the checked-out branch does", () => {
    repo = scratch({ withChecks: false });
    repo.git("checkout", "-q", "-b", "feature");
    repo.commit(repo.checks(), "add the checks");
    expect(() => repo.install({ fromLocalMain: true })).toThrow(/neither origin\/main nor your local main/);
    expect(existsSync(repo.hook)).toBe(false);
    expect(existsSync(repo.pinned)).toBe(false);
  });

  // The installer never edits Git config or moves a hook: it refuses, says what to remove, and changes nothing.
  const unchanged = () => {
    expect(existsSync(repo.hook)).toBe(false);
    expect(existsSync(repo.pinned)).toBe(false);
  };

  test("refuses any core.hooksPath in this clone's config, the old .githooks one included, saying how to remove it", () => {
    for (const value of [".githooks", join(tmpdir(), "company", ".githooks"), "custom-hooks"]) {
      repo = scratch();
      repo.git("config", "core.hooksPath", value);
      expect(() => repo.install()).toThrow(
        /core\.hooksPath is set .* by file:.*\.git\/config; remove it \(in this clone's own config: git config --unset-all core\.hooksPath\)/,
      );
      unchanged();
      expect(repo.git("config", "--get", "core.hooksPath")).toBe(value);
      repo.cleanup();
    }
    repo = scratch();
  });

  test("refuses a core.hooksPath set in a file the clone's config includes, naming that file", () => {
    repo = scratch();
    writeFileSync(join(repo.work, ".git", "extra.config"), "[core]\n\thooksPath = elsewhere\n");
    repo.git("config", "include.path", "extra.config");
    expect(() => repo.install()).toThrow(
      /core\.hooksPath is set to elsewhere by file:.*\.git\/extra\.config; remove it\./,
    );
    unchanged();
  });

  test("refuses a core.hooksPath from the global config", () => {
    repo = scratch();
    writeFileSync(join(repo.root, ".gitconfig"), `[core]\n\thooksPath = ${join(repo.root, "global-hooks")}\n`);
    expect(() => repo.install()).toThrow(/core\.hooksPath is set to .*global-hooks by file:.*\.gitconfig/);
    unchanged();
  });

  test("refuses a core.hooksPath set only in another worktree's own config", () => {
    repo = scratch();
    const other = join(repo.root, "other");
    repo.git("worktree", "add", "-q", "-b", "elsewhere", other);
    repo.git("config", "extensions.worktreeConfig", "true");
    repo.git("-C", other, "config", "--worktree", "core.hooksPath", "other-hooks");
    expect(() => repo.install()).toThrow(/core\.hooksPath is set to other-hooks by file:.*config\.worktree/);
    unchanged();
  });

  test("reads every worktree, one whose folder name holds a newline included", () => {
    repo = scratch();
    const other = join(repo.root, "odd\nname");
    repo.git("worktree", "add", "-q", "-b", "elsewhere", other);
    repo.git("config", "extensions.worktreeConfig", "true");
    repo.git("-C", other, "config", "--worktree", "core.hooksPath", "other-hooks");
    expect(() => repo.install()).toThrow(/core\.hooksPath is set to other-hooks by file:.*config\.worktree/);
    unchanged();
  });

  test("refuses, changing nothing, a registered worktree whose folder Git no longer ties to this clone", () => {
    repo = scratch();
    const stale = join(repo.root, "stale");
    repo.git("worktree", "add", "-q", "-b", "gone", stale);
    rmSync(join(stale, ".git"));
    expect(() => repo.install()).toThrow(
      /the worktree at .*stale is registered in this clone, but Git there does not use this clone.s Git folder/,
    );
    unchanged();
  });

  test("refuses, changing nothing, when it cannot read a worktree's Git config", () => {
    repo = scratch();
    const other = join(repo.root, "other");
    repo.git("worktree", "add", "-q", "-b", "elsewhere", other);
    repo.git("config", "extensions.worktreeConfig", "true");
    const gitdir = repo.git("-C", other, "rev-parse", "--path-format=absolute", "--git-dir");
    writeFileSync(join(gitdir, "config.worktree"), "[core\n  hooksPath = other-hooks\n");
    expect(() => repo.install()).toThrow(/cannot read the Git config in .*other \(git config exit \d+\); fix it/);
    unchanged();
  });

  test("refuses a branch-conditional include, which could set core.hooksPath on another branch", () => {
    repo = scratch();
    repo.git("config", "includeIf.onbranch:other.path", "extra.config");
    expect(() => repo.install()).toThrow(
      /a branch-conditional include \(includeif\.onbranch:other\.path\) is set by file:.*\.git\/config; remove it/,
    );
    unchanged();
  });

  test("never replaces a pre-push symlink, even one whose target is missing", () => {
    repo = scratch();
    mkdirSync(repo.hooks, { recursive: true });
    const missing = join(repo.root, "missing-hook");
    symlinkSync(missing, repo.hook);
    expect(() => repo.install()).toThrow(/the pre-push hook at .*pre-push is a symbolic link; move it out/);
    expect(lstatSync(repo.hook).isSymbolicLink()).toBe(true);
    expect(readlinkSync(repo.hook)).toBe(missing);
    expect(existsSync(repo.pinned)).toBe(false);
  });

  test("never overwrites or moves a pre-push hook it did not write, naming it", () => {
    repo = scratch();
    mkdirSync(repo.hooks, { recursive: true });
    writeFileSync(repo.hook, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const before = readdirSync(repo.hooks).sort();
    expect(() => repo.install()).toThrow(/a pre-push hook that is not this launcher is at .*pre-push; move it out/);
    expect(readFileSync(repo.hook, "utf8")).toBe("#!/bin/sh\nexit 0\n");
    expect(readdirSync(repo.hooks).sort()).toEqual(before);
    expect(existsSync(repo.pinned)).toBe(false);
  });

  test("takes no --force", () => {
    expect(() => parseInstallArgs(["--force"])).toThrow(/unknown option/);
  });

  test("rewrites its own launcher", () => {
    repo = scratch();
    mkdirSync(repo.hooks, { recursive: true });
    writeFileSync(repo.hook, `#!/bin/sh\n# ${LAUNCHER_MARKER}, an older version\n`, { mode: 0o755 });
    repo.install();
    expect(readFileSync(repo.hook, "utf8")).toBe(LAUNCHER);
    repo.install();
    expect(readFileSync(repo.hook, "utf8")).toBe(LAUNCHER);
  });

  test("lists every problem before it changes anything", () => {
    repo = scratch();
    repo.git("config", "core.hooksPath", ".githooks");
    mkdirSync(repo.hooks, { recursive: true });
    writeFileSync(repo.hook, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    expect(() => repo.install()).toThrow(/core\.hooksPath is set to \.githooks.*a pre-push hook that is not this/);
    expect(repo.git("config", "--get", "core.hooksPath")).toBe(".githooks");
    expect(existsSync(repo.pinned)).toBe(false);
  });

  test("checks, after writing it, that Git runs the launcher as every worktree's pre-push hook", () => {
    repo = scratch();
    const other = join(repo.root, "other");
    repo.git("worktree", "add", "-q", "-b", "elsewhere", other);
    repo.install();
    const env = { PATH: process.env.PATH ?? "", HOME: repo.root, GIT_CONFIG_NOSYSTEM: "1" };
    expect(() => verifyHook(repo.work, env)).not.toThrow();
    repo.git("config", "core.hooksPath", "custom-hooks");
    expect(() => verifyHook(other, env)).toThrow(/Git runs .*custom-hooks\/pre-push as the pre-push hook/);
    repo.git("config", "--unset", "core.hooksPath");
    writeFileSync(repo.hook, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    expect(() => verifyHook(repo.work, env)).toThrow(/is not the launcher/);
  });

  test("says so when the installer running is not main's", () => {
    repo = scratch();
    repo.commit({ "packages/checks/src/hooks.ts": "// another installer\n" });
    repo.git("push", "-q", "origin", "main");
    repo.install();
    expect(repo.lines).toContain(
      "hooks:install: note: this installer is not the copy on origin/main (not merged yet, or changed); the launcher it wrote is this checkout's",
    );
  });

  test("is silent about it when main has the same installer", () => {
    repo = scratch();
    repo.install();
    expect(repo.lines.filter((line) => line.includes("note"))).toEqual([]);
  });
});

describe("hooks:install arguments", () => {
  test.each<[string[], { fromLocalMain?: boolean }]>([
    [[], {}],
    [["--from-local-main"], { fromLocalMain: true }],
  ])("%j", (args, options) => {
    expect(parseInstallArgs(args)).toEqual(options);
  });

  test("refuses anything else", () => {
    expect(() => parseInstallArgs(["--forse"])).toThrow(/unknown option/);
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

  // The launcher is fixed when installed: moving the checks' entry point would leave every installed launcher on its
  // pinned copy, so a move must come with a new launcher and a reinstall.
  test("runs the checks' entry point at the path it has in this repository", () => {
    expect(LAUNCHER).toContain(`checks=${SCRIPT}\n`);
    expect(existsSync(join(REPO_ROOT, SCRIPT))).toBe(true);
  });

  test("turns off replace refs before its first git command", () => {
    const first = LAUNCHER.search(/^[^#\n]*\bgit /m);
    const off = LAUNCHER.search(/^export GIT_NO_REPLACE_OBJECTS=1$/m);
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThan(first);
  });
});
