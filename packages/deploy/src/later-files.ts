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
const OWN_FILES = /^[0-9a-f]{8}$/;

/** Where a start tag may begin, up to the end of its name; then one attribute of it. Both as HTML splits them. */
const TAG = /<[a-z][^\t\n\f\r />]*/gi;
const ATTRIBUTE =
  /[\t\n\f\r /]*([^\t\n\f\r />][^\t\n\f\r />=]*)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)"|'([^']*)'|([^\t\n\f\r >]*)))?/y;

/**
 * The values of `data-later` on a page's tags. Words in the text, in a comment or in another attribute's value are not
 * attributes. Every `<` with a letter after it is read as a tag, even inside a comment or a script: telling those apart
 * as a browser does is easy to get wrong, and a tag missed here is a missing file in the browser.
 */
function laterNames(html: string): string[] {
  const names: string[] = [];
  // Tags that overlap in broken markup share the rest of their attributes, so each is read once.
  const read = new Set<number>();
  for (const tag of html.matchAll(TAG)) {
    ATTRIBUTE.lastIndex = tag.index + tag[0].length;
    while (!read.has(ATTRIBUTE.lastIndex)) {
      read.add(ATTRIBUTE.lastIndex);
      const attribute = ATTRIBUTE.exec(html);
      if (attribute === null) break;
      const [, name, double, single, bare] = attribute;
      const value = double ?? single ?? bare;
      if (name?.toLowerCase() === "data-later" && value !== undefined) names.push(value);
    }
  }
  return names;
}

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
        return laterNames(read(path)).some(
          (name) => !OWN_FILES.test(name) && !sealed.has(`assets/later-list-${name}.json`),
        );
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
