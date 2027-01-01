import { createHash } from "node:crypto";
import type { PublicModel } from "@cj/schema";
import type { CardNode } from "../../../packages/deploy/src/card-tree.ts";
import { checkCard } from "../../../packages/deploy/src/card-tree.ts";
import { filterModels } from "../src/directory.ts";
import { CARDS_IN_HTML, FABRIC_PAGES, fabricListFile } from "../src/routes.ts";
import type { LaterRow } from "../src/scripts/later-cards.ts";
import { CARD } from "../src/scripts/later-cards.ts";
import { modelsByLightest } from "../src/view.ts";

/**
 * The data files of a list in numbered pages (ADR-0056 amendment, 13 Dec 2026): the cards on its other pages, turned
 * into data the browser builds the same elements from (`card-tree.ts`).
 */

export { CARDS_IN_HTML };

/** Whether `/backpacks` lists the bag. */
export const isBackpack = (model: PublicModel): boolean => model.category === "backpack" && model.builds.length > 0;

/**
 * Each fabric page with a bag to list, and the bags and versions it lists. They come in the full list's order, which
 * the filter keeps between bags of one weight, so a bag is on the same numbered page of both.
 */
export const fabricLists = (models: readonly PublicModel[]) => {
  const backpacks = modelsByLightest(models.filter(isBackpack));
  return FABRIC_PAGES.map((fabric) => ({
    fabric,
    file: fabricListFile(fabric),
    models: filterModels(backpacks, `?fabric=${fabric.id}`),
  })).filter((list) => list.models.length > 0);
};

/** The links between numbered pages. */
export const NUMBERED_LINKS_CSS =
  "[data-pages]{display:flex;flex-wrap:wrap;align-items:center;margin:1rem 0;border-block:1px solid var(--l);padding:.5rem 0}" +
  "[data-pages] a{padding:.5rem .75rem;border-inline-start:1px solid var(--l)}[data-pages] a:first-child{border:0}" +
  "[data-pages] [aria-current]{font-weight:750;text-decoration:none;background:var(--f)}";
/** The same on a list, and the button beside its count that asks again for bags that did not load. */
export const PAGE_LINKS_CSS = `.dir-count .controls{margin:-.75rem 0}${NUMBERED_LINKS_CSS}`;
/** The same on `/bags`, whose links have no `.bpacks` around them to set the space above. They go while a filter is on. */
export const BAGS_PAGE_LINKS_CSS = `${PAGE_LINKS_CSS}[data-pages]{margin-top:calc(.735rem + .46vw)}[data-pages][hidden]{display:none}`;

/**
 * The large list's own rules, in the listing sheet only when there is one.
 * The page's frame reaches from its top to its end, so left in it would be what the browser's scroll anchoring holds on
 * to, and nothing else would stay in place.
 */
export const LATER_CSS = `@media print{[data-later-load]{display:none}}.sheet::before{overflow-anchor:none}${PAGE_LINKS_CSS}[data-pages] #table{border:0;margin-left:auto}[data-js] [data-other]{display:none}`;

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

/** The version a pane of a card is for, from the pane's link to it. */
const paneVersion = (node: CardNode): string | undefined =>
  attribute(node, "class") === "bp"
    ? within(node)
        .filter((inner) => attribute(inner, "class") === "more")
        .flatMap(within)
        .map((inner) => attribute(inner, "href").split("#v-")[1])
        .find(Boolean)
    : undefined;

/** Reads a whole list once. Each of its numbered pages, starting at `start`, then has two files for all other cards. */
export function laterList(html: string): (start?: number, script?: string) => LaterFiles {
  const list = /<ol class="cards"[^>]*>([\s\S]*?)<\/ol>/.exec(html)?.[1];
  if (list === undefined) throw new Error("later cards: the page has no list");
  const cards = readMarkup(list);
  const rows = cards.map((card): LaterRow => {
    const nodes = within(card);
    const switches = nodes.filter((node) => attribute(node, "data-vol") !== "");
    const versions = switches.length > 0 ? switches : [card];
    // A version is named by its pane's link, `#v-<slug>`; panes and switches are in one order.
    const names = nodes.flatMap((node) => paneVersion(node) ?? []);
    if (names.length !== versions.length)
      throw new Error(`later cards: ${attribute(card, "id")} names ${names.length} of ${versions.length} versions`);
    return [
      attribute(card, "data-model"),
      attribute(card, "data-t"),
      versions.map((node, i) => [
        names[i] ?? "",
        node === card ? "" : attribute(node, "data-t"),
        attribute(node, "data-vol"),
      ]),
    ];
  });
  // On a long list nearly every card is in every page's files, so each is written as JSON once.
  const [rowTexts, cardTexts] = [rows, cards].map((items) => items.map((item) => JSON.stringify(item)));
  return (start = 0, script = "") => {
    const others = (texts: string[] = []) => texts.filter((_, i) => i < start || i >= start + CARDS_IN_HTML);
    const later = others(cardTexts);
    // The browser splits the file where a card begins.
    if (!later.every((text) => text.lastIndexOf(CARD) === 0))
      throw new Error(`later cards: a card does not begin with ${CARD}, or holds it twice`);
    const [rowsJson, cardsJson] = [others(rowTexts), later].map((texts) => `[${texts.join(",")}]`);
    const build = createHash("sha256").update(script).update(`[${rowsJson},${cardsJson}]`).digest("hex").slice(0, 8);
    return {
      build,
      files: new Map([
        [laterPath("index", build), `{"build":"${build}","rows":${rowsJson}}`],
        [laterPath("data", build), `{"build":"${build}","cards":${cardsJson}}`],
      ]),
    };
  };
}

export const laterFiles = (html: string, start?: number, script?: string): LaterFiles => laterList(html)(start, script);
