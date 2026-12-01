import { scanSiteVoice, siteVoiceFailures } from "../../deploy/src/copy-voice.ts";

/** What `bun run copy-voice` prints and the exit code it ends with. */
export interface VoiceReport {
  lines: string[];
  exitCode: number;
}

/**
 * The copy-voice report on a built site (site audit 0.16). A local run prints each finding's file, phrase and
 * sentence, so the fix is obvious. With `ci` set it prints counts only: a CI log in a public repository is public, and
 * a built page's sentence or file name may hold text the privacy-wall checks have not yet seen, so no page text or
 * name is printed there. The deploy gate reports the same rule by opaque reference.
 */
export function copyVoiceReport(siteDir: string, options: { ci: boolean }): VoiceReport {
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
  const lines = [
    ...findings.map((f) => `FAIL ${f.file}: "${f.phrase}" in: ${f.sentence}`),
    ...unread.map((file) => `FAIL ${file}: a built page that could not be read, so it went unchecked`),
    `copy-voice: ${pages} built page(s) read, ${findings.length} finding(s), ${unread.length} unread`,
  ];
  if (pages === 0) lines.push("FAIL copy-voice: no built page was found; run the build first");
  return { lines, exitCode: pages > 0 && findings.length === 0 && unread.length === 0 ? 0 : 1 };
}

/** Whether this run is in CI: `CI` set to anything but an empty string (GitHub Actions sets `CI=true`). */
export function inCi(env: Readonly<Record<string, string | undefined>>): boolean {
  return (env.CI ?? "") !== "";
}
