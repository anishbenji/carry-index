import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  for (const [n, line] of text.split("\n").entries()) {
    if (line.trim() === "") continue;
    // From the right: the local ref is the push source as written (`HEAD@{1 day ago}`), so it may hold spaces.
    const [, localRef, localSha, remoteRef, remoteSha] = /^(.+) (\S+) (\S+) (\S+)$/.exec(line) ?? [];
    if (!localRef || !remoteRef || !localSha || !remoteSha || !SHA.test(localSha) || !SHA.test(remoteSha)) {
      // The line is not printed: it holds ref names, which could hold anything.
      throw new Error(`unexpected input line ${n + 1} from git`);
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

/**
 * gitleaks' history options in CI, without `--all`: the hook passes the pushed commits instead. Plus three that keep
 * the clone's own Git config from changing the patches read: no text conversion (a diff driver could mask a secret),
 * no external diff, and no colour (colour codes stop gitleaks reading the log).
 */
const LOG_OPTS = [
  "--full-history",
  "--diff-filter=uxdb",
  "--text",
  "--diff-merges=first-parent",
  "--no-textconv",
  "--no-ext-diff",
  "--no-color",
];

/** CI's email rule as a program (see its header); the copy beside this file, so main's when main's checks run. */
const EMAIL_PROGRAM = fileURLToPath(new URL("./email-scan.sh", import.meta.url));

interface Run {
  status: number;
  stdout: string;
  stderr: string;
  missing: boolean;
}

/**
 * Git exports GIT_DIR and friends to hooks; a child git run elsewhere must not inherit them, or it would read this
 * worktree's index and HEAD. BASH_ENV and ENV would make bash run a file before the email program. Replace refs stay
 * off for every child (git, bash's git, gitleaks' git): with them, the checks would read other objects than the ones
 * the push sends.
 */
function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("GIT_") && key !== "BASH_ENV" && key !== "ENV") env[key] = value;
  }
  return { ...env, GIT_NO_REPLACE_OBJECTS: "1", ...extra };
}

function run(
  command: string,
  args: readonly string[],
  cwd: string,
  { input, env = {} }: { input?: string | undefined; env?: Record<string, string> } = {},
): Run {
  const result = spawnSync(command, args, {
    cwd,
    env: cleanEnv(env),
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

/** Text as it is safe to print: control and format characters (a terminal escape, say) shown as code points. */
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

/** Every file in a commit's tree, with its object id. */
function treeOf(root: string, commit: string): { blob: string; path: string }[] {
  return git(root, "ls-tree", "-r", "-z", "--full-tree", commit)
    .split("\0")
    .filter((entry) => entry !== "")
    .map((entry) => {
      // "<mode> <type> <object>\t<path>"
      const tab = entry.indexOf("\t");
      const blob = entry.slice(0, tab).split(" ")[2] ?? "";
      if (tab < 0 || !SHA.test(blob)) throw new Error("git ls-tree printed a record the hook cannot read");
      return { blob, path: entry.slice(tab + 1) };
    });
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

/**
 * Local-only paths and Wrangler configs among `files`, each noted with where it was found. A Wrangler config is named
 * by blob id, as its name could hold anything, and so is a backup, by its family; any other local-only folder or file
 * has a fixed name, which is printed.
 */
function pathFindings(files: readonly { path: string; blob: string; where: string }[]): string[] {
  const found = new Set<string>();
  for (const { path, blob, where } of files) {
    const root = localOnlyRoot(path);
    const family = /^_backup-/i.test(root ?? "")
      ? root?.endsWith("/")
        ? "_backup-*/"
        : "_backup-archive-*.tar.xz"
      : "";
    if (root !== undefined) {
      found.add(
        family ? `local-only path ${family}, blob ${blob} (${where})` : `local-only path ${printable(root)} (${where})`,
      );
    }
    if (isWranglerConfig(path)) found.add(`Wrangler config, blob ${blob} (${where})`);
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

/** A finding in gitleaks' report, as far as the hook reads it; `stdin` scans have no commit or file. */
interface GitleaksFinding {
  RuleID: string;
  StartLine: number;
  Commit?: string | undefined;
  File?: string | undefined;
}

/** The findings in gitleaks' JSON report, checked field by field; never its redacted match or metadata. */
function readReport(path: string): GitleaksFinding[] | undefined {
  let report: unknown;
  try {
    report = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
  if (!Array.isArray(report)) return undefined;
  const found: GitleaksFinding[] = [];
  for (const item of report as unknown[]) {
    if (typeof item !== "object" || item === null) return undefined;
    const { RuleID, Commit, File, StartLine } = item as Partial<GitleaksFinding>;
    if (typeof RuleID !== "string" || typeof StartLine !== "number" || !Number.isInteger(StartLine)) return undefined;
    found.push({ RuleID, Commit, File, StartLine });
  }
  return found;
}

/**
 * How gitleaks is run: from `source`, an empty folder, with GIT_DIR naming the clone's Git folder, so no file in a
 * checkout (an untracked .gitleaksignore) reaches the scan and no worktree is registered that an interrupted push
 * would leave behind. The raw report stays in `work`, the hook's private temporary folder.
 */
interface Scan {
  gitDir: string;
  source: string;
  policy: string;
  work: string;
  label: string;
}

/** gitleaks over the pushed commits with main's policy and CI's history options; findings by commit, blob and line. */
function gitleaksFindings(root: string, scan: Scan, revs: readonly string[]): string[] {
  const env = { GIT_DIR: scan.gitDir };
  const counted = run(
    "git",
    ["log", ...LOG_OPTS.filter((o) => o !== "--text"), "--no-patch", "--format=%H", ...revs],
    scan.source,
    { env },
  );
  if (counted.status !== 0) throw new Error(`git log failed (exit ${counted.status})`);
  const expected = lines(counted.stdout).length;
  if (expected === 0) return [];
  // CI's patch-read guard: an unreadable patch must stop the scan, not end in a clean result over part of the range.
  // The patch text is discarded, not buffered: a large push would otherwise overflow the buffer and refuse falsely.
  const read = spawnSync("git", ["log", ...LOG_OPTS, "-p", ...revs], {
    cwd: scan.source,
    env: cleanEnv(env),
    stdio: "ignore",
  });
  if (read.status !== 0) {
    return ["secret scan: the pushed commits' patches cannot be read in full; refusing an incomplete scan"];
  }
  const report = join(scan.work, `gitleaks-${scan.label}.json`);
  const result = run(
    "gitleaks",
    [
      "git",
      "--redact",
      "--no-banner",
      "--no-color",
      "--ignore-gitleaks-allow",
      "--config",
      scan.policy,
      "--gitleaks-ignore-path",
      mkdtempSync(join(scan.work, "ignore-")),
      `--log-opts=${[...LOG_OPTS, ...revs].join(" ")}`,
      "--report-path",
      report,
      "--exit-code",
      "1",
      scan.source,
    ],
    scan.source,
    { env },
  );
  const log = `${result.stdout}${result.stderr}`;
  if (result.status !== 0) {
    const count = /leaks found: (\d+)/.exec(log)?.[1];
    if (count === undefined) return [`secret scan: gitleaks did not complete (exit ${result.status})`];
    const findings = readReport(report);
    const named = findings?.every(
      (f) => typeof f.Commit === "string" && SHA.test(f.Commit) && typeof f.File === "string",
    )
      ? findings.map(({ RuleID = "", Commit = "", File = "", StartLine }) => {
          const blob = run("git", ["rev-parse", "--verify", "--quiet", `${Commit}:${File}`], root).stdout.trim();
          const where = SHA.test(blob) ? `blob ${blob}` : "a file it cannot name";
          return `secret scan: ${printable(RuleID)} in commit ${short(Commit)}, ${where}, line ${StartLine}`;
        })
      : undefined;
    return [
      `secret scan: gitleaks found ${count} finding(s) (exit ${result.status})`,
      ...(named ?? ["secret scan: its report cannot be read; run gitleaks on the commits to see the findings"]),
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

/** A pushed commit or annotated tag, whose message and names the checks read. */
interface Message {
  id: string;
  kind: "commit" | "tag";
}

/** The id headers the email program's `messages` mode leaves out of a commit or tag object. */
const ID_HEADERS = /^(tree|parent|object) /;
/** Identity headers: the program keeps their name and drops the `<email> timestamp zone` the identity check reads. */
const IDENTITY_HEADERS = /^(author|committer|tagger) /;
const IDENTITY_TAIL = / <[^<>]*> -?\d+ [+-]\d{4}$/;

/**
 * The same text the email program's `messages` mode reads: the object without its id headers, and its author,
 * committer and tagger lines without their email and date, so their names are read. Those headers sit only in the
 * header block before the first blank line; every line after it is kept as it is, even one that starts like a header.
 */
export function messageText(object: string): string {
  const split = object.indexOf("\n\n");
  const header = split < 0 ? object : object.slice(0, split);
  const kept = header
    .split("\n")
    .filter((line) => !ID_HEADERS.test(line))
    .map((line) => (IDENTITY_HEADERS.test(line) ? line.replace(IDENTITY_TAIL, "") : line))
    .join("\n");
  return split < 0 ? kept : `${kept}${object.slice(split)}`;
}

/** Each message's text, read in one `git cat-file --batch`. */
function messageTexts(root: string, messages: readonly Message[]): string[] {
  const result = spawnSync("git", ["cat-file", "--batch"], {
    cwd: root,
    env: cleanEnv(),
    input: `${messages.map((m) => m.id).join("\n")}\n`,
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`git cat-file failed (exit ${result.status ?? -1})`);
  const out = result.stdout;
  const texts: string[] = [];
  let offset = 0;
  for (const { id, kind } of messages) {
    const eol = out.indexOf(0x0a, offset);
    const header = /^([0-9a-f]+) (commit|tag) (\d+)$/.exec(out.subarray(offset, eol).toString("utf8"));
    if (eol < 0 || header?.[1] !== id || header[2] !== kind) {
      throw new Error("git cat-file printed an object the hook cannot read");
    }
    const end = eol + 1 + Number(header[3]);
    texts.push(messageText(out.subarray(eol + 1, end).toString("utf8")));
    offset = end + 1;
  }
  return texts;
}

/** What one `gitleaks stdin` scan found: a refusal, or the rule and line of each finding (empty when clean). */
type StdinScan = { refused: string } | { findings: { rule: string; line: number }[] };

/**
 * Every stdin scan goes through here. gitleaks 8.30.1 reads a stream that starts like an archive (zip, gzip, bzip2,
 * zstd, rar) as one, skips all of it and reports "no leaks found" (security-sol r3 P1), so a clean result counts only
 * when gitleaks says it read exactly the bytes sent ("scanned ~N bytes" in its log, which for stdin is the exact
 * count). `what` names the text in a refusal.
 */
function gitleaksStdin(text: string, scan: Scan, name: string, what: string): StdinScan {
  const report = join(scan.work, `gitleaks-${name}-${scan.label}.json`);
  const result = run(
    "gitleaks",
    [
      "stdin",
      "--redact",
      "--no-banner",
      "--no-color",
      "--ignore-gitleaks-allow",
      "--config",
      scan.policy,
      "--gitleaks-ignore-path",
      mkdtempSync(join(scan.work, "ignore-")),
      "--report-path",
      report,
      "--exit-code",
      "1",
    ],
    scan.source,
    { input: text },
  );
  const log = `${result.stdout}${result.stderr}`;
  if (result.status === 0 && /no leaks found/.test(log)) {
    const read = /scanned ~(\d+) bytes/.exec(log)?.[1];
    const sent = Buffer.byteLength(text, "utf8");
    if (read !== String(sent)) {
      return {
        refused: `secret scan: gitleaks read ${read ?? "no"} of ${sent} bytes of ${what}; refusing an incomplete scan`,
      };
    }
    return { findings: [] };
  }
  const count = result.status === 1 ? /leaks found: (\d+)/.exec(log)?.[1] : undefined;
  if (count === undefined) {
    return { refused: `secret scan: gitleaks did not complete its scan of ${what} (exit ${result.status})` };
  }
  const findings = readReport(report);
  if (findings === undefined || findings.length === 0) {
    return { refused: `secret scan: gitleaks found ${count} finding(s) in ${what}, and its report cannot be read` };
  }
  return { findings: findings.map(({ RuleID, StartLine }) => ({ rule: RuleID, line: StartLine })) };
}

/** One gitleaks stdin scan over `items`, one after another; each finding with the 0-based index of its item. */
function secretItems(
  items: readonly string[],
  scan: Scan,
  name: string,
  what: string,
): { refused: string } | { hits: { item: number; rule: string }[] } {
  const ends: number[] = [];
  let line = 0;
  for (const item of items) {
    line += item.split("\n").length;
    ends.push(line);
  }
  const result = gitleaksStdin(`${items.join("\n")}\n`, scan, name, what);
  if ("refused" in result) return result;
  const hits = result.findings.map(({ rule, line: at }) => ({ rule, item: ends.findIndex((end) => at <= end) }));
  if (hits.some(({ item }) => item < 0))
    return { refused: `secret scan: a finding in ${what} that the hook cannot place` };
  return { hits };
}

/** gitleaks with main's policy over the messages and names, one stdin scan; findings by commit or tag, never text. */
function messageSecretFindings(root: string, scan: Scan, messages: readonly Message[]): string[] {
  const texts = messageTexts(root, messages);
  const ranges: { first: number; last: number; name: string }[] = [];
  let line = 1;
  messages.forEach(({ id, kind }, i) => {
    const count = (texts[i] ?? "").split("\n").length;
    ranges.push({ first: line, last: line + count - 1, name: `${kind} ${short(id)}` });
    line += count + 1;
  });
  const what = "commit and tag text";
  const result = gitleaksStdin(`${texts.join("\n\n")}\n`, scan, "messages", what);
  if ("refused" in result) return [result.refused];
  if (result.findings.length === 0) return [];
  const named = new Set(
    result.findings.map(({ rule, line: at }) => {
      const where = ranges.find((r) => at >= r.first && at <= r.last)?.name ?? "a commit or tag";
      return `secret scan: ${printable(rule)} in the message or names of ${where}`;
    }),
  );
  return [`secret scan: gitleaks found ${result.findings.length} finding(s) in ${what}`, ...named];
}

/** Runs the email program; its output names objects and line numbers only, so only that is read from it. */
function emailProgram(
  root: string,
  program: string,
  args: readonly string[],
  input?: string,
): { status: number; out: string[] } {
  const result = run("bash", ["--noprofile", "--norc", "-eo", "pipefail", program, ...args], root, { input });
  if (result.missing) throw new Error("email scan: bash is not on PATH");
  return { status: result.status, out: lines(result.stdout) };
}

function emailFindings(root: string, program: string, tip: string, excludes: readonly string[]): string[] {
  const { status, out } = emailProgram(root, program, ["blobs", tip, ...excludes]);
  if (status === 0) return [];
  const found = out.flatMap((line) => {
    const hit = /^(content|name) ([0-9a-f]{40,64}) ([0-9a-f]{12})$/.exec(line);
    return hit ? [`email scan: an address in the ${hit[1]} of blob ${hit[2]} (added by ${hit[3]})`] : [];
  });
  if (status === 1 && found.length > 0) return found;
  return [`email scan: the email program failed (exit ${status})`];
}

/** CI's email rule over the messages and names, with the one exception the program documents; by commit or tag. */
function messageEmailFindings(root: string, program: string, messages: readonly Message[]): string[] {
  const kinds = new Map(messages.map(({ id, kind }) => [id, kind]));
  const { status, out } = emailProgram(root, program, ["messages"], `${[...kinds.keys()].join("\n")}\n`);
  if (status === 0) return [];
  const found = out.flatMap((line) => {
    const id = /^message ([0-9a-f]{40,64})$/.exec(line)?.[1];
    const kind = id === undefined ? undefined : kinds.get(id);
    return id === undefined || kind === undefined
      ? []
      : [`email scan: an address in the message or names of ${kind} ${short(id)}`];
  });
  if (status === 1 && found.length > 0) return found;
  return [`email scan: the email program failed on commit and tag messages (exit ${status})`];
}

/** CI's address rule over the remote ref names, which go public too: the 1-based positions of those holding one. */
function refNameHits(root: string, program: string, names: readonly string[]): Set<number> | undefined {
  const { status, out } = emailProgram(root, program, ["refs"], `${names.join("\n")}\n`);
  if (status === 0) return new Set();
  const hits = new Set(
    out.flatMap((line) => {
      const n = /^ref (\d+)$/.exec(line)?.[1];
      return n === undefined ? [] : [Number(n)];
    }),
  );
  return status === 1 && hits.size > 0 ? hits : undefined;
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
  const { status, out } = emailProgram(root, program, ["identities"], `${emails.join("\n")}\n`);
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
  return [`commit emails: the email program failed (exit ${status})`];
}

export interface PushCheck {
  /** Every reason to refuse the push; empty when it may go ahead. */
  failures: string[];
  /** Lines to show either way: what was checked, and what the scan took from main rather than the push. */
  notes: string[];
}

/**
 * Checks what a push would send: for each pushed ref, the commits that neither `main` (origin/main's commit,
 * whose policy the scan uses) nor the remote's copy of that ref already has, their blobs, names, emails and messages,
 * the messages and names of pushed annotated tags, the pushed commit's tree and the remote ref names. Nothing in the checkout's working tree is read.
 */
export function checkPush(root: string, main: string, refs: readonly PushedRef[], program = EMAIL_PROGRAM): PushCheck {
  const failures: string[] = [];
  const notes: string[] = [];
  if (refs.every(isDeletion)) return { failures, notes };
  const gitDir = git(root, "rev-parse", "--path-format=absolute", "--git-common-dir").trim();
  // Grafts rewrite parents for every git command but not for what a push sends, as replace refs would; no
  // environment setting turns them off, so a clone that has them is not checked.
  if (existsSync(join(gitDir, "info", "grafts"))) {
    failures.push(
      "this clone has an info/grafts file, which changes the history the checks read; remove it and push again",
    );
    return { failures, notes };
  }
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
  try {
    const policy = join(work, "policy.toml");
    writeFileSync(policy, policyText);
    const source = mkdtempSync(join(work, "source-"));
    // Ref names and added file names go public with the push: CI's address rule and main's secret policy read them. A
    // ref whose name holds a hit is named only by its line in git's input; if the names cannot be checked, every ref is.
    const names = refs.filter((ref) => !isDeletion(ref)).map((ref) => ref.remoteRef);
    const nameHits = refNameHits(root, program, names);
    if (nameHits === undefined) {
      failures.push("email scan: the email program failed on the pushed ref names, so refs are named by position");
    }
    const nameSecrets = secretItems(
      names,
      { gitDir, source, policy, work, label: "push" },
      "refs",
      "the pushed ref names",
    );
    if ("refused" in nameSecrets) failures.push(`${nameSecrets.refused}; refs are named by position`);
    const files: { path: string; where: string; label: string }[] = [];
    const seen = new Set<string>();
    let sent = 0;
    refs.forEach((ref, index) => {
      if (isDeletion(ref)) return;
      sent += 1;
      const hit = nameHits?.has(sent) ?? false;
      const secrets = "hits" in nameSecrets ? nameSecrets.hits.filter(({ item }) => item === sent - 1) : [];
      const where =
        hit || secrets.length > 0 || nameHits === undefined || "refused" in nameSecrets
          ? `pushed ref ${index + 1}`
          : printable(ref.remoteRef);
      if (hit) failures.push(`${where}: email scan: an address in the remote ref's name`);
      for (const { rule } of secrets)
        failures.push(`${where}: secret scan: ${printable(rule)} in the remote ref's name`);
      const scan: Scan = { gitDir, source, policy, work, label: String(index) };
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
        const tree = treeOf(root, tip);
        for (const name of [".gitleaksignore", ".gitleaks.toml"]) {
          if (tree.some((file) => file.path === name))
            found.push(`secret scan: ${name} is not allowed in this repository`);
        }
        const added = addedBy(root, commits);
        const position = new Map<string, number>();
        for (const { commit, path } of added) {
          const k = (position.get(commit) ?? 0) + 1;
          position.set(commit, k);
          if (!seen.has(`${commit}\0${path}`)) {
            seen.add(`${commit}\0${path}`);
            files.push({ path, where, label: `added file ${k} of commit ${short(commit)}` });
          }
        }
        found.push(
          ...pathFindings([
            ...tree.map((file) => ({ ...file, where: "in the pushed tree" })),
            ...added.map((a) => ({ path: a.path, blob: a.blob, where: `added by ${short(a.commit)}` })),
          ]),
        );
        found.push(...mediaFindings(root, added));
        if (commits.length > 0) {
          found.push(...gitleaksFindings(root, scan, [tip, ...excludes.map((sha) => `^${sha}`)]));
          found.push(...emailFindings(root, program, tip, excludes));
        }
        const messages: Message[] = [
          ...commits.map((id) => ({ id, kind: "commit" as const })),
          ...tags.map(({ id }) => ({ id, kind: "tag" as const })),
        ];
        if (messages.length > 0) {
          found.push(...messageSecretFindings(root, scan, messages));
          found.push(...messageEmailFindings(root, program, messages));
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
    // Added file names, all in one scan: gitleaks reads a patch's text, not the path it adds. Named by position only.
    if (files.length > 0) {
      const what = "the added file names";
      const found = secretItems(
        files.map(({ path }) => path),
        { gitDir, source, policy, work, label: "push" },
        "paths",
        what,
      );
      if ("refused" in found) failures.push(found.refused);
      else {
        for (const { item, rule } of found.hits) {
          const file = files[item];
          if (file) failures.push(`${file.where}: secret scan: ${printable(rule)} in the name of ${file.label}`);
        }
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return { failures, notes };
}
