import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { at, fakeToken, refused, scratch } from "./pre-push-helpers.ts";

// 30 s timeout: each test spawns git, node, gitleaks, and bash, exceeding 5 s under parallel runs.
describe("the pre-push hook metadata and ref names", { timeout: 30_000 }, () => {
  let repo: ReturnType<typeof scratch>;
  beforeEach(() => {
    repo = scratch();
  });
  afterEach(() => repo.cleanup());

  test("refuses an address or a secret in a commit message, naming the commit only", () => {
    const address = repo.commit({ "a.md": "a\n" }, `fix\n\nCo-authored-by: friend <${refused}>`);
    const secret = repo.commit({ "b.md": "b\n" }, `fix\n\ntoken = "${fakeToken()}"`);
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain(`email scan: an address in the message or names of commit ${address.slice(0, 12)}`);
    expect(hook).not.toContain(`email scan: an address in the message or names of commit ${secret.slice(0, 12)}`);
    expect(hook).toMatch(new RegExp(`secret scan: [\\w-]+ in the message or names of commit ${secret.slice(0, 12)}`));
    expect(output).not.toContain(refused);
    expect(output).not.toContain(fakeToken());
    expect(output).not.toContain("friend");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("refuses an address or a secret in an annotated tag's message, naming the tag only", () => {
    repo.commit({ "notes.md": "fine\n" });
    expect(repo.push().status).toBe(0);
    repo.git(["tag", "-a", "-m", `release\n\nsee ${refused} for ${fakeToken()}`, "v1"]);
    const tag = repo.git(["rev-parse", "refs/tags/v1"]);
    const { status, output, hook } = repo.push(["origin", "refs/tags/v1"]);
    expect(status, output).not.toBe(0);
    expect(hook).toContain(`email scan: an address in the message or names of tag ${tag.slice(0, 12)}`);
    expect(hook).toMatch(new RegExp(`secret scan: [\\w-]+ in the message or names of tag ${tag.slice(0, 12)}`));
    expect(output).not.toContain(refused);
    expect(output).not.toContain(fakeToken());
    expect(repo.remoteHas("refs/tags/v1")).toBe(false);
  });

  test("reads a message line that starts like a header", () => {
    const address = repo.commit({ "a.md": "a\n" }, `fix\n\nauthor friend <${refused}>`);
    const secret = repo.commit({ "b.md": "b\n" }, `fix\n\ntagger token = "${fakeToken()}"`);
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain(`email scan: an address in the message or names of commit ${address.slice(0, 12)}`);
    expect(hook).toMatch(new RegExp(`secret scan: [\\w-]+ in the message or names of commit ${secret.slice(0, 12)}`));
  });

  test("refuses an address in an author or committer name, naming the commit only", () => {
    const author = repo.commit({ "a.md": "a\n" }, "a", { GIT_AUTHOR_NAME: refused });
    const committer = repo.commit({ "b.md": "b\n" }, "b", { GIT_COMMITTER_NAME: refused });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain(`email scan: an address in the message or names of commit ${author.slice(0, 12)}`);
    expect(hook).toContain(`email scan: an address in the message or names of commit ${committer.slice(0, 12)}`);
    expect(hook).not.toContain("is not on the allow-list");
    expect(output).not.toContain(refused);
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("refuses an address in an annotated tag's tagger name, naming the tag only", () => {
    repo.commit({ "notes.md": "fine\n" });
    expect(repo.push().status).toBe(0);
    repo.git(["tag", "-a", "-m", "release", "v1"], { GIT_COMMITTER_NAME: refused });
    const tag = repo.git(["rev-parse", "refs/tags/v1"]);
    const { status, output, hook } = repo.push(["origin", "refs/tags/v1"]);
    expect(status, output).not.toBe(0);
    expect(hook).toContain(`email scan: an address in the message or names of tag ${tag.slice(0, 12)}`);
    expect(output).not.toContain(refused);
    expect(repo.remoteHas("refs/tags/v1")).toBe(false);
  });

  test("refuses a scan of commit and tag text that gitleaks did not read in full", () => {
    const base = repo.git(["rev-parse", "HEAD"]);
    const tree = repo.git(["rev-parse", "HEAD^{tree}"]);
    const identity = `synthetic <${at("synthetic", "example.com")}> 1796380000 +0000`;
    const object = [
      `tree ${tree}`,
      `parent ${base}`,
      `x-pad ${"a".repeat(250)}ustar header`,
      `author ${identity}`,
      `committer ${identity}`,
      "",
      "fix",
      "",
      `token = "${fakeToken()}"`,
      "",
    ].join("\n");
    const made = spawnSync("git", ["hash-object", "-t", "commit", "-w", "--literally", "--stdin"], {
      cwd: repo.work,
      env: repo.env(),
      input: object,
      encoding: "utf8",
    });
    expect(made.status, made.stderr).toBe(0);
    const sha = made.stdout.trim();
    const { status, output, hook } = repo.push(["origin", `${sha}:refs/heads/topic`]);
    expect(status, output).not.toBe(0);
    expect(hook).toMatch(
      /secret scan: gitleaks read \d+ of \d+ bytes of commit and tag text; refusing an incomplete scan/,
    );
    expect(output).not.toContain(fakeToken());
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("refuses an address in a pushed branch or tag name, naming the ref by position", () => {
    repo.commit({ "notes.md": "fine\n" });
    const { status, output, hook } = repo.push(["origin", "HEAD:refs/heads/topic", `HEAD:refs/heads/to-${refused}`]);
    expect(status, output).not.toBe(0);
    expect(hook).toContain("pre-push: pushed ref 2: email scan: an address in the remote ref's name");
    expect(hook).toContain("pre-push: refs/heads/topic: 1 new commit(s) checked");
    expect(hook).not.toContain(refused);
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("refuses a token in a pushed branch or tag name, naming the ref by position, even with no new commit", () => {
    const main = repo.git(["rev-parse", "refs/remotes/origin/main"]);
    const { status, output, hook } = repo.push([
      "origin",
      `${main}:refs/heads/plain`,
      `${main}:refs/tags/v-${fakeToken()}`,
    ]);
    expect(status, output).not.toBe(0);
    expect(hook).toMatch(/pre-push: pushed ref 2: secret scan: \S+ in the remote ref's name/);
    expect(hook).toContain("pre-push: refs/heads/plain: 0 new commit(s) checked");
    expect(output).not.toContain(fakeToken());
    expect(repo.remoteHas("refs/heads/plain")).toBe(false);
  });

  test("refuses a token in the name of a file a commit adds, naming the commit and the file's position only", () => {
    const tip = repo.commit({ [`config-${fakeToken()}.txt`]: "fine\n", "notes.md": "fine\n" });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toMatch(new RegExp(`secret scan: \\S+ in the name of added file 1 of commit ${tip.slice(0, 12)}`));
    expect(hook).not.toContain("added file 2 of");
    expect(output).not.toContain(fakeToken());
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("lets through file names and commit text that start like a binary", () => {
    const files = repo.commit({ "MZ-notes.md": "fine\n", "PK\u0003\u0004-name.txt": "fine\n" });
    const tree = repo.git(["rev-parse", `${files}^{tree}`]);
    const identity = `synthetic <${at("synthetic", "example.com")}> 1796380000 +0000`;
    const object = [
      `tree ${tree}`,
      `parent ${files}`,
      "%PDF-1.7 header",
      `author ${identity}`,
      `committer ${identity}`,
      "",
      "notes",
      "",
    ].join("\n");
    const made = spawnSync("git", ["hash-object", "-t", "commit", "-w", "--literally", "--stdin"], {
      cwd: repo.work,
      env: repo.env(),
      input: object,
      encoding: "utf8",
    });
    expect(made.status, made.stderr).toBe(0);
    const { status, output, hook } = repo.push(["origin", `${made.stdout.trim()}:refs/heads/topic`]);
    expect(status, output).toBe(0);
    expect(hook).toContain("pre-push: refs/heads/topic: 2 new commit(s) checked");
  });

  test("refuses a scan of added file names that gitleaks did not read in full", () => {
    // "ustar" at byte 257 makes gitleaks misclassify the scan file as a tar archive.
    repo.commit({
      [`${"a".repeat(200)}/${"b".repeat(55)}ustar.txt`]: "fine\n",
      [`config-${fakeToken()}.txt`]: "fine\n",
    });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toMatch(
      /secret scan: gitleaks read \d+ of \d+ bytes of the added file names; refusing an incomplete scan/,
    );
    expect(output).not.toContain(fakeToken());
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("checks a push whose source is a revision expression with spaces", () => {
    repo.commit({ "notes.md": "fine\n" });
    const { status, output, hook } = repo.push(["origin", "HEAD@{0 seconds ago}:refs/heads/topic"]);
    expect(status, output).toBe(0);
    expect(hook).toContain("pre-push: refs/heads/topic: 1 new commit(s) checked");
  });

  test("pushes to a branch whose name holds a no-break space, which Git allows", () => {
    repo.commit({ "notes.md": "fine\n" });
    const { status, output, hook } = repo.push(["origin", "HEAD:refs/heads/topic\u00a0name"]);
    expect(status, output).toBe(0);
    expect(hook).toContain("pre-push: refs/heads/topic\u00a0name: 1 new commit(s) checked");
  });
});
