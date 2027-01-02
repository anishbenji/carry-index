import { allowListRow } from "./allow-list.ts";
import type { Problem } from "./problems.ts";
import type { ManifestEntry } from "./seal.ts";

/**
 * How the files of a list shared by all its numbered pages name each other. Whatever writes them follows this:
 *
 * - The list on a page carries `data-later`, as it does for a page with two files of its own. Those have a build of
 *   8 hex digits there. A shared list has the 64 of its index: `data-later="<sha256>"` is
 *   `/assets/later-list-<sha256>.json`.
 * - The index names its card files in `files`, in page order: `<sha256>` is `/assets/later-chunk-<sha256>.json`.
 * - Each `<sha256>` is the digest of the named file's own bytes, in lower-case hex.
 */
const LATER = /[\s"'/]data-later\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]*))/gi;
const OWN_FILES = /^[0-9a-f]{8}$/;

/**
 * What is wrong between the shared later-cards files, once the allow-list has passed each alone. A file that is missing
 * is reported at the one that names it, because the name is that file's content. The order of the files, whether they
 * cover the list and files nobody names are left to what writes them. `read` gives a sealed file's text.
 */
export function laterProblems(manifest: readonly ManifestEntry[], read: (path: string) => string): Problem[] {
  const sealed = new Set(manifest.map(({ path }) => path));
  const bad = manifest.filter(({ path, sha256 }) => {
    switch (allowListRow(path)?.kind) {
      case "page":
        // Any value but a build is taken for an index, so a misspelt digest fails here and not in the browser.
        return [...read(path).matchAll(LATER)]
          .map(([, double, single, bare]) => double ?? single ?? bare ?? "")
          .some((name) => !OWN_FILES.test(name) && !sealed.has(`assets/later-list-${name}.json`));
      case "shared later cards' index": {
        const { files }: { files: string[] } = JSON.parse(read(path));
        return !path.includes(sha256) || files.some((name) => !sealed.has(`assets/later-chunk-${name}.json`));
      }
      case "shared later cards' data":
        return !path.includes(sha256);
      default:
        return false;
    }
  });
  return bad.map(({ path }) => ({ path, rule: "later-files" }));
}
