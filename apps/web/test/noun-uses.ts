import { escapeControls } from "../../../packages/checks/src/ci-log.ts";

const VERB_PHRASES: readonly RegExp[] = [/\bbuilds up\b/gi];
const NOUN = /\bbuilds?\b/i;

export function nounUses(text: string): string[] {
  return text.split("\n").flatMap((line) => {
    const rest = VERB_PHRASES.reduce((t, phrase) => t.replace(phrase, " "), line);
    return [...rest.matchAll(new RegExp(NOUN.source, "gi"))].map((m) => {
      const after = m.index + m[0].length;
      return `${rest.slice(Math.max(0, m.index - 50), m.index)}[${m[0]}]${rest.slice(after, after + 50)}`.trim();
    });
  });
}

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
