import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { leanCards, listData } from "../build/list-index.ts";
import { loadRenderer } from "../build/static-site.ts";
import { CARDS_IN_HTML } from "../src/routes.ts";
import { openList } from "../src/scripts/list-data.ts";
import type { ListIndex } from "../src/scripts/list-index.ts";
import { CATALOGUE } from "./fixtures.ts";
import { largeDrawings, largeList } from "./large.ts";

let render: Awaited<ReturnType<typeof loadRenderer>>["render"];
beforeAll(async () => {
  ({ render } = await loadRenderer(`${resolve(import.meta.dirname, "..")}/`));
}, 60_000);

const whole = (count: number) => {
  const models = largeList(count);
  return render({ kind: "backpacks", models, drawings: largeDrawings(models), references: CATALOGUE.references });
};
const cardsOf = (html: string) => [
  ...new DOMParser().parseFromString(html, "text/html").querySelectorAll<HTMLElement>(".cards > .card"),
];
/** An element as its name, its attributes in any order and what it holds. */
const plain = (node: Node): unknown =>
  node instanceof Element
    ? [
        node.tagName,
        Object.fromEntries([...node.attributes].map(({ name, value }) => [name, value])),
        [...node.childNodes].map(plain),
      ]
    : node.textContent;
const read = (html: string) => {
  const { index, files, build } = listData(html, ["Example Maker A"], "");
  return { index: JSON.parse(index) as ListIndex, files, build };
};

describe("a numbered list's index and card files", () => {
  it.each([21, 30, 61])("gives back every card of %i as the page renders it", (count) => {
    const html = whole(count);
    const { index, files } = read(html);
    const list = document.createElement("ol");
    const data = openList(document, list, index);
    expect(data.entries).toHaveLength(count);
    const cards = data.entries.map((el) => {
      data.read(el, JSON.parse(files.get(`assets/${data.file(el)}.json`) ?? "null"));
      return data.take(el);
    });
    expect(cards.map((card) => card && plain(card))).toEqual(cardsOf(html).map(plain));
    expect(data.left()).toEqual([]);
  });

  it("gives the filters the same tokens and volumes before a card comes as the card has", () => {
    const html = whole(30);
    const { rows } = openList(document, document.createElement("ol"), read(html).index);
    cardsOf(html).forEach((card, i) => {
      const inner = [...card.querySelectorAll<HTMLElement>("[data-vol]")];
      expect(rows[i]?.[0]).toBe(card.dataset.model);
      expect(rows[i]?.[1]).toBe(card.dataset.t);
      expect(rows[i]?.[2].map(([, tokens, vol]) => [tokens, vol])).toEqual(
        inner.length > 0 ? inner.map((el) => [el.dataset.t, el.dataset.vol]) : [["", card.dataset.vol]],
      );
    });
  });

  it("dresses the cards already on the page, which ship without what the index carries", () => {
    const html = whole(CARDS_IN_HTML + 1);
    const { index } = read(html);
    const list = document.createElement("ol");
    const bare = leanCards(html);
    expect(bare).not.toMatch(/<ol class="cards"[\s\S]* data-weight-g=[\s\S]*<\/ol>/);
    list.append(...cardsOf(html).slice(0, CARDS_IN_HTML));
    const wanted = [...list.children].map(plain);
    for (const el of list.querySelectorAll<HTMLElement>(".card, .card .pill"))
      for (const name of Object.keys(el.dataset))
        if (/^(?:figures|t|vol|weight|capacity|price|gpl|fabricSort)/.test(name)) delete el.dataset[name];
    const { entries } = openList(document, list, index);
    expect(entries).toHaveLength(1);
    expect([...list.children].map(plain)).toEqual(wanted);
  });

  it("names files by what they hold: another bag's change leaves a card's file as it was", () => {
    const html = whole(30);
    const [before, after] = [read(html), read(html.replaceAll("Synthetic Pack 30", "Synthetic Pack X"))];
    expect(read(html).build).toBe(before.build);
    expect(after.build).not.toBe(before.build);
    const same = [...after.files.keys()].filter((file) => file.includes("/card-") && before.files.has(file));
    expect(same).toHaveLength(29);
  });

  it("leaves out only end tags HTML supplies, and only in the cards", () => {
    const html =
      '<p>a</p><p>b</p><ol class="cards"><li class="card"><p>a</p><p>b</p><dl><div><dt>c</dt><dd>d</dd></div></dl><p>e</p><span>f</span></li></ol><p>g</p><p>h</p>';
    expect(leanCards(html)).toBe(
      '<p>a</p><p>b</p><ol class="cards"><li class="card"><p>a<p>b<dl><div><dt>c<dd>d</div></dl><p>e</p><span>f</span></li></ol><p>g</p><p>h</p>',
    );
  });
});
