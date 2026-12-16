import { createHash } from "node:crypto";
import type { PublicCatalogue, PublicModel } from "@cj/schema";
import type { CardNode } from "../../../packages/deploy/src/card-tree.ts";
import { checkCard } from "../../../packages/deploy/src/card-tree.ts";
import { filterModels } from "../src/directory.ts";
import { CARDS_IN_HTML, MAX_ON_PAGE } from "../src/routes.ts";
import type { LaterRow } from "../src/scripts/later-cards.ts";

/**
 * The data files of a list too long for its page's HTML (ADR-0056 amendment, 13 Dec 2026): the cards the page renders
 * after the first `CARDS_IN_HTML`, turned into data the browser builds the same elements from (`card-tree.ts`).
 */

/** The full cards a list's HTML holds; the bags after them come from data. */
export { CARDS_IN_HTML, MAX_ON_PAGE };
/** A list with neither fallback page may publish only the full cards in its HTML. */
export const MAX_PUBLISHED = CARDS_IN_HTML;

/** Whether `/backpacks` lists the bag. */
export const isBackpack = (model: PublicModel): boolean => model.category === "backpack" && model.builds.length > 0;

/** The bags and versions `/backpacks/uhmwpe` lists. */
export const uhmwpeBackpacks = (models: readonly PublicModel[]): PublicModel[] =>
  filterModels(models.filter(isBackpack), "?fabric=uhmwpe");

/** The bags the filtered listings draw, each with only the versions it lists (`drawingScales` checks their pairs). */
export const filteredListings = ({ models, listing }: Pick<PublicCatalogue, "models" | "listing">): PublicModel[] => [
  ...uhmwpeBackpacks(models),
  ...listing,
];

export function listingSheetBags({ models, listing }: Pick<PublicCatalogue, "models" | "listing">): PublicModel[] {
  const uhmwpe = uhmwpeBackpacks(models);
  if (uhmwpe.length > CARDS_IN_HTML) return listing;
  const backpacks = models.filter(isBackpack);
  if (backpacks.length === uhmwpe.length) return backpacks;
  return [...listing, ...uhmwpe.filter(({ slug }) => !listing.some((listed) => listed.slug === slug))];
}

/**
 * The large list's own rules, in the listing sheet only when there is one. With scripts on, and until it is clear that the
 * later cards are not on their way, each entry takes the room `listing.css` reserves for a card not drawn yet, so the
 * cards move nothing when they arrive.
 * The page's frame reaches from its top to its end, so left in it would be what the browser's scroll anchoring holds on
 * to, and nothing else would stay in place.
 */
export const LATER_LIST_CSS =
  "@media screen{[data-js] [data-later]>.card:not([data-model]){contain:size}}@media print{[data-later-load]{display:none}}.sheet::before{overflow-anchor:none}.dir-count .controls{margin:-.75rem 0}";

export const NUMBERED_PAGES_CSS =
  "[data-pages]{display:flex;flex-wrap:wrap;align-items:center;margin:1rem 0;border-block:1px solid var(--l);padding:.5rem 0}" +
  "[data-pages] a{padding:.5rem .75rem;border-inline-start:1px solid var(--l)}[data-pages] a:first-child,[data-pages] #table{border:0}" +
  "[data-pages] [aria-current]{font-weight:750;text-decoration:none;background:var(--f)}[data-pages] #table{margin-left:auto}" +
  "[data-js] [data-other]{display:none}";

export const LATER_CSS = LATER_LIST_CSS + NUMBERED_PAGES_CSS;

/** Only the rules a list of `count` backpacks actually renders. */
export function laterCss(count: number): string {
  if (count <= CARDS_IN_HTML) return "";
  return count > MAX_ON_PAGE ? LATER_CSS : LATER_LIST_CSS;
}

const VOID = new Set(["img", "input", "br"]);
const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"' };

const decode = (text: string): string =>
  text.replace(/&([^;\s]{1,8});|&/g, (whole, name: string | undefined) => {
    const code = /^#(\d{2,6})$/.exec(name ?? "")?.[1];
    const found = code === undefined ? ENTITIES[name ?? ""] : String.fromCodePoint(Number(code));
    if (found === undefined) throw new Error(`later cards: an unknown character reference, ${whole}`);
    return found;
  });

/** Reads the renderer's own markup, strictly: anything it does not write is an error, never repaired. */
export function readMarkup(html: string): CardNode[] {
  const root: CardNode = ["", {}];
  const open = [root];
  const token = /<\/([a-z0-9]+)>|<([a-z0-9]+)((?:\s+[a-zA-Z-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/gy;
  while (token.lastIndex < html.length) {
    const from = token.lastIndex;
    const match = token.exec(html);
    if (!match) throw new Error(`later cards: unreadable markup at ${JSON.stringify(html.slice(from, from + 40))}`);
    const [, close, tag, attributes = "", text] = match;
    const top = open.at(-1) ?? root;
    if (text !== undefined) top.push(decode(text));
    else if (close !== undefined) {
      if (open.length === 1 || top[0] !== close) throw new Error(`later cards: </${close}> closes <${top[0]}>`);
      open.pop();
    } else if (tag !== undefined) {
      const read = [...attributes.matchAll(/\s+([a-zA-Z-]+)(?:="([^"]*)")?/g)];
      const node: CardNode = [tag, Object.fromEntries(read.map(([, name, value = ""]) => [name, decode(value)]))];
      top.push(node);
      if (!VOID.has(tag)) open.push(node);
    }
  }
  if (open.length !== 1) throw new Error(`later cards: <${open.at(-1)?.[0]}> is not closed`);
  return root.slice(2).map((card) => {
    checkCard(card);
    return card;
  });
}

export interface LaterFiles {
  /** The name the page and both files carry; a file with another is from another build. */
  build: string;
  files: Map<string, string>;
}

export const laterPath = (kind: "index" | "data", build: string): string => `assets/later-${kind}-${build}.json`;

const attribute = ([, attributes]: CardNode, name: string): string => attributes[name] ?? "";

const within = ([, , ...children]: CardNode): CardNode[] =>
  children.flatMap((child) => (typeof child === "string" ? [] : [child, ...within(child)]));

/** The two files for all cards outside the HTML page starting at `start`. */
export function laterFiles(html: string, start = 0, script = ""): LaterFiles {
  const list = /<ol class="cards"[^>]*>([\s\S]*?)<\/ol>/.exec(html)?.[1];
  if (list === undefined) throw new Error("later cards: the page has no list");
  const cards = readMarkup(list).filter((_, i) => i < start || i >= start + CARDS_IN_HTML);
  const rows = cards.map((card): LaterRow => {
    const versions = within(card).filter((node) => attribute(node, "data-vol") !== "");
    return [
      attribute(card, "data-model"),
      attribute(card, "data-t"),
      (versions.length > 0 ? versions : [card]).map((node) => [
        attribute(node, "data-version"),
        node === card ? "" : attribute(node, "data-t"),
        attribute(node, "data-vol"),
      ]),
    ];
  });
  const build = createHash("sha256")
    .update(script)
    .update(JSON.stringify([rows, cards]))
    .digest("hex")
    .slice(0, 8);
  return {
    build,
    files: new Map([
      [laterPath("index", build), JSON.stringify({ build, rows })],
      [laterPath("data", build), JSON.stringify({ build, cards })],
    ]),
  };
}
