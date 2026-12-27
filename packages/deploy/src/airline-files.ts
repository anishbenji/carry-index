import { isDeepStrictEqual } from "node:util";
import { sizesFile } from "./airline-sizes.ts";
import { allowListRow } from "./allow-list.ts";
import type { Problem } from "./problems.ts";
import type { ManifestEntry } from "./seal.ts";

type Asset = { url: string; integrity: string };
/** A bag's versions by its slug; one that isn't measured is null. */
type Versions = Record<string, unknown[]>;

/**
 * What is wrong with the airline files as a set, once the allow-list has passed each alone. The one summary names every
 * other airline file by its digest, and each of its bags is in the file where the page looks for it and nowhere else,
 * with the same versions measured. A site without airline files has nothing to check. `read` gives a sealed file's text.
 */
export function airlineProblems(manifest: readonly ManifestEntry[], read: (path: string) => string): Problem[] {
  const files = manifest.filter(({ path }) => allowListRow(path)?.kind.startsWith("airline "));
  const problems = (paths: Iterable<string>): Problem[] =>
    [...new Set(paths)].map((path) => ({ path, rule: "airline-files" }));
  const [main, second] = files.filter(({ path }) => allowListRow(path)?.kind === "airline summary");
  if (!main || second) return problems(files.map(({ path }) => path));

  const { models, rules, sizes }: { models: Versions; rules: Asset; sizes?: Asset[] } = JSON.parse(read(main.path));
  const named = [rules, ...(sizes ?? [])].map(({ url, integrity }) => ({ path: url.slice(1), integrity }));
  const bad = files
    .filter(({ path, sha256 }) => {
      const integrity = `sha256-${Buffer.from(sha256, "hex").toString("base64")}`;
      const names = named.filter((asset) => asset.path === path);
      return (
        !path.includes(sha256) ||
        (path !== main.path && !names.length) ||
        names.some((asset) => asset.integrity !== integrity)
      );
    })
    .map(({ path }) => path);
  bad.push(...named.map(({ path }) => path).filter((path) => !files.some((file) => file.path === path)));
  if (bad.length) return problems(bad);

  const [{ path: rulesPath }, ...parts] = named as [(typeof named)[number], ...typeof named];
  const { bags }: { bags?: Versions } = JSON.parse(read(rulesPath));
  // A build from before the sizes had files of their own keeps every bag in the rules, and one from after it none.
  if (!bags === !sizes) return problems([rulesPath]);
  const holding = bags
    ? [{ path: rulesPath, bags }]
    : parts.map(({ path }) => ({ path, bags: JSON.parse(read(path)) }));
  const measured = (bags: [string, unknown[]][]) =>
    Object.fromEntries(bags.map(([slug, versions]) => [slug, versions.map((version) => version !== null)]));
  return problems(
    holding
      .filter(({ bags }, i) => {
        const due = Object.entries(models).filter(([slug]) => sizesFile(slug, holding.length) === i);
        return !isDeepStrictEqual(measured(Object.entries(bags)), measured(due));
      })
      .map(({ path }) => path),
  );
}
