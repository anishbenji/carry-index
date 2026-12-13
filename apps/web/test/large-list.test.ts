import { resolve } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CARDS_IN_HTML, laterFiles } from "../build/later-cards.ts";
import { loadRenderer } from "../build/static-site.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { WAIT_MS } from "../src/scripts/later-cards.ts";
import { CATALOGUE } from "./fixtures.ts";
import { largeDrawings, largeList } from "./large.ts";

// What the build does for `large-list.ts`: the filters with the parts for later cards.
vi.mock("../src/scripts/later-off.ts", () => import("../src/scripts/later-on.ts"));

const COUNT = 30;
let body = "";
let files: Map<string, string>;
let whole = "";
beforeAll(async () => {
  const { render } = await loadRenderer(`${resolve(import.meta.dirname, "..")}/`);
  const models = largeList(COUNT);
  const page = {
    kind: "backpacks" as const,
    models,
    drawings: largeDrawings(models),
    references: CATALOGUE.references,
  };
  whole = render(page);
  const later = laterFiles(whole);
  files = later.files;
  body = render({ ...page, later: { build: later.build, after: CARDS_IN_HTML } });
}, 30_000);

type Answer = "file" | "down" | 404;
/** The network: what each file answers with, and, while `held`, only once let go. */
let net: { answer: Record<"index" | "data", Answer>; held: Set<string>; asked: string[]; release: () => void };
let saveData = false;
let gone = new AbortController();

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
  // A page's listeners on the window go with it, so an earlier test's page does not answer a later test's events.
  gone = new AbortController();
  const { signal } = gone;
  const listen = window.addEventListener.bind(window) as (type: string, on: unknown, options?: object) => void;
  vi.spyOn(window, "addEventListener").mockImplementation((type: string, on: unknown) => listen(type, on, { signal }));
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
  gone.abort();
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
const waiting = () => document.querySelectorAll(".cards > .card:not([data-model])").length;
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
const start = (address = "/backpacks") => {
  history.replaceState(null, "", address);
  document.body.innerHTML = body;
  initDirectory(document);
  one("[data-facets-open]").click();
};
const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
/** Every text the status line had, as a screen reader would hear them. */
const said = () => {
  const heard: string[] = [];
  new MutationObserver(() => heard.push(status() ?? "")).observe(one("[data-count]"), {
    childList: true,
    characterData: true,
    subtree: true,
  });
  return heard;
};

describe("the later cards of a large list", () => {
  it("join the same list in its order once the first card's drawings are in, with no word to the reader", async () => {
    let drawn = () => {};
    HTMLImageElement.prototype.decode = () => new Promise<void>((resolve) => (drawn = resolve));
    start();
    const heard = said();
    await vi.advanceTimersByTimeAsync(100);
    expect(net.asked).toEqual([]);
    drawn();
    // Two drawings, one resolver each: the limit lets the second go.
    await vi.advanceTimersByTimeAsync(5_000);
    await settle();
    expect(net.asked).toEqual(["index", "data"]);
    expect(waiting()).toBe(0);
    expect(shown()).toEqual(numbers(1, COUNT));
    expect(heard).toEqual([]);
    expect(button("Load 10 more cards")).toBeUndefined();
  });

  it("are counted by the filters as soon as the index is in, before their cards are", async () => {
    net.held.add("data");
    start();
    await settle();
    expect(waiting()).toBe(10);
    expect(pill("Nylon").textContent).toBe("Nylon (10)");
  });

  it("wait for the reader with data saver on", async () => {
    saveData = true;
    start();
    await settle();
    expect(net.asked).toEqual([]);
    const load = button("Load 10 more cards");
    load?.focus();
    load?.click();
    await settle();
    expect(shown()).toEqual(numbers(1, COUNT));
    expect(status()).toBe("30 backpacks");
    // The button has gone; the focus is on the first of the cards it brought.
    expect(document.activeElement?.closest(".card")?.id).toBe("bag-synthetic-pack-21");
  });

  it("say nothing when the background download fails, and offer to load them", async () => {
    net.answer.data = "down";
    start();
    const heard = said();
    await settle();
    expect(heard).toEqual([]);
    expect(button("Try again")).toBeUndefined();
    expect(button("Load 10 more cards")).toBeDefined();
    expect(one("#bag-synthetic-pack-21 h3 a").getAttribute("href")).toBe("/bags/synthetic-pack-21");
  });
});

describe("a choice made before the later cards are in", () => {
  it("registers at once, says so, and draws the list and address once the cards are here", async () => {
    net.held.add("index");
    start();
    const heard = said();
    const before = shown();
    sort("weight-desc");
    one("#cj-sort").focus();
    await settle();
    expect(status()).toBe("Loading…");
    expect(one<HTMLSelectElement>("#cj-sort").value).toBe("weight-desc");
    expect(shown()).toEqual(before);
    expect(location.search).toBe("");
    net.release();
    await settle();
    expect(shown()).toEqual(numbers(1, COUNT).toReversed());
    expect(location.search).toBe("?sort=weight-desc");
    expect(heard).toEqual(["Loading…", "30 backpacks · Weight: heaviest first"]);
    expect(document.activeElement?.id).toBe("cj-sort");
  });

  // Catches a first answer drawn after, or between, the later choice's.
  it("is drawn once, from the latest of two quick choices", async () => {
    net.held.add("data");
    start();
    await settle();
    const replace = vi.spyOn(history, "replaceState");
    pill("Nylon").click();
    expect(status()).toBe("Loading…");
    sort("weight-desc");
    expect(status()).toBe("Loading…");
    net.release();
    await settle();
    expect(shown()).toEqual(numbers(21, 30).toReversed());
    expect(status()).toBe("10 of 30 backpacks · Weight: heaviest first");
    expect(replace).toHaveBeenCalledTimes(1);
  });
});

describe("when the later cards cannot be had", () => {
  it.each([
    ["index", "down"],
    ["data", 404],
  ] as const)("keeps the list, puts the controls back and offers the choice again (%s: %s)", async (kind, answer) => {
    start();
    net.answer[kind] = answer;
    const heard = said();
    const before = shown();
    sort("weight-desc");
    await settle();
    expect(status()).toBe("10 backpacks didn’t load.");
    expect(heard).toEqual(["Loading…", "10 backpacks didn’t load."]);
    expect(shown()).toEqual(before);
    expect(location.search).toBe("");
    expect(one<HTMLSelectElement>("#cj-sort").value).toBe("weight-asc");
    net.answer[kind] = "file";
    button("Try again")?.focus();
    button("Try again")?.click();
    expect(one<HTMLSelectElement>("#cj-sort").value).toBe("weight-desc");
    await settle();
    expect(shown()).toEqual(numbers(1, COUNT).toReversed());
    expect(button("Try again")).toBeUndefined();
    // The pressed button has gone.
    expect(document.activeElement).toBe(one("[data-facets-open]"));
  });

  it("says so after ten seconds, keeps downloading, and shows nothing late", async () => {
    net.held.add("data");
    start();
    await settle();
    sort("weight-desc");
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1);
    expect(status()).toBe("Loading…");
    await vi.advanceTimersByTimeAsync(1);
    expect(status()).toBe("10 backpacks didn’t load.");
    net.release();
    await settle();
    expect(waiting()).toBe(0);
    expect(shown()).toEqual(numbers(1, COUNT));
    expect(net.asked).toEqual(["index", "data"]);
    button("Try again")?.click();
    await settle();
    expect(shown()).toEqual(numbers(1, COUNT).toReversed());
    expect(net.asked).toEqual(["index", "data"]);
  });
});
