import { resolve } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CARDS_IN_HTML, laterFiles } from "../build/later-cards.ts";
import { loadRenderer } from "../build/static-site.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { WAIT_MS } from "../src/scripts/later-cards.ts";
import type { Plot } from "../src/scripts/weight-chart.ts";
import { CATALOGUE } from "./fixtures.ts";
import { largeDrawings, largeList } from "./large.ts";

// Mirror Vite's large-list alias: swap later-off.ts for later-on.ts.
vi.mock("../src/scripts/later-off.ts", () => import("../src/scripts/later-on.ts"));

const COUNT = 30;
let body = "";
let files: Map<string, string>;
beforeAll(async () => {
  const { render } = await loadRenderer(`${resolve(import.meta.dirname, "..")}/`);
  const models = largeList(COUNT);
  const drawings = largeDrawings(models);
  const slug = "synthetic-pack-30";
  const last = drawings[slug];
  if (!last) throw new Error("missing later card");
  const { front } = last;
  drawings[slug] = {
    front,
    back: { ...front, src: front.src.replace("-front", "-back") },
    iso: { ...front, src: front.src.replace("-front", "-iso") },
  };
  const page = {
    kind: "backpacks" as const,
    models,
    drawings,
    references: CATALOGUE.references,
  };
  const whole = render(page);
  const later = laterFiles(whole);
  files = later.files;
  body = render({ ...page, later: { build: later.build, after: CARDS_IN_HTML } });
}, 30_000);

type Answer = "file" | "down" | 404;
let net: { answer: Record<"index" | "data", Answer>; held: Set<string>; asked: string[]; release: () => void };
let saveData = false;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  let open: (() => void)[] = [];
  net = {
    answer: { index: "file", data: "file" },
    held: new Set(),
    asked: [],
    release: () => {
      net.held.clear();
      for (const go of open) go();
      open = [];
    },
  };
  saveData = false;
  vi.stubGlobal("fetch", async (url: string) => {
    const kind = url.includes("index") ? "index" : "data";
    net.asked.push(kind);
    if (net.held.has(kind)) await new Promise<void>((go) => open.push(go));
    const answer = net.answer[kind];
    if (answer === "down") throw new TypeError("network");
    if (typeof answer === "number") return new Response("", { status: answer });
    return new Response(files.get(url.slice(1)) ?? "");
  });
  Object.defineProperty(navigator, "connection", { configurable: true, get: () => ({ saveData }) });
  HTMLImageElement.prototype.decode = async () => {};
});

afterEach(() => {
  net.release();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  document.documentElement.removeAttribute("data-js");
  history.replaceState(null, "", "/");
});

const settle = () => vi.advanceTimersByTimeAsync(400);
const one = <T extends HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};
const status = () => one("[data-count]").textContent;
const shown = () => [...document.querySelectorAll(".cards > .card:not([hidden])")].map((el) => el.id.slice(19));
const turnTo = (n: number) => one(`[data-pages] a:nth-of-type(${n})`).click();
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (el) => el.textContent === name && !el.hidden && !el.closest("[hidden]"),
  );
const pill = (name: string) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>(".facets button")].find((el) =>
    el.textContent?.startsWith(name),
  );
  if (!found) throw new Error(`no pill ${name}`);
  return found;
};
const sort = (value: string) => {
  const select = one<HTMLSelectElement>("#cj-sort");
  select.value = value;
  select.dispatchEvent(new Event("change"));
};
const start = (address = "/backpacks", chart = "", html = body) => {
  history.replaceState(null, "", address);
  document.body.innerHTML = html + chart;
  initDirectory(document);
  one("[data-facets-open]").click();
};
const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
const said = () => {
  const heard: string[] = [];
  new MutationObserver(() => heard.push(status() ?? "")).observe(one("[data-count]"), {
    childList: true,
    characterData: true,
    subtree: true,
  });
  return heard;
};

describe("the cards of a numbered list's other pages", () => {
  it("come once the first card's drawings are in, with no word to the reader, and fill page 2", async () => {
    let drawn = () => {};
    HTMLImageElement.prototype.decode = () => new Promise<void>((resolve) => (drawn = resolve));
    start();
    const heard = said();
    await vi.advanceTimersByTimeAsync(100);
    expect(net.asked).toEqual([]);
    drawn();
    // drawn() only resolves the last decode promise; advance 5 s so the other hits the fallback timeout.
    await vi.advanceTimersByTimeAsync(5_000);
    await settle();
    expect(net.asked).toEqual(["index", "data"]);
    expect(heard).toEqual([]);
    expect(button("Load 10 more cards")).toBeUndefined();
    expect(shown()).toEqual(numbers(1, 20));
    turnTo(2);
    expect(shown()).toEqual(numbers(21, COUNT));
    expect([...one("#bag-synthetic-pack-30").querySelectorAll(".vlab")].map((el) => el.textContent)).toEqual([
      "Front",
      "Back",
      "¾",
    ]);
  });

  it("are counted by the filters as soon as the index is in, before their cards are", async () => {
    net.held.add("data");
    start();
    await settle();
    expect(net.asked).toEqual(["index", "data"]);
    expect(pill("Nylon").textContent).toBe("Nylon (10)");
  });

  it("wait for the reader with data saver on", async () => {
    saveData = true;
    start();
    await settle();
    expect(net.asked).toEqual([]);
    button("Load 10 more cards")?.click();
    await settle();
    expect(pill("Nylon").textContent).toBe("Nylon (10)");
    expect(shown()).toEqual(numbers(1, 20));
    expect(status()).toBe("30 backpacks · Page 1 of 2");
  });

  it("say at the button that they are loading, and in the status line that they did not come", async () => {
    saveData = true;
    net.answer.data = "down";
    net.held.add("data");
    start();
    await settle();
    button("Load 10 more cards")?.click();
    await settle();
    expect(button("Loading…")).toBeDefined();
    net.release();
    await settle();
    net.answer.data = "file";
    expect(button("Loading…")).toBeUndefined();
    expect(status()).toBe("10 backpacks didn’t load.");
    button("Try again")?.click();
    await settle();
    expect(status()).toBe("30 backpacks · Page 1 of 2");
  });

  it("are offered as one card on a list of 21 with data saver on", async () => {
    saveData = true;
    history.replaceState(null, "", "/backpacks");
    document.body.innerHTML = body;
    for (const later of [...document.querySelectorAll("[data-other] li")].slice(1)) later.remove();
    initDirectory(document);
    await settle();
    expect(button("Load 1 more card")).toBeDefined();
  });

  it("say nothing when the background download fails, and offer to load them", async () => {
    net.answer.data = "down";
    start();
    const heard = said();
    await settle();
    expect(heard).toEqual([]);
    expect(button("Try again")).toBeUndefined();
    expect(button("Load 10 more cards")).toBeDefined();
    expect(one("[data-other] #bag-synthetic-pack-21 a").getAttribute("href")).toBe("/bags/synthetic-pack-21");
  });
});

type Tree = [string, Record<string, string>, ...unknown[]];
describe("a card that holds what no card may", () => {
  const LAST = "bag-synthetic-pack-30";
  let last: Tree | undefined;
  /** Changes the last card as it is read, once: pages of earlier tests ask for the file again on Back. */
  const spoil = (change: (card: Tree) => void) => {
    last = undefined;
    const parse = JSON.parse;
    vi.spyOn(JSON, "parse").mockImplementation((text, reviver) => {
      const card = parse(text, reviver);
      if (last || card?.[1]?.id !== LAST) return card;
      last = card as Tree;
      change(last);
      return card;
    });
  };

  const bad = [
    ["a script", ["script", {}, "1"], /may not hold <script>/],
    ["an event handler", ["p", { onclick: "x()" }], /may not hold the attribute onclick/],
    ["a script address", ["a", { href: "javascript:x()" }], /may not hold href=/],
  ] as const;
  const ways = [
    ["a filter", () => pill("Nylon").click()],
    ["a sort", () => sort("weight-desc")],
    ["a page turn", () => turnTo(2)],
    [
      "an address that names it",
      () => {
        history.pushState(null, "", `/backpacks#${LAST}`);
        window.dispatchEvent(new PopStateEvent("popstate"));
      },
    ],
  ] as const;
  for (const [what, node, message] of bad)
    it.each(ways)(`is not made, with ${what} deep inside it, by %s`, async (_, act) => {
      spoil((card) => card.push(["div", {}, ["div", {}, node]]));
      start();
      await settle();
      expect(net.asked).toEqual(["index", "data"]);
      const before = shown();
      // The next choice finds the card still unmade.
      for (const choose of [act, () => sort("weight-desc")]) {
        expect(choose).toThrow(message);
        await settle();
        expect(shown()).toEqual(before);
        expect(document.querySelector(`.cards #${LAST}, .cards script, .cards [onclick]`)).toBeNull();
      }
      // This page still hears Back in the tests that follow.
      last?.pop();
    });

  it("is refused on arrival when its own element does, as that is used at once", async () => {
    spoil((card) => {
      card[1].onclick = "x()";
    });
    start();
    await settle();
    expect(net.asked).toEqual(["index", "data"]);
    expect(button("Load 10 more cards")).toBeDefined();
    expect(shown()).toEqual(numbers(1, 20));
  });
});

describe("a choice made before the other pages' cards are in", () => {
  it("registers at once, says so, and draws the list and address once the cards are here", async () => {
    net.held.add("index");
    start();
    const heard = said();
    const before = shown();
    one("#cj-sort").focus();
    sort("weight-desc");
    await settle();
    expect(status()).toBe("Sorting…");
    expect(one<HTMLSelectElement>("#cj-sort").value).toBe("weight-desc");
    expect(shown()).toEqual(before);
    expect(location.search).toBe("");
    net.release();
    await settle();
    expect(shown()).toEqual(numbers(11, COUNT).toReversed());
    expect(location.search).toBe("?sort=weight-desc");
    expect(heard).toEqual(["Sorting…", "30 backpacks · Weight: heaviest first · Page 1 of 2"]);
    expect(document.activeElement?.id).toBe("cj-sort");
  });

  it("is drawn once, from the latest of two quick choices", async () => {
    net.held.add("data");
    start();
    await settle();
    const replace = vi.spyOn(history, "replaceState");
    pill("Nylon").click();
    expect(status()).toBe("Filtering…");
    one("#cj-sort").focus();
    sort("weight-desc");
    expect(status()).toBe("Sorting…");
    net.release();
    await settle();
    expect(shown()).toEqual(numbers(21, 30).toReversed());
    expect(status()).toBe("10 of 30 backpacks · Weight: heaviest first");
    expect(replace).toHaveBeenCalledTimes(1);
  });
});

describe("when the other pages' cards cannot be had", () => {
  it.each([
    ["index", "down"],
    ["data", "down"],
  ] as const)("keeps the list, puts the controls back and offers the choice again (%s: %s)", async (kind, answer) => {
    net.answer[kind] = answer;
    start();
    const heard = said();
    const before = shown();
    one("#cj-sort").focus();
    sort("weight-desc");
    await settle();
    expect(status()).toBe("10 backpacks didn’t load.");
    expect(heard).toEqual(["Sorting…", "10 backpacks didn’t load."]);
    expect(shown()).toEqual(before);
    expect(location.search).toBe("");
    expect(one<HTMLSelectElement>("#cj-sort").value).toBe("weight-asc");
    net.answer[kind] = "file";
    button("Try again")?.focus();
    button("Try again")?.click();
    expect(one<HTMLSelectElement>("#cj-sort").value).toBe("weight-desc");
    await settle();
    expect(shown()).toEqual(numbers(11, COUNT).toReversed());
    expect(button("Try again")).toBeUndefined();
    expect(document.activeElement).toBe(one("[data-facets-open]"));
  });

  it("offers to reload, at the address chosen, when a new build has replaced the data", async () => {
    net.answer.data = 404;
    const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
    start("/backpacks/page/2");
    await settle();
    one("#cj-sort").focus();
    sort("weight-desc");
    await settle();
    button("Reload")?.click();
    expect(assign.mock.calls).toEqual([["/backpacks?sort=weight-desc"]]);
  });

  it("says so after ten seconds, with the list as it was, and draws the choice at once if they came late", async () => {
    net.held.add("data");
    start();
    await settle();
    one("#cj-sort").focus();
    sort("weight-desc");
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1);
    expect(status()).toBe("Sorting…");
    await vi.advanceTimersByTimeAsync(1);
    expect(status()).toBe("10 backpacks didn’t load.");
    net.release();
    await settle();
    expect(net.asked).toEqual(["index", "data"]);
    expect(shown()).toEqual(numbers(1, 20));
    button("Try again")?.click();
    await settle();
    expect(net.asked).toEqual(["index", "data"]);
    expect(shown()).toEqual(numbers(11, COUNT).toReversed());
    expect(button("Try again")).toBeUndefined();
  });
});

describe("a numbered list that is printed", () => {
  const print = (then = () => {}) => {
    window.dispatchEvent(new Event("beforeprint"));
    then();
    window.dispatchEvent(new Event("afterprint"));
  };
  const cards = () => [...document.querySelectorAll(".cards > .card")];

  it("holds every card while it prints, then the cards, address and way Back it had", async () => {
    start();
    await settle();
    turnTo(2);
    const before = [cards(), status(), document.title, location.href, history.length];
    print(() => {
      expect(shown()).toEqual(numbers(1, COUNT));
      expect(cards().every((card) => card.childElementCount > 0)).toBe(true);
      expect(status()).toBe("30 backpacks");
      expect(location.href).toBe(before[3]);
      // A browser can say so again before the same print ends.
      window.dispatchEvent(new Event("beforeprint"));
    });
    expect([cards(), status(), document.title, location.href, history.length]).toEqual(before);
    turnTo(1);
    expect(shown()).toEqual(numbers(1, 20));
  });

  it("asks for nothing while cards are missing, and prints the page on screen", async () => {
    saveData = true;
    start();
    await settle();
    print(() => expect(shown()).toEqual(numbers(1, 20)));
    await settle();
    expect(net.asked).toEqual([]);
    expect(button("Load 10 more cards")).toBeDefined();
  });

  it("keeps the offer to try again when a choice gave up before the cards came", async () => {
    net.held.add("data");
    start();
    await settle();
    sort("weight-desc");
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    net.release();
    await settle();
    print(() => expect(shown()).toEqual(numbers(1, COUNT)));
    expect(status()).toBe("10 backpacks didn’t load.");
    expect(shown()).toEqual(numbers(1, 20));
    button("Try again")?.click();
    await settle();
    expect(shown()).toEqual(numbers(11, COUNT).toReversed());
  });
});

it("keeps a section's address after its link is followed, before and after the other pages' cards are in", async () => {
  start();
  const follow = (hash: string) => {
    history.pushState(null, "", hash);
    window.dispatchEvent(new PopStateEvent("popstate"));
  };
  follow("#about");
  await vi.advanceTimersByTimeAsync(5_000);
  await settle();
  expect(location.pathname + location.hash).toBe("/backpacks#about");
  follow("#packs");
  await settle();
  expect(location.pathname + location.hash).toBe("/backpacks#packs");
  turnTo(2);
  expect(location.pathname + location.hash).toBe("/backpacks/page/2");
});

it("restores a pending range on Back and keeps previews across numbered pages until a filter changes", async () => {
  const { render } = await loadRenderer(`${resolve(import.meta.dirname, "..")}/`);
  const models = largeList(32);
  const light = models[21]?.builds[0];
  if (!light) throw Error("Missing later version");
  light.capacityLitres = 50;
  const page = { kind: "backpacks" as const, models, drawings: {}, references: CATALOGUE.references };
  const later = laterFiles(render(page));
  const previous = files;
  files = later.files;
  try {
    net.held.add("data");
    history.replaceState(null, "", "/backpacks?volume=0-50");
    document.body.innerHTML = render({ ...page, later: { build: later.build, after: CARDS_IN_HTML } });
    initDirectory(document);
    await settle();
    one("[data-facets-open]").click();
    const to = one<HTMLInputElement>("#volume-to");
    to.value = "24";
    to.dispatchEvent(new Event("change"));
    expect(status()).toBe("Filtering…");
    history.replaceState(null, "", "/backpacks/page/2?volume=0-40");
    window.dispatchEvent(new PopStateEvent("popstate"));
    net.release();
    await settle();
    expect(to.value).toBe("40");
    expect(shown()).toEqual(numbers(21, 32));
    expect(one<HTMLInputElement>("#bag-synthetic-pack-22 .bsw input:checked").value).toBe("2");
    const heavy = one<HTMLInputElement>('#bag-synthetic-pack-25 .bsw input[value="2"]');
    heavy.click();
    turnTo(1);
    expect(shown()).toEqual(numbers(1, 20));
    turnTo(2);
    expect(heavy.checked).toBe(true);
    to.value = "50";
    to.dispatchEvent(new Event("change"));
    turnTo(2);
    expect(heavy.checked).toBe(false);
    expect(one<HTMLInputElement>("#bag-synthetic-pack-22 .bsw input:checked").value).toBe("1");
  } finally {
    files = previous;
  }
}, 30000);

it("a list above the chart is laid out again once when the chart clears the filters", async () => {
  start("/backpacks", '<section id="map"><div id="vplot" tabindex="-1"></div></section>');
  await settle();
  pill("Nylon").click();
  expect(shown()).toEqual(numbers(21, COUNT));
  const packs = one("#packs");
  let times = 0;
  packs.getBoundingClientRect = () => {
    if (packs.style.display === "none") times++;
    return new DOMRect();
  };
  const plot = one<HTMLElement & Plot>("#vplot");
  plot.focus();
  plot.clear?.();
  expect(shown()).toEqual(numbers(1, 20));
  expect(times).toBe(1);
});

describe("the later cards' data file", () => {
  it("is parsed a card at a time, and the browser gets a turn after every 20", async () => {
    const { render } = await loadRenderer(`${resolve(import.meta.dirname, "..")}/`);
    const page = { kind: "backpacks" as const, models: largeList(65), drawings: {}, references: CATALOGUE.references };
    const later = laterFiles(render(page));
    const [previous, { parse }] = [files, JSON];
    files = later.files;
    const order: string[] = [];
    const spy = vi.spyOn(JSON, "parse").mockImplementation((text, reviver) => {
      if (text.startsWith('["li"')) {
        order.push("card");
        // Runs as soon as the reading gives way.
        if (order.at(-2) !== "card") setTimeout(() => order.push("turn"), 0);
      }
      return parse(text, reviver);
    });
    try {
      start("/backpacks", "", render({ ...page, later: { build: later.build, after: CARDS_IN_HTML } }));
      await settle();
      const cards = (count: number) => Array.from({ length: count }, () => "card");
      expect(order).toEqual([...cards(20), "turn", ...cards(20), "turn", ...cards(5), "turn"]);
      const whole = [...files].find(([name]) => name.includes("later-data"))?.[1];
      expect(spy.mock.calls.some(([text]) => text === whole)).toBe(false);
    } finally {
      files = previous;
    }
  }, 30_000);

  it("that arrives cut short brings the load button", async () => {
    const send = fetch;
    vi.stubGlobal("fetch", async (url: string) => {
      const response = await send(url);
      return url.includes("index") ? response : new Response((await response.text()).slice(0, -40));
    });
    start();
    await settle();
    expect(button("Load 10 more cards")).toBeDefined();
  });
});
