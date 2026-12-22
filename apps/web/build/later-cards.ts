import type { PublicModel } from "@cj/schema";
import type { CardNode } from "../../../packages/deploy/src/card-tree.ts";
import { checkCard } from "../../../packages/deploy/src/card-tree.ts";
import { filterModels } from "../src/directory.ts";
import { CARDS_IN_HTML, FABRIC_PAGES, fabricListFile } from "../src/routes.ts";

/**
 * The lists in numbered pages (ADR-0056 amendment, 13 Dec 2026), and their cards read from the page's markup as data the
 * browser builds the same elements from (`card-tree.ts`, `list-index.ts`).
 */

export { CARDS_IN_HTML };

/** Whether `/backpacks` lists the bag. */
export const isBackpack = (model: PublicModel): boolean => model.category === "backpack" && model.builds.length > 0;

/** Each fabric page with a bag to list, and the bags and versions it lists. */
export const fabricLists = (models: readonly PublicModel[]) =>
  FABRIC_PAGES.map((fabric) => ({
    fabric,
    file: fabricListFile(fabric),
    models: filterModels(models.filter(isBackpack), `?fabric=${fabric.id}`),
  })).filter((list) => list.models.length > 0);

/**
 * The large list's own rules, in the listing sheet only when there is one.
 * The page's frame reaches from its top to its end, so left in it would be what the browser's scroll anchoring holds on
 * to, and nothing else would stay in place.
 */
export const LATER_CSS =
  "@media print{[data-later-load]{display:none}}.sheet::before{overflow-anchor:none}.dir-count .controls{margin:-.75rem 0}" +
  "[data-pages]{display:flex;flex-wrap:wrap;align-items:center;margin:1rem 0;border-block:1px solid var(--l);padding:.5rem 0}" +
  "[data-pages] a{padding:.5rem .75rem;border-inline-start:1px solid var(--l)}[data-pages] a:first-child,[data-pages] #table{border:0}" +
  "[data-pages] [aria-current]{font-weight:750;text-decoration:none;background:var(--f)}[data-pages] #table{margin-left:auto}" +
  "[data-js] [data-other]{display:none}";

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
