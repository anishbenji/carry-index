import type { PublicModel, SourceRef } from "@cj/schema";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { Card } from "../src/Card.tsx";
import { CATALOGUE } from "./fixtures.ts";

/** A card's source lists name each publisher once, however many of its pages are cited (site audit U-13). */

const page = (name: string, path: string): SourceRef => ({ name, title: null, url: `https://${path}` });
const ONE = page("Example Maker", "maker.example.com/one");
const TWO = page("Example Maker", "maker.example.com/two");
const THREE = page("Example Maker", "maker.example.com/three");
const SHOP_A = page("Example Shop", "shop.example.com/a");
const SHOP_B = page("Example Shop", "shop.example.com/b");
const REVIEW = page("Example Reviews", "reviews.example.com/a");

const base = CATALOGUE.models[0] as PublicModel;
const claim = (sources: SourceRef[], versions: Record<string, string> = {}) => ({
  text: "A synthetic line.",
  buildNote: null,
  sources: sources.map((s) => ({ ...s, version: versions[s.url] ?? null })),
});
const MODEL: PublicModel = {
  ...base,
  claims: {
    for: [claim([ONE, REVIEW, TWO, SHOP_A, SHOP_B])],
    against: [claim([THREE])],
    notes: [claim([ONE])],
  },
  makerSays: [{ text: "Another synthetic line.", sources: [ONE, ONE, TWO] }],
};

function withCard(run: (lists: HTMLElement[]) => void) {
  const root = document.createElement("div");
  const dispose = render(() => <Card model={MODEL} drawing={undefined} pxPerMm={0.4} />, root);
  try {
    run([...root.querySelectorAll<HTMLElement>(".claims .sup")]);
  } finally {
    dispose();
  }
}

const links = (list: Element | undefined) => [...(list?.querySelectorAll("a") ?? [])];

describe("a card's source list", () => {
  it("groups a publisher's pages under its name, with numbered links, and keeps every page", () => {
    withCard(([first]) => {
      expect(first?.textContent).toBe("Example Maker (2 pages) 1 2, Example Reviews, Example Shop (2 pages) 4 5");
      expect(links(first).map((a) => a.getAttribute("href"))).toEqual(
        [ONE, TWO, REVIEW, SHOP_A, SHOP_B].map((s) => s.url),
      );
    });
  });

  it("lists a group's numbers in ascending order, whatever order the pages are cited in", () => {
    const model: PublicModel = { ...MODEL, claims: { ...MODEL.claims, against: [claim([THREE, ONE])] } };
    const root = document.createElement("div");
    const dispose = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, root);
    const list = root.querySelectorAll(".claims .sup")[1];
    expect(links(list).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["1", ONE.url],
      ["3", THREE.url],
    ]);
    dispose();
  });

  it("never shows two identical link texts in one list", () => {
    withCard((lists) => {
      expect(lists).toHaveLength(4);
      for (const list of lists) {
        const shown = links(list).map((a) => a.textContent);
        expect(new Set(shown).size).toBe(shown.length);
      }
    });
  });

  it("gives each cited page one accessible name on the card, containing the link's visible text", () => {
    withCard((lists) => {
      const byName = new Map<string, Set<string>>();
      for (const a of lists.flatMap(links)) {
        const name = a.getAttribute("aria-label") ?? "";
        expect(name).toContain(a.textContent);
        expect(name).toContain(` on the ${MODEL.name}`);
        if (/^\d+$/.test(a.textContent ?? "")) expect(name).toMatch(/, source \d+$/);
        byName.set(name, (byName.get(name) ?? new Set()).add(a.getAttribute("href") ?? ""));
      }
      expect([...byName.values()].every((urls) => urls.size === 1)).toBe(true);
      expect(byName.size).toBe(6);
    });
  });
});

describe("a card's claim text", () => {
  it("sets straight apostrophes and quotes curly in For, Against, notes and Maker says (S-5)", () => {
    const said = (text: string) => ({ ...claim([ONE]), text });
    const model: PublicModel = {
      ...MODEL,
      claims: {
        for: [said(`It's light.`)],
        against: [said(`Pack Hacker's tester called it "bulky".`)],
        notes: [said(`It sat close to the tester's back.`)],
      },
      makerSays: [{ text: `ULA Equipment's "Robic" nylon.`, sources: [ONE] }],
    };
    const root = document.createElement("div");
    const dispose = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, root);
    try {
      const lines = [...root.querySelectorAll(".claims li")].map((li) => li.firstChild?.textContent);
      expect(lines).toEqual([
        "It’s light.",
        "Pack Hacker’s tester called it “bulky”.",
        "It sat close to the tester’s back.",
        "ULA Equipment’s “Robic” nylon.",
      ]);
    } finally {
      dispose();
    }
  });
});
