import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { scanSiteVoice, siteVoiceFailures } from "../../deploy/src/copy-voice.ts";
import { byCodeUnit } from "../../deploy/src/walk.ts";

/** What `bun run copy-voice` prints and the exit code it ends with. */
export interface VoiceReport {
  lines: string[];
  exitCode: number;
}

export interface VoiceReportOptions {
  /** Counts only, as a CI log in a public repository is public (see `inCi`). */
  ci: boolean;
  /** Where a local run makes the folder for its private diagnostics file; the system temp folder by default. */
  tempDir?: string;
}

/**
 * The copy-voice report on a built site (site audit 0.16). Neither form prints a built page's name or words: a page's
 * sentence or file name may hold text the privacy-wall checks have not yet seen (a sentence with an address in it),
 * and a terminal is easily pasted or shared (security review r5).
 *
 * With `ci` set it prints counts only. A local run prints each failing page by an opaque reference (`#<n> <ref>`,
 * `<ref>` the first 8 hex of HMAC-SHA-256 of the path under a random key made fresh for each run, as the deploy gate
 * does) and a fixed rule id (`copy-voice/<id>`, from `COPY_VOICE_RULES`, or `copy-voice/unread`). The file name,
 * phrase and sentence for each reference go only to `diagnostics.txt` in a fresh owner-only folder under the temp
 * folder, outside the site and the checkout, with control and format characters escaped. The deploy gate reports the
 * same rule by opaque reference.
 */
export function copyVoiceReport(siteDir: string, options: VoiceReportOptions): VoiceReport {
  if (options.ci) {
    const { pages, failing, unread } = siteVoiceFailures(siteDir);
    const lines = [
      `copy-voice: ${pages} built page(s) read, ${failing.length} with a finding, ${unread.length} unread`,
    ];
    if (failing.length > 0 || unread.length > 0) {
      lines.push("FAIL copy-voice: page names and text are not printed in CI; run `bun run copy-voice` locally");
    }
    if (pages === 0) lines.push("FAIL copy-voice: no built page was found; run the build first");
    return { lines, exitCode: pages > 0 && failing.length === 0 && unread.length === 0 ? 0 : 1 };
  }
  const { pages, findings, unread } = scanSiteVoice(siteDir);
  const entries = [
    ...unread.map((file) => ({ file, rule: "unread", detail: "" })),
    ...findings.map((f) => ({
      file: f.file,
      rule: f.rule,
      detail: ` phrase=${quote(f.phrase)} sentence=${quote(f.sentence)}`,
    })),
  ].sort((a, b) => byCodeUnit(a.file, b.file));
  const key = randomBytes(32);
  const refs = new Map<string, string>();
  const lines: string[] = [];
  const diagnostics: string[] = [];
  for (const entry of entries) {
    let ref = refs.get(entry.file);
    if (ref === undefined) {
      ref = `#${refs.size + 1} ${createHmac("sha256", key).update(entry.file).digest("hex").slice(0, 8)}`;
      refs.set(entry.file, ref);
    }
    lines.push(`FAIL ${ref}: copy-voice/${entry.rule}`);
    diagnostics.push(`${ref} copy-voice/${entry.rule} file=${quote(entry.file)}${entry.detail}`);
  }
  lines.push(`copy-voice: ${pages} built page(s) read, ${findings.length} finding(s), ${unread.length} unread`);
  if (diagnostics.length > 0) {
    const dir = mkdtempSync(join(resolve(options.tempDir?.trim() || tmpdir()), "cj-copy-voice-"));
    const file = join(dir, "diagnostics.txt");
    writeFileSync(file, `key ${key.toString("hex")}\n${diagnostics.join("\n")}\n`, { flag: "wx", mode: 0o600 });
    lines.push(
      `copy-voice: file names, phrases and sentences for the #references above are in ${escapeControls(file)} (private: never paste or upload it)`,
    );
  }
  if (pages === 0) lines.push("FAIL copy-voice: no built page was found; run the build first");
  return { lines, exitCode: pages > 0 && findings.length === 0 && unread.length === 0 ? 0 : 1 };
}

/** Control characters (C0, DEL, C1), format characters (bidirectional overrides among them) and line separators. */
const CONTROLS = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/** `text` with each control or format character written as a `\uXXXX` escape, so it cannot change what a terminal shows. */
function escapeControls(text: string): string {
  return text.replace(CONTROLS, (c) => `\\u${(c.codePointAt(0) ?? 0).toString(16).padStart(4, "0")}`);
}

/** A JSON string with every control or format character escaped: one line, shown as written. */
function quote(text: string): string {
  return escapeControls(JSON.stringify(text));
}

/** The one line the standalone command prints when the scan itself fails: fixed, so no path or page text is in it. */
export const COPY_VOICE_SCAN_FAILED =
  "FAIL copy-voice: the built site could not be scanned (a file is missing, changed or unreadable); run the build again, then `bun run copy-voice`";

/**
 * The standalone command's boundary (security review r5, P3): runs the report and prints its lines, and when the scan
 * throws (a page removed between listing and reading, a missing build folder) prints only `COPY_VOICE_SCAN_FAILED`
 * and returns 1. The error's message and stack, which name paths, are never printed.
 */
export function runCopyVoice(siteDir: string, options: VoiceReportOptions, log: (line: string) => void): number {
  let report: VoiceReport;
  try {
    report = copyVoiceReport(siteDir, options);
  } catch {
    log(COPY_VOICE_SCAN_FAILED);
    return 1;
  }
  for (const line of report.lines) log(line);
  return report.exitCode;
}

/** Whether this run is in CI: `CI` set to anything but an empty string (GitHub Actions sets `CI=true`). */
export function inCi(env: Readonly<Record<string, string | undefined>>): boolean {
  return (env.CI ?? "") !== "";
}
