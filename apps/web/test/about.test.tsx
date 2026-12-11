import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { curlyQuotes } from "../src/markdown.ts";
import { ContentPageView } from "../src/notes.tsx";
import { SiteLayout } from "../src/pages.tsx";

/*
 * The owner's final /about copy (`process-voice-final.md` §B, 30 Nov 2026), minus the two sentences that are not true
 * on today's site (airline limits / ≈ mark, and "Every source is listed on the Sources page."), under the opening
 * the owner approved on 11 Dec 2026. Every kept sentence is
 * compared word for word, sentence by sentence, after the build's curly-apostrophe transform (S-5).
 */

const CONTACT = "hello@carryjournal.com";

const OWNER_SECTIONS: readonly { heading: string; paragraphs: readonly (readonly string[])[] }[] = [
  {
    heading: "What's here",
    paragraphs: [
      [
        "Hi, I'm Anish, and I'm a carry nerd.",
        "Carry Journal is part journal, part reference: notes on the bags and kit I use every day and when I travel, and a growing record of bags I find interesting, whether or not I own them.",
      ],
      [
        "I compare the details that decide whether a bag works: what it weighs, how much it holds, what it's made of and what its owners say after living with it.",
        "If you're choosing a bag, start with the comparisons.",
        "If you want to know what separates one fabric from another, the fabric guide is for you.",
      ],
    ],
  },
  {
    heading: "How it's checked",
    paragraphs: [
      [
        "Specs and prices come from each maker's own store unless the card names another source, and every card gives the date its price was checked.",
        "For and Against points come from reviews and owner reports, each linked on the bag's page to where it was said.",
      ],
    ],
  },
  {
    heading: "Independence",
    paragraphs: [
      ["No ads or sponsored posts.", "Nobody pays to be listed, and makers don't see a page before it goes up."],
    ],
  },
  {
    heading: "Privacy",
    paragraphs: [
      [
        "No cookies, no trackers, and nothing loads from other sites.",
        "Your theme and units choice is saved in your own browser.",
      ],
    ],
  },
  {
    heading: "Contact",
    paragraphs: [[`To report a mistake or suggest a pack, write to ${CONTACT}.`]],
  },
  {
    heading: "Licences",
    paragraphs: [
      [
        "The site's code is MIT-licensed.",
        "The catalogue data is CC BY 4.0; the airline size data is not licensed for reuse.",
        "The writing and line drawings are all rights reserved.",
        "Quoted reviews and makers' descriptions belong to their authors, and product names and trademarks to their owners.",
      ],
    ],
  },
];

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

/** Splits a rendered paragraph into sentences at sentence-ending full stops, keeping domains intact. */
function sentencesOf(paragraph: string | null | undefined): string[] {
  return clean(paragraph)
    .split(/(?<=\.)\s+(?=[A-Z])/)
    .filter((sentence) => sentence.length > 0);
}

describe("about page", () => {
  it("renders the owner's headings and kept sentences word for word, sentence by sentence", () => {
    const { root, done } = mount(() => <ContentPageView page={{ kind: "about" }} />);
    try {
      expect(clean(root.querySelector("h1")?.textContent)).toBe("About Carry Journal");
      expect([...root.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) => h.tagName)).toEqual([
        "H1",
        "H2",
        "H2",
        "H2",
        "H2",
        "H2",
        "H2",
      ]);

      const headings = [...root.querySelectorAll("h2")];
      expect(headings).toHaveLength(OWNER_SECTIONS.length);
      expect(root.querySelectorAll("p")).toHaveLength(OWNER_SECTIONS.flatMap((section) => section.paragraphs).length);

      for (const [i, section] of OWNER_SECTIONS.entries()) {
        const heading = headings[i];
        expect(clean(heading?.textContent)).toBe(curlyQuotes(section.heading));
        let previous: Element | null | undefined = heading;
        for (const sentences of section.paragraphs) {
          const paragraph: Element | null | undefined = previous?.nextElementSibling;
          expect(paragraph?.tagName).toBe("P");
          expect(sentencesOf(paragraph?.textContent)).toEqual(sentences.map(curlyQuotes));
          previous = paragraph;
        }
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

  it("reaches the listing, fabric notes and sources from the shared site header", () => {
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
        { href: "/uhmwpe-backpacks", text: "Carry Journal", current: null },
        { href: "/uhmwpe-backpacks", text: "Backpacks", current: null },
        { href: "/fabrics", text: "Fabrics", current: null },
        { href: "/about", text: "About", current: "page" },
        { href: "/sources", text: "Sources", current: null },
      ]);
    } finally {
      done();
    }
  });
});
