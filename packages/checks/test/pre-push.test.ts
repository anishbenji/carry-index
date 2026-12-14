import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { REPO_ROOT } from "../src/cli/root.ts";
import {
  isTextBlob,
  localOnlyRoot,
  messageText,
  parsePushInput,
  pinnedGitleaksVersion,
  secretScan,
} from "../src/pre-push.ts";
import { isWranglerConfig } from "../src/wall.ts";
import {
  at,
  CI_YAML,
  EMAIL_PROGRAM,
  fakeToken,
  PNG,
  POLICY,
  pathWithoutGitleaks,
  refused,
  scratch,
} from "./pre-push-helpers.ts";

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
    expect(parsePushInput(`HEAD@{1 day ago} ${a} refs/heads/x ${zero}\n`)).toEqual([
      { localRef: "HEAD@{1 day ago}", localSha: a, remoteRef: "refs/heads/x", remoteSha: zero },
    ]);
    expect(() => parsePushInput(`HEAD@{1 day ago} ${a} refs/heads/x  ${zero}`)).toThrow(/unexpected input/);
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
    const names = Array.from({ length: 3500 }, (_, i) => {
      const n = String(i).padStart(4, "0");
      return `assets/fixture-${n}/harmless-file-name-${n}.txt`;
    });
    // Found by search: at 1939 of 3,500 names, gitleaks 8.30.1 would split the token if the names were one stream.
    names.splice(1939, 0, `assets/fixture-1938/z-${fakeToken()}.txt`);
    expect(scanned(names, "path")).toEqual({ hits: [{ item: 1939, rule: "github-pat" }] });
    // 30 s timeout: ~2 s locally, but loaded CI runners exceed Vitest's 5 s default.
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
    // "ustar" at byte 257 (256 + 1-line lead) makes gitleaks misclassify the input as a tar archive.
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

// 30 s timeout: each test spawns git, node, gitleaks, and bash, exceeding 5 s under parallel runs.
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
    const added = Object.keys(paths).map((path) => repo.commit({ [path]: "synthetic\n" }));
    const removed = repo.commit(Object.fromEntries(Object.keys(paths).map((path) => [path, null])));
    const { status, output, hook } = repo.push();
    expect(status, output).not.toBe(0);
    Object.entries(paths).forEach(([path, root], i) => {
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
});
