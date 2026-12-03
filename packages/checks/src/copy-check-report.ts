import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { SiteVoiceLimits } from "../../deploy/src/copy-voice.ts";
import { scanSiteCopy, siteCopyFailures } from "../../deploy/src/copy-voice.ts";
import { byCodeUnit } from "../../deploy/src/walk.ts";
import { escapeControls } from "./ci-log.ts";

/** The repository checkout root, resolved from this file so diagnostics are never written into the checkout. */
const DEFAULT_REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** What `bun run copy-check` prints and the exit code it ends with. */
export interface VoiceReport {
  lines: string[];
  exitCode: number;
}

/** Where a local report may write its private diagnostics file. */
export interface PrivateDiagnosticsOptions {
  /** Where a local run makes the folder for its private diagnostics file; the system temp folder by default. */
  tempDir?: string;
  /** The repository checkout root diagnostics must stay outside of; this checkout by default. */
  repoRoot?: string;
  /** Lower the scan's limits (tests), as `scanSiteCopy` allows. */
  limits?: SiteVoiceLimits;
}

export interface VoiceReportOptions extends PrivateDiagnosticsOptions {
  /** Counts only, as a CI log in a public repository is public (see `inCi` in `ci-log.ts`). */
  ci: boolean;
}

/**
 * Opaque page references for a local report: `#<n> <ref>`, `<ref>` the first 8 hex of HMAC-SHA-256 of the path under
 * a random key made fresh for each run, as the deploy gate does. The same path always gets the same reference.
 */
export function opaqueReferences(): { key: Buffer; ref: (path: string) => string } {
  const key = randomBytes(32);
  const refs = new Map<string, string>();
  return {
    key,
    ref(path) {
      let ref = refs.get(path);
      if (ref === undefined) {
        ref = `#${refs.size + 1} ${createHmac("sha256", key).update(path).digest("hex").slice(0, 8)}`;
        refs.set(path, ref);
      }
      return ref;
    },
  };
}

/**
 * Writes `key <hex>` and `lines` to `diagnostics.txt` in a fresh owner-only folder under the temp folder, outside the
 * built site and the checkout, and returns the file's path. `label` names the report in the refusal.
 */
export function writePrivateDiagnostics(
  label: string,
  siteDir: string,
  options: PrivateDiagnosticsOptions,
  key: Buffer,
  lines: readonly string[],
): string {
  const dir = mkdtempSync(join(diagnosticsParent(label, siteDir, options), `cj-${label}-`));
  const file = join(dir, "diagnostics.txt");
  writeFileSync(file, `key ${key.toString("hex")}\n${lines.join("\n")}\n`, { flag: "wx", mode: 0o600 });
  return file;
}

/**
 * The copy-check report on a built site, all three rule groups: process voice, AI idiom and claim tags (site audit
 * 0.16 and F-6, `docs/writing.md`). Neither form prints a built page's name or words: a page's
 * sentence or file name may hold text the privacy-wall checks have not yet seen (a sentence with an address in it),
 * and a terminal is easily pasted or shared (security review r5).
 *
 * With `ci` set it prints counts only. A local run prints each failing page by an opaque reference (`#<n> <ref>`,
 * `<ref>` the first 8 hex of HMAC-SHA-256 of the path under a random key made fresh for each run, as the deploy gate
 * does) and a fixed rule id (`copy-check/<id>`, from `COPY_VOICE_RULES`, `IDIOM_RULES`, `idiom-doubled-word`, `idiom-em-dash` or `claim-tag`, or
 * `copy-check/unread`). The file name,
 * phrase and sentence for each reference go only to `diagnostics.txt` in a fresh owner-only folder under the temp
 * folder, outside the site and the checkout, with control and format characters escaped. The deploy gate reports the
 * same rule by opaque reference.
 */
export function copyCheckReport(siteDir: string, options: VoiceReportOptions): VoiceReport {
  if (options.ci) {
    const { pages, failing, unread } = siteCopyFailures(siteDir, options.limits);
    const lines = [
      `copy-check: ${pages} built page(s) read, ${failing.length} with a finding, ${unread.length} unread`,
    ];
    if (failing.length > 0 || unread.length > 0) {
      lines.push("FAIL copy-check: page names and text are not printed in CI; run `bun run copy-check` locally");
    }
    if (pages === 0) lines.push("FAIL copy-check: no built page was found; run the build first");
    return { lines, exitCode: pages > 0 && failing.length === 0 && unread.length === 0 ? 0 : 1 };
  }
  const { pages, findings, omitted, unread } = scanSiteCopy(siteDir, options.limits);
  const entries = [
    ...unread.map((file) => ({ file, rule: "unread", detail: "" })),
    ...findings.map((f) => ({
      file: f.file,
      rule: f.rule,
      detail: ` phrase=${quote(f.phrase)} sentence=${quote(f.sentence)}`,
    })),
  ].sort((a, b) => byCodeUnit(a.file, b.file));
  const { key, ref: refOf } = opaqueReferences();
  const lines: string[] = [];
  const diagnostics: string[] = [];
  for (const entry of entries) {
    const ref = refOf(entry.file);
    lines.push(`FAIL ${ref}: copy-check/${entry.rule}`);
    diagnostics.push(`${ref} copy-check/${entry.rule} file=${quote(entry.file)}${entry.detail}`);
  }
  const found = findings.length + omitted;
  lines.push(`copy-check: ${pages} built page(s) read, ${found} finding(s), ${unread.length} unread`);
  if (omitted > 0) {
    lines.push(
      `FAIL copy-check: ${omitted} more finding(s) omitted after the first ${findings.length}; fix those and run again`,
    );
  }
  if (diagnostics.length > 0) {
    const file = writePrivateDiagnostics("copy-check", siteDir, options, key, diagnostics);
    lines.push(
      `copy-check: file names, phrases and sentences for the #references above are in ${escapeControls(file)} (private: never paste or upload it)`,
    );
  }
  if (pages === 0) lines.push("FAIL copy-check: no built page was found; run the build first");
  return { lines, exitCode: pages > 0 && found === 0 && unread.length === 0 ? 0 : 1 };
}

function isInside(path: string, dir: string): boolean {
  const rel = relative(dir, path);
  return rel === "" || !(rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel));
}

function forbiddenRoots(siteDir: string, repoRoot: string): string[] {
  const roots: string[] = [];
  for (const raw of [siteDir, repoRoot]) {
    const abs = resolve(raw);
    roots.push(abs);
    try {
      const real = realpathSync(abs);
      if (real !== abs) roots.push(real);
    } catch {
      // A dangling or removed root still keeps its lexical path guarded above.
    }
  }
  return roots;
}

/**
 * Resolves the diagnostics parent folder and refuses any destination inside the repository checkout or built site,
 * following symlinks so `TMPDIR` (or a link inside it) can never place private diagnostics where a preview or commit
 * could expose them (security-sol P2).
 */
function diagnosticsParent(label: string, siteDir: string, options: PrivateDiagnosticsOptions): string {
  const parent = realpathSync(resolve(options.tempDir?.trim() || tmpdir()));
  const forbidden = forbiddenRoots(siteDir, options.repoRoot ?? DEFAULT_REPO_ROOT);
  if (forbidden.some((root) => isInside(parent, root))) {
    throw new Error(`${label}: the diagnostics temp folder must not be inside the repository or built site`);
  }
  return parent;
}

/** A JSON string with every control or format character escaped: one line, shown as written. */
export function quote(text: string): string {
  return escapeControls(JSON.stringify(text));
}

/** The one line the standalone command prints when the scan itself fails: fixed, so no path or page text is in it. */
export const COPY_CHECK_SCAN_FAILED =
  "FAIL copy-check: the built site could not be scanned (a file is missing, changed or unreadable); run the build again, then `bun run copy-check`";

/**
 * The standalone command's boundary (security review r5, P3): runs the report and prints its lines, and when the scan
 * throws (a page removed between listing and reading, a missing build folder) prints only `COPY_CHECK_SCAN_FAILED`
 * and returns 1. The error's message and stack, which name paths, are never printed.
 */
export function runCopyCheck(siteDir: string, options: VoiceReportOptions, log: (line: string) => void): number {
  let report: VoiceReport;
  try {
    report = copyCheckReport(siteDir, options);
  } catch {
    log(COPY_CHECK_SCAN_FAILED);
    return 1;
  }
  for (const line of report.lines) log(line);
  return report.exitCode;
}
