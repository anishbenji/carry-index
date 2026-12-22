/**
 * What each way to filter a long list would cost in bytes, from one built prototype copy's own index and cards.
 *
 *   bun tools/scale/options.ts <copy built from this branch> …
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import type { ListIndex } from "../../apps/web/src/scripts/list-index.ts";
import { readIndex } from "../../apps/web/src/scripts/list-index.ts";

const br = (data: string | Uint8Array) =>
  brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
const kb = (bytes: number) => `${(bytes / 1000).toFixed(1)} KB`;
for (const copy of process.argv.slice(2)) {
  const assets = join(copy, "apps/web/dist/client/assets");
  const index = readdirSync(assets)
    .filter((name) => /^list-[0-9a-f]{8}\.json$/.test(name))
    .map((name) => JSON.parse(readFileSync(join(assets, name), "utf8")) as ListIndex)
    .sort((a, b) => b.s.length - a.s.length)[0];
  if (!index) throw new Error(`${copy}: no list index`);
  const bags = readIndex(index);
  const n = bags.length;
  const cards = index.c.map((name) => readFileSync(join(assets, `card-${name}.json`), "utf8"));
  // A: one index in columns, then a file per card.
  const json = br(JSON.stringify(index));
  const single = cards.map((card) => br(card));
  const mean = single.reduce((a, b) => a + b, 0) / n;
  // B: the same columns as packed numbers, for a worker or a stream.
  const u16 = (values: number[]) => new Uint8Array(new Uint16Array(values).buffer);
  const u8 = (values: number[]) => new Uint8Array(values);
  const binary = [
    JSON.stringify([index.a, index.m, index.k, index.f, index.g, index.x, index.d]), index.s.join("\n"), index.c.join(""),
    u8(index.n), u16(index.M), u8(index.K), u16(index.r), u8(index.F), u8(index.G), u16(index.w),
    u16(index.l.map((l) => Math.round(l * 10))), u16(index.p.map((p) => Math.round(p))),
  ];
  const packed = br(Buffer.concat(binary.map((part) => Buffer.from(part as Uint8Array))));
  let start = performance.now();
  for (let i = 0; i < 20; i++) readIndex(JSON.parse(JSON.stringify(index)));
  const decode = (performance.now() - start) / 20;
  // C: an index split by filter value: each value's bags, so a choice loads its own shard. The counts beside every other
  // pill need every other shard too.
  const shards = new Map<string, number[]>();
  bags.forEach((bag, i) => {
    const tokens = `${bag.attributes.t} ${bag.versions.map(([own]) => own).join(" ")}`.split(" ").filter(Boolean);
    for (const token of new Set(tokens)) shards.set(token, [...(shards.get(token) ?? []), i]);
  });
  const rows = (which: number[]) => JSON.stringify(which.map((i) => [bags[i]?.slug, bags[i]?.card, bags[i]?.attributes]));
  const shardBytes = [...shards.values()].map((which) => br(rows(which)));
  // D: ready-made pages of results for each single value and each of eight orders, 20 cards a file.
  const sorts = 8;
  const files = [...shards.values()].reduce((sum, which) => sum + Math.ceil(which.length / 20), 0) * sorts;
  const bundle = br(`[${cards.slice(0, 20).join()}]`);
  // E: today: every other card in one file, for every page.
  const all = br(`[${cards.slice(20).join()}]`);
  start = performance.now();
  JSON.parse(`[${cards.slice(20).join()}]`);
  console.log(`${copy}: ${n} backpacks`);
  console.log(`  today: every other card, unasked: ${kb(all)}, ${Math.ceil(n / 20)} such files of ${(cards.slice(20).join().length / 1e6).toFixed(1)} MB; parse ${(performance.now() - start).toFixed(0)} ms unthrottled`);
  console.log(`  A one column index ${kb(json)} (read in ${decode.toFixed(1)} ms unthrottled) + cards of ${kb(mean)} each: first result ${kb(json + 4 * mean)}, whole result ${kb(json + 20 * mean)}, next one ${kb(20 * mean)}; ${n + 1} files`);
  console.log(`  B the same in packed numbers: ${kb(packed)}`);
  console.log(`  C split by value: ${shards.size} shards, largest ${kb(Math.max(...shardBytes))}, all of them ${kb(shardBytes.reduce((a, b) => a + b, 0))}, which the counts need`);
  console.log(`  D ready-made results: ${files} files of about ${kb(bundle)}, for one value at a time only`);
}
