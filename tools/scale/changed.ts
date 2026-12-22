/**
 * What one more bag makes a returning reader download again.
 *
 *   bun tools/scale/changed.ts <copy> <the same with one more bag>
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

const [before = "", after = ""] = process.argv.slice(2);
const read = (copy: string) => {
  const site = join(copy, "apps/web/dist/client");
  const all = (at: string): string[] =>
    readdirSync(join(site, at), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? all(join(at, e.name)) : [join(at, e.name)],
    );
  return new Map(all("").map((file) => [file, readFileSync(join(site, file))]));
};
const [a, b] = [read(before), read(after)];
const kinds = new Map<string, { changed: number; of: number; bytes: number }>();
for (const [file, bytes] of b) {
  const kind = file.startsWith("bags/") ? "bag pages" : /^assets\/([a-z]+(?:-[a-z]+)?)-/.exec(file)?.[1] ?? (file.endsWith(".html") ? "other pages" : file.split("/")[0] ?? "");
  const row = kinds.get(kind) ?? { changed: 0, of: 0, bytes: 0 };
  row.of++;
  if (!a.get(file)?.equals(bytes)) {
    row.changed++;
    row.bytes += brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
  }
  kinds.set(kind, row);
}
for (const [kind, { changed, of, bytes }] of kinds) if (changed) console.log(`${kind}: ${changed} of ${of} changed, ${(bytes / 1000).toFixed(1)} KB`);
