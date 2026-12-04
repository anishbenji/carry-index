import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isWranglerConfig } from "./wall.ts";

/** One line of the pre-push hook's standard input. */
export interface PushedRef {
  localRef: string;
  localSha: string;
  remoteRef: string;
  remoteSha: string;
}

const ZERO = /^0+$/;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/** A full SHA-1 or SHA-256 object id. */
export const isObjectId = (text: string): boolean => SHA.test(text);

/** Reads the lines git gives a pre-push hook; a malformed line throws, so the push is refused rather than half-checked. */
export function parsePushInput(text: string): PushedRef[] {
  const refs: PushedRef[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const fields = line.split(" ");
    const [localRef, localSha, remoteRef, remoteSha] = fields;
    if (
      fields.length !== 4 ||
      !localRef ||
      !remoteRef ||
      !localSha ||
      !remoteSha ||
      !SHA.test(localSha) ||
      !SHA.test(remoteSha)
    ) {
      throw new Error(`unexpected input line from git: ${JSON.stringify(line)}`);
    }
    refs.push({ localRef, localSha, remoteRef, remoteSha });
  }
  return refs;
}

/** A pushed ref that deletes the remote branch or tag sends nothing to check. */
export const isDeletion = (ref: PushedRef): boolean => ZERO.test(ref.localSha);

/**
 * The local-only folders and files AGENTS.md and `.gitignore` keep out of the public repo ("The privacy wall").
 * Matched from the repository root and without regard to case, since macOS file systems ignore case.
 */
const LOCAL_ONLY_FOLDERS = [
  /^handoffs\//i,
  /^research\//i,
  /^design\//i,
  /^reports\//i,
  /^_backup-[^/]*\//i,
  /^drawings\/raw source images\//i,
  /^drawings\/gemini-inputs\//i,
  /^\.claude\//i,
];
const LOCAL_ONLY_FILES = [
  /^data\/my-bags\.yaml$/i,
  /^data\/my-notes\.yaml$/i,
  /^data\/airlines\/willmybagfit-seed\.psv$/i,
  /^_backup-archive-[^/]*\.tar\.xz$/i,
];

/** The local-only folder or file a path falls under (`handoffs/`, `data/my-bags.yaml`), or undefined. */
export function localOnlyRoot(path: string): string | undefined {
  if (LOCAL_ONLY_FILES.some((pattern) => pattern.test(path))) return path.toLowerCase();
  for (const pattern of LOCAL_ONLY_FOLDERS) {
    const hit = pattern.exec(path);
    if (hit) return hit[0];
  }
  return undefined;
}

/** The names CI's "No text files named as images or fonts" step reads, and the scan's policy skips. */
const MEDIA = /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|woff2?|ttf|otf|eot)$/i;

/** How many leading bytes git itself reads to call a blob binary (FIRST_FEW_BYTES in git's xdiff-interface.c). */
const FIRST_FEW_BYTES = 8000;

/**
 * Whether a blob is text, as CI's media step decides it (`grep -qI -e ''`: not empty, no NUL byte), but reading only
 * the first 8000 bytes, as git does. Real images and fonts carry a NUL in their first few bytes, and GNU grep reads at
 * least that much before it calls a file binary, so this refuses at least everything CI refuses.
 */
export function isTextBlob(bytes: Uint8Array): boolean {
  return bytes.length > 0 && !bytes.subarray(0, FIRST_FEW_BYTES).includes(0);
}

/** The gitleaks version CI pins (`GITLEAKS_VERSION` in ci.yml), or undefined. */
export function pinnedGitleaksVersion(ciYaml: string): string | undefined {
  return /^\s*GITLEAKS_VERSION:\s*["']?([0-9][0-9.]*)["']?\s*$/m.exec(ciYaml)?.[1];
}

/** gitleaks' history options in CI, without `--all`: the hook passes the pushed commits instead. */
const LOG_OPTS = ["--full-history", "--diff-filter=uxdb", "--text", "--diff-merges=first-parent"];

/** CI's email rule as a program (see its header); the copy beside this file, so main's when main's checks run. */
const EMAIL_PROGRAM = fileURLToPath(new URL("./email-scan.sh", import.meta.url));

interface Run {
  status: number;
  stdout: string;
  stderr: string;
  missing: boolean;
}

/**
 * Git exports GIT_DIR and friends to hooks; a child git run in another worktree must not inherit them, or it would
 * read this worktree's index and HEAD. BASH_ENV and ENV would make bash run a file before the email program.
 */
function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("GIT_") && key !== "BASH_ENV" && key !== "ENV") env[key] = value;
  }
  return env;
}

function run(command: string, args: readonly string[], cwd: string, input?: string): Run {
  const result = spawnSync(command, args, {
    cwd,
    env: cleanEnv(),
    encoding: "utf8",
    input,
    maxBuffer: 256 * 1024 * 1024,
  });
  const missing = (result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
  return { status: result.status ?? -1, stdout: result.stdout ?? "", stderr: result.stderr ?? "", missing };
}

function git(root: string, ...args: string[]): string {
  const result = run("git", args, root);
  if (result.status !== 0) throw new Error(`git ${args[0] ?? ""} failed (exit ${result.status})`);
  return result.stdout;
}

const lines = (text: string): string[] => text.split("\n").filter((line) => line !== "");
const short = (sha: string): string => sha.slice(0, 12);

/** A path as it is safe to print: control and format characters (a terminal escape, say) shown as code points. */
const printable = (text: string): string =>
  text.replace(/[\p{Cc}\p{Cf}]/gu, (c) => `\\u{${(c.codePointAt(0) ?? 0).toString(16)}}`);

/** A blob, file mode and path that a pushed commit adds; for a merge, one that differs from every parent. */
interface Added {
  commit: string;
  mode: string;
  blob: string;
  path: string;
}

/** What each commit adds, read as CI's steps read it (combined diff for merges, no rename detection, deletions out). */
function addedBy(root: string, commits: readonly string[]): Added[] {
  const added: Added[] = [];
  for (const commit of commits) {
    const out = git(
      root,
      "diff-tree",
      "--diff-merges=combined",
      "-r",
      "-z",
      "--no-renames",
      "--no-commit-id",
      "--root",
      commit,
    );
    const tokens = out.split("\0");
    for (let i = 0; i + 1 < tokens.length; i += 2) {
      // ":<modes> <shas> <status>", one mode and one sha per parent and one for the result, which come last.
      const fields = (tokens[i] ?? "").replace(/^:+/, "").split(" ");
      const k = (fields.length - 1) / 2;
      const mode = fields[k - 1] ?? "";
      const blob = fields[2 * k - 1] ?? "";
      const path = tokens[i + 1] ?? "";
      if (!Number.isInteger(k) || !SHA.test(blob))
        throw new Error("git diff-tree printed a record the hook cannot read");
      if (!ZERO.test(blob)) added.push({ commit, mode, blob, path });
    }
  }
  return added;
}

/** The commit a pushed object leads to, and each annotated tag on the way with its tagger's email. */
function peel(root: string, id: string): { commit?: string; tags: { id: string; email?: string }[] } {
  const tags: { id: string; email?: string }[] = [];
  let current = id;
  for (let depth = 0; depth < 16; depth++) {
    const type = git(root, "cat-file", "-t", current).trim();
    if (type === "commit") return { commit: current, tags };
    if (type !== "tag") return { tags };
    const header = git(root, "cat-file", "tag", current).split("\n\n")[0] ?? "";
    const email = /^tagger [^\n]*<([^<>\n]*)> -?\d+ [+-]\d{4}$/m.exec(header)?.[1];
    tags.push(email === undefined ? { id: current } : { id: current, email });
    const next = /^object ([0-9a-f]+)$/m.exec(header)?.[1];
    if (next === undefined) return { tags };
    current = next;
  }
  return { tags };
}

/** Local-only paths and Wrangler configs among `paths`, each noted with where it was found. */
function pathFindings(paths: readonly { path: string; where: string }[]): string[] {
  const found = new Set<string>();
  for (const { path, where } of paths) {
    const root = localOnlyRoot(path);
    if (root !== undefined) found.add(`local-only path ${root} (${where})`);
    if (isWranglerConfig(path)) found.add(`Wrangler config ${printable(path)} (${where})`);
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}

/** CI's misnamed-media rule over the blobs the pushed commits add: printed by blob id, never by name. */
function mediaFindings(root: string, added: readonly Added[]): string[] {
  const blobs = new Set(added.filter((a) => a.mode !== "160000" && MEDIA.test(a.path)).map((a) => a.blob));
  const text: string[] = [];
  for (const blob of blobs) {
    const read = spawnSync("git", ["cat-file", "blob", blob], { cwd: root, env: cleanEnv(), maxBuffer: 1024 ** 3 });
    if (read.status !== 0) throw new Error(`misnamed media: blob ${blob} cannot be read`);
    if (isTextBlob(read.stdout)) text.push(blob);
  }
  if (text.length === 0) return [];
  return [
    `misnamed media: ${text.length} blob(s) named as an image or font are text: ${text.sort((x, y) => x.localeCompare(y)).join(" ")}`,
  ];
}

interface GitleaksFinding {
  RuleID: string;
  Commit: string;
  File: string;
  StartLine: number;
}

/** The rule, commit, path and line of each finding in gitleaks' JSON report; never its redacted match or metadata. */
function reportFindings(path: string): string[] | undefined {
  let report: unknown;
  try {
    report = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
  if (!Array.isArray(report)) return undefined;
  const found: string[] = [];
  for (const item of report as unknown[]) {
    if (typeof item !== "object" || item === null) return undefined;
    const { RuleID, Commit, File, StartLine } = item as Partial<GitleaksFinding>;
    if (typeof RuleID !== "string" || typeof Commit !== "string" || !SHA.test(Commit)) return undefined;
    if (typeof File !== "string" || typeof StartLine !== "number" || !Number.isInteger(StartLine)) return undefined;
    found.push(`secret scan: ${printable(RuleID)} in ${short(Commit)} at ${printable(File)}:${StartLine}`);
  }
  return found;
}

/**
 * gitleaks over the pushed commits with main's policy and CI's history options, run against `source`, a worktree
 * with nothing checked out, so no file in the checkout (an untracked .gitleaksignore) can reach the scan. The raw
 * report stays in `work`, the hook's private temporary folder, which is deleted when the hook ends.
 */
function gitleaksFindings(
  root: string,
  source: string,
  revs: readonly string[],
  policy: string,
  work: string,
  label: string,
): string[] {
  const expected = lines(
    git(root, "log", ...LOG_OPTS.filter((o) => o !== "--text"), "--no-patch", "--format=%H", ...revs),
  ).length;
  if (expected === 0) return [];
  // CI's patch-read guard: an unreadable patch must stop the scan, not end in a clean result over part of the range.
  // The patch text is discarded, not buffered: a large push would otherwise overflow the buffer and refuse falsely.
  const read = spawnSync("git", ["log", ...LOG_OPTS, "-p", ...revs], { cwd: source, env: cleanEnv(), stdio: "ignore" });
  if (read.status !== 0) {
    return ["secret scan: the pushed commits' patches cannot be read in full; refusing an incomplete scan"];
  }
  const ignoreDir = mkdtempSync(join(work, "ignore-"));
  const report = join(work, `gitleaks-${label}.json`);
  const scan = run(
    "gitleaks",
    [
      "git",
      "--redact",
      "--no-banner",
      "--no-color",
      "--ignore-gitleaks-allow",
      "--config",
      policy,
      "--gitleaks-ignore-path",
      ignoreDir,
      `--log-opts=${[...LOG_OPTS, ...revs].join(" ")}`,
      "--report-path",
      report,
      "--exit-code",
      "1",
      source,
    ],
    source,
  );
  const log = `${scan.stdout}${scan.stderr}`;
  if (scan.status !== 0) {
    const count = /leaks found: (\d+)/.exec(log)?.[1];
    if (count === undefined) return [`secret scan: gitleaks did not complete (exit ${scan.status})`];
    const findings = reportFindings(report);
    return [
      `secret scan: gitleaks found ${count} finding(s) (exit ${scan.status})`,
      ...(findings ?? ["secret scan: its report cannot be read; run gitleaks on the commits to see the findings"]),
    ];
  }
  const scanned = /(\d+) commits scanned/.exec(log)?.[1];
  if (scanned !== String(expected)) {
    return [
      `secret scan: gitleaks scanned ${scanned ?? "no"} commits, but the pushed range has ${expected}; refusing an incomplete scan`,
    ];
  }
  return [];
}

/** Runs the email program; its output names blobs, commits and line numbers only. */
function emailProgram(
  root: string,
  program: string,
  args: readonly string[],
  input?: string,
): { status: number; out: string[]; err: string[] } {
  const result = run("bash", ["--noprofile", "--norc", "-eo", "pipefail", program, ...args], root, input);
  if (result.missing) throw new Error("email scan: bash is not on PATH");
  return { status: result.status, out: lines(result.stdout), err: lines(result.stderr).slice(0, 5).map(printable) };
}

function emailFindings(root: string, program: string, tip: string, excludes: readonly string[]): string[] {
  const { status, out, err } = emailProgram(root, program, ["blobs", tip, ...excludes]);
  if (status === 0) return [];
  const found = out.flatMap((line) => {
    const hit = /^(content|name) ([0-9a-f]{40,64}) ([0-9a-f]{12})$/.exec(line);
    return hit ? [`email scan: an address in the ${hit[1]} of blob ${hit[2]} (added by ${hit[3]})`] : [];
  });
  if (status === 1 && found.length > 0) return found;
  return [`email scan: the email program failed (exit ${status})`, ...err.map((l) => `  ${l}`)];
}

/** Author, committer and tagger emails that CI's allow-list does not allow, named by commit or tag, never shown. */
function identityFindings(
  root: string,
  program: string,
  people: readonly { label: string; email: string }[],
): string[] {
  const byEmail = new Map<string, string[]>();
  for (const { label, email } of people) byEmail.set(email, [...(byEmail.get(email) ?? []), label]);
  const emails = [...byEmail.keys()];
  if (emails.length === 0) return [];
  const { status, out, err } = emailProgram(root, program, ["identities"], `${emails.join("\n")}\n`);
  if (status === 0) return [];
  const found = out.flatMap((line) => {
    const n = /^identity (\d+)$/.exec(line)?.[1];
    const email = n === undefined ? undefined : emails[Number(n) - 1];
    return (email === undefined ? [] : (byEmail.get(email) ?? [])).map(
      (label) =>
        `${label} is not on the allow-list (a noreply address, or one at example.com, example.org or example.net)`,
    );
  });
  if (status === 1 && found.length > 0) return found.sort((a, b) => a.localeCompare(b));
  return [`commit emails: the email program failed (exit ${status})`, ...err.map((l) => `  ${l}`)];
}

export interface PushCheck {
  /** Every reason to refuse the push; empty when it may go ahead. */
  failures: string[];
  /** Lines to show either way: what was checked, and what the scan took from main rather than the push. */
  notes: string[];
}

/**
 * Checks what a push would send: for each pushed ref, the commits that neither `main` (origin/main's commit,
 * whose policy the scan uses) nor the remote's copy of that ref already has, their blobs, names and emails, and the
 * pushed commit's tree. Nothing in the checkout's working tree is read.
 */
export function checkPush(root: string, main: string, refs: readonly PushedRef[], program = EMAIL_PROGRAM): PushCheck {
  const failures: string[] = [];
  const notes: string[] = [];
  if (refs.every(isDeletion)) return { failures, notes };
  const version = run("gitleaks", ["version"], root);
  if (version.missing || version.status !== 0) {
    failures.push("gitleaks is not installed, so the secret scan cannot run. Install it with: brew install gitleaks");
    return { failures, notes };
  }
  const show = (path: string): string | undefined => {
    const result = run("git", ["show", `${main}:${path}`], root);
    return result.status === 0 ? result.stdout : undefined;
  };
  const pinned = pinnedGitleaksVersion(show(".github/workflows/ci.yml") ?? "");
  const local = /(\d+(?:\.\d+)+)/.exec(version.stdout)?.[1];
  if (pinned && local && pinned !== local) notes.push(`note: gitleaks ${local} is installed; CI pins ${pinned}`);
  const policyText = show(".github/gitleaks.toml");
  if (policyText === undefined) {
    failures.push("secret scan: origin/main has no .github/gitleaks.toml to scan with");
    return { failures, notes };
  }

  const work = mkdtempSync(join(tmpdir(), "cj-pre-push-"));
  const source = join(work, "source");
  let sourceMade = false;
  try {
    const policy = join(work, "policy.toml");
    writeFileSync(policy, policyText);
    refs.forEach((ref, index) => {
      if (isDeletion(ref)) return;
      const where = ref.remoteRef;
      try {
        const { commit: tip, tags } = peel(root, ref.localSha);
        if (tip === undefined) {
          failures.push(`${where}: ${short(ref.localSha)} is not a commit; the hook checks commits only`);
          return;
        }
        const excludes = [main];
        if (!ZERO.test(ref.remoteSha)) {
          const remote = run("git", ["rev-parse", "--verify", "--quiet", `${ref.remoteSha}^{commit}`], root);
          if (remote.status === 0) excludes.push(remote.stdout.trim());
        }
        const commits = lines(git(root, "rev-list", tip, "--not", ...excludes));
        notes.push(`${where}: ${commits.length} new commit(s) checked`);
        if (run("git", ["diff", "--quiet", main, tip, "--", ".github/gitleaks.toml"], root).status !== 0) {
          notes.push(
            `note: ${where}: the pushed commits change .github/gitleaks.toml; the scan uses origin/main's copy, as CI uses the base's`,
          );
        }

        const found: string[] = [];
        const tree = git(root, "ls-tree", "-r", "-z", "--name-only", "--full-tree", tip)
          .split("\0")
          .filter((path) => path !== "");
        for (const name of [".gitleaksignore", ".gitleaks.toml"]) {
          if (tree.includes(name)) found.push(`secret scan: ${name} is not allowed in this repository`);
        }
        const added = addedBy(root, commits);
        found.push(
          ...pathFindings([
            ...tree.map((path) => ({ path, where: "in the pushed tree" })),
            ...added.map((a) => ({ path: a.path, where: `added by ${short(a.commit)}` })),
          ]),
        );
        found.push(...mediaFindings(root, added));
        if (commits.length > 0) {
          if (!sourceMade) {
            git(root, "worktree", "add", "--detach", "--no-checkout", source, main);
            sourceMade = true;
          }
          const revs = [tip, ...excludes.map((sha) => `^${sha}`)];
          found.push(...gitleaksFindings(root, source, revs, policy, work, String(index)));
          found.push(...emailFindings(root, program, tip, excludes));
        }
        const people = lines(git(root, "log", "--format=%H%x00%ae%x00%ce", tip, "--not", ...excludes)).flatMap(
          (line) => {
            const [sha = "", author = "", committer = ""] = line.split("\0");
            return [
              { label: `the author email of commit ${short(sha)}`, email: author },
              { label: `the committer email of commit ${short(sha)}`, email: committer },
            ];
          },
        );
        for (const tag of tags) {
          if (tag.email !== undefined)
            people.push({ label: `the tagger email of tag ${short(tag.id)}`, email: tag.email });
        }
        found.push(...identityFindings(root, program, people));
        for (const f of found) failures.push(`${where}: ${f}`);
      } catch (error) {
        failures.push(`${where}: ${(error as Error).message}; refusing a push the hook could not check`);
      }
    });
  } finally {
    if (sourceMade) run("git", ["worktree", "remove", "--force", source], root);
    rmSync(work, { recursive: true, force: true });
  }
  return { failures, notes };
}
