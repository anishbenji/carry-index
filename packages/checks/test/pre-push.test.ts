import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { REPO_ROOT } from "../src/cli/root.ts";
import { installHook } from "../src/hooks.ts";
import {
  isTextBlob,
  localOnlyRoot,
  messageText,
  parsePushInput,
  pinnedGitleaksVersion,
  secretScan,
} from "../src/pre-push.ts";
import { isWranglerConfig } from "../src/wall.ts";

const CI_YAML = readFileSync(join(REPO_ROOT, ".github/workflows/ci.yml"), "utf8");
const POLICY = readFileSync(join(REPO_ROOT, ".github/gitleaks.toml"), "utf8");
const CHECKS = join(REPO_ROOT, "packages/checks");
const EMAIL_PROGRAM = join(CHECKS, "src/email-scan.sh");

// Built at run time, so this file holds no address or token for CI's own scans to find. The refused address is one
// at the site's own domain that is not its public alias: synthetic, and outside the allow-list.
const at = (local: string, domain: string): string => [local, domain].join("@");
const refused = at("synthetic", "carryjournal.com");
const fakeToken = (): string => ["ghp", "_", "a1B2c3D4e5F6g7H8i9J0", "k1L2m3N4o5P6q7R8"].join("");

/** A valid 1x1 greyscale PNG: binary, with NUL bytes in its first few. */
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108000000003a7e9b550000000a49444154789c63600000000200015d2bdb7e0000000049454e44ae426082",
  "hex",
);

describe("the shared email program reads encoded separators in Git metadata", () => {
  const alias = at("hello", "carryjournal.com");
  const additionalSeparators = [
    "%2540",
    "%252540",
    "&#064;",
    "&#x040;",
    "&#64",
    "&commat;",
    "\\x40",
    "\\u0040",
    "\\u{00040}",
    "%26%2364%3B",
    "&amp;#64;",
    "\\u&lcub;40&rcub;",
    "\\u&lbrace;40&rbrace;",
  ];

  function scan(mode: string, input: string, cwd = REPO_ROOT) {
    return spawnSync("bash", [EMAIL_PROGRAM, mode], { cwd, input, encoding: "utf8" });
  }

  test.each(["@", "%40", "&#64;", "&#x40;", "&#X40;"])("reads whole identities with %s", (separator) => {
    const allowed = ["someone", "example.org"].join(separator);
    const forbidden = alias.toUpperCase().replace("@", separator);
    const quoted = [`"x ${alias.replace("@", separator)}"`, "example.org"].join(separator);
    const { status, stdout } = scan("identities", [allowed, forbidden, quoted].join("\n"));
    expect(stdout).toBe("identity 2\nidentity 3\n");
    expect(status).toBe(1);
    const mixed = scan("identities", at(`"x ${alias.replace("@", separator)}"`, "example.org"));
    expect(mixed.stdout).toBe("identity 1\n");
    expect(mixed.status).toBe(1);
  });

  test.each(["@", "%40", "&#64;", "&#x40;", "&#X40;", "&#x40", ...additionalSeparators])(
    "reads whole identities with repeated or mixed %s separators",
    (separator) => {
      const repeated = ["someone", "mail.example.net", "mail.example.org"].join(separator);
      const mixed = at(["someone", "mail.example.net"].join(separator), "mail.example.org");
      const { status, stdout } = scan("identities", [repeated, mixed].join("\n"));
      expect(stdout).toBe("identity 1\nidentity 2\n");
      expect(status).toBe(1);
    },
  );

  test.each(additionalSeparators)("recognizes %s as a separator while preserving the local part", (separator) => {
    const allowed = ["someone", "example.org"].join(separator);
    const forbidden = ["x%40hello", "carryjournal.com"].join(separator);
    const quoted = [`"x ${alias.replace("@", separator)}"`, "example.org"].join(separator);
    const { status, stdout } = scan("refs", [allowed, forbidden, quoted].join("\n"));
    expect(stdout).toBe("ref 2\nref 3\n");
    expect(status).toBe(1);
  });

  test("preserves the allowed domain on a continuation of the public alias", () => {
    const address = `${alias}.example.org`;
    for (const separator of ["@", "%40", "&#64;", "&#x40;", "&#X40;"]) {
      const result = scan("refs", `refs/heads/${address.replace("@", separator)}\n`);
      expect(result.stdout).toBe("");
      expect(result.status).toBe(0);
    }
  });

  test("reads a semicolonless hexadecimal reference before a non-hexadecimal domain label", () => {
    const { status, stdout } = scan("identities", ["someone", "mail.example.org"].join("&#x40"));
    expect(stdout).toBe("");
    expect(status).toBe(0);
  });

  test.each(["%40", "&#64;", "&#x40;", "&#X40;"])("reads ref names and commit messages with %s", (separator) => {
    const allowed = ["someone", "example.org"].join(separator);
    const forbidden = alias.toUpperCase().replace("@", separator);
    const refs = scan("refs", `refs/heads/${allowed}\nrefs/heads/${forbidden}\n`);
    expect(refs.stdout).toBe("ref 2\n");
    expect(refs.status).toBe(1);

    const root = mkdtempSync(join(tmpdir(), "cj-email-message-"));
    try {
      const git = (args: readonly string[]) => {
        const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
        expect(result.status, result.stderr).toBe(0);
        return result.stdout.trim();
      };
      git(["init", "-q"]);
      const commit = (message: string) => {
        git([
          "-c",
          "user.name=Synthetic",
          "-c",
          `user.email=${at("someone", "example.org")}`,
          "commit",
          "--allow-empty",
          "-qm",
          message,
        ]);
        return git(["rev-parse", "HEAD"]);
      };
      const clean = commit(allowed);
      const hit = commit(forbidden);
      const messages = scan("messages", `${clean}\n${hit}\n`, root);
      expect(messages.stdout).toBe(`message ${hit}\n`);
      expect(messages.status).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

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
    // Git passes a revision expression as written, spaces included: the three fields after it hold none.
    expect(parsePushInput(`HEAD@{1 day ago} ${a} refs/heads/x ${zero}\n`)).toEqual([
      { localRef: "HEAD@{1 day ago}", localSha: a, remoteRef: "refs/heads/x", remoteSha: zero },
    ]);
    expect(() => parsePushInput(`HEAD@{1 day ago} ${a} refs/heads/x  ${zero}`)).toThrow(/unexpected input/);
    // A ref name may hold any space but an ASCII one (Git allows a no-break space); only ASCII spaces split fields.
    expect(parsePushInput(`refs/heads/topic name ${a} refs/heads/topic name ${zero}`)).toEqual([
      { localRef: "refs/heads/topic name", localSha: a, remoteRef: "refs/heads/topic name", remoteSha: zero },
    ]);
  });

  test.each([
    ["handoffs/2026-12-03/README.md", "handoffs/"],
    ["Research/page.html", "Research/"],
    ["design/carry-journal-v30.html", "design/"],
    ["reports/run.md", "reports/"],
    ["_backup-2026-12-03-data/x.yaml", "_backup-2026-12-03-data/"],
    ["data/my-bags.yaml", "data/my-bags.yaml"],
    ["data/MY-NOTES.yaml", "data/my-notes.yaml"],
    ["drawings/raw source images/bag.jpg", "drawings/raw source images/"],
    ["drawings/Gemini-Inputs/mmtm/a.png", "drawings/Gemini-Inputs/"],
    ["_backup-archive-2026-12.tar.xz", "_backup-archive-2026-12.tar.xz"],
    [".claude/settings.json", ".claude/"],
    ["data/airlines/willmybagfit-seed.psv", "data/airlines/willmybagfit-seed.psv"],
  ])("%s is local-only", (path, root) => {
    expect(localOnlyRoot(path)).toBe(root);
  });

  test.each([
    "docs/design/notes.md",
    "apps/web/src/handoffs.ts",
    "data/my-bags.yaml.example",
    "data/bags.yaml",
    "reportsx/a",
    "drawings/aer-travel-pack/sketch/a.svg",
    "tools/_backup-archive-2026-12.tar.xz",
    "data/airlines/airlines.yaml",
    "docs/.claude/x",
  ])("%s is not local-only", (path) => {
    expect(localOnlyRoot(path)).toBeUndefined();
  });

  test.each([
    "wrangler.jsonc",
    "workers/kit/wrangler.toml",
    "apps/web/wrangler-preview.json",
    "cloudflare.config.ts",
    ".wrangler/deploy/config.json",
  ])("%s is a Wrangler config", (path) => {
    expect(isWranglerConfig(path)).toBe(true);
  });

  test.each(["docs/wrangler.md", "packages/deploy/src/wrangler-args.ts"])("%s is not a Wrangler config", (path) => {
    expect(isWranglerConfig(path)).toBe(false);
  });

  // CI's step reads a blob as text when grep -I finds no NUL byte; the hook looks at the first 8000 bytes, as git
  // does, so it refuses at least everything CI refuses. Every image and font format starts with a NUL in its header.
  test.each([
    { what: "text", bytes: Buffer.from("token\n"), text: true },
    { what: "a PNG", bytes: PNG, text: false },
    { what: "an empty file (CI's grep finds no line in it)", bytes: Buffer.alloc(0), text: false },
    {
      what: "text with a NUL only after 8000 bytes",
      bytes: Buffer.concat([Buffer.alloc(8000, 0x61), Buffer.from([0])]),
      text: true,
    },
  ])("$what is text: $text", ({ bytes, text }) => {
    expect(isTextBlob(bytes)).toBe(text);
  });

  test("reads a commit or tag object's text without its id headers and its identities' emails and dates, only from the header block", () => {
    const object = [
      "tree 1111",
      "parent 2222",
      "author A <a> 1 +0000",
      "committer C <c> 1 +0000",
      "mergetag object 3333",
      " tagger T <t> 1 +0000",
      "",
      "subject",
      "",
      "author still read",
      "tagger too",
    ].join("\n");
    expect(messageText(object)).toBe(
      [
        "author A",
        "committer C",
        "mergetag object 3333",
        " tagger T <t> 1 +0000",
        "",
        "subject",
        "",
        "author still read",
        "tagger too",
      ].join("\n"),
    );
    expect(messageText("tree 1111\nauthor A <a> 1 +0000")).toBe("author A");
    expect(messageText("tree 1111\nauthor Name <a> 1 +0000 extra")).toBe("author Name <a> 1 +0000 extra");
  });

  test("reads CI's gitleaks pin from ci.yml", () => {
    expect(pinnedGitleaksVersion(CI_YAML)).toMatch(/^\d+\.\d+\.\d+$/);
  });

  // CI installs it in the packages/checks unit-test leg; without it every push test below fails, so none is ever skipped.
  test("gitleaks is installed, so the push tests run", () => {
    const found = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
    expect(found.error, "gitleaks is not on PATH").toBeUndefined();
    expect(found.status).toBe(0);
  });
});

describe("the secret scan of text the hook builds", () => {
  const scanned = (items: string[], kind: "message" | "ref" | "path") => {
    const work = mkdtempSync(join(tmpdir(), "cj-secret-scan-"));
    try {
      const policy = join(work, "policy.toml");
      writeFileSync(policy, POLICY);
      return secretScan(items, kind, policy, work, "the test items");
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  };

  test("finds a token in one of 3,501 added file names, wherever it falls among them", () => {
    // 3,500 harmless names and one holding the token, placed where one joined stream of all the names split the token
    // across two of gitleaks 8.30.1's fragments while every byte was counted (found by search): each is read alone.
    const names = Array.from({ length: 3500 }, (_, i) => {
      const n = String(i).padStart(4, "0");
      return `assets/fixture-${n}/harmless-file-name-${n}.txt`;
    });
    names.splice(1939, 0, `assets/fixture-1938/z-${fakeToken()}.txt`);
    expect(scanned(names, "path")).toEqual({ hits: [{ item: 1939, rule: "github-pat" }] });
    // About 2 s alone on a laptop; on a loaded CI runner it passed vitest's 5 s default (PR #61, 4 Dec 2026).
  }, 30_000);

  test("reads in full, and passes, items that start like a binary", () => {
    expect(scanned(["MZ-notes.md", "PK\u0003\u0004-name.txt", "%PDF-1.7 notes", "BZh91AY&SY.txt"], "path")).toEqual({
      hits: [],
    });
  });

  test("never matches across two items", () => {
    expect(scanned(["refs/tags/token=", "refs/tags/V26Q4ZX498jrpWxL"], "ref")).toEqual({ hits: [] });
  });

  test("refuses a scan in which gitleaks skipped an item that starts like an archive", () => {
    // "ustar" at byte 257 of the file (256 of the item, after the scan's one-line lead) is a tar header to gitleaks.
    const result = scanned(["fine", `${"a".repeat(256)}ustar header`, `token = "${fakeToken()}"`], "message");
    expect(result).toEqual({
      refused: expect.stringMatching(/^secret scan: gitleaks read \d+ of \d+ bytes of the test items; refusing/),
    });
  });
});

describe("the email program", () => {
  const identities = (lines: string[]) =>
    spawnSync("bash", ["--noprofile", "--norc", EMAIL_PROGRAM, "identities"], {
      input: `${lines.join("\n")}\n`,
      encoding: "utf8",
    });

  test("allows only the addresses CI's rule allows, each read whole", () => {
    const result = identities([
      at("12345+someone", "users.noreply.github.com"),
      at("someone", "example.com"),
      at("someone", "mail.example.org"),
      at("hello", "carryjournal.com"),
      refused,
      "",
      at("someone", "localhost"),
      at("someone", "example.com.mail-provider.org"),
    ]);
    expect(result.status, result.stderr).toBe(1);
    expect(result.stdout.trim().split("\n")).toEqual(["identity 5", "identity 6", "identity 7", "identity 8"]);
    expect(result.stdout).not.toContain("@");
  });

  test("cuts identity headers without a process per header, so 1,500 of them cost no more processes than one", () => {
    const dir = mkdtempSync(join(tmpdir(), "cj-email-program-"));
    try {
      const env = { PATH: process.env.PATH ?? "", HOME: dir, GIT_CONFIG_NOSYSTEM: "1" };
      expect(spawnSync("git", ["init", "-q", dir], { env }).status).toBe(0);
      const shims = join(dir, "shims");
      const count = join(dir, "count");
      mkdirSync(shims);
      // Each external tool the program runs, wrapped to count its starts.
      for (const tool of ["cat", "git", "grep", "mktemp", "rm", "sed"]) {
        const real = spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
        writeFileSync(join(shims, tool), `#!/bin/sh\necho ${tool} >> "${count}"\nexec "${real}" "$@"\n`, {
          mode: 0o755,
        });
      }
      const identity = `synthetic <${at("synthetic", "example.com")}> 1796380000 +0000`;
      const scan = (taggers: string[]) => {
        const object = [
          "tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904",
          `author ${identity}`,
          `committer ${identity}`,
          ...taggers.map((name) => `tagger ${name} <${at("t", "example.com")}> 1 +0000`),
          "",
          "fix",
          "",
        ].join("\n");
        const made = spawnSync("git", ["hash-object", "-t", "commit", "-w", "--literally", "--stdin"], {
          cwd: dir,
          env,
          input: object,
          encoding: "utf8",
        });
        expect(made.status, made.stderr).toBe(0);
        writeFileSync(count, "");
        const result = spawnSync("bash", ["--noprofile", "--norc", EMAIL_PROGRAM, "messages"], {
          cwd: dir,
          env: { ...env, PATH: `${shims}${delimiter}${env.PATH}` },
          input: made.stdout,
          encoding: "utf8",
        });
        const processes = readFileSync(count, "utf8")
          .split("\n")
          .filter((l) => l !== "").length;
        return { result, sha: made.stdout.trim(), processes };
      };
      const one = scan(["T"]);
      const many = scan(Array.from({ length: 1500 }, (_, i) => `T${i}`));
      expect(one.result.status, one.result.stderr).toBe(0);
      expect(many.result.status, many.result.stderr).toBe(0);
      expect(one.processes).toBeGreaterThan(0);
      expect(many.processes).toBe(one.processes);
      const hidden = scan([...Array.from({ length: 1499 }, (_, i) => `T${i}`), `T ${refused}`]);
      expect(hidden.result.status, hidden.result.stderr).toBe(1);
      expect(hidden.result.stdout).toBe(`message ${hidden.sha}\n`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  test("refuses a usage error with exit 2", () => {
    const result = spawnSync("bash", ["--noprofile", "--norc", EMAIL_PROGRAM, "blobs", "HEAD"], { encoding: "utf8" });
    expect(result.status).toBe(2);
  });
});

/** Every file under `dir`, relative to it. */
function filesUnder(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.name === ".DS_Store") return [];
    return entry.isDirectory() ? filesUnder(dir, rel) : [rel];
  });
}

/** This repository's privacy checks, as the files a scratch repository's commit holds. */
function checksFiles(): Record<string, Buffer> {
  const files: Record<string, Buffer> = {
    "packages/checks/package.json": readFileSync(join(CHECKS, "package.json")),
  };
  for (const rel of filesUnder(join(CHECKS, "src"))) {
    files[`packages/checks/src/${rel}`] = readFileSync(join(CHECKS, "src", rel));
  }
  return files;
}

type Files = Readonly<Record<string, string | Buffer | null>>;

/**
 * A scratch clone of a bare remote whose main holds CI's policy and, unless `withChecks` is false, this repository's
 * privacy checks; unless `install` is false, the launcher is installed after main is pushed, as `bun run
 * hooks:install` does.
 */
function scratch({ withChecks = true, install = withChecks }: { withChecks?: boolean; install?: boolean } = {}) {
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
  // The base reaches the remote before the launcher is installed: it is the fixture, not what the tests push.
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
    /** Where `bun run hooks:install` pins its reviewed copy of the checks: the Git folder every worktree shares. */
    pinned: join(work, ".git", "carry-index-checks"),
    install: (options: { fromLocalMain?: boolean } = {}) => installHook(work, { env: env(), ...options }),
    git: (args: string[], extra?: Record<string, string>) => git(work, args, extra),
    commit,
    push,
    remoteHas,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

/** A PATH with git, node and the system tools but not gitleaks. */
function pathWithoutGitleaks(root: string): string {
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const tool of ["git", "node"]) {
    const found = spawnSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
    writeFileSync(join(bin, tool), `#!/bin/sh\nexec "${found}" "$@"\n`, { mode: 0o755 });
  }
  return [bin, "/usr/bin", "/bin"].join(delimiter);
}

// Each test runs the real launcher through git push: git, node, gitleaks and bash as child processes. Under the
// whole workspace's parallel test run that can pass vitest's 5 s default without anything being wrong.
describe("the pre-push hook", { timeout: 30_000 }, () => {
  let repo: ReturnType<typeof scratch>;
  beforeEach(() => {
    repo = scratch();
  });
  afterEach(() => repo.cleanup());

  test("lets a clean push through, checking only its new commit", () => {
    repo.commit({ "notes.md": `Write to ${at("someone", "example.com")}.\n`, "logo.png": PNG });
    const { status, output, hook } = repo.push();
    expect(status, output).toBe(0);
    expect(hook).toContain("pre-push: refs/heads/topic: 1 new commit(s) checked");
    expect(hook).toContain("pre-push: privacy checks passed");
    expect(hook).not.toContain("warning");
    expect(repo.remoteHas("refs/heads/topic")).toBe(true);
  });

  test("lets a deletion through without any scan, even with no gitleaks", () => {
    repo.commit({ "notes.md": "fine\n" });
    expect(repo.push().status).toBe(0);
    const { status, output } = repo.push(["origin", ":refs/heads/topic"], pathWithoutGitleaks(repo.root));
    expect(status, output).toBe(0);
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("checks only the commits after the remote branch's, and refuses a secret one of them adds", () => {
    const first = repo.commit({ "notes.md": "fine\n" });
    expect(repo.push().status).toBe(0);
    const second = repo.commit({ "config.txt": `token = "${fakeToken()}"\n` });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain("1 new commit(s) checked");
    expect(hook).toContain(`secret scan: gitleaks found 1 finding(s)`);
    expect(hook).toMatch(new RegExp(`in commit ${second.slice(0, 12)}, blob [0-9a-f]{40}, line 1`));
    expect(hook).not.toContain(first.slice(0, 12));
    expect(repo.git(["rev-parse", "refs/remotes/origin/topic"])).toBe(first);
  });

  test("refuses a secret, printing only the rule, commit, blob and line, and keeps no report", () => {
    const sha = repo.commit({ "config.txt": `token = "${fakeToken()}"\n` });
    const blob = repo.git(["rev-parse", `${sha}:config.txt`]);
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toMatch(new RegExp(`secret scan: [\\w-]+ in commit ${sha.slice(0, 12)}, blob ${blob}, line 1`));
    expect(output).not.toContain("config.txt");
    expect(output).not.toContain(fakeToken());
    expect(output).not.toContain("synthetic@");
    const gitDir = repo.git(["rev-parse", "--path-format=absolute", "--git-dir"]);
    expect(readdirSync(gitDir).filter((name) => name.includes("gitleaks"))).toEqual([]);
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("refuses an address a commit adds, even when a later commit removes it, naming neither", () => {
    repo.commit({ "notes.md": `Write to ${refused}.\n` });
    repo.commit({ "notes.md": "No address.\n" });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toMatch(/email scan: an address in the content of blob [0-9a-f]{40} \(added by [0-9a-f]{12}\)/);
    expect(output).not.toContain(refused);
    expect(output).not.toContain("notes.md");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("refuses an address in a file name", () => {
    repo.commit({ [`to-${refused}.txt`]: "clean\n" });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toMatch(/email scan: an address in the name of blob [0-9a-f]{40}/);
    expect(output).not.toContain(refused);
  });

  test("refuses author and committer emails off the allow-list, naming the commit, not the address", () => {
    const author = repo.commit({ "a.md": "a\n" }, "a", { GIT_AUTHOR_EMAIL: refused });
    const committer = repo.commit({ "b.md": "b\n" }, "b", { GIT_COMMITTER_EMAIL: refused });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain(`the author email of commit ${author.slice(0, 12)} is not on the allow-list`);
    expect(hook).toContain(`the committer email of commit ${committer.slice(0, 12)} is not on the allow-list`);
    expect(hook).not.toContain(`the committer email of commit ${author.slice(0, 12)}`);
    // The identity check alone reads identity emails; the message scan reads only the names.
    expect(hook).not.toContain("in the message or names of");
    expect(output).not.toContain(refused);
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("refuses an annotated tag whose tagger email is off the allow-list, and lets an allowed one through", () => {
    repo.commit({ "notes.md": "fine\n" });
    expect(repo.push().status).toBe(0);
    repo.git(["tag", "-a", "-m", "release", "good"]);
    expect(repo.push(["origin", "refs/tags/good"]).status).toBe(0);
    repo.git(["tag", "-a", "-m", "release", "bad"], { GIT_COMMITTER_EMAIL: refused });
    const tag = repo.git(["rev-parse", "refs/tags/bad"]);
    const { status, output, hook } = repo.push(["origin", "refs/tags/bad"]);
    expect(status, output).not.toBe(0);
    expect(hook).toContain(`the tagger email of tag ${tag.slice(0, 12)} is not on the allow-list`);
    expect(hook).not.toContain("in the message or names of");
    expect(output).not.toContain(refused);
    expect(repo.remoteHas("refs/tags/bad")).toBe(false);
  });

  test("refuses any local-only path a commit adds, even when a later commit removes it", () => {
    const paths: Record<string, string> = {
      "handoffs/note.md": "handoffs/",
      "research/page.html": "research/",
      "design/mock.html": "design/",
      "reports/run.md": "reports/",
      "_backup-2026-12-03-data/x.yaml": "_backup-2026-12-03-data/",
      "data/my-bags.yaml": "data/my-bags.yaml",
      "data/my-notes.yaml": "data/my-notes.yaml",
      "drawings/raw source images/bag.jpg": "drawings/raw source images/",
      "drawings/gemini-inputs/mmtm/a.txt": "drawings/gemini-inputs/",
      "drawings/svg-inputs/pack/a.txt": "drawings/svg-inputs/",
      "_backup-archive-2026-12.tar.xz": "_backup-archive-2026-12.tar.xz",
      ".claude/settings.json": ".claude/",
      "data/airlines/willmybagfit-seed.psv": "data/airlines/willmybagfit-seed.psv",
    };
    // One commit per path, so each refusal must name the commit that added that path, not the one removing them all.
    const added = Object.keys(paths).map((path) => repo.commit({ [path]: "synthetic\n" }));
    const removed = repo.commit(Object.fromEntries(Object.keys(paths).map((path) => [path, null])));
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    Object.entries(paths).forEach(([path, root], i) => {
      // A backup's name is free text, so it is named by its family and blob only.
      const shown = root.startsWith("_backup-")
        ? `${root.endsWith("/") ? "_backup-*/" : "_backup-archive-*.tar.xz"}, blob ${repo.git(["rev-parse", `${added[i]}:${path}`])}`
        : root;
      expect(hook).toContain(`local-only path ${shown} (added by ${added[i]?.slice(0, 12)})`);
    });
    expect(hook).not.toContain("2026-12");
    expect(hook).not.toContain(removed.slice(0, 12));
    expect(hook).not.toContain("in the pushed tree");
    expect(repo.remoteHas("refs/heads/topic")).toBe(false);
  });

  test("refuses a local-only path in the pushed tree, naming the folder only", () => {
    repo.commit({ "handoffs/note.md": "synthetic\n" });
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    expect(hook).toContain("local-only path handoffs/ (in the pushed tree)");
    expect(output).not.toContain("note.md");
  });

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
    // gitleaks itself, run on the checkout, now finds nothing: the file is what a scan of the checkout would read.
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
    // A fork, fetched as a second remote, whose main empties the checks and the policy.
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

  // Only the object's header block (before its first blank line) has id and identity lines to skip; a message line
  // that starts like one is message text and is read (automated commit review of 7004be0).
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

  // gitleaks 8.30.1 skips a file it reads as an archive and reports a clean scan without its bytes (security-sol r3
  // P1). The scan's one-line lead keeps a magic number off byte 0, but a tar header ("ustar" at byte 257) still makes
  // it skip one; a commit object made by hand can put such a header line first in the text the hook scans.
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
    // A commit made by hand whose scanned text starts with a PDF's magic number.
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
    // "ustar" at byte 257 of the name's scan file: a tar header to gitleaks, which then skips it.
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
    const { status, output, hook } = repo.push(["origin", "HEAD:refs/heads/topic name"]);
    expect(status, output).toBe(0);
    expect(hook).toContain("pre-push: refs/heads/topic name: 1 new commit(s) checked");
  });

  test("scans each pushed ref name on its own, so two names never match as one", () => {
    const main = repo.git(["rev-parse", "refs/remotes/origin/main"]);
    // Each is clean alone; read as one text, `token=` and the next line look like a generic API key.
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
    // A gitleaks that records its parent (the checks' node process) and the temporary folder it was given, then
    // hangs, so the test can kill the checks mid-scan.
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
    // The checks reach the local main branch (a reviewed merge, say) before origin/main has them.
    repo = scratch({ withChecks: false });
    pin = repo.commit(checksFiles(), "add the checks");
    repo.install({ fromLocalMain: true });
  });
  afterEach(() => repo.cleanup());

  const note = () =>
    `pre-push: note: origin/main has no privacy checks yet; the copy bun run hooks:install pinned runs (commit ${pin.slice(0, 12)})`;

  test("runs the copy pinned at install, with one note, never the checkout's", () => {
    // The checkout's working tree and the pushed commit both empty the checks; neither may run.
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
