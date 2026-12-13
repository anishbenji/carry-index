import type { CardNode } from "../../../../packages/deploy/src/card-tree.ts";
import { checkCard } from "../../../../packages/deploy/src/card-tree.ts";

/**
 * The cards `data` describes, made in `doc`. No markup is parsed, so the site's Trusted Types policy needs no
 * exception, and each tree is checked against the one list of what a card may hold before anything is made from it.
 */
export function buildCards(doc: Document, data: readonly unknown[]): HTMLElement[] {
  const make = ([tag, attributes, ...children]: CardNode): Element => {
    const el = tag === "svg" ? doc.createElementNS("http://www.w3.org/2000/svg", tag) : doc.createElement(tag);
    for (const name in attributes) el.setAttribute(name, attributes[name] ?? "");
    el.append(...children.map((child) => (typeof child === "string" ? child : make(child))));
    return el;
  };
  return data.map((card) => {
    checkCard(card);
    return make(card) as HTMLElement;
  });
}
