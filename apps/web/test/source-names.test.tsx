import type { PublicModel, SourceRef } from "@cj/schema";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { findCopyProblems, readerText } from "../../../packages/deploy/src/copy-voice.ts";
import { checkSourceNames, sourceNames } from "../build/source-names.ts";
import { BagCard } from "../src/Card.tsx";
import { CATALOGUE } from "./fixtures.ts";

const source = (path: string): SourceRef => ({
  name: "Half Half Travel",
  title: null,
  url: `https://reviews.example.com/${path}`,
  archived: `https://web.archive.org/web/20260101000000/https://reviews.example.com/${path}`,
});
const base = CATALOGUE.models[0] as PublicModel;
const point = (text: string, ...paths: string[]) => ({
  text,
  buildNote: null,
  sources: paths.map((path) => ({ ...source(path), version: null })),
});

/** The made-up bag's page card, every source on it named "Half Half Travel", with `text` as its first point. */
function bagPage(text: string): string {
  const checked = { ...source("a"), checked: "2026-10-23" };
  const model = {
    ...base,
    builds: base.builds.map((build) => ({
      ...build,
      weightSource: checked,
      madeIn: { country: "Vietnam", source: checked, checked: "2026-10-23" },
    })),
    claims: { for: [point(text, "a")], against: [point("It sags.", "a", "b")], notes: [] },
    makerSays: [],
    pitch: { text: "A synthetic line.", source: source("a") },
  } as unknown as PublicModel;
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
  try {
    return `<!doctype html><html lang="en"><title>Example</title><body>${root.innerHTML}</body></html>`;
  } finally {
    dispose();
  }
}

describe("a source whose name repeats a word", () => {
  it("passes the copy check everywhere a bag's page names it, in text and in link labels", () => {
    const html = bagPage("It is light.");
    const text = readerText(html);
    expect(text).toContain("From Half Half Travel for the");
    expect(text).toContain("Half Half Travel (2 pages)");
    expect(text).toContain("per Half Half Travel");
    expect(text).toContain("archived copy of Half Half Travel on the");
    expect(findCopyProblems(html)).toEqual([]);
    expect(checkSourceNames(html, sourceNames([base, source("a")]))).toBe(html);
  });

  it("leaves a doubled word in the point beside it a failure", () => {
    expect(findCopyProblems(bagPage("It is the the lightest.")).map(({ phrase }) => phrase)).toEqual(["the the"]);
  });
});

describe("checkSourceNames", () => {
  const names = sourceNames({
    bags: [{ name: "Example Pack", reviews: [{ name: "Smith & Sons", url: "https://example.com/" }] }],
  });

  it("takes a source's name, and refuses the mark on other text, a bag's name or more than plain text", () => {
    // The server writes an empty attribute as its name alone, the browser with an empty value.
    for (const mark of ["data-name", 'data-name=""']) {
      const ok = `<p><a ${mark} href="https://example.com/">Smith &amp; Sons</a><b ${mark}>Smith &amp; Sons</b></p>`;
      expect(checkSourceNames(ok, names)).toBe(ok);
    }
    expect(() => checkSourceNames("<p DATA-NAME>the the</p>", names)).toThrow(/not "the the"/);
    for (const inner of ["the the", "Example Pack", "Smith", ""])
      expect(() => checkSourceNames(`<p data-name="">${inner}</p>`, names)).toThrow(/not "/);
    for (const html of ['<p data-name=""><b>Smith</b></p>', '<p data-name="x">Smith</p>'])
      expect(() => checkSourceNames(html, names)).toThrow(/holds more/);
  });
});
