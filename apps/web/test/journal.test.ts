import { join } from "node:path";
import type { JournalPost } from "@cj/schema";
import { beforeAll, describe, expect, it } from "vitest";
import { journalPages, postOf } from "../build/journal.ts";
import { checkLinks, pageDates } from "../build/notes.ts";
import { withJournalRules } from "../build/site.ts";
import { loadRenderer } from "../build/static-site.ts";
import type { renderBody as RenderBody } from "../src/render.tsx";
import { CATALOGUE } from "./fixtures.ts";

const source = (changes: Partial<JournalPost> = {}): JournalPost => ({
  slug: "example-post",
  title: "An example's title",
  date: "2026-01-02",
  description: "A synthetic post.",
  body: "The text, with [a bag](/bags/example-pack-30l).\n\n## A part\n\nMore.",
  ...changes,
});
const newest = postOf(source());
const older = postOf(source({ slug: "older", title: "Older", date: "2025-12-31" }));

let renderBody: typeof RenderBody;
beforeAll(async () => {
  renderBody = (await loadRenderer(join(import.meta.dirname, "../"))).render;
}, 60_000);

function body(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}
const links = (root: HTMLElement, nav: string) =>
  [...root.querySelectorAll(`nav[aria-label="${nav}"] a`)].map((a) => a.getAttribute("href"));

describe("journal pages", () => {
  const pages = journalPages([newest, older]);

  it("has no page without a post", () => {
    expect(journalPages([])).toEqual([]);
  });

  it("lists every post with its date, in the order given", () => {
    const [list] = pages;
    if (!list) throw new Error("no list");
    const root = body(renderBody(list.page, newest));
    expect(
      [...root.querySelectorAll("main li")].map((li) => [
        li.querySelector("a")?.getAttribute("href"),
        li.querySelector("time")?.textContent,
      ]),
    ).toEqual([
      ["/journal/example-post", "2\u00a0Jan\u00a02026"],
      ["/journal/older", "31\u00a0Dec\u00a02025"],
    ]);
    expect(root.querySelector("nav [aria-current]")?.outerHTML).toContain('aria-current="page"');
  });

  it("shows a post's title, date, author and text, marked as an Article", () => {
    const page = pages[1];
    if (!page) throw new Error("no post");
    expect([page.file, page.title, page.description]).toEqual([
      "journal/example-post.html",
      "An example's title · Carry Journal",
      "A synthetic post.",
    ]);
    const root = body(renderBody(page.page, newest));
    const article = root.querySelector('article[itemtype="https://schema.org/Article"]');
    expect(article?.querySelector("h1")?.textContent).toBe("An example’s title");
    expect(article?.querySelector('time[itemprop="datePublished"]')?.getAttribute("datetime")).toBe("2026-01-02");
    expect(article?.querySelector('[itemprop="author"]')?.textContent).toBe("Anish Benjamin");
    expect(article?.querySelector('a[href="/bags/example-pack-30l"]')).not.toBeNull();
    const current = [...root.querySelectorAll('nav[aria-label="Site"] [aria-current]')];
    expect(current.map((a) => [a.textContent, a.getAttribute("aria-current")])).toEqual([["Journal", "true"]]);
  });

  it("gives the home page the latest post and the menus Journal, only when there is a post", () => {
    const home = { kind: "home" as const, models: [], backpacks: false };
    const withPost = body(renderBody(home, newest));
    expect(withPost.querySelector('.me a[href="/journal/example-post"]')).not.toBeNull();
    expect(withPost.querySelector(".me time")?.textContent).toBe("2 Jan 2026");
    expect(links(withPost, "Site")).toEqual(["/", "/bags", "/learn", "/journal", "/about"]);
    expect(links(withPost, "Footer")).toContain("/journal");
    expect(renderBody(home)).not.toMatch(/journal"|Latest/);
  });
});

describe("withJournalRules", () => {
  it("keeps the menu's extra rules only when there is a post", () => {
    const css =
      "a{gap:0}@supports (--no-journal: 1) {.topnav{gap:2px}}@supports (--journal: 1) {@media (min-width:1px){.topnav{gap:1px}}}b{gap:0}";
    expect(withJournalRules(css, false)).toBe("a{gap:0}.topnav{gap:2px}b{gap:0}");
    expect(withJournalRules(css, true)).toBe("a{gap:0}@media (min-width:1px){.topnav{gap:1px}}b{gap:0}");
  });
});

describe("postOf", () => {
  it.each([
    ["a second title", "# Title\n\nText.", "one # heading"],
    ["a source number", "Text.[^1]", "numbered sources"],
  ])("refuses %s, naming the file", (_, text, problem) => {
    expect(() => postOf(source({ body: text }))).toThrow(`content/journal/example-post.md: `);
    expect(() => postOf(source({ body: text }))).toThrow(problem);
  });
});

describe("a post in the build's link and date checks", () => {
  it("fails the build on a link to a page the site does not have", () => {
    expect(() => checkLinks([], ["/bags/example-pack-30l"], [newest])).not.toThrow();
    expect(() => checkLinks([], [], [newest])).toThrow("/journal/example-post: a same-site link of 22 characters");
  });

  it("dates a post with its own day and the list with the newest", () => {
    const dates = pageDates(CATALOGUE, [], [newest, older]);
    expect(dates.get("journal.html")).toBe("2026-01-02");
    expect(dates.get("journal/older.html")).toBe("2025-12-31");
  });
});
