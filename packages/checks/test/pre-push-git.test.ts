import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { at, checksFiles, fakeToken, refused, scratch } from "./pre-push-helpers.ts";

// 30 s timeout: each test spawns git, node, gitleaks, and bash, exceeding 5 s under parallel runs.
describe("the pre-push hook git edge cases", { timeout: 30_000 }, () => {
  let repo: ReturnType<typeof scratch>;
  beforeEach(() => {
    repo = scratch();
  });
  afterEach(() => repo.cleanup());

  test("scans each pushed ref name on its own, so two names never match as one", () => {
    const main = repo.git(["rev-parse", "refs/remotes/origin/main"]);
    const { status, output, hook } = repo.push([
      "origin",
      `${main}:refs/tags/token=`,
      `${main}:refs/tags/V26Q4ZX498jrpWxL`,
    ]);
    expect(status, output).toBe(0);
    expect(hook).not.toContain("secret scan:");
    expect(hook).not.toContain("pushed ref");
  });

  test("lets through the noreply address agents name in their Co-Authored-By trailer", () => {
    repo.commit({ "notes.md": "fine\n" }, `fix\n\nCo-Authored-By: Claude <${at("noreply", "anthropic.com")}>`);
    const { status, output } = repo.push();
    expect(status, output).toBe(0);
  });

  test("reads the objects the push sends, not the ones a replace ref shows", () => {
    repo.git(["checkout", "-q", "-b", "leak"]);
    const leak = repo.commit({ "config.txt": `token = "${fakeToken()}"\n`, "notes.md": `Write to ${refused}.\n` });
    repo.git(["checkout", "-q", "-b", "clean", "main"]);
    const clean = repo.commit({ "notes.md": "fine\n" });
    repo.git(["replace", leak, clean]);
    const { status, output, hook } = repo.push(["origin", `${leak}:refs/heads/topic`]);
    expect(status, output).not.toBe(0);
    expect(hook).toContain("secret scan: gitleaks found 1 finding(s)");
    expect(hook).toContain("email scan: an address in the content of blob");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("takes main's checks as main's commit holds them, even when a replace ref swaps that commit", () => {
    repo.git(["checkout", "-q", "-b", "fake-main"]);
    const fake = repo.commit({
      ".github/gitleaks.toml": '[allowlist]\npaths = [".*"]\n',
      "packages/checks/src/cli/pre-push.ts": "process.exit(0);\n",
    });
    repo.git(["replace", repo.git(["rev-parse", "refs/remotes/origin/main"]), fake]);
    repo.git(["checkout", "-q", "-b", "next", "main"]);
    repo.commit({ "config.txt": `token = "${fakeToken()}"\n` });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain("secret scan: gitleaks found 1 finding(s)");
  });

  test("reads patches without text conversion, so a diff driver cannot mask a secret", () => {
    repo.git(["config", "diff.mask.textconv", "sed s/ghp_.*/MASKED/"]);
    writeFileSync(join(repo.work, ".git", "info", "attributes"), "config.txt diff=mask\n");
    repo.commit({ "config.txt": `token = "${fakeToken()}"\n`, "readme.txt": "synthetic, edited\n" });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain("secret scan: gitleaks found 1 finding(s)");
  });

  test("scans the same when the clone's config colours git's output", () => {
    repo.git(["config", "color.ui", "always"]);
    repo.commit({ "config.txt": `token = "${fakeToken()}"\n` });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain("secret scan: gitleaks found 1 finding(s)");
  });

  test("refuses to check a clone whose grafts file rewrites history", () => {
    const first = repo.commit({ "notes.md": "fine\n" });
    repo.commit({ "more.md": "fine\n" });
    writeFileSync(join(repo.work, ".git", "info", "grafts"), `${first}\n`);
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain("info/grafts");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("names a backup folder by its family and blob, never by its name", () => {
    const tip = repo.commit({ [`_backup-\u001b[2Kx-${refused}/a.txt`]: "synthetic\n" });
    const blob = repo.git(["rev-parse", `${tip}:_backup-\u001b[2Kx-${refused}/a.txt`]);
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain(`local-only path _backup-*/, blob ${blob} (in the pushed tree)`);
    expect(output).not.toContain("\u001b");
    expect(output).not.toContain("[2Kx");
    expect(output).not.toContain(refused);
  });

  test("leaves no temporary folder or worktree behind when its scan is killed", async () => {
    repo.commit({ "notes.md": "fine\n" });
    const bin = join(repo.root, "slow-bin");
    const marker = join(repo.root, "marker");
    mkdirSync(bin);
    writeFileSync(
      join(bin, "gitleaks"),
      `#!/bin/sh\n[ "$1" = version ] && { echo 8.30.1; exit 0; }\nprintf '%s %s %s\\n' "$PPID" "$$" "$TMPDIR" > "${marker}.new" && mv "${marker}.new" "${marker}"\nexec sleep 25\n`,
      { mode: 0o755 },
    );
    const child = spawn("git", ["push", "origin", "HEAD:refs/heads/topic"], {
      cwd: repo.work,
      env: repo.env([bin, process.env.PATH ?? ""].join(delimiter)),
      stdio: "ignore",
    });
    const exited = new Promise<number>((resolve) => child.on("close", (code) => resolve(code ?? -1)));
    const deadline = Date.now() + 20_000;
    while (!existsSync(marker)) {
      if (Date.now() > deadline) throw new Error("the checks never reached gitleaks");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const [checks = "", slow = "", folder = ""] = readFileSync(marker, "utf8").trim().split(" ");
    process.kill(Number(checks), "SIGINT");
    const status = await exited;
    process.kill(Number(slow), "SIGKILL");
    expect(status).not.toBe(0);
    expect(folder).not.toBe("");
    expect(existsSync(folder)).toBe(false);
    expect(repo.git(["worktree", "list", "--porcelain"]).match(/^worktree /gm)).toHaveLength(1);
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });
});

describe("the pre-push hook before origin/main has the checks", { timeout: 30_000 }, () => {
  let repo: ReturnType<typeof scratch>;
  let pin = "";
  beforeEach(() => {
    repo = scratch({ withChecks: false });
    pin = repo.commit(checksFiles(), "add the checks");
    repo.install({ fromLocalMain: true });
  });
  afterEach(() => repo.cleanup());

  const note = () =>
    `pre-push: note: origin/main has no privacy checks yet; the copy bun run hooks:install pinned runs (commit ${pin.slice(0, 12)})`;

  test("runs the copy pinned at install, with one note, never the checkout's", () => {
    repo.commit({
      "packages/checks/src/cli/pre-push.ts": "process.exit(0);\n",
      "config.txt": `token = "${fakeToken()}"\n`,
    });
    writeFileSync(join(repo.work, "packages/checks/src/email-scan.sh"), "exit 0\n");
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook.split("\n").filter((line) => line.includes("note: origin/main"))).toEqual([note()]);
    expect(hook).toContain("secret scan: gitleaks found 1 finding(s)");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("lets a clean push through with the pinned copy", () => {
    const { status, output, hook } = repo.push();
    expect(status, output).toBe(0);
    expect(hook).toContain(note());
  });

  test("refuses when origin/main has no checks and none are pinned, even though the checkout has them", () => {
    rmSync(repo.pinned, { recursive: true, force: true });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toBe(
      "pre-push: origin/main has no privacy checks and bun run hooks:install pinned none; run bun run hooks:install; push refused, nothing was sent",
    );
    expect(existsSync(join(repo.work, "packages/checks/src/cli/pre-push.ts"))).toBe(true);
  });
});
