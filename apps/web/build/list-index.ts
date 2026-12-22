import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { CardNode } from "../../../packages/deploy/src/card-tree.ts";
import type { Attributes, ListIndex } from "../src/scripts/list-index.ts";
import { attributesOf, placeLine, readIndex } from "../src/scripts/list-index.ts";
import { CARDS_IN_HTML, readMarkup } from "./later-cards.ts";

/** What the index carries in place of the cards' own attributes. */
const MOVED = /^data-(?:figures|t|vol|weight-g|weight-max|capacity-l|capacity-max|price|gpl|fabric-sort)$/;
const MOVED_IN_HTML = new RegExp(` ${MOVED.source.slice(1, -1)}="[^"]*"`, "g");

const LIST = /(<ol class="cards"[^>]*>)([\s\S]*?)(<\/ol>)/;

/**
 * End tags HTML itself supplies (WHATWG, "Optional tags"): a term's before its value, a value's before the end of its row,
 * and a paragraph's before the next block or the end of the box around both. The browser builds the same elements.
 */
const IMPLIED = /<\/dt>(?=<dd)|<\/dd>(?=<\/div>)|<\/p>(?=<(?:p|div|dl|h4|ul|fieldset)\b|<\/div>)/g;

/** The page's cards without what the index carries or HTML supplies. Every word a reader sees stays. */
export const leanCards = (body: string): string =>
  body.replace(
    LIST,
    (_, open: string, cards: string, close: string) =>
      open + cards.replace(MOVED_IN_HTML, "").replace(IMPLIED, "") + close,
  );

const nodes = ([, , ...children]: CardNode): CardNode[] =>
  children.flatMap((child) => (typeof child === "string" ? [] : [child, ...nodes(child)]));
const moved = ([, attributes]: CardNode): Attributes =>
  Object.fromEntries(
    Object.entries(attributes)
      .filter(([name]) => MOVED.test(name))
      .map(([name, value]) => [name.slice(5).replace(/-(.)/g, (_, c: string) => c.toUpperCase()), value]),
  );
const isPill = ([tag, attributes]: CardNode) =>
  tag === "label" && attributes.class === "pill" && "data-vol" in attributes;

/** A card with the index's part taken out, and its place among the others, which changes as bags are added. */
function lean([tag, attributes, ...children]: CardNode): CardNode {
  const kept = Object.fromEntries(Object.entries(attributes).filter(([name]) => !MOVED.test(name)));
  if (attributes.class === "gl-rank") return [tag, kept];
  return [tag, kept, ...children.map((child) => (typeof child === "string" ? child : lean(child)))];
}

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
/** 36 bits in lower case, so the names stay apart on a disk that ignores case. */
const cardName = (text: string) =>
  BigInt(`0x${digest(text).slice(0, 14)}`)
    .toString(36)
    .slice(-7)
    .padStart(7, "0");

/** An index of at most this many bytes at the edge comes in the background; a larger one waits to be asked for. */
export const NEAR_BYTES = 20_000;

export interface ListData {
  index: string;
  build: string;
  files: Map<string, string>;
}

/** The index and one file per card for the whole list rendered as `html`, in the page's order. */
export function listData(html: string, makers: string[], script = ""): ListData {
  const markup = LIST.exec(html)?.[2];
  if (markup === undefined) throw new Error("list index: the page has no list");
  const cards = readMarkup(markup);
  // What the place lines call a bag, such as "UHMWPE backpack". A list whose cards have no place line has none.
  const noun = / class="gl-rank">[^<]*?(?:lightest|heaviest) ([^<]+?) listed/i.exec(markup)?.[1] ?? "bag";
  const files = new Map<string, string>();
  const table = () => {
    const values: string[] = [];
    const at = new Map<string, number>();
    return {
      values,
      of(value: string) {
        let i = at.get(value);
        if (i === undefined) {
          i = values.push(value) - 1;
          at.set(value, i);
        }
        return i;
      },
    };
  };
  const [m, k, f, g] = [table(), table(), table(), table()];
  const index: Omit<ListIndex, "build"> = {
    o: noun,
    a: makers,
    m: m.values,
    k: k.values,
    f: f.values,
    g: g.values,
    s: [],
    c: [],
    n: [],
    M: [],
    K: [],
    r: [],
    F: [],
    G: [],
    w: [],
    l: [],
    p: [],
    x: {},
    d: {},
    P: [],
  };
  const trees: string[] = [];
  const expected: unknown[] = [];
  cards.forEach((card, i) => {
    const slug = card[1]["data-model"] ?? "";
    const own = moved(card);
    const inside = nodes(card);
    const pills = inside.filter(isPill);
    const several = own.figures !== undefined;
    const tokens = (own.t ?? "").split(" ");
    const makerTokens = tokens.filter((token) => token.startsWith("m")).join(" ");
    const rest = tokens.filter((token) => !/^[mf]/.test(token)).join(" ");
    const fabrics = tokens.filter((token) => token.startsWith("f")).join(" ");
    type Raw = [string, number, number, number | "", number, string];
    const figures: Raw[] = several
      ? JSON.parse(own.figures as string)
      : [["", +(own.weightG ?? 0), +(own.vol ?? 0), +(own.price ?? 0), 0, own.fabricSort ?? ""]];
    const maker = makerTokens.split(" ")[0]?.slice(1) ?? "";
    index.s.push(slug.startsWith(`${maker}-`) ? slug.slice(maker.length) : slug);
    index.n.push(figures.length);
    index.M.push(m.of(makerTokens));
    index.K.push(k.of(rest));
    figures.forEach(([, grams, litres, price, , fabric], v) => {
      index.F.push(f.of(several ? (pills[v]?.[1]["data-t"] ?? "") : fabrics));
      index.G.push(g.of(fabric));
      index.w.push(grams);
      index.l.push(litres);
      index.p.push(price || 0);
    });
    // The figures name their versions by number in the index; the card keeps the slugs.
    const wanted = { ...own };
    if (several) wanted.figures = JSON.stringify(figures.map((figure, v) => [`${v + 1}`, ...figure.slice(1)]));
    const given = attributesOf(
      `${makerTokens} ${rest}`,
      figures.map(([, grams, litres, price, , fabric], v) => [
        grams,
        litres,
        price || 0,
        several ? (pills[v]?.[1]["data-t"] ?? "") : fabrics,
        fabric,
      ]),
    );
    if (!isDeepStrictEqual(sorted(given), sorted(wanted))) index.x[i] = wanted;
    const [line] = inside.filter(([, attributes]) => attributes.class === "gl-rank");
    if (line) {
      const text = String(line[2]);
      const place = /^(?:Joint )?(?:(\d+)|(lightest|heaviest))/i.exec(text);
      const at = place?.[1] ? Number(place[1]) : place?.[2]?.toLowerCase() === "lightest" ? 1 : 0;
      const code = at * 2 + (text.startsWith("Joint") ? 1 : 0);
      if (placeLine(code, noun) !== text.trim())
        throw new Error(`list index: cannot give back ${JSON.stringify(text)}`);
      index.r.push(code);
      const grams = nodes(line)[0]?.[2];
      if (grams !== undefined) index.d[i] = String(grams).replace(/^\((.*) each\)$/, "$1");
    }
    const json = JSON.stringify(lean(card));
    const name = cardName(json);
    const path = `assets/card-${name}.json`;
    if (files.has(path)) throw new Error(`list index: two cards share the name ${name}`);
    files.set(path, json);
    index.c.push(name);
    trees.push(json);
    expected.push([slug, wanted, pills.map(([, a]) => [a["data-t"], a["data-vol"]])]);
  });
  if (index.r.length !== 0 && index.r.length !== cards.length) throw new Error("list index: a bag has no place");
  // A page's cards together too: as one file they take half the bytes they take one by one.
  for (let at = 0; at < trees.length; at += CARDS_IN_HTML) {
    const json = `[${trees.slice(at, at + CARDS_IN_HTML).join()}]`;
    const name = cardName(json);
    files.set(`assets/cards-${name}.json`, json);
    index.P.push(name);
  }
  const build = digest(script + JSON.stringify(index)).slice(0, 8);
  const full: ListIndex = { build, ...index };
  const given = readIndex(full).map(({ slug, attributes, versions }) => [slug, sorted(attributes), versions]);
  if (
    !isDeepStrictEqual(
      given,
      expected.map((row) => {
        const [slug, own, versions] = row as [string, Attributes, unknown];
        return [slug, sorted(own), versions];
      }),
    )
  )
    throw new Error("list index: the columns do not give the cards' attributes back");
  const text = JSON.stringify(full);
  files.set(`assets/list-${build}.json`, text);
  return { build, index: text, files };
}

const sorted = (attributes: Attributes): Attributes => Object.fromEntries(Object.entries(attributes).sort());
