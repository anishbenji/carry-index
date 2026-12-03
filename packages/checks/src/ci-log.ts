/**
 * What a check may print, shared by the checks that read built pages. A CI log in a public repository is public, so
 * those checks print counts only in CI (`inCi`); a local run may name pages and quote their text, with every control
 * or format character escaped (`escapeControls`) so a page cannot change what the terminal shows.
 */

/** Whether this run is in CI: `CI` set to anything but an empty string (GitHub Actions sets `CI=true`). */
export function inCi(env: Readonly<Record<string, string | undefined>>): boolean {
  return (env.CI ?? "") !== "";
}

/** Control characters (C0, DEL, C1), format characters (bidirectional overrides among them) and line separators. */
const CONTROLS = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/** `text` with each control or format character written as a `\uXXXX` escape, so it cannot change what a terminal shows. */
export function escapeControls(text: string): string {
  return text.replace(CONTROLS, (c) => `\\u${(c.codePointAt(0) ?? 0).toString(16).padStart(4, "0")}`);
}
