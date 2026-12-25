import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { Markdown } from "../src/MarkdownView.tsx";
import type { Block } from "../src/markdown.ts";
import { parseMarkdown } from "../src/markdown.ts";
import { BagPage, Chart } from "../src/pages.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { applyUnits, initBootedListingControls } from "../src/scripts/controls-dom.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import { CATALOGUE, FROM_CATALOGUE } from "./fixtures.ts";
import { openPanel } from "./pack-panel.ts";
import { blockStorage } from "./shipped-controls.ts";

// happy-dom gives import.meta.url no file path; Vitest runs from apps/web.
const css = (name: string) => readFileSync(resolve(process.cwd(), "src", name), "utf8");

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

const EXTERNAL =
  'a[href^="https:" i]:not([href="https://carryjournal.com" i]):not([href^="https://carryjournal.com/" i]):not([href^="https://carryjournal.com?" i]):not([href^="https://carryjournal.com#" i])';

const headText = (th: Element) => text(th.querySelector(".sort-txt") ?? th);

let dispose: (() => void) | undefined;
afterEach(() => {
  history.replaceState(null, "", "/");
  dispose?.();
  dispose = undefined;
});

function mount(view: () => JSX.Element): { root: HTMLElement; doc: Document } {
  const doc = document.implementation.createHTMLDocument("listing");
  Object.defineProperty(doc, "defaultView", { value: window, configurable: true });
  dispose = render(view, doc.body);
  return { root: doc.body, doc };
}

const listing = () =>
  mount(() => (
    <BackpacksPage
      fabric={FABRIC_PAGES[0]}
      models={CATALOGUE.models}
      references={CATALOGUE.references}
      drawings={{
        "example-pack-30l": {
          front: { src: "/f.svg", width: 300, height: 400 },
          side: { src: "/s.svg", width: 120, height: 400 },
          back: { src: "/b.svg", width: 300, height: 400 },
          iso: { src: "/i.svg", width: 300, height: 400 },
        },
      }}
    />
  ));

describe("the comparison table's markup (A-4, A-5, A-6, A-9, A-15, A-16)", () => {
  it("ships a sort button in every sortable header, with plain text beside it for a page without scripts", () => {
    const { root } = listing();
    const heads = [...root.querySelectorAll<HTMLElement>("#table th[data-sort-key]")];
    expect(heads.length).toBeGreaterThan(0);
    for (const th of heads) {
      const button = th.querySelector("button.sort-btn");
      expect(button?.getAttribute("type"), th.dataset.sortKey).toBe("button");
      expect(button?.querySelector(".sort-ind")?.getAttribute("aria-hidden")).toBe("true");
      expect(text(th.querySelector(".sort-txt")), th.dataset.sortKey).toBe(text(button));
      expect(button?.hasAttribute("hidden"), th.dataset.sortKey).toBe(true);
      expect(button?.getAttribute("data-controls")).toBe("listing");
      expect(th.querySelector(".sort-txt .sort-ind")?.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("says the table is sorted by weight, lightest first, and leaves aria-sort off every other column", () => {
    const { root } = listing();
    const sorted = [...root.querySelectorAll("#table thead th[aria-sort]")];
    expect(sorted.map((th) => [th.getAttribute("data-sort-key"), th.getAttribute("aria-sort")])).toEqual([
      ["weight", "ascending"],
    ]);
  });

  it("keeps the model name and version count in the row header and puts the maker name in a Maker column", () => {
    const { root } = listing();
    const heads = [...root.querySelectorAll("#table thead th")].map(headText);
    expect(heads).toContain("Maker");
    expect(heads).toContain("Class");
    const makerCol = heads.indexOf("Maker");
    const rows = [...root.querySelectorAll("#table tbody tr")];
    expect(rows.map((tr) => text(tr.querySelector('th[scope="row"]')))).toEqual([
      "Example Pack 30L 2 versions",
      'Test Bag <20L> & "Co"',
    ]);
    for (const tr of rows) expect(tr.querySelectorAll('th[scope="row"] a')).toHaveLength(1);
    expect(rows.map((tr) => text(tr.children[makerCol]))).toEqual(["Example Maker", "Second Maker"]);
  });

  it("adds a sortable Class column, so the table carries the chart's build class too", () => {
    const { root } = listing();
    const heads = [...root.querySelectorAll("#table thead th")].map(headText);
    const classCol = heads.indexOf("Class");
    const head = [...root.querySelectorAll("#table thead th")][classCol];
    expect(head?.getAttribute("data-sort-key")).toBe("class");
    expect([...root.querySelectorAll("#table tbody tr")].map((tr) => text(tr.children[classCol]))).toEqual([
      "Ultralight",
      "Structured",
    ]);
  });

  it("names the table with a caption, and its scroll box (a region) by that caption", () => {
    const { root } = listing();
    const caption = root.querySelector("#table table > caption");
    expect(text(caption)).toBe("UHMWPE backpacks side by side");
    const box = root.querySelector("#table .table-scroll");
    expect(box?.tagName).toBe("SECTION");
    expect(box?.getAttribute("tabindex")).toBe("0");
    expect(box?.hasAttribute("aria-label")).toBe(false);
    expect(box?.getAttribute("aria-labelledby")).toBe(caption?.id);
  });

  it("gives the table its own hidden status line, outside .table-scroll inside #table, apart from the filter bar's", () => {
    const { root } = listing();
    const status = root.querySelector("#table [data-table-status]");
    expect(status?.getAttribute("role")).toBe("status");
    expect(status?.classList.contains("sr-only")).toBe(true);
    expect(root.querySelector("#table .table-scroll [data-table-status]")).toBeNull();
    expect(status?.parentElement?.id).toBe("table");
    expect(status?.previousElementSibling?.classList.contains("table-scroll")).toBe(true);
  });

  it("inserts a missing table status line after .table-scroll rather than inside it", () => {
    const { root, doc } = listing();
    root.querySelector("[data-table-status]")?.remove();
    initListing(doc);
    const status = root.querySelector("#table [data-table-status]");
    expect(status).not.toBeNull();
    expect(root.querySelector("#table .table-scroll [data-table-status]")).toBeNull();
    expect(status?.previousElementSibling?.classList.contains("table-scroll")).toBe(true);
  });
});

describe("the bag page's builds table (A-6, A-16)", () => {
  it("has a caption that names its scroll box", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("no model");
    const { root } = mount(() => <BagPage model={model} drawing={undefined} {...FROM_CATALOGUE} />);
    const caption = root.querySelector(".builds-sec table > caption");
    expect(text(caption)).toBe(`Versions of the ${model.name}`);
    const box = root.querySelector(".builds-sec .table-wrap");
    expect(box?.tagName).toBe("SECTION");
    expect(box?.getAttribute("aria-labelledby")).toBe(caption?.id);
  });
});

describe("the listing cards (A-8, A-10, A-11, A-12)", () => {
  it("puts the maker and class inside the card's heading, before the name", () => {
    const { root } = listing();
    const heads = [...root.querySelectorAll("ol.cards > li .card-head")];
    for (const head of heads) {
      expect([...head.querySelectorAll(".brand")].map((brand) => brand.parentElement?.tagName)).toEqual(["H3"]);
    }
    expect(heads.map((head) => text(head.querySelector("h3")))).toEqual([
      "Example Maker · Ultralight Example Pack 30L",
      'Second Maker · Structured Test Bag <20L> & "Co"',
    ]);
    expect(heads.map((head) => text(head.querySelector("h3 a")))).toEqual([
      "Example Pack 30L",
      'Test Bag <20L> & "Co"',
    ]);
  });

  it("gives the illustrated listing card every view as illustrations, the spec grid naming the bag", () => {
    const { root } = listing();
    const card = root.querySelector("#bag-example-pack-30l");
    expect(
      [...(card?.querySelectorAll(".draw img") ?? [])].map((img) => [img.getAttribute("src"), img.getAttribute("alt")]),
    ).toEqual([
      ["/f.svg", ""],
      ["/s.svg", ""],
      ["/b.svg", ""],
      ["/i.svg", ""],
    ]);
  });

  it("keeps the drawing's dimension and view labels out of the accessibility tree (the spec grid says them)", () => {
    const { root } = listing();
    const card = root.querySelector("#bag-example-pack-30l");
    const dims = [...(card?.querySelectorAll(".dim") ?? [])];
    const labels = [...(card?.querySelectorAll(".vlab") ?? [])];
    expect(dims.length).toBeGreaterThan(0);
    expect(labels.map(text)).toEqual(["Front", "Side", "Back", "¾"]);
    for (const el of [...dims, ...labels]) expect(el.getAttribute("aria-hidden")).toBe("true");
  });

  it("gives a card with a build switch a status line under it", () => {
    const { root } = listing();
    const card = root.querySelector("#bag-example-pack-30l");
    const status = card?.querySelector("[data-bsw-status]");
    expect(status?.getAttribute("role")).toBe("status");
    expect(status?.classList.contains("sr-only")).toBe(true);
    expect(status?.previousElementSibling?.classList.contains("bsw")).toBe(true);
    expect(root.querySelector("#bag-test-bag-20l [data-bsw-status]")).toBeNull();
  });
});

describe("the build switch's status line (A-8)", () => {
  it("says the chosen version's weight and list price in the units shown, omitting price when unavailable", () => {
    const { root, doc } = listing();
    blockStorage("localStorage", "sessionStorage");
    initBootedListingControls(doc);
    const radio = root.querySelector<HTMLInputElement>('#bag-example-pack-30l .bsw input[value="2"]');
    if (!radio) throw new Error("no second build");
    radio.checked = true;
    radio.dispatchEvent(new Event("change", { bubbles: true }));
    expect(text(root.querySelector("#bag-example-pack-30l [data-bsw-status]"))).toBe(
      "Heavy weighs 1 234 g. List price $249.",
    );
    root.querySelector('#bag-example-pack-30l .buy[data-bp="2"] .price')?.remove();
    radio.dispatchEvent(new Event("change", { bubbles: true }));
    expect(text(root.querySelector("#bag-example-pack-30l [data-bsw-status]"))).toBe("Heavy weighs 1 234 g.");
    applyUnits(doc, "imperial");
    expect(root.querySelector("#bag-example-pack-30l [data-bsw-status]")?.textContent).toBe("");
  });

  it("includes 'unverified' when weight or price carries .unv in the active pane", () => {
    const [multi, single] = CATALOGUE.models;
    if (!multi || !single) throw new Error("missing fixture models");
    const unverifiedModel = {
      ...multi,
      builds: multi.builds.map((b) =>
        b.slug.endsWith("-heavy") ? { ...b, weightSource: null, priceSource: null } : b,
      ),
    };
    const { root, doc } = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={[unverifiedModel, single]}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    blockStorage("localStorage", "sessionStorage");
    initBootedListingControls(doc);
    const radio = root.querySelector<HTMLInputElement>('#bag-example-pack-30l .bsw input[value="2"]');
    if (!radio) throw new Error("no second build");
    radio.checked = true;
    radio.dispatchEvent(new Event("change", { bubbles: true }));
    expect(text(root.querySelector("#bag-example-pack-30l [data-bsw-status]"))).toBe(
      "Heavy weighs 1 234 g unverified. List price $249 unverified.",
    );
  });
});

describe("the sort buttons and status lines once the island mounts (A-4, A-9)", () => {
  it("reuses the static buttons, keeps Weight ascending, and moves aria-sort to the column sorted", () => {
    const { root, doc } = listing();
    initListing(doc);
    const heads = () =>
      [...root.querySelectorAll("#table thead th[aria-sort]")].map((th) => [
        th.getAttribute("data-sort-key"),
        th.getAttribute("aria-sort"),
      ]);
    expect(root.querySelectorAll("#table th button")).toHaveLength(
      root.querySelectorAll("#table th[data-sort-key]").length,
    );
    expect(heads()).toEqual([["weight", "ascending"]]);
    root.querySelector<HTMLButtonElement>('#table th[data-sort-key="weight"] button')?.click();
    expect(heads()).toEqual([["weight", "descending"]]);
    root.querySelector<HTMLButtonElement>('#table th[data-sort-key="name"] button')?.click();
    expect(heads()).toEqual([["name", "ascending"]]);
  });

  it("says nothing when the island mounts, and marks the controls ready", () => {
    const { root, doc } = listing();
    const count = root.querySelector('[role="status"][data-count]');
    if (!count) throw new Error("Missing filter status");
    expect(count.textContent).toBe("2 backpacks");
    const observer = new MutationObserver(() => {});
    observer.observe(count, { childList: true, subtree: true, characterData: true });
    openPanel(doc);
    initListing(doc);
    expect(observer.takeRecords()).toEqual([]);
    observer.disconnect();
    expect(count.textContent).toBe("2 backpacks");
    expect(root.querySelector("[data-facets]")?.hasAttribute("data-ready")).toBe(true);
    const sort = root.querySelector<HTMLSelectElement>("#cj-sort");
    if (!sort) throw new Error("no sort select");
    sort.value = "weight-desc";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
    expect(root.querySelector("[role=status][data-count]")?.textContent).toBe("2 backpacks · Weight: heaviest first");
  });

  it("announces a shared sort only after Apply", () => {
    history.replaceState(null, "", "/backpacks/uhmwpe?sort=price-asc");
    const { root, doc } = listing();
    const order = () => [...root.querySelectorAll(".cards > li")].map((el) => el.getAttribute("data-model"));
    const count = root.querySelector('[role="status"][data-count]');
    initDirectory(doc);
    expect(order()).toEqual(["example-pack-30l", "test-bag-20l"]);
    expect(count?.textContent).toBe("2 backpacks");
    root.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    expect(order()).toEqual(["test-bag-20l", "example-pack-30l"]);
    expect(count?.textContent).toBe("2 backpacks · Price: lowest first");
  });

  it("writes a table sort to the table's own status line, leaving the filter bar's alone", () => {
    const { root, doc } = listing();
    initListing(doc);
    root.querySelector<HTMLButtonElement>('#table th[data-sort-key="name"] button')?.click();
    expect(root.querySelector("[data-table-status]")?.textContent).toBe("Sorted by Model, ascending.");
    expect(root.querySelector("[role=status][data-count]")?.textContent).toBe("2 backpacks");
  });
});

describe("scroll boxes that do not scroll (A-16)", () => {
  it("are no tab stop, and those that scroll stay one", () => {
    const { root, doc } = listing();
    const box = root.querySelector<HTMLElement>("#table .table-scroll");
    if (!box) throw new Error("no scroll box");
    Object.defineProperty(box, "scrollWidth", { configurable: true, value: 960 });
    Object.defineProperty(box, "clientWidth", { configurable: true, value: 320 });
    blockStorage("localStorage", "sessionStorage");
    initBootedListingControls(doc);
    expect(box.getAttribute("tabindex")).toBe("0");
    dispose?.();
    const still = mount(() => <Chart models={CATALOGUE.models} />);
    initBootedListingControls(still.doc);
    expect(still.root.querySelector(".chart-wrap")?.hasAttribute("tabindex")).toBe(false);
  });

  it("stay a tab stop when a box overflows vertically only", () => {
    const { root, doc } = listing();
    const box = root.querySelector<HTMLElement>("#table .table-scroll");
    if (!box) throw new Error("no scroll box");
    Object.defineProperty(box, "scrollWidth", { configurable: true, value: 320 });
    Object.defineProperty(box, "clientWidth", { configurable: true, value: 320 });
    Object.defineProperty(box, "scrollHeight", { configurable: true, value: 800 });
    Object.defineProperty(box, "clientHeight", { configurable: true, value: 400 });
    blockStorage("localStorage", "sessionStorage");
    initBootedListingControls(doc);
    expect(box.getAttribute("tabindex")).toBe("0");
  });

  it("updates tabindex when ResizeObserver fires after a box starts or stops overflowing", () => {
    const { root, doc } = listing();
    const box = root.querySelector<HTMLElement>("#table .table-scroll");
    if (!box) throw new Error("no scroll box");
    let width = 320;
    Object.defineProperty(box, "scrollWidth", { configurable: true, get: () => width });
    Object.defineProperty(box, "clientWidth", { configurable: true, value: 320 });
    const observed: Element[] = [];
    let onResize: (() => void) | undefined;
    class StubResizeObserver {
      constructor(cb: () => void) {
        onResize = cb;
      }
      observe(el: Element): void {
        observed.push(el);
      }
      unobserve(): void {}
      disconnect(): void {}
    }
    const view = Object.assign(new EventTarget(), {
      requestAnimationFrame: (cb: FrameRequestCallback) => cb(0),
      matchMedia: () => new EventTarget(),
      ResizeObserver: StubResizeObserver,
    });
    Object.defineProperty(doc, "defaultView", { configurable: true, value: view });
    blockStorage("localStorage", "sessionStorage");
    initBootedListingControls(doc);

    expect(observed).toContain(box);
    expect(box.hasAttribute("tabindex")).toBe(false);

    width = 960;
    onResize?.();
    expect(box.getAttribute("tabindex")).toBe("0");

    width = 320;
    onResize?.();
    expect(box.hasAttribute("tabindex")).toBe(false);
  });
});

describe("Markdown tables (A-6, A-7, A-16, A-18)", () => {
  const source = [
    "## Weight {#weight}",
    "",
    "| Fabric | g/m² | Note |",
    "| --- | ---: | --- |",
    "| Plain first | 1 | before any group |",
    "| **Woven and coated** | | |",
    "| 500D Cordura | 220 | a [shop](https://www.example.com/a) |",
    "| **X-Pac** | | |",
    "| X-Pac X21 | 177 | [notes](/fabrics/x-pac) |",
    "| X-Pac X42 | 260 | |",
  ].join("\n");

  it("reads a row with only a bold first cell as the heading of the rows under it", () => {
    const table = parseMarkdown(source).find((block) => block.kind === "table");
    expect(table?.kind === "table" && table.rows.map((row) => row[0])).toEqual([
      [{ kind: "text", text: "Plain first" }],
      [{ kind: "text", text: "500D Cordura" }],
      [{ kind: "text", text: "X-Pac X21" }],
      [{ kind: "text", text: "X-Pac X42" }],
    ]);
    expect(table?.kind === "table" && table.groups).toEqual([
      { before: 1, content: [{ kind: "text", text: "Woven and coated" }] },
      { before: 2, content: [{ kind: "text", text: "X-Pac" }] },
    ]);
  });

  it("keeps a bold cell in a one-column table as an ordinary row, last or not", () => {
    const table = parseMarkdown("| a |\n| --- |\n| **Note** |\n| plain |\n| **Last** |").find(
      (block) => block.kind === "table",
    );
    expect(table?.kind === "table" && table.rows).toHaveLength(3);
    expect(table?.kind === "table" && table.groups).toBeUndefined();
  });

  it("refuses a group heading with no row under it", () => {
    expect(() => parseMarkdown("| a | b |\n| --- | --- |\n| **G** | |")).toThrow(/line 3: a group row/);
    expect(() => parseMarkdown("| a | b |\n| --- | --- |\n| **G** | |\n| **H** | |\n| x | 1 |")).toThrow(
      /line 3: a group row/,
    );
  });

  it("renders a caption from the heading above, row headers, one tbody per group and a region named by the caption", () => {
    const blocks: Block[] = parseMarkdown(source);
    const { root } = mount(() => <Markdown blocks={blocks} />);
    const table = root.querySelector("table");
    const caption = table?.querySelector(":scope > caption");
    expect(text(caption)).toBe("Weight");
    expect(caption?.classList.contains("sr-only")).toBe(true);
    const box = root.querySelector(".table-wrap");
    expect(box?.tagName).toBe("SECTION");
    expect(box?.hasAttribute("aria-label")).toBe(false);
    expect(box?.getAttribute("aria-labelledby")).toBe(caption?.id);
    const bodies = [...(table?.querySelectorAll(":scope > tbody") ?? [])];
    expect(bodies).toHaveLength(3);
    const groupHeads = bodies.map((tbody) => tbody.querySelector('th[scope="rowgroup"]'));
    expect(groupHeads.map((th) => (th ? [text(th), th.getAttribute("colspan")] : null))).toEqual([
      null,
      ["Woven and coated", "3"],
      ["X-Pac", "3"],
    ]);
    expect([...root.querySelectorAll('tbody th[scope="row"]')].map(text)).toEqual([
      "Plain first",
      "500D Cordura",
      "X-Pac X21",
      "X-Pac X42",
    ]);
    expect(root.querySelectorAll("tbody td")).toHaveLength(8);
  });

  it("gives every caption on a page its own id outside the authored heading-id namespace", () => {
    const blocks = parseMarkdown(`${source}\n\n## Tear {#tcap-1}\n\n| a | b |\n| --- | --- |\n| x | 1 |`);
    const { root } = mount(() => <Markdown blocks={blocks} />);
    const ids = [...root.querySelectorAll("caption")].map((c) => c.id);
    expect(ids).toEqual(["tcap_1", "tcap_2"]);
    expect(root.querySelector("h2#tcap-1")?.id).toBe("tcap-1");
    expect([...root.querySelectorAll("caption")].map(text)).toEqual(["Weight", "Tear"]);
  });

  it("refuses a table with no heading above it to name it, or a second table under one heading", () => {
    const bare = parseMarkdown("| a | b |\n| --- | --- |\n| x | 1 |");
    expect(() => mount(() => <Markdown blocks={bare} />)).toThrow(/heading/);
    const twice = parseMarkdown("## A\n\n| a |\n| --- |\n| x |\n\n| b |\n| --- |\n| y |");
    expect(() => mount(() => <Markdown blocks={twice} />)).toThrow(/heading/);
  });

  it("leaves outbound links to the shared sheet's mark, matching exact origin case-insensitively", () => {
    const blocks = parseMarkdown(
      `${source}\n\nSee [this page](https://carryjournal.com/fabrics/ultra), [home](https://carryjournal.com), [mixed case](https://CarryJournal.com/fabrics) and [lookalike](https://carryjournal.com.example.org/a).`,
    );
    const { root } = mount(() => <Markdown blocks={blocks} />);
    const marked = (href: string) => root.querySelector(`a[href="${href}"]`)?.matches(EXTERNAL) ?? null;
    expect(marked("https://www.example.com/a")).toBe(true);
    expect(marked("https://carryjournal.com.example.org/a")).toBe(true);
    expect(marked("/fabrics/x-pac")).toBe(false);
    expect(marked("https://carryjournal.com/fabrics/ultra")).toBe(false);
    expect(marked("https://carryjournal.com")).toBe(false);
    expect(marked("https://CarryJournal.com/fabrics")).toBe(false);
  });
});

describe("the stylesheets (A-17, A-18)", () => {
  it("marks outbound links in the shared sheet, so every page carries the mark, kept out of the link's name", () => {
    const collapsed = css("styles.css").replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
    expect(collapsed).toContain(`${EXTERNAL}::after { content: "↗" / "";`);
    for (const sheet of ["styles.css", "bag.css", "card.css", "gallery.css", "listing.css", "notes.css"]) {
      expect(css(sheet)).not.toMatch(/content: "↗";/);
    }
  });

  it("keeps bag sections, numbered credits and drawing switches out of the listing", () => {
    for (const selector of [".builds-sec", ".ext.pg", ".pitch-by", ".draw:has(.vsw input:checked)"]) {
      expect(css("bag.css")).toContain(selector);
      expect(css("card.css")).not.toContain(selector);
      expect(css("listing.css")).not.toContain(selector);
    }
  });

  it("spaces the cards' source lines and the notes' footnote links for touch", () => {
    expect(css("bag.css")).toMatch(/\.sup \{[^}]*line-height: 1\.9;/);
    expect(css("bag.css")).toMatch(/\.sup a \{[^}]*padding-block: 0\.2em;/);
    expect(css("notes.css")).toMatch(/sup a \{\s*padding: 0 0\.2em;/);
  });

  it("shows a sort button only once revealed, and its plain text until then, at the same size", () => {
    const sheet = css("listing.css");
    expect(sheet).toMatch(/\.sort-btn\[hidden\],\s*\.sort-btn:not\(\[hidden\]\) \+ \.sort-txt \{\s*display: none;/);
    expect(sheet).toMatch(/\.sort-btn,\s*\.sort-txt \{[^}]*min-height: 2rem;/);
    expect(sheet).not.toMatch(/data-js\][^{]*\.sort-/);
  });

  it("renders fabric-note data row headers at normal weight while keeping listing and bag row headers bold", () => {
    expect(css("styles.css")).toMatch(/tbody th\[scope="row"\] \{\s*font-weight: inherit;\s*\}/);
    expect(css("listing.css")).toMatch(/\.table-scroll tbody th \{\s*font-weight: 700;\s*\}/);
    expect(css("bag.css")).toMatch(/\.builds-sec tbody th \{\s*font-weight: 700;\s*\}/);
  });
});
