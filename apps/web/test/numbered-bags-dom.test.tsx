import type { PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BagsPage } from "../src/BagsPage.tsx";
import { directoryPages } from "../src/directory.ts";
import { bagsPagePath } from "../src/routes.ts";
import { EARLY_ROWS } from "../src/scripts/early-rows.ts";
import { openFiltered } from "../src/scripts/filtered-open.ts";
import { CATALOGUE } from "./fixtures.ts";

// As the build does for `numbered-bags.ts`.
vi.mock("../src/scripts/other-pages-off.ts", () => import("../src/scripts/other-pages-on.ts"));
const { initDirectory } = await import("../src/scripts/directory-dom.ts");

const [, SMALL] = CATALOGUE.models as [PublicModel, PublicModel];
const [BUILD] = SMALL.builds as [PublicModel["builds"][number]];
const bags = (category: PublicModel["category"], count: number, capacityLitres: number): PublicModel[] =>
  Array.from({ length: count }, (_, i) => {
    const slug = `${category}-${String(i).padStart(3, "0")}`;
    const build = { ...BUILD, slug, capacityLitres, weightGrams: 5000 - i };
    return { ...SMALL, category, slug, name: slug, builds: [build] } as PublicModel;
  });
// Page 1: 200 backpacks. Page 2: the other 3, then the slings.
const MODELS = [...bags("backpack", 203, 22), ...bags("sling", 4, 7)];
const PAGES = directoryPages(MODELS).length;

const markup = (number: number, models = MODELS) => {
  const root = document.createElement("div");
  const dispose = render(() => <BagsPage models={models} number={number} />, root);
  const html = root.innerHTML;
  dispose();
  return html;
};
const pageOf = (path: string, models = MODELS) =>
  new DOMParser().parseFromString(markup(Number(/\d+$/.exec(path)?.[0] ?? 1), models), "text/html");

/** The other pages as the server answers them: held until `answer`. */
let requests: { path: string; answer(document?: Document): Promise<void> }[];
const flush = () => new Promise((resolve) => setTimeout(resolve));
class Request {
  readyState = 0;
  status = 0;
  response: Document | null = null;
  responseType = "";
  timeout = 0;
  onload?: () => void;
  onerror?: () => void;
  ontimeout?: () => void;
  private path = "";
  open(_: string, path: string) {
    this.path = path;
  }
  send() {
    const { path } = this;
    requests.push({
      path,
      answer: async (page) => {
        this.readyState = 4;
        this.status = page ? 200 : 0;
        this.response = page ?? null;
        (page ? this.onload : this.onerror)?.();
        await flush();
      },
    });
  }
}

const moved: string[] = [];
beforeEach(() => {
  requests = [];
  moved.length = 0;
  vi.stubGlobal("XMLHttpRequest", Request);
  vi.spyOn(location, "replace").mockImplementation((to) => void moved.push(String(to)));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  delete document.documentElement.dataset.q;
  history.replaceState(null, "", "/");
});

const open = (address: string) => {
  history.replaceState(null, "", address);
  const number = Number(/^\/bags\/page\/(\d+)/.exec(address)?.[1] ?? 1);
  document.title = number > 1 ? `Bags · Page ${number} · Carry Journal` : "Bags · Carry Journal";
  document.body.innerHTML = markup(number);
  initDirectory(document);
};
const get = (selector: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};
const shown = () =>
  [...document.querySelectorAll<HTMLElement>(".dir [data-model]")]
    .filter((row) => !row.closest("[hidden]"))
    .map((row) => row.dataset.model);
const heads = () => [...document.querySelectorAll<HTMLElement>(".dir > section:not([hidden])")].map(({ id }) => id);
const all = () => [...document.querySelectorAll<HTMLElement>(".dir [data-model]")].map((row) => row.dataset.model);
const count = () => get("[data-count]").textContent;
const pill = (text: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>(".facets button")].find((b) =>
    b.textContent?.startsWith(text),
  );
  if (!found) throw new Error(`no pill ${text}`);
  return found;
};
const reset = () =>
  [...document.querySelectorAll("button")].find((button) => button.textContent === "Reset filters")?.click();
const answerAll = async () => {
  for (const request of requests.splice(0)) await request.answer(pageOf(request.path));
};
const back = () =>
  new Promise<void>((resolve) => {
    addEventListener("popstate", () => setTimeout(resolve), { once: true });
    history.back();
  });
const slugs = MODELS.map(({ slug }) => slug);

describe("the filters on a numbered page of /bags", () => {
  it("ask for nothing until the reader goes for the bar", async () => {
    open("/bags");
    await flush();
    expect(requests).toEqual([]);
    expect(count()).toBe("207 bags");
    get("[data-facets-open]").dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(requests.map(({ path }) => path)).toEqual(["/bags/page/2"]);
    get("[data-facets-open]").click();
    await answerAll();
    expect(requests).toEqual([]);
    expect(all()).toEqual(slugs);
    expect(shown()).toEqual(slugs.slice(0, 200));
    expect(count()).toBe("207 bags");
  });

  it("say so while the other bags come, then cover every bag, at the address of the whole list", async () => {
    open("/bags/page/2");
    const own = slugs.slice(200);
    expect(shown()).toEqual(own);
    get("[data-facets-open]").click();
    pill("20–24").click();
    expect(count()).toBe("Filtering…");
    expect(shown()).toEqual(own);
    await answerAll();
    expect(count()).toBe("203 of 207 bags");
    expect(shown()).toEqual(slugs.slice(0, 203));
    expect(heads()).toEqual(["backpacks"]);
    expect(location.pathname + location.search).toBe("/bags?volume=20-24");
    expect([get("h1").textContent, document.title]).toEqual(["Bags", "Bags · Carry Journal"]);
    expect(get("[data-pages]").hidden).toBe(true);

    reset();
    expect(count()).toBe("207 bags");
    expect(shown()).toEqual(own);
    expect(heads()).toEqual(["backpacks", "slings"]);
    expect(location.pathname + location.search).toBe("/bags/page/2");
    expect([get("h1").textContent, document.title]).toEqual(["Bags · Page 2", "Bags · Page 2 · Carry Journal"]);
    expect(get("[data-pages]").hidden).toBe(false);
  });

  it("sort every bag as one list", async () => {
    open("/bags");
    get("[data-facets-open]").click();
    const sort = get("#cj-sort") as HTMLSelectElement;
    sort.focus();
    sort.value = "weight-asc";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
    expect(count()).toBe("Sorting…");
    await answerAll();
    expect(shown()).toHaveLength(MODELS.length);
    expect(shown()[0]).toBe("backpack-202");
    expect(location.search).toBe("?sort=weight-asc");
  });

  it("open a shared link on every bag, from the requests the page's first script made", async () => {
    history.replaceState(null, "", "/bags?volume=0-9");
    document.documentElement.dataset.q = "1";
    const script = document.createElement("script");
    script.dataset.early = "/bags/page/2";
    vi.spyOn(document, "currentScript", "get").mockReturnValue(script);
    new Function("document", `with(window){${EARLY_ROWS}}`)(document);
    expect(requests).toHaveLength(1);
    open("/bags?volume=0-9");
    // The sheet's rule for an address with filters.
    get(".dir").style.visibility = "hidden";
    openFiltered(document);
    await flush();
    expect(requests).toHaveLength(1);
    await answerAll();
    await vi.waitFor(() => expect(count()).toBe("4 of 207 bags"));
    expect(shown()).toEqual(slugs.slice(203));
  });

  it("keep the page as it was when the other bags do not come, and offer the choice again", async () => {
    open("/bags/page/2");
    get("[data-facets-open]").click();
    pill("20–24").click();
    for (const request of requests.splice(0)) await request.answer();
    expect(count()).toBe("200 bags didn’t load.");
    expect(shown()).toEqual(slugs.slice(200));
    expect(location.pathname + location.search).toBe("/bags/page/2");
    const again = [...document.querySelectorAll("a")].find((link) => link.textContent === "Try again");
    expect(again?.hidden).toBe(false);
    expect(again?.getAttribute("href")).toBe("/bags?volume=20-24");
    // The next choice asks again.
    pill("20–24").click();
    await answerAll();
    expect(count()).toBe("203 of 207 bags");
    expect(again?.hidden).toBe(true);
  });

  it("refuse pages of another build, which could leave a bag out or list it twice", async () => {
    open("/bags");
    get("[data-facets-open]").click();
    pill("20–24").click();
    for (const request of requests.splice(0))
      await request.answer(pageOf(request.path, [...bags("backpack", 205, 22), ...bags("sling", 4, 7)]));
    expect(count()).toBe("7 bags didn’t load.");
    expect(shown()).toEqual(slugs.slice(0, 200));
  });

  it("refuse a page that lists a bag again, though the number of bags is right", async () => {
    open("/bags");
    get("[data-facets-open]").click();
    pill("20–24").click();
    const [request] = requests.splice(0);
    const page = pageOf("/bags/page/2");
    const row = page.querySelector("[data-model]");
    row?.before(
      ...(new DOMParser().parseFromString(markup(1), "text/html").querySelectorAll("#bag-backpack-007") ?? []),
    );
    await request?.answer(page);
    expect(count()).toBe("7 bags didn’t load.");
    expect(shown()).toEqual(slugs.slice(0, 200));
    expect(all()).toHaveLength(200);
  });

  it("refuse a page of another build with the same bags, and ask for it afresh", async () => {
    const mark = (page: ParentNode, build: string) => {
      const script = document.createElement("script");
      script.dataset.build = build;
      page.querySelector("[data-pages]")?.append(script);
    };
    open("/bags");
    mark(document, "old");
    get("[data-facets-open]").click();
    pill("20–24").click();
    const other = pageOf("/bags/page/2");
    mark(other, "new");
    await requests.splice(0)[0]?.answer(other);
    expect(count()).toBe("7 bags didn’t load.");
    expect(all()).toHaveLength(200);
    pill("20–24").click();
    expect(requests).toHaveLength(1);
    const same = pageOf("/bags/page/2");
    mark(same, "old");
    await requests.splice(0)[0]?.answer(same);
    expect(count()).toBe("203 of 207 bags");
  });

  it("show what the address says on Back and Forward", async () => {
    open("/bags?volume=0-9");
    await answerAll();
    get("[data-facets-apply]").click();
    expect(count()).toBe("4 of 207 bags");
    // A type link adds an entry with the same choice.
    history.pushState(null, "", "/bags?volume=0-9#slings");
    dispatchEvent(new PopStateEvent("popstate"));
    expect(count()).toBe("4 of 207 bags");
    reset();
    expect(location.pathname + location.search + location.hash).toBe("/bags#slings");
    expect(shown()).toEqual(slugs.slice(0, 200));

    await back();
    expect(location.pathname + location.search).toBe("/bags?volume=0-9");
    expect(count()).toBe("4 of 207 bags");
    expect(shown()).toEqual(slugs.slice(203));
    expect((get("#volume-to") as HTMLInputElement).value).toBe("9");
    // Forward, which happy-dom loses once an address is replaced (e2e/numbered-bags.spec.ts goes there in browsers).
    history.pushState(null, "", "/bags#slings");
    dispatchEvent(new PopStateEvent("popstate"));
    expect(location.pathname + location.search + location.hash).toBe("/bags#slings");
    expect(count()).toBe("207 bags");
    expect(shown()).toEqual(slugs.slice(0, 200));
  });

  it("say that a shared link's bags did not load, with the link to try again, then show them if they come", async () => {
    document.documentElement.dataset.q = "1";
    open("/bags?volume=0-9");
    get(".dir").style.visibility = "hidden";
    openFiltered(document);
    for (const request of requests.splice(0)) await request.answer();
    expect(count()).toBe("7 bags didn’t load.");
    const again = [...document.querySelectorAll("a")].find((link) => link.textContent === "Try again");
    expect(again?.hidden).toBe(false);
    expect(again?.getAttribute("href")).toBe("/bags?volume=0-9");
    expect(document.documentElement.dataset.q).toBeUndefined();
    expect(shown()).toEqual(slugs.slice(0, 200));
    // An entry with no filters has the whole list, and nothing to try again.
    history.pushState(null, "", "/bags#slings");
    dispatchEvent(new PopStateEvent("popstate"));
    expect([count(), again?.hidden]).toEqual(["207 bags", true]);
    await back();
    expect(count()).toBe("Filtering…");
    for (const request of requests.splice(0)) await request.answer();
    expect([count(), again?.hidden]).toEqual(["7 bags didn’t load.", false]);
    // Opening the panel asks once more.
    get("[data-facets-open]").click();
    await answerAll();
    expect(count()).toBe("4 of 207 bags");
    expect(shown()).toEqual(slugs.slice(203));
    expect(again?.hidden).toBe(true);
    expect(location.pathname + location.search).toBe("/bags?volume=0-9");
  });

  it("send a type's or a bag's address to the page that has it", async () => {
    open("/bags#slings");
    expect(moved.map((to) => to.replace(/^https?:\/\/[^/]*/, ""))).toEqual(["/bags/page/2#slings"]);
    moved.length = 0;
    open("/bags#bag-sling-002");
    await answerAll();
    expect(moved).toEqual(["/bags/page/2#bag-sling-002"]);
  });

  it("have two pages of made-up bags to work on", () => {
    expect([PAGES, bagsPagePath(PAGES)]).toEqual([2, "/bags/page/2"]);
  });
});
