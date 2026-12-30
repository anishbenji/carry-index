import type { PublicBuild, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagPage } from "../src/pages.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { CATALOGUE, FROM_CATALOGUE } from "./fixtures.ts";

const text = (node: Element | null | undefined) => (node?.textContent ?? "").replace(/\u202f/g, " ").trim();
const source = { name: "Example Maker", url: "https://www.example.com/us/products/pack", checked: "2026-12-30" };
const BAG = CATALOGUE.models[0] as PublicModel;
const withNote = (note: Partial<PublicBuild>, only?: string): PublicModel => ({
  ...BAG,
  builds: BAG.builds.map((build) => (only && build.slug !== only ? build : { ...build, ...note })),
});

function show<T>(view: () => JSX.Element, read: (root: HTMLElement) => T): T {
  const root = document.createElement("div");
  document.body.append(root);
  const dispose = render(view, root);
  try {
    return read(root);
  } finally {
    dispose();
    root.remove();
  }
}
const bagPage = <T,>(model: PublicModel, read: (root: HTMLElement) => T) =>
  show(() => <BagPage model={model} drawing={undefined} {...FROM_CATALOGUE} />, read);
const notesIn = (root: HTMLElement) =>
  [...root.querySelectorAll(".specs .sub")].filter((line) => /^its (?:US )?page prints/.test(text(line)));

describe("what the maker prints where our figure is too far from it (docs/units.md)", () => {
  it("follows the weight in imperial only, with a link to the page that prints it", () => {
    bagPage(withNote({ makerPrintsWeight: { figure: "0.6 lb", source } }), (root) => {
      const notes = notesIn(root);
      expect(notes).toHaveLength(BAG.builds.length);
      expect(notes.map(text)).toEqual(BAG.builds.map(() => "its page prints 0.6 lb"));
      expect(
        notes.every((note) => note.classList.contains("u-i") && note.closest("div")?.textContent?.startsWith("Weight")),
      ).toBe(true);
      const link = notes[0]?.querySelector("a");
      expect(text(link)).toBe("its page");
      expect(link?.getAttribute("href")).toBe(source.url);
      expect(link?.getAttribute("aria-label")).toMatch(
        /^its page, Example Maker: printed weight source for the .+, checked 30 Dec 2026$/,
      );
    });
  });

  it("names the US page where the figure shown is from another", () => {
    bagPage(withNote({ makerPrintsWeight: { figure: "2 lb 4.7 oz", usPage: true, source } }), (root) => {
      expect(text(notesIn(root)[0])).toBe("its US page prints 2 lb 4.7 oz");
      expect(notesIn(root)[0]?.querySelector("a")?.getAttribute("aria-label")).toMatch(/^its US page, /);
    });
  });

  it.each([
    ["9 × 21 × 14 in", "u-i"],
    ["51 × 24 × 15.2 cm", "u-m"],
  ])("follows the size in the unit system the maker's figure is in: %s", (figure, units) => {
    bagPage(withNote({ makerPrintsSize: { figure, source } }), (root) => {
      const sized = BAG.builds.filter((build) => build.dimensionsMm);
      expect(
        notesIn(root).map((note) => [text(note), note.className, text(note.closest("div")?.querySelector("dt"))]),
      ).toEqual(sized.map(() => [`its page prints ${figure}`, `sub ${units}`, "H × W × D"]));
    });
  });

  it("goes with its own version, and with no other figure on the page", () => {
    const only = BAG.builds[1]?.slug as string;
    bagPage(withNote({ makerPrintsWeight: { figure: "0.6 lb", source } }, only), (root) => {
      const notes = notesIn(root);
      expect(notes).toHaveLength(1);
      expect(notes[0]?.closest("[data-bp]")?.getAttribute("data-bp")).toBe("1");
      expect(text(root).split("prints 0.6 lb")).toHaveLength(2);
    });
  });

  it("shows on a list card as words, with no link, and nowhere else on the list", () => {
    const models = [withNote({ makerPrintsWeight: { figure: "0.6 lb", source } })];
    const view = () => (
      <BackpacksPage fabric={FABRIC_PAGES[0]} models={models} references={CATALOGUE.references} drawings={{}} />
    );
    show(view, (root) => {
      const notes = notesIn(root);
      expect(notes.length).toBeGreaterThan(0);
      expect(notes.every((note) => text(note) === "its page prints 0.6 lb" && !note.querySelector("a"))).toBe(true);
      expect(text(root).split("prints 0.6 lb")).toHaveLength(notes.length + 1);
    });
  });

  it("is absent from a bag without one", () => {
    bagPage(BAG, (root) => expect(text(root)).not.toMatch(/its (?:US )?page prints/));
  });
});
