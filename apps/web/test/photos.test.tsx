import type { PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { BagCard, Card, cardHrefs } from "../src/Card.tsx";
import { photoRules, photoSizes } from "../src/photos.ts";
import { CATALOGUE } from "./fixtures.ts";
import { PHOTO } from "./photo-fixture.ts";

it("renders bag-only plain photo links with separate short labels, full captions and credit backlinks", () => {
  const model = { ...CATALOGUE.models[0], photos: [PHOTO] } as PublicModel;
  const bag = document.createElement("div");
  const listing = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, bag);
  const disposeListing = render(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />, listing);
  const link = bag.querySelector<HTMLAnchorElement>(".media a[data-viewer]");
  expect(link?.getAttribute("href")).toBe(PHOTO.paths.webp_large);
  expect(link?.dataset.caption).toBe(PHOTO.viewer_caption);
  expect(link?.querySelector("img")?.alt).toBe(PHOTO.alt);
  expect(link?.querySelector("img")?.getAttribute("width")).toBe("640");
  expect(link?.querySelector("source")?.getAttribute("srcset")).toContain("1000w");
  expect(bag.querySelector(".photo-caption")?.textContent).toBe(PHOTO.tile_label);
  expect(bag.querySelector("[data-photo-credit] a")?.getAttribute("href")).toBe(PHOTO.credit_url);
  expect(listing.querySelector("picture")).toBeNull();
  expect(cardHrefs(model)).toContain(PHOTO.credit_url);
  expect(bag.querySelector("[style]")).toBeNull();
  expect(photoRules([model])).toContain(".pt-100-200");
  dispose();
  disposeListing();
});

it("does not add an empty gallery or all-photos switch", () => {
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={CATALOGUE.models[0] as PublicModel} drawing={undefined} />, root);
  expect(root.querySelector(".media")).toBeNull();
  expect(root.querySelector(".morep")).toBeNull();
  dispose();
});

it("reserves trim widths and offsets, including an untrimmed photo, through stylesheet rules", () => {
  const base = CATALOGUE.models[0] as PublicModel;
  const css = photoRules([{ ...base, photos: [PHOTO, PHOTO, { ...PHOTO, trim: { left: 0, right: 0 } }] }]);
  expect(css.match(/pt-100-200/g)).toHaveLength(1);
  expect(css).toContain("--pw:0.7;--px:33.3333%");
  expect(css).toContain("--pw:1;--px:50.0000%");
  expect(photoSizes(PHOTO.trim)).toContain("15.400rem");
});

it("keeps the EDX photo's validated credit backlink on its page and labels only the version", () => {
  const base = CATALOGUE.models[0] as PublicModel;
  const model = {
    ...base,
    slug: "matador-edx",
    name: "EDX",
    photos: [
      {
        ...PHOTO,
        tile_label: "First EDX",
        credit_text: "Carryology",
        credit_url: "https://example.org/carryology/edx",
      },
    ],
  };
  const root = document.createElement("div");
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
  expect(root.querySelector(".credit a")?.getAttribute("href")).toBe("https://example.org/carryology/edx");
  expect(root.querySelector(".photo-caption")?.textContent).toBe("First EDX");
  expect(root.querySelector("[data-photo-credit]")?.hasAttribute("hidden")).toBe(true);
  dispose();
});

it("reserves an empty single-version caption without adding visible wording", () => {
  const root = document.createElement("div");
  const model = { ...CATALOGUE.models[1], photos: [{ ...PHOTO, tile_label: "" }] } as PublicModel;
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
  expect(root.querySelector(".photo-caption")?.textContent).toBe("\u00a0");
  expect(root.querySelector(".photos")?.getAttribute("role")).toBe("list");
  dispose();
});

it("uses house-style quotes in photo descriptions, short labels and credits", () => {
  const root = document.createElement("div");
  const photo = {
    ...PHOTO,
    alt: "Maker's pack",
    tile_label: "Tortuga's rounded figures",
    viewer_caption: "Maker's pack · Tortuga's rounded figures",
    credit_text: "Maker's photographs",
  };
  const model = { ...CATALOGUE.models[0], photos: [photo] } as PublicModel;
  const dispose = render(() => <BagCard model={model} drawing={undefined} />, root);
  expect(root.querySelector(".photo-caption")?.textContent).toBe("Tortuga’s rounded figures");
  expect(root.querySelector("picture img")?.getAttribute("alt")).toBe("Maker’s pack");
  expect(root.querySelector(".media a[data-viewer]")?.getAttribute("data-caption")).toBe(
    "Maker’s pack · Tortuga’s rounded figures",
  );
  expect(root.querySelector(".credit")?.textContent).toContain("Maker’s photographs");
  dispose();
});
