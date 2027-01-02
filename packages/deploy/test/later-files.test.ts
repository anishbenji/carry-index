import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { MAX_FILE_BYTES, seal } from "../src/seal.ts";
import { PUBLIC_SITE } from "../src/workers.ts";
import { MINIMAL_PAGE, minimalSite } from "./helpers.ts";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const generation = sha256("a made-up list");
const row = (i: number) => [`pack-${i}`, "fnylon", [[`pack-${i}-20l`, "", "20"]]];
const card = (i: number, ...inside: unknown[]) => ["li", { class: "card", id: `bag-pack-${i}` }, ...inside];
const times = <T>(count: number, make: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i));

const chunk = { format: 1, generation, page: 1, cards: times(20, (i) => card(i, ["p", {}, "Pack"])) };
const last = { ...chunk, page: 2, cards: [card(20)] };
const textOf = (data: unknown) => (typeof data === "string" ? data : JSON.stringify(data));
const list = (files: readonly unknown[], more: object = {}) => ({
  format: 1,
  generation,
  rows: times(21, row),
  files: files.map((file) => sha256(textOf(file))),
  ...more,
});
const page = (attribute: string) => MINIMAL_PAGE.replace("<p>", `<ol class="cards" ${attribute}></ol><p>`);

interface Site {
  index?: unknown;
  chunks?: unknown[];
  /** The page's attribute, from the index's digest. */
  names?: (digest: string) => string;
  /** Files beside these, and the kind of file left out. */
  extra?: Record<string, string>;
  without?: "list" | "chunk";
}

async function sealed({ chunks = [chunk, last], index = list(chunks), names, extra, without }: Site = {}) {
  const files: Record<string, string> = { ...extra };
  const add = (kind: "list" | "chunk", data: unknown) => {
    const text = textOf(data);
    if (kind !== without) files[`assets/later-${kind}-${sha256(text)}.json`] = text;
    return sha256(text);
  };
  for (const data of chunks) add("chunk", data);
  const digest = add("list", index);
  files["packs.html"] = page(names?.(digest) ?? `data-later="${digest}"`);
  const site = minimalSite(files);
  try {
    const result = await seal(site.root, PUBLIC_SITE);
    return result.ok ? [] : result.problems.map(({ path, rule }) => `${rule} ${path.replace(/-[0-9a-f]{64}/, "")}`);
  } finally {
    site.cleanup();
  }
}

const own = {
  "assets/later-index-0123abcd.json": JSON.stringify({ build: "0123abcd", rows: [row(1)] }),
  "assets/later-data-0123abcd.json": JSON.stringify({ build: "0123abcd", cards: [card(1)] }),
  "own.html": page('data-later="0123abcd"'),
};

it("seals a list's shared files beside a page's own two", async () => {
  expect(await sealed()).toEqual([]);
  expect(await sealed({ extra: own })).toEqual([]);
});

it("seals files at each limit", async () => {
  const chunks = times(100, (i) => ({ ...last, page: i + 1 }));
  expect(await sealed({ chunks, index: list(chunks, { rows: times(2000, row) }) })).toEqual([]);
  expect(await sealed({ chunks: [ofSize(MIB)] })).toEqual([]);
  expect(await sealed({ index: listOfSize(MIB) })).toEqual([]);
});

it("leaves order, coverage and unused files to what writes them", async () => {
  expect(await sealed({ index: list([last, chunk]) })).toEqual([]);
  expect(await sealed({ index: list([last]) })).toEqual([]);
  expect(await sealed({ names: () => "" })).toEqual([]);
});

const MIB = 1024 * 1024;
/** `data` as JSON of exactly `bytes`, with `fill` putting the padding in. */
const padded = (bytes: number, fill: (padding: string) => object) =>
  fill("x".repeat(bytes - JSON.stringify(fill("")).length));
const ofSize = (bytes: number) => padded(bytes, (padding) => ({ ...last, cards: [card(1, padding)] }));
const listOfSize = (bytes: number) =>
  padded(bytes, (padding) => list([chunk, last], { rows: [["pack", padding, []]] }));

it("has a lower limit for these files than for others", () => {
  expect(MIB).toBeLessThan(MAX_FILE_BYTES);
});

const good = list([chunk, last]);
const text = JSON.stringify(chunk);
const twice = (data: object) => JSON.stringify(data).replace("{", '{"format":1,');
const withLineBreak = (data: object) => `${JSON.stringify(data)}\n`;
const inCard = (...inside: unknown[]) => ({ ...chunk, cards: [card(1, ...inside)] });

// One card file is wrong, and the index names it by its digest, so only the fault itself can be what is refused.
for (const [what, wrong] of [
  ["another format number", { ...chunk, format: 2 }],
  ["no generation", { ...chunk, generation: undefined }],
  ["a generation that is no digest", { ...chunk, generation: "0123abcd" }],
  ["page 0", { ...chunk, page: 0 }],
  ["an unknown key", { ...chunk, note: "x" }],
  ["a key twice", twice(chunk)],
  ["a line break after the JSON", withLineBreak(chunk)],
  ["a byte order mark", `\ufeff${text}`],
  ["an escape JSON does not need", text.replace("Pack", "\\u0050ack")],
  ["21 cards", { ...chunk, cards: times(21, (i) => card(i)) }],
  ["an element off the list", inCard(["script", {}, "x"])],
  ["an attribute off the list", inCard(["p", { onclick: "x()" }])],
  ["a script address", inCard(["a", { href: "javascript:x()" }])],
  ["something other than a card", { ...chunk, cards: [["p", { id: "bag-pack" }, "x"]] }],
  ["an index", good],
  ["no JSON", "<!doctype html>"],
] as [string, unknown][])
  it(`refuses a card file holding ${what}`, async () => {
    expect(await sealed({ chunks: [wrong, last] })).toEqual(["bad-content assets/later-chunk.json"]);
  });

for (const [what, index] of [
  ["another format number", { ...good, format: 2 }],
  ["no generation", { ...good, generation: undefined }],
  ["an unknown key", { ...good, build: "0123abcd" }],
  ["a key twice", twice(good)],
  ["a line break after the JSON", withLineBreak(good)],
  ["2,001 rows", { ...good, rows: times(2001, row) }],
  ["a row with a field too many", { ...good, rows: [[...row(1), "x"]] }],
  ["101 card files", { ...good, files: times(101, () => good.files[0]) }],
  ["a file name that is no digest", { ...good, files: ["0123abcd"] }],
  ["a card file", chunk],
] as [string, unknown][])
  it(`refuses an index holding ${what}`, async () => {
    expect(await sealed({ index })).toEqual(["bad-content assets/later-list.json"]);
  });

it("refuses a file over 1 MiB", async () => {
  expect(await sealed({ chunks: [ofSize(MIB + 1)] })).toEqual(["too-large assets/later-chunk.json"]);
  expect(await sealed({ index: listOfSize(MIB + 1) })).toEqual(["too-large assets/later-list.json"]);
});

it("refuses a file whose name is not its digest", async () => {
  for (const [kind, data] of [
    ["list", good],
    ["chunk", chunk],
  ] as const) {
    const extra = { [`assets/later-${kind}-${"a".repeat(64)}.json`]: JSON.stringify(data) };
    expect(await sealed({ extra })).toEqual([`later-files assets/later-${kind}.json`]);
  }
});

it("refuses a name with fewer digits than a digest", async () => {
  const extra = { "assets/later-chunk-0123abcd.json": text };
  expect(await sealed({ extra })).toEqual(["no-matching-row assets/later-chunk-0123abcd.json"]);
});

it("refuses an index whose card file is missing, at the index", async () => {
  expect(await sealed({ without: "chunk" })).toEqual(["later-files assets/later-list.json"]);
  expect(await sealed({ index: list([chunk, last, { ...last, page: 3 }]) })).toEqual([
    "later-files assets/later-list.json",
  ]);
});

it.each([
  ["in double quotes", (digest: string) => `data-later="${digest}"`],
  ["in single quotes", (digest: string) => `data-later='${digest}'`],
  ["in no quotes", (digest: string) => `data-later=${digest}`],
  ["in capitals, with spaces", (digest: string) => `DATA-LATER = "${digest}"`],
  ["right after another value", (digest: string) => `id="x"data-later="${digest}"`],
])("refuses a page whose index, named %s, is missing, at the page", async (_how, names) => {
  expect(await sealed({ names })).toEqual([]);
  expect(await sealed({ names, without: "list" })).toEqual(["later-files packs.html"]);
});

it("refuses a page that names its index by something other than its digest", async () => {
  expect(await sealed({ names: (digest) => `data-later="${digest.slice(1)}"` })).toEqual(["later-files packs.html"]);
  expect(await sealed({ names: (digest) => `data-later="${digest.toUpperCase()}"` })).toEqual([
    "later-files packs.html",
  ]);
  expect(await sealed({ names: () => 'data-later=0123abcd"x' })).toEqual(["later-files packs.html"]);
});

// `names` is put inside a tag, so each of these closes that tag first or stays inside one of its values.
it.each([
  ["text", "><li>Set data-later=ready or data-later='x' first</li"],
  ["text after a < that opens no tag", "><li>5 < 6 data-later=ready</li"],
  ["a comment", "><!-- data-later=ready --><li></li"],
  ["another attribute's value", `title="a > b, data-later=ready" lang='data-later="x"'`],
  ["a longer attribute name", 'data-later-load="x" x-data-later="x"'],
])("seals a page with the words in %s", async (_where, attribute) => {
  expect(await sealed({ names: () => attribute })).toEqual([]);
});

it.each([
  ["after a value holding a >", (name: string) => `title="a > b" ${name}`],
  ["after a bare value holding a quote", (name: string) => `title=it's ${name}`],
  ["after a stray quote", (name: string) => `" ${name}`],
  ["after a slash", (name: string) => `/${name}`],
  ["second on the tag", (name: string) => `data-later="0123abcd" ${name}`],
  ["after an empty comment", (name: string) => `><!--><li ${name}></li><!-- --`],
  ["after a script holding <!--", (name: string) => `><script>"<!--"</script><li ${name}></li`],
  ["after a script holding a <", (name: string) => `><script>for(;i<n;)x='"'</script><li ${name}></li`],
  ["inside a template", (name: string) => `><template><li ${name}></li></template`],
  ["inside another value", (name: string) => `srcdoc='<li ${name}></li>'`],
])("refuses a page whose missing index is named %s", async (_where, around) => {
  const names = (digest: string) => around(`data-later="${digest}"`);
  expect(await sealed({ names, without: "list" })).toContain("later-files packs.html");
});
