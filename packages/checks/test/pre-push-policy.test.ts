import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { fakeToken, POLICY, pathWithoutGitleaks, refused, scratch } from "./pre-push-helpers.ts";

// 30 s timeout: each test spawns git, node, gitleaks, and bash, exceeding 5 s under parallel runs.
describe("the pre-push hook policy and remotes", { timeout: 30_000 }, () => {
  let repo: ReturnType<typeof scratch>;
  beforeEach(() => {
    repo = scratch();
  });
  afterEach(() => repo.cleanup());

  test("refuses a text file named as an image or font, even when a later commit removes it", () => {
    repo.commit({ "notes.png": `token = "${fakeToken()}"\n`, "FONT.WOFF2": "text\n" });
    repo.commit({ "notes.png": null, "FONT.WOFF2": null });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toMatch(/misnamed media: 2 blob\(s\) named as an image or font are text: [0-9a-f]{40} [0-9a-f]{40}/);
    expect(output).not.toContain("notes.png");
    expect(output).not.toContain(fakeToken());
  });

  test("refuses a Wrangler config the pushed branch holds, whatever the checkout has checked out", () => {
    repo.git(["checkout", "-q", "-b", "side"]);
    const sha = repo.commit({ "workers/kit/wrangler.jsonc": "{}\n" });
    repo.git(["checkout", "-q", "main"]);
    const { status, output, hook } = repo.push(["origin", "side:refs/heads/topic"]);
    expect(status, output).not.toBe(0);
    const blob = repo.git(["rev-parse", `${sha}:workers/kit/wrangler.jsonc`]);
    expect(hook).toContain(`Wrangler config, blob ${blob} (in the pushed tree)`);
    expect(hook).toContain(`Wrangler config, blob ${blob} (added by ${sha.slice(0, 12)})`);
    expect(output).not.toContain("wrangler.jsonc");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test.each([".gitleaksignore", ".gitleaks.toml"])("refuses a tracked %s", (name) => {
    repo.commit({ [name]: "synthetic\n" });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain(`secret scan: ${name} is not allowed in this repository`);
  });

  test("ignores an untracked .gitleaksignore in the checkout", () => {
    repo.commit({ "config.txt": `token = "${fakeToken()}"\n` });
    const policy = join(repo.root, "policy.toml");
    writeFileSync(policy, POLICY);
    const report = join(repo.root, "report.json");
    const scan = () =>
      spawnSync(
        "gitleaks",
        ["git", "--no-banner", "--config", policy, "--report-path", report, "--exit-code", "1", "."],
        {
          cwd: repo.work,
          encoding: "utf8",
        },
      ).status;
    expect(scan()).toBe(1);
    const fingerprints = (JSON.parse(readFileSync(report, "utf8")) as { Fingerprint: string }[]).map(
      (f) => f.Fingerprint,
    );
    writeFileSync(join(repo.work, ".gitleaksignore"), `${fingerprints.join("\n")}\n`);
    expect(scan()).toBe(0);
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain("secret scan: gitleaks found 1 finding(s)");
  });

  test("scans with main's policy and checks, even when the pushed commit replaces all three", () => {
    repo.commit({
      ".github/gitleaks.toml": '[allowlist]\npaths = [".*"]\n',
      "packages/checks/src/cli/pre-push.ts": "process.exit(0);\n",
      "packages/checks/src/email-scan.sh": "exit 0\n",
      "config.txt": `token = "${fakeToken()}"\n`,
      "notes.md": `Write to ${refused}.\n`,
    });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain("the pushed commits change .github/gitleaks.toml; the scan uses origin/main's copy");
    expect(hook).toContain("secret scan: gitleaks found 1 finding(s)");
    expect(hook).toContain("email scan: an address in the content of blob");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("refuses with a fixed message, naming no remote, when main has not been fetched", () => {
    repo.commit({ "notes.md": "fine\n" });
    repo.git(["update-ref", "-d", "refs/remotes/origin/main"]);
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toBe(
      "pre-push: no fetched origin/main to take the checks from; run git fetch origin and push again; push refused, nothing was sent",
    );
    expect(hook).not.toContain(repo.root);
  });

  test("never prints the remote's URL, even when the push names a URL", () => {
    repo.commit({ "notes.md": `Write to ${refused}.\n` });
    const { status, output, hook } = repo.push([repo.remote, "HEAD:refs/heads/topic"]);
    expect(status, output).not.toBe(0);
    expect(hook).toContain("email scan:");
    expect(hook).not.toContain(repo.remote);
    expect(hook).not.toContain(repo.root);
  });

  test("refuses every push but a deletion when gitleaks is not installed, naming the install command", () => {
    repo.commit({ "notes.md": "fine\n" });
    const { status, output, hook } = repo.push(undefined, pathWithoutGitleaks(repo.root));
    expect(status, output).not.toBe(0);
    expect(hook).toContain("brew install gitleaks");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("takes the checks from origin/main when the push goes to another remote, never from that remote", () => {
    const fork = join(repo.root, "fork.git");
    repo.git(["init", "-q", "--bare", "-b", "main", fork]);
    repo.git(["checkout", "-q", "-b", "forked"]);
    repo.commit({
      ".github/gitleaks.toml": '[allowlist]\npaths = [".*"]\n',
      "packages/checks/src/cli/pre-push.ts": "process.exit(0);\n",
    });
    repo.git(["--git-dir", fork, "fetch", "-q", repo.work, "forked:refs/heads/main"]);
    repo.git(["remote", "add", "fork", fork]);
    repo.git(["fetch", "-q", "fork"]);
    repo.git(["checkout", "-q", "-b", "next", "main"]);
    repo.commit({ "config.txt": `token = "${fakeToken()}"\n` });
    const { status, output, hook } = repo.push(["fork", "HEAD:refs/heads/topic"]);
    expect(status, output).not.toBe(0);
    expect(hook).toContain("secret scan: gitleaks found 1 finding(s)");
    expect(hook).not.toContain("warning");
  });

  test("refuses a pushed object that is not a commit", () => {
    repo.git(["tag", "tree-tag", "HEAD^{tree}"]);
    const tree = repo.git(["rev-parse", "HEAD^{tree}"]);
    const { status, output, hook } = repo.push(["origin", "refs/tags/tree-tag"]);
    expect(status, output).not.toBe(0);
    expect(hook).toContain(`refs/tags/tree-tag: ${tree.slice(0, 12)} is not a commit; the hook checks commits only`);
    expect(repo.remoteHas("refs/tags/tree-tag")).toBe(false);
  });

  test("runs from any worktree of the clone, as the launcher sits in the shared Git folder", () => {
    const other = join(repo.root, "other");
    repo.git(["worktree", "add", "-q", "-b", "elsewhere", other]);
    repo.commit({ "notes.md": `Write to ${refused}.\n` }, "change", {}, other);
    const { status, output, hook } = repo.push(undefined, undefined, other);
    expect(status, output).not.toBe(0);
    expect(hook).toContain("email scan:");
  });
});
