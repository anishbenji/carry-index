import type { PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { BagCard, Card, cardHrefs } from "../src/Card.tsx";
import { CATALOGUE } from "./fixtures.ts";

const source = {
  name: "Example Feature Guide",
  title: null,
  url: "https://example.org/features",
  archived: "https://archive.example.org/features",
  checked: "2026-11-27",
};

it("renders sourced checklist values in both cards and credits in the bag's version pane", () => {
  const base = CATALOGUE.models[1];
  const b = base?.builds[0];
  if (!base || !b) throw new Error("No single-build fixture");
  const credits = ["hip-belt", "load-lifters", "frame-sheet", "bottle-pockets"].map((field) => ({
    ...source,
    url: `https://example.org/${field}`,
    archived: `https://archive.example.org/${field}`,
  }));
  const [hipBelt, loadLifters, frameSheet, bottlePockets] = credits;
  if (!hipBelt || !loadLifters || !frameSheet || !bottlePockets) throw new Error("Expected four fact credits");
  const model: PublicModel = {
    ...base,
    builds: [
      {
        ...b,
        card: {
          opens: null,
          laptopAccess: null,
          laptopFits: null,
          zips: [],
          maxLoad: null,
          hipBelt: { value: "attachment_points", words: "sold separately", source: hipBelt },
          loadLifters: { value: false, source: loadLifters },
          frameSheet: { value: true, words: "HDPE", source: frameSheet },
          bottlePockets: { value: { count: 0, kind: "none" }, words: null, source: bottlePockets },
          hiddenPocket: { value: true, words: "passport", source: null },
          luggagePassThrough: null,
        },
      },
    ],
  };
  const listing = document.createElement("div");
  const bag = document.createElement("div");
  const disposeListing = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, listing);
  const disposeBag = render(() => <BagCard model={model} drawing={undefined} />, bag);
  try {
    const rows = (root: HTMLElement) =>
      [...root.querySelectorAll(".card-checklist > div")].map((row) => [
        row.querySelector("dt")?.textContent,
        row.querySelector("dd")?.firstChild?.textContent,
      ]);
    expect(rows(listing)).toEqual([
      ["Hip belt", "Attachment points · sold separately"],
      ["Load lifters", "No"],
      ["Frame sheet", "Yes · HDPE"],
      ["Bottle pockets", "None"],
    ]);
    expect(rows(bag)).toEqual(rows(listing));
    expect(listing.querySelectorAll(".card-checklist a")).toHaveLength(0);
    const citations = [...bag.querySelectorAll(".card-checklist dd")].map((dd) =>
      [...dd.querySelectorAll("a")].map((a) => a.getAttribute("href")),
    );
    expect(citations).toEqual(credits.map(({ url, archived }) => [url, archived]));
    for (const href of citations.flat()) expect(cardHrefs(model)).toContain(href);
  } finally {
    disposeBag();
    disposeListing();
  }
});
