/**
 * A card as data (ADR-0056 amendment): the cards a large list leaves out of its HTML ship as this tree, and the browser
 * makes an element for each name in it. This is the one list of what such a card may hold. The build checks what it
 * writes with it, the deploy gate what is about to ship, and the browser what it was sent.
 */
export type CardNode = [tag: string, attributes: Record<string, string>, ...children: (CardNode | string)[]];

const TAG =
  /^(?:a|br|dd|div|dl|dt|em|fieldset|figcaption|figure|h[34]|img|input|label|legend|li|p|section|span|strong|svg|ul)$/;
/** Elements with nothing inside. An `svg` in a card only keeps a drawing's room. */
const EMPTY = /^(?:br|img|input|svg)$/;
const ATTRIBUTE =
  /^(?:alt|aria-(?:hidden|label)|checked|class|decoding|height|href|id|loading|name|rel|role|src|tabindex|type|value|viewBox|width|data-[a-z-]+)$/;
/** The values these attributes may have. A browser reads `\\` as `/` and drops tabs and line breaks from an address. */
const VALUES: Readonly<Record<string, RegExp>> = {
  href: /^(?:\/(?!\/)|https:\/\/|#)[^\\\s]*$/,
  src: /^\/(?!\/)[^\\\s]*$/,
  type: /^(?:checkbox|radio)$/,
};

/** Throws unless `node` is a card, or with `inside` an element in one, that holds only what is listed here. */
export function checkCard(node: unknown, inside = false): asserts node is CardNode {
  const [tag, attributes, ...children] = Array.isArray(node) ? (node as unknown[]) : [];
  if (typeof tag !== "string" || !TAG.test(tag)) throw new Error(`a card may not hold <${tag}>`);
  if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) throw new Error("no attributes");
  for (const [name, value] of Object.entries(attributes)) {
    if (!ATTRIBUTE.test(name)) throw new Error(`a card may not hold the attribute ${name}`);
    if (typeof value !== "string" || VALUES[name]?.test(value) === false)
      throw new Error(`a card may not hold ${name}="${value}"`);
  }
  if (EMPTY.test(tag) && children.length > 0) throw new Error(`<${tag}> holds nothing`);
  for (const child of children) if (typeof child !== "string") checkCard(child, true);
  if (!inside && (tag !== "li" || !/^bag-/.test(String((attributes as { id?: unknown }).id))))
    throw new Error("not a card");
}
