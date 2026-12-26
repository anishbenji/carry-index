import type { PublicModel, SourceRef } from "@cj/schema";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { BagCard, CARD_POINTS_CAP, Card } from "../src/Card.tsx";
import { CATALOGUE } from "./fixtures.ts";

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
  makerSays: [{ appliesTo: base.builds.map((b) => b.slug), text: "Another synthetic line.", sources: [ONE, ONE, TWO] }],
};

function withBagCard(run: (lists: HTMLElement[]) => void) {
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={MODEL} drawing={undefined} />, root);
  try {
    run([...root.querySelectorAll<HTMLElement>(".claims .sup")]);
  } finally {
    dispose();
  }
}

const links = (list: Element | undefined) => [...(list?.querySelectorAll("a") ?? [])];

it("sets a point's claim tag in italics, as the fabric notes do, and leaves other brackets alone", () => {
  const point = (text: string) => ({ ...claim([ONE]), text });
  const model: PublicModel = {
    ...MODEL,
    claims: { for: [], against: [], notes: [point("A divider splits it. (reviewer)"), point("Two sizes (S and M).")] },
    makerSays: [],
  };
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
  try {
    const [tagged, plain] = root.querySelectorAll(".claims li");
    expect([...(tagged?.querySelectorAll("em") ?? [])].map((em) => em.textContent)).toEqual(["(reviewer)"]);
    expect(tagged?.textContent).toMatch(/^A divider splits it\. \(reviewer\)/);
    expect(plain?.querySelector("em")).toBeNull();
    expect(plain?.textContent).toMatch(/^Two sizes \(S and M\)\./);
  } finally {
    dispose();
  }
});

describe("a bag-page card's source list", () => {
  it("switches the whole maker section when only one version has statements", () => {
    const model = {
      ...MODEL,
      makerSays: [{ appliesTo: ["example-pack-30l-heavy"], text: "Heavy only.", sources: [ONE] }],
    };
    const root = document.createElement("div");
    const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
    try {
      const sections = root.querySelectorAll(".maker-says");
      expect(sections).toHaveLength(1);
      expect(sections[0]?.getAttribute("data-bp")).toBe("2");
      expect(sections[0]?.textContent).toContain("Heavy only.");
    } finally {
      dispose();
    }
  });

  it("groups a publisher's pages under its name, with numbered links, and keeps every page", () => {
    withBagCard(([first]) => {
      expect(first?.textContent).toBe("Example Maker (2 pages) 1 2, Example Reviews, Example Shop (2 pages) 4 5");
      expect(links(first).map((a) => a.getAttribute("href"))).toEqual(
        [ONE, TWO, REVIEW, SHOP_A, SHOP_B].map((s) => s.url),
      );
    });
  });

  it("lists a group's numbers in ascending order, whatever order the pages are cited in", () => {
    const model: PublicModel = { ...MODEL, claims: { ...MODEL.claims, against: [claim([THREE, ONE])] } };
    const root = document.createElement("div");
    const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
    const list = root.querySelectorAll(".claims .sup")[1];
    expect(links(list).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["1", ONE.url],
      ["3", THREE.url],
    ]);
    dispose();
  });

  it("never shows two identical link texts in one list", () => {
    withBagCard((lists) => {
      expect(lists).toHaveLength(4);
      for (const list of lists) {
        const shown = links(list).map((a) => a.textContent);
        expect(new Set(shown).size).toBe(shown.length);
      }
    });
  });

  it("gives each cited page one accessible name on the card, containing the link's visible text", () => {
    withBagCard((lists) => {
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

  it("places a source's version note right after its link, outside the anchor, for single and grouped publishers", () => {
    const model: PublicModel = {
      ...MODEL,
      claims: {
        for: [claim([REVIEW], { [REVIEW.url]: "first edition" })],
        against: [claim([ONE, TWO], { [TWO.url]: "waxed canvas version" })],
        notes: [],
      },
      makerSays: [],
    };
    const root = document.createElement("div");
    const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
    try {
      const lists = [...root.querySelectorAll<HTMLElement>(".claims .sup")];
      expect(lists[0]?.textContent).toBe("Example Reviews – first edition");
      expect(links(lists[0]).map((a) => a.textContent)).toEqual(["Example Reviews"]);
      expect(lists[1]?.textContent).toBe("Example Maker (2 pages) 1 2 – waxed canvas version");
      expect(links(lists[1]).map((a) => a.textContent)).toEqual(["1", "2"]);
    } finally {
      dispose();
    }
  });
});

describe("a listing card's short points", () => {
  const said = (text: string) => ({ ...claim([ONE, TWO]), text });

  it("omits source links, caps For and Against at three in order, and links to #reviews with standalone link names", () => {
    const model: PublicModel = {
      ...MODEL,
      claims: {
        for: [said("For 1."), said("For 2."), said("For 3."), said("For 4."), said("For 5.")],
        against: [said("Against 1."), said("Against 2."), said("Against 3."), said("Against 4.")],
        notes: [said("Note 1.")],
      },
      makerSays: [{ appliesTo: base.builds.map((b) => b.slug), text: "Maker line.", sources: [ONE] }],
    };
    const root = document.createElement("div");
    const dispose = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, root);
    try {
      expect(root.querySelectorAll(".claims .sup")).toHaveLength(0);
      expect(root.querySelectorAll(".claims a")).toHaveLength(0);
      expect([...root.querySelectorAll(".pc.for li")].map((li) => li.textContent)).toEqual([
        "For 1.",
        "For 2.",
        "For 3.",
      ]);
      expect([...root.querySelectorAll(".pc.against li")].map((li) => li.textContent)).toEqual([
        "Against 1.",
        "Against 2.",
        "Against 3.",
      ]);
      expect([...root.querySelectorAll(".pc.good li")].map((li) => li.textContent)).toEqual(["Note 1."]);
      expect([...root.querySelectorAll(".maker-says li")].map((li) => li.textContent)).toEqual(["Maker line."]);
      expect(CARD_POINTS_CAP).toBe(3);

      const restLinks = [...root.querySelectorAll(".rest a")];
      expect(restLinks.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
        [`/bags/${model.slug}#reviews`, `… 2 more points for the ${model.name}`],
        [`/bags/${model.slug}#reviews`, `… 1 more point against the ${model.name}`],
      ]);

      const more = root.querySelector(".more");
      expect(more?.textContent).toBe(`Sources for these points for the ${model.name} are on the bag’s page.`);
      expect(more?.querySelector("a")?.getAttribute("href")).toBe(`/bags/${model.slug}#reviews`);
    } finally {
      dispose();
    }
  });

  it("ends a point whose sources all covered another version with that version, as the bag page words it, with no source name or link", () => {
    const first = { [ONE.url]: "first EDX", [REVIEW.url]: "first EDX", [SHOP_A.url]: "waxed canvas version" };
    const model: PublicModel = {
      ...MODEL,
      claims: {
        for: [claim([ONE], first), claim([ONE, REVIEW], first), claim([ONE, SHOP_A], first)],
        against: [claim([THREE]), claim([ONE, THREE], first)],
        notes: [
          {
            ...claim([ONE, ONE]),
            sources: [
              { ...ONE, version: null },
              { ...ONE, version: "first EDX" },
            ],
          },
        ],
      },
      makerSays: [],
    };
    const root = document.createElement("div");
    const dispose = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, root);
    try {
      const points = (side: string) => [...root.querySelectorAll(`.pc.${side} li`)].map((li) => li.textContent);
      expect(points("for")).toEqual([
        "A synthetic line. – first EDX",
        "A synthetic line. – first EDX",
        "A synthetic line. – first EDX, waxed canvas version",
      ]);
      expect(points("against")).toEqual(["A synthetic line.", "A synthetic line."]);
      expect(points("good")).toEqual(["A synthetic line. – first EDX"]);
      expect(root.querySelectorAll(".claims a, .claims .sup")).toHaveLength(0);
    } finally {
      dispose();
    }
  });

  it("shows no ellipsis link when a side has three or fewer points, and omits .reviews when a bag has no points", () => {
    const exact: PublicModel = {
      ...MODEL,
      claims: { for: [said("One."), said("Two."), said("Three.")], against: [said("Con 1.")], notes: [] },
      makerSays: [],
    };
    const root = document.createElement("div");
    let dispose = render(() => <Card model={exact} drawing={undefined} pxPerMm={0.4} />, root);
    try {
      expect(root.querySelectorAll(".rest")).toHaveLength(0);
      expect(root.querySelector(".more")).not.toBeNull();
    } finally {
      dispose();
    }

    const empty: PublicModel = { ...MODEL, claims: { for: [], against: [], notes: [] }, makerSays: [] };
    root.innerHTML = "";
    dispose = render(() => <Card model={empty} drawing={undefined} pxPerMm={0.4} />, root);
    try {
      expect(root.querySelector(".reviews")).toBeNull();
      expect(root.querySelector(".more")).toBeNull();
    } finally {
      dispose();
    }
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
      makerSays: [
        { appliesTo: base.builds.map((b) => b.slug), text: `ULA Equipment's "Robic" nylon.`, sources: [ONE] },
      ],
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

it("switches empty sides, citations, the third card point and its remaining count", () => {
  const heavy = { ...claim([ONE]), appliesTo: ["example-pack-30l-heavy"] };
  const shared = claim([TWO]);
  const model = {
    ...MODEL,
    claims: { for: [heavy, shared, shared, { ...shared, text: "Fourth" }], against: [heavy], notes: [] },
  };
  const root = document.createElement("div");
  const dispose = render(
    () => (
      <>
        <Card model={model} drawing={undefined} pxPerMm={0.4} />
        <BagCard model={model} drawing={undefined} />
      </>
    ),
    root,
  );
  try {
    const [card, bag] = root.querySelectorAll(".reviews");
    expect(card?.querySelector(".against")?.getAttribute("data-bp")).toBe("2");
    expect(card?.querySelector(".rest")?.getAttribute("data-bp")).toBe("2");
    expect(card?.querySelector('.for li[data-bp="1"]')?.textContent).toContain("Fourth");
    expect(bag?.querySelector('.for li[data-bp="2"] a')?.getAttribute("href")).toBe(ONE.url);
    expect(bag?.querySelectorAll(".for li")).toHaveLength(4);
  } finally {
    dispose();
  }
});

it("switches the For and Notes headings with their only points", () => {
  const heavy = { ...claim([ONE]), appliesTo: ["example-pack-30l-heavy"] };
  const model = { ...MODEL, claims: { for: [heavy], against: [], notes: [heavy] } };
  const root = document.createElement("div");
  const dispose = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, root);
  try {
    expect(root.querySelector('.for[data-bp="2"] h4')?.textContent).toBe("For");
    expect(root.querySelector('.good[data-bp="2"] h4')?.textContent).toBe("Notes");
  } finally {
    dispose();
  }
});

it("omits empty sections when a filtered listing excludes their only version", () => {
  const heavy = { ...claim([ONE]), appliesTo: ["example-pack-30l-heavy"] };
  const model = {
    ...MODEL,
    builds: MODEL.builds.filter((build) => !heavy.appliesTo.includes(build.slug)),
    claims: { for: [heavy], against: [heavy], notes: [heavy] },
  };
  const root = document.createElement("div");
  const dispose = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} filtered />, root);
  try {
    expect(root.querySelector(".maker-says h4")?.textContent).toBe("Maker says");
    expect(root.querySelectorAll(".reviews .pc, .reviews .pros")).toHaveLength(0);
  } finally {
    dispose();
  }
});

it("heads only the maker's own statements Maker says, and the others Features", () => {
  const said = MODEL.makerSays[0];
  if (!said) throw new Error("fixture has no maker statement");
  const reviewed = { ...said, text: "It doubles as a hip belt.", notMaker: true as const };
  const sections = (makerSays: typeof MODEL.makerSays) => {
    const root = document.createElement("div");
    const dispose = render(() => <Card model={{ ...MODEL, makerSays }} drawing={undefined} pxPerMm={0.4} />, root);
    try {
      return [...root.querySelectorAll(".said")].map((section) => [
        section.querySelector("h4")?.textContent,
        section.classList.contains("maker-says"),
        section.querySelector("li")?.textContent,
      ]);
    } finally {
      dispose();
    }
  };
  expect(sections([reviewed])).toEqual([["Features", false, reviewed.text]]);
  expect(sections([reviewed, said])).toEqual([
    ["Maker says", true, said.text],
    ["Features", false, reviewed.text],
  ]);
});

it("links sources and both overflow counts to the selected version even when counts tie", () => {
  const heavy = { ...claim([ONE]), appliesTo: ["example-pack-30l-heavy"] };
  const shared = Array.from({ length: CARD_POINTS_CAP + 1 }, () => claim([TWO]));
  const model = { ...MODEL, claims: { for: shared, against: [...shared, heavy], notes: [] } };
  const root = document.createElement("div");
  const dispose = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, root);
  try {
    for (const [pane, version] of [
      ["1", "light"],
      ["2", "heavy"],
    ]) {
      const href = `/bags/${model.slug}#v-example-pack-30l-${version}`;
      for (const selector of [".more", ".for .rest", ".against .rest"]) {
        const link = root.querySelector(`.reviews ${selector}[data-bp="${pane}"] a`);
        expect(link?.getAttribute("href")).toBe(href);
      }
    }
  } finally {
    dispose();
  }
});
