import { escapeControls } from "../../../packages/checks/src/ci-log.ts";

/*
 * The owner's ruling of 30 Nov 2026 (docs/writing.md, S-10): readers never see "build" or "builds" as a noun. A maker's variants of one model
 * are "versions", the bags themselves are "packs" or "backpacks", and how a fabric is made is its "construction".
 * The verb stays; the phrases below are the only uses allowed, each matched whole and ignoring case.
 */
const VERB_PHRASES: readonly RegExp[] = [
  /\bbuilds up\b/gi, // /fabrics/polyester: "Builds up a charge"
];
const NOUN = /\bbuilds?\b/i;

/**
 * Each use of the noun left once the allowed verb phrases are taken out, in brackets with a little text either side.
 * `text` is `readerText`'s: one line per block and per attribute value, so a verb phrase is never read across two of
 * them ("Two builds" then "Up to 30 L" is the noun), and quoted citation titles (`data-cite`) are already left out.
 */
export function nounUses(text: string): string[] {
  return text.split("\n").flatMap((line) => {
    const rest = VERB_PHRASES.reduce((t, phrase) => t.replace(phrase, " "), line);
    return [...rest.matchAll(new RegExp(NOUN.source, "gi"))].map((m) => {
      const after = m.index + m[0].length;
      return `${rest.slice(Math.max(0, m.index - 50), m.index)}[${m[0]}]${rest.slice(after, after + 50)}`.trim();
    });
  });
}

/**
 * The failure message. Unit tests run before the privacy-wall scan and a CI log in a public repository is public, so
 * in CI it gives counts only (`inCi`, as `copy-check` does); a local run names each page and quotes the text around
 * each use, control characters escaped. A page `readerText` cannot read to its end is unread and fails too.
 */
export function wordingReport(
  uses: readonly { file: string; use: string }[],
  unread: readonly string[],
  ci: boolean,
): string {
  const pages = new Set(uses.map((u) => u.file)).size;
  const counts = `${uses.length} use(s) of the noun on ${pages} page(s), ${unread.length} page(s) unread`;
  if (ci) return `${counts}; page names and text are not printed in CI, run the test locally`;
  const lines = [...uses.map((u) => `${u.file}: ${u.use}`), ...unread.map((file) => `${file}: unread`)];
  return escapeControls([counts, ...lines].join("\n"));
}
