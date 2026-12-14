import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { ContentPageView } from "../src/notes.tsx";
import { SiteLayout } from "../src/pages.tsx";

const CONTACT = "hello@carryjournal.com";

function mount(view: () => JSX.Element): { root: HTMLElement; done: () => void } {
  const root = document.createElement("div");
  document.body.append(root);
  const dispose = render(view, root);
  return {
    root,
    done: () => {
      dispose();
      root.remove();
    },
  };
}

const clean = (value: string | null | undefined): string => (value ?? "").replace(/\s+/g, " ").trim();

describe("about page", () => {
  it("renders a single page heading followed by second-level sections with paragraphs", () => {
    const { root, done } = mount(() => <ContentPageView page={{ kind: "about" }} />);
    try {
      const headings = [...root.querySelectorAll("h1, h2, h3, h4, h5, h6")];
      expect(headings[0]?.tagName).toBe("H1");
      expect(clean(headings[0]?.textContent).length).toBeGreaterThan(0);
      expect(headings.length).toBeGreaterThan(1);
      expect(headings.slice(1).every((h) => h.tagName === "H2")).toBe(true);
      for (const h2 of headings.slice(1)) {
        expect(clean(h2.textContent).length).toBeGreaterThan(0);
        expect(h2.nextElementSibling?.tagName).toBe("P");
        expect(clean(h2.nextElementSibling?.textContent).length).toBeGreaterThan(0);
      }
    } finally {
      done();
    }
  });

  it("links the comparison table, the fabric guide and the public contact address, and omits affiliate mentions, counts, and untrue claims", () => {
    const { root, done } = mount(() => <ContentPageView page={{ kind: "about" }} />);
    try {
      const links = [...root.querySelectorAll("a")].map((a) => ({
        href: a.getAttribute("href"),
        text: clean(a.textContent),
      }));
      expect(links).toEqual([
        { href: "/uhmwpe-backpacks#table", text: "the comparisons" },
        { href: "/fabrics", text: "the fabric guide" },
        { href: `mailto:${CONTACT}`, text: CONTACT },
      ]);

      const body = clean(root.textContent);
      expect(body).not.toMatch(/affiliate/i);
      expect(body).not.toMatch(/\d+\s+(?:bags|makers|brands)\b/i);
      expect(body).not.toContain("catalogue of backpacks");
      expect(body).not.toContain("Airline limits");
      expect(body).not.toContain("≈");
      expect(body).not.toContain("Every source is listed on the Sources page.");
    } finally {
      done();
    }
  });

  it("links to Home, Bags and Learn from the About page header", () => {
    const { root, done } = mount(() => (
      <SiteLayout current="/about">
        <ContentPageView page={{ kind: "about" }} />
      </SiteLayout>
    ));
    try {
      const navLinks = [...root.querySelectorAll("nav[aria-label='Site'] a")].map((a) => ({
        href: a.getAttribute("href"),
        text: clean(a.textContent),
        current: a.getAttribute("aria-current"),
      }));
      expect(navLinks).toEqual([
        { href: "/", text: "Carry Journal", current: null },
        { href: "/bags", text: "Bags", current: null },
        { href: "/learn", text: "Learn", current: null },
        { href: "/about", text: "About", current: "page" },
      ]);
    } finally {
      done();
    }
  });
});
