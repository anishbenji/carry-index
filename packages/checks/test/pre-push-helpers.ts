import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { REPO_ROOT } from "../src/cli/root.ts";
import { installHook } from "../src/hooks.ts";

export const CI_YAML = readFileSync(join(REPO_ROOT, ".github/workflows/ci.yml"), "utf8");
export const POLICY = readFileSync(join(REPO_ROOT, ".github/gitleaks.toml"), "utf8");
export const CHECKS = join(REPO_ROOT, "packages/checks");
export const EMAIL_PROGRAM = join(CHECKS, "src/email-scan.sh");

// Built at runtime so this test file never triggers CI's own email or secret scans.
export const at = (local: string, domain: string): string => [local, domain].join("@");
export const refused = at("synthetic", "carryjournal.com");
export const fakeToken = (): string => ["ghp", "_", "a1B2c3D4e5F6g7H8i9J0", "k1L2m3N4o5P6q7R8"].join("");

export const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108000000003a7e9b550000000a49444154789c63600000000200015d2bdb7e0000000049454e44ae426082",
  "hex",
);

function filesUnder(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.name === ".DS_Store") return [];
    return entry.isDirectory() ? filesUnder(dir, rel) : [rel];
  });
}

export function checksFiles(): Record<string, Buffer> {
  const files: Record<string, Buffer> = {
    "packages/checks/package.json": readFileSync(join(CHECKS, "package.json")),
  };
  for (const rel of filesUnder(join(CHECKS, "src"))) {
    files[`packages/checks/src/${rel}`] = readFileSync(join(CHECKS, "src", rel));
  }
  return files;
}

type Files = Readonly<Record<string, string | Buffer | null>>;

export function scratch({
  withChecks = true,
  install = withChecks,
}: { withChecks?: boolean; install?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), "cj-pre-push-test-"));
  const remote = join(root, "remote.git");
  const work = join(root, "work");
  const identity = at("synthetic", "example.com");
  const env = (path = process.env.PATH ?? "", extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({
    PATH: path,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "synthetic",
    GIT_AUTHOR_EMAIL: identity,
    GIT_COMMITTER_NAME: "synthetic",
    GIT_COMMITTER_EMAIL: identity,
    ...extra,
  });
  const git = (cwd: string, args: string[], extra: Record<string, string> = {}) => {
    const result = spawnSync("git", args, { cwd, env: env(undefined, extra), encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout.trim();
  };
  const commit = (files: Files, message = "change", extra: Record<string, string> = {}, cwd = work) => {
    const added: string[] = [];
    for (const [name, content] of Object.entries(files)) {
      if (content === null) git(cwd, ["rm", "-q", "--", name]);
      else {
        mkdirSync(dirname(join(cwd, name)), { recursive: true });
        writeFileSync(join(cwd, name), content);
        added.push(name);
      }
    }
    if (added.length > 0) git(cwd, ["add", "--", ...added]);
    git(cwd, ["commit", "-q", "--allow-empty", "-m", message], extra);
    return git(cwd, ["rev-parse", "HEAD"]);
  };

  git(root, ["init", "-q", "--bare", "-b", "main", remote]);
  git(root, ["clone", "-q", remote, work]);
  commit(
    {
      ".github/workflows/ci.yml": CI_YAML,
      ".github/gitleaks.toml": POLICY,
      "readme.txt": "synthetic\n",
      ...(withChecks ? checksFiles() : {}),
    },
    "base",
  );
  git(work, ["push", "-q", "origin", "main"]);
  if (install) installHook(work, { env: env() });

  const push = (args: string[] = ["origin", "HEAD:refs/heads/topic"], path?: string, cwd = work) => {
    const result = spawnSync("git", ["push", ...args], { cwd, env: env(path), encoding: "utf8" });
    const output = `${result.stdout}${result.stderr}`;
    const hook = output.split("\n").filter((line) => line.startsWith("pre-push:"));
    return { status: result.status ?? -1, output, hook: hook.join("\n") };
  };
  const remoteHas = (ref: string) =>
    spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], { cwd: remote, env: env() }).status === 0;
  return {
    root,
    remote,
    work,
    env,
    pinned: join(work, ".git", "carry-index-checks"),
    install: (options: { fromLocalMain?: boolean } = {}) => installHook(work, { env: env(), ...options }),
    git: (args: string[], extra?: Record<string, string>) => git(work, args, extra),
    commit,
    push,
    remoteHas,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

export function pathWithoutGitleaks(root: string): string {
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const tool of ["git", "node"]) {
    const found = spawnSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
    writeFileSync(join(bin, tool), `#!/bin/sh\nexec "${found}" "$@"\n`, { mode: 0o755 });
  }
  return [bin, "/usr/bin", "/bin"].join(delimiter);
}
