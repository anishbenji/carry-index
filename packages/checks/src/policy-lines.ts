/** Cloudflare's limit for a `_headers` line, which the deploy gate enforces (`packages/deploy/src/headers.ts`). */
const REFUSED_OVER = 2000;
/** Fails sooner, so that a pull request hears of a filling line before a release is refused: a hash costs 54. */
const FAILS_FROM = 1800;

/** The length of each Content-Security-Policy line of a built `_headers`, and whether every one has room left. */
export function evaluatePolicyLines(headers: string): { ok: boolean; lines: string[] } {
  const reports: string[] = [];
  const problems: string[] = [];
  let rule = "";
  for (const line of headers.split("\n").map((text) => text.trimEnd())) {
    if (/^[^\s#]/.test(line)) rule = line;
    if (!line.trimStart().startsWith("Content-Security-Policy:")) continue;
    const hashes = (directive: string) =>
      line
        .split(directive)[1]
        ?.split(";")[0]
        ?.match(/'sha256-/g)?.length ?? 0;
    if (line.includes("'sha256-")) {
      reports.push(
        `CSP line of ${rule}: ${line.length} characters, ${hashes("style-src")} style hashes, ${hashes("script-src")} script hashes`,
      );
    }
    if (line.length >= FAILS_FROM) {
      problems.push(
        `CSP line too long: ${rule} has ${line.length} characters; keep it under ${FAILS_FROM}, as the deploy gate refuses more than ${REFUSED_OVER} (docs/public-site.md, "Where each policy applies")`,
      );
    }
  }
  if (reports.length === 0) problems.push("CSP line missing: the built _headers names no style or script hash");
  return { ok: problems.length === 0, lines: [...reports, ...problems] };
}
